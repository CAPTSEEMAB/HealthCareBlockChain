# Privacy-Preserving EHR

## Production URLs

- Frontend: https://d3btt9df5l1dci.cloudfront.net
- API: https://ibvaplb3r3.execute-api.us-east-1.amazonaws.com/prod
- Swagger: https://d3btt9df5l1dci.cloudfront.net/api-docs/

## Run locally

Requirements:

- Node.js 20+
- npm
- AWS credentials for Lambda-connected production testing

```powershell
cd frontend
npm ci
npm run dev
```

Open `http://localhost:5173`. The local frontend connects to the production Lambda API through `frontend/.env.development`.

## Frontend production build

```powershell
cd frontend
npm ci
npm run build
```

## Lambda

The production backend source is `lambda/seemab-api/lambda_function.py`.

Lambda environment variables:

```text
KMS_KEY_ALIAS=alias/seemab-ehr-prod
PINATA_SECRET_NAME=seemab/pinata
BLOCKCHAIN_RPC_ENDPOINT=https://ethereum-sepolia-rpc.publicnode.com
BLOCKCHAIN_CONTRACT_ADDRESS=0x1884FDE03e2Bb048b84a188BaE6326D526c146cb
```

Pinata and Ethereum secrets must be stored in AWS Secrets Manager, not in this repository.

## Deployment

AWS CodeCommit source repository:

```text
seemab-ehr
```

AWS pipeline:

```text
seemab-ehr-pipeline
```

Push source to CodeCommit to trigger the pipeline.

## AWS resources

- Lambda: `seemab-api`
- API Gateway: `ibvaplb3r3`
- Frontend bucket: `seemab-ehr-frontend-974086409093`
- CloudFront: `E2ZUOQHJY83K63`
- Region: `us-east-1`
- Sepolia contract: `0x1884FDE03e2Bb048b84a188BaE6326D526c146cb`
