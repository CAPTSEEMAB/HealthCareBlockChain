import { useEffect, useState } from 'react';
import { api } from '../services/api.js';

// ── FHIR parsers ─────────────────────────────────────────────────────────────

function dedupeBy(arr, keyFn) {
  const seen = new Set();
  return arr.filter((x) => { const k = keyFn(x); if (seen.has(k)) return false; seen.add(k); return true; });
}

function parseBundle(data) {
  // Handle compact summary format (from seeded records)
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
  // Handle full FHIR bundle format (from patient-uploaded records)
  const entries = data?.entry || [];
  const byType = (type) => entries.filter((e) => e.resource?.resourceType === type).map((e) => e.resource);
  const patient   = byType('Patient')[0] || null;
  const name      = patient?.name?.[0];
  const given     = (name?.given || []).join(' ');
  const family    = name?.family || '';
  const addr      = patient?.address?.[0];
  return {
    fullName: `${given} ${family}`.trim() || 'N/A',
    dob:      patient?.birthDate || 'N/A',
    gender:   patient?.gender || 'N/A',
    city:     addr ? `${addr.city || ''}, ${addr.state || ''}`.trim().replace(/^,\s*/, '') : '',
    conds:     byType('Condition'),
    meds:      byType('MedicationRequest'),
    procs:     byType('Procedure'),
    obs:       byType('Observation'),
    allergies: byType('AllergyIntolerance'),
    encntrs:   byType('Encounter'),
    imms:      byType('Immunization'),
  };
}

const condDisplay = (c) => c.code?.text || c.code?.coding?.[0]?.display || 'Unknown condition';
const medDisplay  = (m) => m.medicationCodeableConcept?.text || m.medicationCodeableConcept?.coding?.[0]?.display || 'Unknown medication';
const procDisplay = (p) => p.code?.text || p.code?.coding?.[0]?.display || 'Unknown procedure';
const obsDisplay  = (o) => {
  const name = o.code?.text || o.code?.coding?.[0]?.display || 'Observation';
  const val  = o.valueQuantity ? `${o.valueQuantity.value} ${o.valueQuantity.unit || ''}` : o.valueCodeableConcept?.text || o.valueString || '';
  const date = o.effectiveDateTime ? o.effectiveDateTime.slice(0, 10) : '';
  return `${name}${val ? ': ' + val : ''}${date ? ' (' + date + ')' : ''}`;
};
const allergyDisplay = (a) => a.code?.text || a.code?.coding?.[0]?.display || 'Unknown allergen';
const immDisplay     = (i) => i.vaccineCode?.text || i.vaccineCode?.coding?.[0]?.display || 'Unknown vaccine';

function MedList({ items, display, emptyMsg, extra }) {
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

function MedicalPanel({ record, onClose }) {
  const [activeTab, setActiveTab] = useState('conditions');
  const [fhir, setFhir]           = useState(null);
  const [loading, setLoading]     = useState(true);
  const [err, setErr]             = useState('');

  useEffect(() => {
    api.post('/api/doctor/access-request',
      { recordId: record.recordId, purpose: 'treatment', emergency: false },
      { responseType: 'text' }
    ).then((res) => {
      try {
        const bundle = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
        setFhir(parseBundle(bundle));
      } catch { setErr('Could not parse medical record.'); }
    }).catch(async (e) => {
      let m = 'Access denied';
      try {
        const text = typeof e?.response?.data === 'string' ? e.response.data : await e?.response?.data?.text?.();
        m = text ? (JSON.parse(text).error || text) : e?.response?.statusText || m;
      } catch { /* ignore */ }
      setErr(m);
    }).finally(() => setLoading(false));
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
            <h3 style={{ margin: 0, color: '#f1f5f9', fontSize: '1.1rem' }}>{record.patientName}</h3>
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
                      borderRadius: '4px 4px 0 0',
                      transition: 'color 0.15s' }}>
                    {t.label}
                  </button>
                ))}
              </div>
              <div style={{ flex: 1, overflowY: 'auto', padding: '16px 24px' }}>
                {activeTab === 'conditions'    && <MedList items={fhir.conds}     display={condDisplay}    emptyMsg="No conditions recorded."    extra={(c) => c.clinicalStatus?.coding?.[0]?.code} />}
                {activeTab === 'medications'   && <MedList items={fhir.meds}      display={medDisplay}     emptyMsg="No medications recorded."   extra={(m) => m.status} />}
                {activeTab === 'procedures'    && <MedList items={fhir.procs}     display={procDisplay}    emptyMsg="No procedures recorded."    extra={(p) => p.performedPeriod?.start?.slice(0, 10) || p.performedDateTime?.slice(0, 10)} />}
                {activeTab === 'labs'          && <MedList items={fhir.obs.filter((o) => o.category?.some((c) => c.coding?.some((x) => x.code === 'laboratory')))} display={obsDisplay} emptyMsg="No lab results recorded." />}
                {activeTab === 'allergies'     && <MedList items={fhir.allergies} display={allergyDisplay} emptyMsg="No allergies recorded."     extra={(a) => a.type} />}
                {activeTab === 'immunizations' && <MedList items={fhir.imms}      display={immDisplay}     emptyMsg="No immunizations recorded." extra={(i) => i.occurrenceDateTime?.slice(0, 10)} />}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────

export default function ApprovedRecords() {
  const [records, setRecords]   = useState([]);
  const [err, setErr]           = useState('');
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    api.get('/api/doctor/approved-records')
      .then((r) => setRecords(r.data.records || []))
      .catch((e) => setErr(e?.response?.data?.error || 'failed'));
  }, []);

  const sensitivityColor = { low: '#22c55e', medium: '#f59e0b', high: '#ef4444' };

  return (
    <div>
      <div className="topbar"><h2>Patient Records ({records.length})</h2></div>
      {err && <div className="error">{err}</div>}
      {records.length === 0 && !err && <div className="card"><p>No consented records yet.</p></div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 16, padding: '0 0 24px' }}>
        {records.map((r) => (
          <div key={r.recordId} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <div style={{ fontWeight: 600, color: '#f1f5f9', fontSize: '0.95rem' }}>{r.patientName}</div>
                <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: 2 }}>{r.patientEmail}</div>
              </div>
              <span style={{ background: (sensitivityColor[r.sensitivity] || '#94a3b8') + '22', color: sensitivityColor[r.sensitivity] || '#94a3b8', padding: '2px 8px', borderRadius: 4, fontSize: '0.75rem', fontWeight: 600 }}>
                {r.sensitivity?.toUpperCase()}
              </span>
            </div>
            <div style={{ fontSize: '0.82rem', color: '#94a3b8', display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div><strong style={{ color: '#cbd5e1' }}>Category:</strong> {r.category}</div>
              <div><strong style={{ color: '#cbd5e1' }}>Date:</strong> {r.createdAt?.slice(0, 10)}</div>
              <div style={{ fontFamily: 'monospace', fontSize: '0.72rem', color: '#475569' }}>ID: {r.recordId?.slice(0, 18)}…</div>
            </div>
            <button onClick={() => setSelected(r)} style={{ marginTop: 'auto' }}>View Medical Record</button>
          </div>
        ))}
      </div>
      {selected && <MedicalPanel record={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}
