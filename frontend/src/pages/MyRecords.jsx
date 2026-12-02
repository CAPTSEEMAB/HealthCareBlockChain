import { useEffect, useState } from 'react';
import { api } from '../services/api.js';

// ── FHIR parsers (same as ApprovedRecords) ────────────────────────────────────

function dedupeBy(arr, keyFn) {
  const seen = new Set();
  return arr.filter((x) => { const k = keyFn(x); if (seen.has(k)) return false; seen.add(k); return true; });
}

function parseBundle(data) {
  if (data?.patient && Array.isArray(data?.conditions)) {
    const rawConds = data.conditions.map((c) => ({ code: { text: c.name }, clinicalStatus: { coding: [{ code: c.status }] } }));
    const rawMeds  = data.medications.map((m) => ({ medicationCodeableConcept: { text: m.name }, status: m.status }));
    const rawProcs = data.procedures.map((p) => ({ code: { text: p.name }, performedDateTime: p.date, status: p.status }));
    const rawImms  = data.immunizations.map((i) => ({ vaccineCode: { text: i.name }, occurrenceDateTime: i.date }));
    return {
      fullName: data.patient.fullName || 'N/A',
      dob:      data.patient.dob || 'N/A',
      gender:   data.patient.gender || 'N/A',
      city:     [data.patient.city, data.patient.state].filter(Boolean).join(', '),
      conds:     dedupeBy(rawConds,  (c) => c.code.text),
      meds:      dedupeBy(rawMeds,   (m) => m.medicationCodeableConcept.text),
      procs:     dedupeBy(rawProcs,  (p) => p.code.text),
      obs:       data.observations.map((o) => ({ code: { text: o.name }, valueString: o.value, effectiveDateTime: o.date, category: [{ coding: [{ code: 'laboratory' }] }] })),
      allergies: dedupeBy(data.allergies.map((a) => ({ code: { text: a.name }, type: a.type })), (a) => a.code.text),
      imms:      dedupeBy(rawImms,   (i) => i.vaccineCode.text),
      encntrs:   Array.from({ length: data.encounterCount || 0 })
    };
  }
  const entries = data?.entry || [];
  const byType = (type) => entries.filter((e) => e.resource?.resourceType === type).map((e) => e.resource);
  const patient = byType('Patient')[0] || null;
  const name    = patient?.name?.[0];
  const given   = (name?.given || []).join(' ');
  const addr    = patient?.address?.[0];
  return {
    fullName: `${given} ${name?.family || ''}`.trim() || 'N/A',
    dob:      patient?.birthDate || 'N/A',
    gender:   patient?.gender || 'N/A',
    city:     addr ? `${addr.city || ''}, ${addr.state || ''}`.trim().replace(/^,\s*/, '') : '',
    conds:    byType('Condition'),
    meds:     byType('MedicationRequest'),
    procs:    byType('Procedure'),
    obs:      byType('Observation'),
    allergies:byType('AllergyIntolerance'),
    imms:     byType('Immunization'),
    encntrs:  byType('Encounter'),
  };
}

const condDisplay    = (c) => c.code?.text || c.code?.coding?.[0]?.display || 'Unknown condition';
const medDisplay     = (m) => m.medicationCodeableConcept?.text || m.medicationCodeableConcept?.coding?.[0]?.display || 'Unknown medication';
const procDisplay    = (p) => p.code?.text || p.code?.coding?.[0]?.display || 'Unknown procedure';
const obsDisplay     = (o) => {
  const name = o.code?.text || o.code?.coding?.[0]?.display || 'Observation';
  const val  = o.valueQuantity ? `${o.valueQuantity.value} ${o.valueQuantity.unit || ''}` : o.valueCodeableConcept?.text || o.valueString || '';
  const date = o.effectiveDateTime ? o.effectiveDateTime.slice(0, 10) : '';
  return `${name}${val ? ': ' + val : ''}${date ? ' (' + date + ')' : ''}`;
};
const allergyDisplay = (a) => a.code?.text || a.code?.coding?.[0]?.display || 'Unknown allergen';
const immDisplay     = (i) => i.vaccineCode?.text || i.vaccineCode?.coding?.[0]?.display || 'Unknown vaccine';

function ItemList({ items, display, emptyMsg, extra }) {
  if (!items.length) return <p style={{ color: '#64748b' }}>{emptyMsg}</p>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {items.map((item, i) => (
        <div key={i} style={{ background: '#0f172a', borderRadius: 6, padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ color: '#e2e8f0', fontSize: '0.88rem' }}>{display(item)}</span>
          {extra && extra(item) && <span className="badge muted" style={{ fontSize: '0.75rem' }}>{extra(item)}</span>}
        </div>
      ))}
    </div>
  );
}

function RecordModal({ record, onClose }) {
  const [fhir, setFhir] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [activeTab, setActiveTab] = useState('conditions');

  useEffect(() => {
    api.get(`/api/patient/records/${record.recordId}/view`)
      .then((r) => { setFhir(parseBundle(r.data)); setLoading(false); })
      .catch((e) => { setErr(e?.response?.data?.error || 'Failed to decrypt record'); setLoading(false); });
  }, [record.recordId]);

  const tabs = [
    { id: 'conditions',    label: 'Conditions' },
    { id: 'medications',   label: 'Medications' },
    { id: 'procedures',    label: 'Procedures' },
    { id: 'labs',          label: 'Lab Results' },
    { id: 'allergies',     label: 'Allergies' },
    { id: 'immunizations', label: 'Immunizations' },
  ];
  const sensitivityColor = { low: '#22c55e', medium: '#f59e0b', high: '#ef4444' };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ background: '#1e293b', borderRadius: 12, width: 'min(900px,95vw)', maxHeight: '85vh', display: 'flex', flexDirection: 'column', boxShadow: '0 20px 60px rgba(0,0,0,0.5)' }}>
        <div style={{ padding: '20px 24px', borderBottom: '1px solid #334155', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <h3 style={{ margin: 0, color: '#f1f5f9', fontSize: '1.1rem' }}>{record.title || 'Medical Record'}</h3>
            <div style={{ marginTop: 4, fontSize: '0.82rem', color: '#94a3b8' }}>
              {fhir ? <>{fhir.dob !== 'N/A' && `DOB: ${fhir.dob}`}{fhir.gender !== 'N/A' && ` · ${fhir.gender}`}{fhir.city && ` · ${fhir.city}`}</> : `Record: ${record.recordId.slice(0, 18)}…`}
            </div>
            <div style={{ marginTop: 6, display: 'flex', gap: 8 }}>
              <span style={{ background: (sensitivityColor[record.sensitivity] || '#94a3b8') + '22', color: sensitivityColor[record.sensitivity] || '#94a3b8', padding: '2px 8px', borderRadius: 4, fontSize: '0.75rem', fontWeight: 600 }}>{record.sensitivity?.toUpperCase()}</span>
              <span className="badge muted">{record.category}</span>
            </div>
          </div>
          <button className="secondary" onClick={onClose}>✕ Close</button>
        </div>

        <div style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          {loading && <div style={{ padding: 32, textAlign: 'center', color: '#94a3b8' }}>🔐 Decrypting via KMS…</div>}
          {err     && <div style={{ padding: 24 }} className="error">{err}</div>}
          {fhir    && (
            <>
              <div style={{ padding: '10px 24px', borderBottom: '1px solid #334155', display: 'flex', gap: 24, fontSize: '0.82rem', color: '#94a3b8', flexWrap: 'wrap' }}>
                <span>🏥 {fhir.encntrs.length} encounters</span>
                <span>🩺 {fhir.conds.length} conditions</span>
                <span>💊 {fhir.meds.length} medications</span>
                <span>🔬 {fhir.obs.length} observations</span>
                <span>💉 {fhir.imms.length} immunizations</span>
                <span>⚠️ {fhir.allergies.length} allergies</span>
              </div>
              <div style={{ display: 'flex', gap: 4, borderBottom: '1px solid #334155', padding: '0 16px', overflowX: 'auto', background: '#162032', flexShrink: 0 }}>
                {tabs.map((t) => (
                  <button key={t.id} onClick={() => setActiveTab(t.id)}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '10px 14px', fontSize: '0.82rem', whiteSpace: 'nowrap', fontWeight: activeTab === t.id ? 600 : 400,
                      color: activeTab === t.id ? '#38bdf8' : '#cbd5e1',
                      borderBottom: activeTab === t.id ? '2px solid #38bdf8' : '2px solid transparent',
                      borderRadius: '4px 4px 0 0', transition: 'color 0.15s' }}>
                    {t.label}
                  </button>
                ))}
              </div>
              <div style={{ flex: 1, overflowY: 'auto', padding: '16px 24px' }}>
                {activeTab === 'conditions'    && <ItemList items={fhir.conds}     display={condDisplay}    emptyMsg="No conditions recorded."    extra={(c) => c.clinicalStatus?.coding?.[0]?.code} />}
                {activeTab === 'medications'   && <ItemList items={fhir.meds}      display={medDisplay}     emptyMsg="No medications recorded."   extra={(m) => m.status} />}
                {activeTab === 'procedures'    && <ItemList items={fhir.procs}     display={procDisplay}    emptyMsg="No procedures recorded."    extra={(p) => p.performedDateTime?.slice(0, 10)} />}
                {activeTab === 'labs'          && <ItemList items={fhir.obs.filter((o) => o.category?.some((c) => c.coding?.some((x) => x.code === 'laboratory')))} display={obsDisplay} emptyMsg="No lab results recorded." />}
                {activeTab === 'allergies'     && <ItemList items={fhir.allergies} display={allergyDisplay} emptyMsg="No allergies recorded."     extra={(a) => a.type} />}
                {activeTab === 'immunizations' && <ItemList items={fhir.imms}      display={immDisplay}     emptyMsg="No immunizations recorded." extra={(i) => i.occurrenceDateTime?.slice(0, 10)} />}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────

export default function MyRecords() {
  const [records, setRecords] = useState([]);
  const [consents, setConsents] = useState([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [viewing, setViewing] = useState(null);
  useEffect(() => {
    Promise.all([
      api.get('/api/patient/records'),
      api.get('/api/patient/consents').catch(() => ({ data: { consents: [] } }))
    ]).then(([r, c]) => {
      setRecords(r.data.records || []);
      setConsents(c.data.consents || []);
    }).catch((e) => setErr(e?.response?.data?.error || 'failed to load'));
  }, []);

  async function exportRecord(recordId) {
    setBusy(recordId); setErr('');
    try {
      const res = await api.get(`/api/patient/records/${recordId}/export`, { responseType: 'blob' });
      const url = URL.createObjectURL(new Blob([res.data], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `ehr-export-${recordId}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      let m = 'export failed';
      try {
        const text = await e?.response?.data?.text?.();
        m = text ? (JSON.parse(text).error || text) : e?.response?.statusText;
      } catch { /* ignore */ }
      setErr(m);
    } finally {
      setBusy('');
    }
  }

  return (
    <div>
      {viewing && <RecordModal record={viewing} onClose={() => setViewing(null)} />}
      <div className="topbar"><h2>My Medical Records ({records.length})</h2></div>
      {err && <div className="error">{err}</div>}

      {records.length === 0 ? (
        <div className="card"><p>No records yet.</p></div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 16, padding: '0 0 24px' }}>
          {records.map((r) => {
            const sensitivityColor = { low: '#22c55e', medium: '#f59e0b', high: '#ef4444' };
            const approvedDoctors = consents.filter((c) => c.recordId === r.recordId && c.granted);
            return (
              <div key={r.recordId} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <div style={{ fontWeight: 600, color: '#f1f5f9', fontSize: '0.95rem' }}>{r.title || 'Medical Record'}</div>
                    <div style={{ fontSize: '0.8rem', color: '#94a3b8', marginTop: 2 }}>{r.createdAt?.slice(0, 10)}</div>
                  </div>
                  <span style={{ background: (sensitivityColor[r.sensitivity] || '#94a3b8') + '22', color: sensitivityColor[r.sensitivity] || '#94a3b8', padding: '2px 8px', borderRadius: 4, fontSize: '0.75rem', fontWeight: 600 }}>
                    {r.sensitivity?.toUpperCase()}
                  </span>
                </div>
                <div style={{ fontSize: '0.82rem', color: '#94a3b8' }}>
                  <span>Category: </span><span style={{ color: '#cbd5e1' }}>{r.category}</span>
                </div>
                {approvedDoctors.length > 0 && (
                  <div style={{ fontSize: '0.78rem', color: '#94a3b8', marginTop: 4 }}>
                    <span style={{ color: '#38bdf8', fontWeight: 500 }}>Approved doctors: </span>
                    {approvedDoctors.map((c) => c.doctorName || c.doctorId).join(', ')}
                  </div>
                )}
                <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                  <button
                    style={{ flex: 1, background: '#0369a1', color: '#fff', border: 'none', borderRadius: 6, padding: '8px 12px', cursor: r.erased ? 'not-allowed' : 'pointer', fontSize: '0.82rem', fontWeight: 500, opacity: r.erased ? 0.5 : 1 }}
                    onClick={() => !r.erased && setViewing(r)}
                    disabled={r.erased}
                  >
                    View Medical Record
                  </button>
                  <button
                    className="secondary"
                    style={{ fontSize: '0.78rem', padding: '8px 10px' }}
                    disabled={r.erased || busy === r.recordId}
                    onClick={() => exportRecord(r.recordId)}
                    title="GDPR Article 20 — download portable bundle"
                  >
                    {busy === r.recordId ? '…' : 'Export'}
                  </button>
                </div>
                {r.erased && <span className="badge warn" style={{ alignSelf: 'flex-start' }}>erased</span>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
