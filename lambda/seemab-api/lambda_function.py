"""Seemab EHR API: one Lambda behind API Gateway /api/{proxy+}.

Serves the admin, doctor and patient flows used by the React frontend.
Records are encrypted with AES-256-GCM; each record key is wrapped with AWS KMS.
Integrity is SHA-256 over the stored ciphertext, anchored in the audit ledger.
"""
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import time
import traceback
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from email import policy as email_policy
from email.parser import BytesParser
from urllib.parse import unquote

import boto3
import requests
from boto3.dynamodb.conditions import Attr, Key
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from eth_account import Account
from eth_abi import encode
from eth_utils import keccak

REGION = os.environ.get("AWS_REGION", "us-east-1")
KMS_KEY_ALIAS = os.environ.get("KMS_KEY_ALIAS", "alias/seemab-ehr-prod")
PINATA_SECRET_NAME = os.environ.get("PINATA_SECRET_NAME", "seemab/pinata")
PINATA_API_URL = "https://api.pinata.cloud/pinning/pinFileToIPFS"
BLOCKCHAIN_RPC_ENDPOINT = os.environ.get("BLOCKCHAIN_RPC_ENDPOINT", "https://ethereum-sepolia-rpc.publicnode.com")
BLOCKCHAIN_CONTRACT_ADDRESS = os.environ.get("BLOCKCHAIN_CONTRACT_ADDRESS", "")
MAX_UPLOAD_BYTES = 256 * 1024
PBKDF2_ITERATIONS = 200_000
ADMIN_CREATABLE_ROLES = {"doctor", "admin", "auditor"}

dynamodb = boto3.resource("dynamodb", region_name=REGION)
kms = boto3.client("kms", region_name=REGION)
secrets_manager = boto3.client("secretsmanager", region_name=REGION)
users_t = dynamodb.Table("ehr_users")
records_t = dynamodb.Table("ehr_records")
consents_t = dynamodb.Table("ehr_consents")
audit_t = dynamodb.Table("ehr_audit")
policies_t = dynamodb.Table("ehr_policies")
notifications_t = dynamodb.Table("ehr_notifications")

CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
}


class ApiError(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status = status
        self.message = message


def now_iso():
    return datetime.now(timezone.utc).isoformat()


def json_default(value):
    if isinstance(value, Decimal):
        return int(value) if value == value.to_integral_value() else float(value)
    if isinstance(value, (bytes, bytearray)):
        return base64.b64encode(value).decode()
    raise TypeError(f"Not serialisable: {type(value)}")


def respond(status, payload=None, raw=None, content_type="application/json", extra_headers=None):
    headers = dict(CORS_HEADERS)
    if raw is not None:
        headers["Content-Type"] = content_type
        body = raw
    else:
        headers["Content-Type"] = "application/json"
        body = json.dumps(payload if payload is not None else {}, default=json_default)
    if extra_headers:
        headers.update(extra_headers)
    return {"statusCode": status, "headers": headers, "body": body}


def header(event, name):
    for key, value in (event.get("headers") or {}).items():
        if key.lower() == name.lower():
            return value
    return None


def body_bytes(event):
    body = event.get("body") or ""
    if event.get("isBase64Encoded"):
        return base64.b64decode(body)
    return body.encode("utf-8") if isinstance(body, str) else bytes(body)


def get_json(event):
    raw = body_bytes(event)
    if not raw:
        return {}
    try:
        data = json.loads(raw)
    except ValueError:
        raise ApiError(400, "Invalid JSON body")
    if not isinstance(data, dict):
        raise ApiError(400, "JSON object expected")
    return data


def parse_multipart(event):
    ctype = header(event, "content-type") or ""
    if "multipart/form-data" not in ctype:
        raise ApiError(400, "multipart/form-data expected")
    raw = body_bytes(event)
    envelope = b"Content-Type: " + ctype.encode() + b"\r\nMIME-Version: 1.0\r\n\r\n"
    message = BytesParser(policy=email_policy.default).parsebytes(envelope + raw)
    fields, files = {}, {}
    for part in message.iter_parts():
        name = part.get_param("name", header="content-disposition")
        payload = part.get_payload(decode=True) or b""
        if part.get_filename() is not None:
            files[name] = {"filename": part.get_filename(), "content": payload, "type": part.get_content_type()}
        else:
            fields[name] = payload.decode("utf-8")
    return fields, files


# ---------- users and passwords ----------

def hash_password(password):
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, PBKDF2_ITERATIONS)
    return "pbkdf2_sha256${}${}${}".format(
        PBKDF2_ITERATIONS, base64.b64encode(salt).decode(), base64.b64encode(digest).decode()
    )


def verify_password(user, password):
    stored = user.get("password_hash")
    if stored and stored.startswith("pbkdf2_sha256$"):
        _, iterations, salt_b64, digest_b64 = stored.split("$")
        digest = hashlib.pbkdf2_hmac("sha256", password.encode(), base64.b64decode(salt_b64), int(iterations))
        return hmac.compare_digest(base64.b64encode(digest).decode().encode(), digest_b64.encode())
    if stored:
        return hmac.compare_digest(stored.encode(), hashlib.sha256(password.encode()).hexdigest().encode())
    legacy = user.get("password")
    return legacy is not None and hmac.compare_digest(str(legacy).encode(), password.encode())


def normalise_user(user):
    user = dict(user)
    user["role"] = user.get("role") or "patient"
    user["fullName"] = user.get("fullName") or user.get("full_name") or ""
    user["status"] = user.get("status") or "active"
    return user


def public_user(user):
    user = normalise_user(user)
    keys = ("userId", "email", "fullName", "role", "status", "hospitalId", "department", "licenseNumber", "createdAt")
    return {key: user.get(key) for key in keys}


def find_user_by_email(email):
    resp = users_t.query(IndexName="email-index", KeyConditionExpression=Key("email").eq(email))
    items = resp.get("Items", [])
    return normalise_user(items[0]) if items else None


def get_user(user_id):
    item = users_t.get_item(Key={"userId": user_id}).get("Item")
    return normalise_user(item) if item else None


def user_name(user_id):
    user = get_user(user_id) if user_id else None
    return user["fullName"] if user else ""


def make_token(email):
    return "{}_{}".format(email, int(time.time() * 1000))


def authenticate(event):
    auth = header(event, "authorization") or ""
    if not auth.lower().startswith("bearer "):
        raise ApiError(401, "Not authenticated")
    token = auth[7:].strip()
    email = token.rsplit("_", 1)[0] if "_" in token else ""
    user = find_user_by_email(email) if email else None
    if not user or user["status"] != "active":
        raise ApiError(401, "Not authenticated")
    return user


# ---------- audit ledger ----------

def audit(event_name, actor, patient_id=None, record_id=None, metadata=None):
    item = {
        "auditId": str(uuid.uuid4()),
        "timestamp": now_iso(),
        "event": event_name,
        "actorId": actor["userId"] if actor else "system",
        "actorName": actor["fullName"] if actor else "system",
        "actorRole": actor["role"] if actor else "system",
        "patientId": patient_id or "",
        "recordId": record_id or "",
        "metadata": {k: str(v) for k, v in (metadata or {}).items()},
    }
    audit_t.put_item(Item=item)
    return item


def scan_all(table, **kwargs):
    resp = table.scan(**kwargs)
    items = list(resp.get("Items", []))
    while "LastEvaluatedKey" in resp:
        resp = table.scan(ExclusiveStartKey=resp["LastEvaluatedKey"], **kwargs)
        items.extend(resp.get("Items", []))
    return items


# ---------- records ----------

def get_record(record_id):
    item = records_t.get_item(Key={"id": record_id}).get("Item")
    if not item:
        raise ApiError(404, "Record not found")
    return item


def record_meta(record):
    return {
        "recordId": record["id"],
        "id": record["id"],
        "cid": record.get("cid"),
        "ipfsCid": record.get("ipfsCid") or record.get("cid"),
        "blockchainStatus": record.get("blockchainStatus"),
        "blockchainNetwork": record.get("blockchainNetwork"),
        "blockchainTxHash": record.get("blockchainTxHash"),
        "title": record.get("title"),
        "category": record.get("category"),
        "sensitivity": record.get("sensitivity"),
        "policyId": record.get("policyId") or None,
        "notes": record.get("notes", ""),
        "patientId": record.get("patientId"),
        "patientName": user_name(record.get("patientId")),
        "uploadedBy": record.get("uploadedBy"),
        "createdAt": record.get("createdAt"),
        "contentHash": record.get("contentHash"),
        "mimeType": record.get("mimeType"),
        "sizeBytes": record.get("sizeBytes"),
        "erased": bool(record.get("erased")),
    }


def decrypt_record(record):
    if record.get("erased") or not record.get("wrappedDek"):
        raise ApiError(410, "Record key has been erased")
    ciphertext = bytes(record["ciphertext"])
    if hashlib.sha256(ciphertext).hexdigest() != record["contentHash"]:
        raise ApiError(500, "Integrity check failed: stored ciphertext was modified")
    dek = kms.decrypt(CiphertextBlob=bytes(record["wrappedDek"]))["Plaintext"]
    return AESGCM(dek).decrypt(bytes(record["nonce"]), ciphertext, record["id"].encode())


# ---------- ABAC and consent ----------

def rule_matches(rule, role, sensitivity, purpose):
    actions = [a.lower() for a in (rule.get("action") or ["read"])]
    if not ("read" in actions or "*" in actions or "view" in actions):
        return False
    subject_roles = (rule.get("subject") or {}).get("role") or []
    if subject_roles and role not in subject_roles:
        return False
    sensitivities = (rule.get("resource") or {}).get("sensitivity") or []
    if sensitivities and sensitivity not in sensitivities:
        return False
    purposes = (rule.get("condition") or {}).get("purposeIn") or []
    if purposes and purpose not in purposes:
        return False
    return True


def evaluate_access(actor, record, consent, purpose):
    """Deny-overrides ABAC: an approved consent (or auto-share to doctors) is required, then policy rules apply."""
    if not purpose:
        return False, "Purpose of access is required"
    auto_shared = bool(record.get("autoShareDoctors")) and actor["role"] == "doctor"
    if not auto_shared and (not consent or consent.get("status") != "approved"):
        return False, "No approved consent for this record"
    if record.get("erased"):
        return False, "Record key has been erased"
    policy = None
    if record.get("policyId"):
        policy = policies_t.get_item(Key={"policyId": record["policyId"]}).get("Item")
    rules = (policy or {}).get("rules") or []
    for rule in rules:
        if str(rule.get("effect", "")).upper() == "DENY" and rule_matches(
            rule, actor["role"], record.get("sensitivity"), purpose
        ):
            return False, "Denied by policy {}".format(policy.get("name", record["policyId"]))
    permit_rules = [r for r in rules if str(r.get("effect", "")).upper() == "PERMIT"]
    if permit_rules and not any(
        rule_matches(r, actor["role"], record.get("sensitivity"), purpose) for r in permit_rules
    ):
        return False, "Not permitted by policy for this role, sensitivity or purpose"
    return True, "Consent approved and policy permits"


def get_consent(record_id, doctor_id):
    return consents_t.get_item(Key={"recordId": record_id, "doctorId": doctor_id}).get("Item")


def require_fields(body, *names):
    missing = [n for n in names if not str(body.get(n) or "").strip()]
    if missing:
        raise ApiError(400, "Missing required fields: " + ", ".join(missing))


# ---------- auth handlers ----------

def auth_register(event, actor, match):
    body = get_json(event)
    require_fields(body, "email", "password")
    email = body["email"].strip().lower()
    if len(body["password"]) < 8:
        raise ApiError(400, "Password must be at least 8 characters")
    if find_user_by_email(email):
        raise ApiError(409, "User already exists")
    user_id = str(uuid.uuid4())
    users_t.put_item(Item={
        "userId": user_id, "email": email, "fullName": body.get("fullName", ""),
        "role": "patient", "status": "active", "password_hash": hash_password(body["password"]),
        "createdAt": now_iso(),
    })
    return respond(201, {
        "token": make_token(email), "userId": user_id, "email": email, "role": "patient",
        "fullName": body.get("fullName", ""), "message": "User registered",
    })


def auth_login(event, actor, match):
    body = get_json(event)
    require_fields(body, "email", "password")
    user = find_user_by_email(body["email"].strip().lower())
    if not user or not verify_password(user, body["password"]):
        raise ApiError(401, "Invalid credentials")
    if user["status"] != "active":
        raise ApiError(403, "Account is not active")
    return respond(200, {
        "token": make_token(user["email"]), "userId": user["userId"], "email": user["email"],
        "role": user["role"], "fullName": user["fullName"], "message": "Login successful",
    })


def auth_refresh(event, actor, match):
    return respond(200, {
        "token": make_token(actor["email"]), "userId": actor["userId"], "email": actor["email"],
        "role": actor["role"], "fullName": actor["fullName"], "message": "Token refreshed",
    })


def auth_me(event, actor, match):
    return respond(200, {"user": public_user(actor)})


def auth_logout(event, actor, match):
    return respond(200, {"message": "Logged out"})


# ---------- admin handlers ----------

def admin_list_users(event, actor, match):
    users = [public_user(u) for u in scan_all(users_t)]
    return respond(200, {"users": sorted(users, key=lambda u: u.get("createdAt") or "")})


def admin_create_user(event, actor, match):
    body = get_json(event)
    require_fields(body, "email", "password", "fullName", "role")
    role = body["role"]
    if role not in ADMIN_CREATABLE_ROLES:
        raise ApiError(400, "Role must be one of: " + ", ".join(sorted(ADMIN_CREATABLE_ROLES)))
    if len(body["password"]) < 10:
        raise ApiError(400, "Password must be at least 10 characters")
    email = body["email"].strip().lower()
    if find_user_by_email(email):
        raise ApiError(409, "User already exists")
    user = {
        "userId": str(uuid.uuid4()), "email": email, "fullName": body["fullName"].strip(),
        "role": role, "status": "active", "password_hash": hash_password(body["password"]),
        "createdAt": now_iso(), "createdBy": actor["userId"],
    }
    for optional in ("hospitalId", "department", "licenseNumber", "notes"):
        if body.get(optional):
            user[optional] = body[optional]
    users_t.put_item(Item=user)
    audit("USER_PROVISIONED", actor, metadata={"targetUserId": user["userId"], "role": role})
    return respond(201, {"user": public_user(user)})


def admin_list_records(event, actor, match):
    records = [record_meta(r) for r in scan_all(records_t)]
    return respond(200, {"records": sorted(records, key=lambda r: r.get("createdAt") or "", reverse=True)})


def get_integration_secrets():
    try:
        secret = secrets_manager.get_secret_value(SecretId=PINATA_SECRET_NAME)
        value = secret.get("SecretString") or ""
        parsed = json.loads(value)
        if not isinstance(parsed, dict):
            raise ValueError("Secret must be a JSON object")
        return parsed
    except Exception as exc:
        raise ApiError(503, "IPFS integration is not configured: {}".format(str(exc)))


def pin_to_pinata(ciphertext, record_id, content_hash):
    try:
        config = get_integration_secrets()
        jwt = config.get("pinataJwt") or ""
        if not jwt:
            raise ApiError(503, "Pinata secret is missing pinataJwt")
        response = requests.post(
            PINATA_API_URL,
            headers={"Authorization": "Bearer {}".format(jwt)},
            files={"file": ("{}.enc".format(record_id), ciphertext, "application/octet-stream")},
            data={
                "pinataOptions": json.dumps({"cidVersion": 1}),
                "pinataMetadata": json.dumps({
                    "name": "{}.enc".format(record_id),
                    "keyvalues": {"recordId": record_id, "contentHash": content_hash},
                }),
            },
            timeout=30,
        )
        if response.status_code not in (200, 201):
            raise ApiError(502, "Pinata rejected the upload: {}".format(response.text[:300]))
        result = response.json()
        cid = result.get("IpfsHash")
        if not cid:
            raise ApiError(502, "Pinata returned no IPFS CID")
        return cid
    except ApiError:
        raise
    except Exception as exc:
        raise ApiError(503, "Unable to connect to Pinata: {}".format(str(exc)))


def rpc_request(method, params):
    response = requests.post(
        BLOCKCHAIN_RPC_ENDPOINT,
        json={"jsonrpc": "2.0", "id": 1, "method": method, "params": params},
        timeout=30,
    )
    if response.status_code != 200:
        raise ApiError(502, "Ethereum Sepolia RPC rejected the request")
    payload = response.json()
    if "error" in payload:
        raise ApiError(502, "Ethereum Sepolia RPC error: {}".format(payload["error"]))
    return payload.get("result")


def anchor_on_sepolia(record_id, cid, content_hash):
    config = get_integration_secrets()
    private_key = config.get("blockchainPrivateKey") or ""
    if not private_key:
        return {"status": "pending", "network": "ethereum-sepolia"}
    if not BLOCKCHAIN_CONTRACT_ADDRESS:
        return {"status": "pending", "network": "ethereum-sepolia"}
    account = Account.from_key(private_key)
    selector = keccak(text="anchorRecord(bytes32,string,bytes32)")[:4]
    record_bytes = bytes.fromhex(record_id.replace("-", ""))
    content_hash_bytes = bytes.fromhex(content_hash)
    arguments = encode(["bytes32", "string", "bytes32"], [record_bytes, cid, content_hash_bytes])
    data = "0x" + (selector + arguments).hex()
    chain_id = int(rpc_request("eth_chainId", []), 16)
    nonce = int(rpc_request("eth_getTransactionCount", [account.address, "latest"]), 16)
    gas_price = int(rpc_request("eth_gasPrice", []), 16)
    destination = BLOCKCHAIN_CONTRACT_ADDRESS
    gas_limit = int(rpc_request("eth_estimateGas", [{"from": account.address, "to": destination, "data": data}]), 16)
    transaction = {
        "chainId": chain_id,
        "nonce": nonce,
        "gas": gas_limit,
        "gasPrice": gas_price,
        "to": destination,
        "value": 0,
        "data": data,
    }
    signed = Account.sign_transaction(transaction, private_key)
    tx_hash = rpc_request("eth_sendRawTransaction", ["0x" + signed.raw_transaction.hex()])
    return {"status": "anchored", "network": "ethereum-sepolia", "txHash": tx_hash}


def store_record(actor, patient_id, uploaded, fields, auto_share_doctors=False):
    if len(uploaded["content"]) > MAX_UPLOAD_BYTES:
        raise ApiError(413, "File too large; limit is {} KB".format(MAX_UPLOAD_BYTES // 1024))
    policy_id = (fields.get("policyId") or "").strip() or None
    if policy_id and not policies_t.get_item(Key={"policyId": policy_id}).get("Item"):
        raise ApiError(400, "Unknown policyId")

    record_id = str(uuid.uuid4())
    dek = AESGCM.generate_key(bit_length=256)
    nonce = secrets.token_bytes(12)
    ciphertext = AESGCM(dek).encrypt(nonce, uploaded["content"], record_id.encode())
    wrapped_dek = kms.encrypt(KeyId=KMS_KEY_ALIAS, Plaintext=dek)["CiphertextBlob"]
    content_hash = hashlib.sha256(ciphertext).hexdigest()
    cid = pin_to_pinata(ciphertext, record_id, content_hash)
    blockchain = anchor_on_sepolia(record_id, cid, content_hash)
    item = {
        "id": record_id,
        "cid": cid,
        "ipfsCid": cid,
        "blockchainStatus": blockchain["status"],
        "blockchainNetwork": blockchain["network"],
        "blockchainTxHash": blockchain.get("txHash"),
        "patientId": patient_id,
        "title": (fields.get("title") or "").strip() or uploaded["filename"],
        "category": (fields.get("category") or "general").strip(),
        "sensitivity": (fields.get("sensitivity") or "standard").strip(),
        "policyId": policy_id,
        "notes": fields.get("notes") or "",
        "uploadedBy": actor["userId"],
        "createdAt": now_iso(),
        "contentHash": content_hash,
        "mimeType": uploaded["type"],
        "sizeBytes": len(uploaded["content"]),
        "nonce": nonce,
        "ciphertext": ciphertext,
        "wrappedDek": wrapped_dek,
        "erased": False,
        "autoShareDoctors": bool(auto_share_doctors),
    }
    records_t.put_item(Item=item)
    audit("RECORD_UPLOAD", actor, patient_id, record_id, {"cid": item["cid"], "sizeBytes": item["sizeBytes"]})
    audit("LEDGER_ANCHOR", actor, patient_id, record_id, {
        "contentHash": content_hash,
        "cid": item["cid"],
        "blockchainStatus": item["blockchainStatus"],
        "blockchainTxHash": item.get("blockchainTxHash"),
    })
    return item


def notify_doctors(item, patient):
    doctors = [normalise_user(u) for u in scan_all(users_t) if normalise_user(u)["role"] == "doctor"]
    created = now_iso()
    with notifications_t.batch_writer() as batch:
        for doctor in doctors:
            batch.put_item(Item={
                "doctorId": doctor["userId"],
                "notificationId": str(uuid.uuid4()),
                "type": "NEW_RECORD",
                "message": "New record for {}: {}".format(patient["fullName"], item["title"]),
                "recordId": item["id"],
                "patientId": item["patientId"],
                "patientName": patient["fullName"],
                "recordTitle": item["title"],
                "recordCategory": item["category"],
                "createdAt": created,
                "read": False,
            })
    return len(doctors)


def admin_upload_record(event, actor, match):
    fields, files = parse_multipart(event)
    uploaded = files.get("file")
    if not uploaded:
        raise ApiError(400, "file is required")
    patient_id = (fields.get("patientId") or "").strip()
    patient = get_user(patient_id) if patient_id else None
    if not patient or patient["role"] != "patient":
        raise ApiError(400, "patientId must be a patient")
    item = store_record(actor, patient_id, uploaded, fields, auto_share_doctors=True)
    notified = notify_doctors(item, patient)
    return respond(201, {"message": "Record uploaded", "notifiedDoctors": notified, "record": record_meta(item)})


def patient_upload_record(event, actor, match):
    fields, files = parse_multipart(event)
    uploaded = files.get("file")
    if not uploaded:
        raise ApiError(400, "file is required")
    item = store_record(actor, actor["userId"], uploaded, fields, auto_share_doctors=True)
    notified = notify_doctors(item, actor)
    return respond(201, {"message": "Record uploaded", "notifiedDoctors": notified, "record": record_meta(item)})


def admin_erase_record(event, actor, match):
    record = get_record(match.group("id"))
    records_t.update_item(
        Key={"id": record["id"]},
        UpdateExpression="REMOVE wrappedDek SET erased = :t, erasedAt = :ts",
        ExpressionAttributeValues={":t": True, ":ts": now_iso()},
    )
    audit("ERASURE_KEY_DESTROYED", actor, record.get("patientId"), record["id"])
    return respond(200, {"message": "Record key destroyed; ciphertext is now unrecoverable"})


def admin_audit_logs(event, actor, match):
    record_id = (event.get("queryStringParameters") or {}).get("recordId")
    kwargs = {"FilterExpression": Attr("recordId").eq(record_id)} if record_id else {}
    logs = sorted(scan_all(audit_t, **kwargs), key=lambda e: e["timestamp"], reverse=True)
    return respond(200, {"logs": logs[:500]})


def admin_list_policies(event, actor, match):
    return respond(200, {"policies": scan_all(policies_t)})


def admin_save_policy(event, actor, match):
    body = get_json(event)
    require_fields(body, "name")
    rules = body.get("rules") or []
    if not isinstance(rules, list):
        raise ApiError(400, "rules must be a list")
    for rule in rules:
        if str(rule.get("effect", "")).upper() not in ("PERMIT", "DENY"):
            raise ApiError(400, "Each rule needs effect PERMIT or DENY")
    policy_id = body.get("policyId") or str(uuid.uuid4())
    policy = {
        "policyId": policy_id, "name": body["name"].strip(), "description": body.get("description", ""),
        "rules": rules, "updatedAt": now_iso(), "updatedBy": actor["userId"],
    }
    policies_t.put_item(Item=policy)
    audit("POLICY_SAVED", actor, metadata={"policyId": policy_id})
    return respond(200, {"message": "Policy saved", "policy": policy})


def admin_access_requests(event, actor, match):
    items = scan_all(consents_t)
    items.sort(key=lambda c: c.get("requestedAt") or "", reverse=True)
    return respond(200, {"requests": items})


def admin_decide_request(event, actor, match):
    record_id, doctor_id, action = unquote(match.group("rid")), unquote(match.group("did")), match.group("action")
    consent = get_consent(record_id, doctor_id)
    if not consent:
        raise ApiError(404, "Access request not found")
    status = "approved" if action == "approve" else "denied"
    consents_t.update_item(
        Key={"recordId": record_id, "doctorId": doctor_id},
        UpdateExpression="SET #s = :s, decidedAt = :ts, decidedBy = :by",
        ExpressionAttributeNames={"#s": "status"},
        ExpressionAttributeValues={":s": status, ":ts": now_iso(), ":by": actor["userId"]},
    )
    audit("CONSENT_" + status.upper(), actor, consent.get("patientId"), record_id, {"doctorId": doctor_id})
    return respond(200, {"message": "Request " + status, "status": status})


def admin_stats(event, actor, match):
    return respond(200, {
        "users": len(scan_all(users_t, ProjectionExpression="userId")),
        "records": len(scan_all(records_t, ProjectionExpression="id")),
        "pendingRequests": len(scan_all(consents_t, FilterExpression=Attr("status").eq("pending"))),
        "auditEvents": len(scan_all(audit_t, ProjectionExpression="auditId")),
    })


# ---------- doctor handlers ----------

def doctor_dashboard(event, actor, match):
    mine = scan_all(consents_t, FilterExpression=Attr("doctorId").eq(actor["userId"]))
    mine.sort(key=lambda c: c.get("requestedAt") or "", reverse=True)
    approved = [c for c in mine if c.get("status") == "approved"]
    return respond(200, {"approvedRecordCount": len(approved), "recentRequests": mine[:5]})


def doctor_list_patients(event, actor, match):
    patients = [public_user(u) for u in scan_all(users_t) if normalise_user(u)["role"] == "patient"]
    return respond(200, {"patients": patients})


def doctor_patient_records(event, actor, match):
    patient_id = unquote(match.group("pid"))
    items = scan_all(records_t, FilterExpression=Attr("patientId").eq(patient_id) & Attr("erased").ne(True))
    return respond(200, {"records": [record_meta(r) for r in items]})


def doctor_my_requests(event, actor, match):
    mine = scan_all(consents_t, FilterExpression=Attr("doctorId").eq(actor["userId"]))
    mine.sort(key=lambda c: c.get("requestedAt") or "", reverse=True)
    return respond(200, {"requests": mine})


def doctor_request_access(event, actor, match):
    body = get_json(event)
    require_fields(body, "recordId", "purpose")
    record = get_record(body["recordId"])
    if record.get("erased"):
        raise ApiError(410, "Record key has been erased")
    existing = get_consent(record["id"], actor["userId"])
    if existing and existing.get("status") in ("pending", "approved"):
        return respond(200, {"message": "Request already " + existing["status"], "status": existing["status"]})
    item = {
        "recordId": record["id"], "doctorId": actor["userId"], "status": "pending",
        "patientId": record["patientId"], "purpose": body["purpose"].strip(),
        "requestedAt": now_iso(), "doctorName": actor["fullName"],
        "patientName": user_name(record["patientId"]), "recordTitle": record.get("title"),
        "recordCategory": record.get("category"), "recordSensitivity": record.get("sensitivity"),
    }
    consents_t.put_item(Item=item)
    audit("ACCESS_REQUEST", actor, record["patientId"], record["id"], {"purpose": item["purpose"]})
    return respond(201, {"message": "Access request submitted", "status": "pending"})


def doctor_approved_records(event, actor, match):
    consents = scan_all(consents_t, FilterExpression=Attr("doctorId").eq(actor["userId"]) & Attr("status").eq("approved"))
    shared = scan_all(records_t, FilterExpression=Attr("autoShareDoctors").eq(True) & Attr("erased").ne(True))
    pairs = [(consent["recordId"], consent.get("status")) for consent in consents]
    pairs += [(record["id"], "auto-shared") for record in shared]
    seen = set()
    records = []
    for record_id, consent_status in pairs:
        if record_id in seen:
            continue
        seen.add(record_id)
        record = records_t.get_item(Key={"id": record_id}).get("Item")
        if not record or record.get("erased"):
            continue
        patient = get_user(record["patientId"]) or {}
        records.append({
            "recordId": record["id"],
            "patientId": record["patientId"],
            "patientName": patient.get("fullName", ""),
            "patientEmail": patient.get("email", ""),
            "title": record.get("title"),
            "category": record.get("category"),
            "sensitivity": record.get("sensitivity"),
            "createdAt": record.get("createdAt"),
            "consentStatus": consent_status,
        })
    return respond(200, {"records": records})


def doctor_notifications(event, actor, match):
    items = notifications_t.query(
        KeyConditionExpression=Key("doctorId").eq(actor["userId"]), ScanIndexForward=False, Limit=50,
    ).get("Items", [])
    unread = sum(1 for n in items if not n.get("read"))
    return respond(200, {"notifications": items, "unreadCount": unread})


def doctor_mark_notification_read(event, actor, match):
    notifications_t.update_item(
        Key={"doctorId": actor["userId"], "notificationId": match.group("nid")},
        UpdateExpression="SET #r = :t",
        ExpressionAttributeNames={"#r": "read"},
        ExpressionAttributeValues={":t": True},
    )
    return respond(200, {"message": "Notification marked as read"})


def doctor_access_record(event, actor, match):
    body = get_json(event)
    require_fields(body, "recordId")
    purpose = (body.get("purpose") or "").strip()
    record = get_record(body["recordId"])
    consent = get_consent(record["id"], actor["userId"])
    allowed, reason = evaluate_access(actor, record, consent, purpose)
    audit(
        "ACCESS_PERMIT" if allowed else "ACCESS_DENY", actor, record["patientId"], record["id"],
        {"reason": reason, "purpose": purpose, "emergency": bool(body.get("emergency"))},
    )
    if not allowed:
        return respond(403, {"error": "Access denied: " + reason})
    plaintext = decrypt_record(record)
    return respond(200, raw=plaintext.decode("utf-8", errors="replace"), content_type=record.get("mimeType") or "text/plain")


# ---------- patient handlers ----------

def patient_dashboard(event, actor, match):
    records = scan_all(records_t, FilterExpression=Attr("patientId").eq(actor["userId"]) & Attr("erased").ne(True))
    consents = scan_all(consents_t, FilterExpression=Attr("patientId").eq(actor["userId"]) & Attr("status").eq("approved"))
    logs = sorted(
        scan_all(audit_t, FilterExpression=Attr("patientId").eq(actor["userId"])),
        key=lambda e: e["timestamp"], reverse=True,
    )
    return respond(200, {"totalRecords": len(records), "activeConsents": len(consents), "recentActivity": logs[:5]})


def patient_records(event, actor, match):
    items = scan_all(records_t, FilterExpression=Attr("patientId").eq(actor["userId"]))
    return respond(200, {"records": [record_meta(r) for r in items]})


def patient_consents(event, actor, match):
    items = scan_all(consents_t, FilterExpression=Attr("patientId").eq(actor["userId"]))
    items.sort(key=lambda c: c.get("requestedAt") or "", reverse=True)
    return respond(200, {"consents": items})


def patient_owned_record(actor, record_id):
    record = get_record(record_id)
    if record["patientId"] != actor["userId"]:
        raise ApiError(403, "You can only access your own records")
    return record


def patient_view_record(event, actor, match):
    record = patient_owned_record(actor, match.group("id"))
    audit("PATIENT_VIEW_PERMIT", actor, actor["userId"], record["id"])
    plaintext = decrypt_record(record)
    return respond(200, raw=plaintext.decode("utf-8", errors="replace"), content_type=record.get("mimeType") or "text/plain")


def patient_export_record(event, actor, match):
    record = patient_owned_record(actor, match.group("id"))
    audit("PATIENT_EXPORT_PERMIT", actor, actor["userId"], record["id"])
    plaintext = decrypt_record(record)
    filename = re.sub(r"[^A-Za-z0-9._-]", "_", record.get("title") or "record") + ".json"
    return respond(
        200, raw=plaintext.decode("utf-8", errors="replace"), content_type=record.get("mimeType") or "text/plain",
        extra_headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def patient_audit_logs(event, actor, match):
    logs = sorted(
        scan_all(audit_t, FilterExpression=Attr("patientId").eq(actor["userId"])),
        key=lambda e: e["timestamp"], reverse=True,
    )
    return respond(200, {"logs": logs})


def gdpr_export(event, actor, match):
    records = [record_meta(r) for r in scan_all(records_t, FilterExpression=Attr("patientId").eq(actor["userId"]))]
    logs = scan_all(audit_t, FilterExpression=Attr("patientId").eq(actor["userId"]))
    return respond(200, {"user": public_user(actor), "records": records, "auditLogs": logs})


def consent_grant(event, actor, match):
    body = get_json(event)
    require_fields(body, "recordId", "doctorId")
    record = patient_owned_record(actor, body["recordId"])
    doctor = get_user(body["doctorId"])
    if not doctor or doctor["role"] != "doctor":
        raise ApiError(400, "doctorId must be a doctor")
    consents_t.put_item(Item={
        "recordId": record["id"], "doctorId": doctor["userId"], "status": "approved",
        "patientId": actor["userId"], "purpose": body.get("purpose", "treatment"),
        "requestedAt": now_iso(), "decidedAt": now_iso(), "decidedBy": actor["userId"],
        "doctorName": doctor["fullName"], "patientName": actor["fullName"],
        "recordTitle": record.get("title"), "recordCategory": record.get("category"),
        "recordSensitivity": record.get("sensitivity"),
    })
    audit("CONSENT_GRANT_BY_PATIENT", actor, actor["userId"], record["id"], {"doctorId": doctor["userId"]})
    return respond(200, {"message": "Consent granted", "status": "approved"})


def consent_revoke(event, actor, match):
    body = get_json(event)
    require_fields(body, "recordId", "doctorId")
    record = patient_owned_record(actor, body["recordId"])
    if not get_consent(record["id"], body["doctorId"]):
        raise ApiError(404, "Consent not found")
    consents_t.update_item(
        Key={"recordId": record["id"], "doctorId": body["doctorId"]},
        UpdateExpression="SET #s = :s, decidedAt = :ts",
        ExpressionAttributeNames={"#s": "status"},
        ExpressionAttributeValues={":s": "revoked", ":ts": now_iso()},
    )
    audit("CONSENT_REVOKED", actor, actor["userId"], record["id"], {"doctorId": body["doctorId"]})
    return respond(200, {"message": "Consent revoked", "status": "revoked"})


# ---------- integrity and history ----------

def verify_integrity(event, actor, match):
    body = get_json(event)
    require_fields(body, "recordId")
    record = get_record(body["recordId"])
    if actor["role"] == "patient" and record["patientId"] != actor["userId"]:
        raise ApiError(403, "You can only verify your own records")
    actual = hashlib.sha256(bytes(record["ciphertext"])).hexdigest()
    anchors = scan_all(audit_t, FilterExpression=Attr("recordId").eq(record["id"]) & Attr("event").eq("LEDGER_ANCHOR"))
    anchor = anchors[0]["metadata"] if anchors else {}
    anchored = anchor.get("contentHash")
    expected = record["contentHash"]
    return respond(200, {
        "recordId": record["id"],
        "expectedHash": expected,
        "actualHash": actual,
        "offChainMatch": actual == expected,
        "onChainMatch": anchored == expected,
        "cid": record.get("ipfsCid") or record.get("cid"),
        "blockchainStatus": record.get("blockchainStatus"),
        "blockchainTxHash": record.get("blockchainTxHash"),
        "blockchainNetwork": record.get("blockchainNetwork"),
    })


def record_history(event, actor, match):
    record = get_record(match.group("id"))
    if actor["role"] == "patient" and record["patientId"] != actor["userId"]:
        raise ApiError(403, "You can only view history of your own records")
    history = sorted(scan_all(audit_t, FilterExpression=Attr("recordId").eq(record["id"])), key=lambda e: e["timestamp"])
    return respond(200, {"history": history})


def health_check(event, actor, match):
    return respond(200, {
        "status": "healthy",
        "service": "seemab-ehr-api",
        "timestamp": now_iso(),
    })


# ---------- routing ----------

ADMIN, DOCTOR, PATIENT, ANY = {"admin"}, {"doctor"}, {"patient"}, {"*"}
ROUTES = [
    ("GET", r"^/api/health$", None, health_check),
    ("POST", r"^/api/auth/register$", None, auth_register),
    ("POST", r"^/api/auth/login$", None, auth_login),
    ("POST", r"^/api/auth/refresh$", ANY, auth_refresh),
    ("POST", r"^/api/auth/logout$", ANY, auth_logout),
    ("GET", r"^/api/auth/me$", ANY, auth_me),

    ("GET", r"^/api/admin/users$", ADMIN, admin_list_users),
    ("POST", r"^/api/admin/users$", ADMIN, admin_create_user),
    ("GET", r"^/api/admin/records$", ADMIN, admin_list_records),
    ("POST", r"^/api/admin/records/upload$", ADMIN, admin_upload_record),
    ("POST", r"^/api/admin/records/(?P<id>[^/]+)/erase$", ADMIN, admin_erase_record),
    ("GET", r"^/api/admin/audit-logs$", ADMIN | {"auditor"}, admin_audit_logs),
    ("GET", r"^/api/admin/policies$", ADMIN, admin_list_policies),
    ("POST", r"^/api/admin/policies$", ADMIN, admin_save_policy),
    ("GET", r"^/api/admin/access-requests$", ADMIN, admin_access_requests),
    ("POST", r"^/api/admin/access-requests/(?P<rid>[^/]+)/(?P<did>[^/]+)/(?P<action>approve|deny)$", ADMIN, admin_decide_request),
    ("GET", r"^/api/admin/stats$", ADMIN, admin_stats),

    ("GET", r"^/api/doctor/dashboard$", DOCTOR, doctor_dashboard),
    ("GET", r"^/api/doctor/patients$", DOCTOR, doctor_list_patients),
    ("GET", r"^/api/doctor/patients/(?P<pid>[^/]+)/records$", DOCTOR, doctor_patient_records),
    ("GET", r"^/api/doctor/my-requests$", DOCTOR, doctor_my_requests),
    ("POST", r"^/api/doctor/request-access$", DOCTOR, doctor_request_access),
    ("GET", r"^/api/doctor/approved-records$", DOCTOR, doctor_approved_records),
    ("GET", r"^/api/doctor/notifications$", DOCTOR, doctor_notifications),
    ("POST", r"^/api/doctor/notifications/(?P<nid>[^/]+)/read$", DOCTOR, doctor_mark_notification_read),
    ("POST", r"^/api/doctor/access-request$", DOCTOR, doctor_access_record),

    ("GET", r"^/api/patient/dashboard$", PATIENT, patient_dashboard),
    ("GET", r"^/api/patient/records$", PATIENT, patient_records),
    ("POST", r"^/api/patient/records/upload$", PATIENT, patient_upload_record),
    ("GET", r"^/api/patient/consents$", PATIENT, patient_consents),
    ("GET", r"^/api/patient/records/(?P<id>[^/]+)/view$", PATIENT, patient_view_record),
    ("GET", r"^/api/patient/records/(?P<id>[^/]+)/export$", PATIENT, patient_export_record),
    ("GET", r"^/api/patient/audit-logs$", PATIENT, patient_audit_logs),
    ("GET", r"^/api/gdpr/export$", PATIENT, gdpr_export),
    ("POST", r"^/api/consent/grant$", PATIENT, consent_grant),
    ("POST", r"^/api/consent/revoke$", PATIENT, consent_revoke),

    ("POST", r"^/api/records/verify-integrity$", ADMIN | {"auditor", "patient"}, verify_integrity),
    ("GET", r"^/api/records/(?P<id>[^/]+)/history$", ADMIN | {"auditor", "patient"}, record_history),
]
COMPILED = [(method, re.compile(pattern), roles, handler) for method, pattern, roles, handler in ROUTES]


def lambda_handler(event, context):
    method = (event.get("httpMethod") or "GET").upper()
    if method == "OPTIONS":
        return respond(204, raw="")
    path = event.get("path") or ""
    try:
        for route_method, pattern, roles, handler in COMPILED:
            if route_method != method:
                continue
            match = pattern.match(path)
            if not match:
                continue
            actor = None
            if roles is not None:
                actor = authenticate(event)
                if "*" not in roles and actor["role"] not in roles:
                    raise ApiError(403, "Forbidden for this role")
            return handler(event, actor, match)
        raise ApiError(404, "Not found")
    except ApiError as err:
        return respond(err.status, {"error": err.message})
    except Exception as err:
        print("Unhandled error:", str(err))
        traceback.print_exc()
        return respond(500, {"error": "Internal server error"})
