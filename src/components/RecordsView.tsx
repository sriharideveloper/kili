import { useRef, useState } from 'react';
import {
  dbAddRecord,
  dbBulkImport,
  dbDeleteRecord,
  dbReset,
  dbSeedPreset,
  dbUpdateRecord,
  type DbRecord,
  type DbState,
} from '../services/dbClient';
import { formatInrShort, parseCsvToRecords } from '../services/pulse';
import { getSessionApiKey } from '../services/sarvam';
import { CheckIcon, CloseIcon } from './Icons';
import { InfoTip } from './InfoTip';

interface RecordsViewProps {
  db: DbState | null;
  onRefresh: () => Promise<void>;
  onGoPulse: () => void;
}

export function RecordsView({ db, onRefresh, onGoPulse }: RecordsViewProps) {
  const [item, setItem] = useState('');
  const [type, setType] = useState('sale');
  const [amount, setAmount] = useState('');
  const [cost, setCost] = useState('');
  const [waste, setWaste] = useState('');
  const [status, setStatus] = useState('paid');
  const [daysDue, setDaysDue] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const csvRef = useRef<HTMLInputElement | null>(null);
  const docRef = useRef<HTMLInputElement | null>(null);
  const [docBusy, setDocBusy] = useState(false);
  const [docResult, setDocResult] = useState<string | null>(null);

  const handleScanBill = async (file?: File | null) => {
    if (!file || docBusy) return;
    setDocBusy(true);
    setDocResult(null);
    flash('Scanning bill with Sarvam Document AI…');
    try {
      const form = new FormData();
      form.append('file', file, file.name);
      form.append('language', 'en-IN');
      form.append('output_format', 'md');
      const headers: Record<string, string> = {};
      const uk = getSessionApiKey();
      if (uk) headers['x-sarvam-key'] = uk;
      const res = await fetch('/api/doc-ai/parse', { method: 'POST', credentials: 'include', headers, body: form });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; pending?: boolean; text?: string; error?: string };
      if (!res.ok || !data.ok) {
        flash(data.error || 'Document AI could not parse this file.');
      } else if (data.pending) {
        flash('Document AI is still processing — try a smaller single-page image/PDF.');
      } else if (data.text) {
        setDocResult(data.text);
        flash('Bill parsed via Sarvam Document AI!');
      }
    } catch {
      flash('Network error calling Document AI.');
    } finally {
      setDocBusy(false);
    }
  };

  const records = db?.records || [];
  const summary = db?.summary || { count: 0, revenue: 0, cost: 0, net: 0, waste: 0, overdue: 0, overdueCount: 0 };

  const flash = (text: string) => {
    setMsg(text);
    window.setTimeout(() => setMsg(null), 2600);
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!item.trim() || busy) return;
    setBusy(true);
    const ok = await dbAddRecord({
      item: item.trim(),
      type,
      amount: Number(amount) || 0,
      cost: Number(cost) || 0,
      waste: Number(waste) || 0,
      status,
      days_due: Number(daysDue) || 0,
      source: 'app',
    });
    if (ok) {
      setItem('');
      setAmount('');
      setCost('');
      setWaste('');
      setDaysDue('');
      await onRefresh();
      flash('Saved to database.');
    }
    setBusy(false);
  };

  const handleMarkPaid = async (rec: DbRecord) => {
    setBusy(true);
    await dbUpdateRecord(rec.id, { status: 'paid', days_due: 0 });
    await onRefresh();
    flash(`Marked "${rec.item}" as paid.`);
    setBusy(false);
  };

  const handleDelete = async (rec: DbRecord) => {
    setBusy(true);
    await dbDeleteRecord(rec.id);
    await onRefresh();
    setBusy(false);
  };

  const handleCsv = async (file?: File | null) => {
    if (!file) return;
    const text = await file.text();
    const rows = parseCsvToRecords(text);
    if (!rows.length) {
      flash('CSV needs a header row + at least 1 data row.');
      return;
    }
    setBusy(true);
    await dbBulkImport(rows, false);
    await onRefresh();
    flash(`Imported ${rows.length} rows into database.`);
    setBusy(false);
  };

  return (
    <div className="rec-page">
      <div className="rec-head">
        <div>
          <div className="simple-title-row">
            <h1 className="simple-h1">Your Records</h1>
            <InfoTip
              title="Real Persistent Database"
              lines={[
                `Active store: ${db?.storage?.label || 'Local Disk DB'}`,
                'Every sale, invoice, waste entry, or WhatsApp log saves persistently here.',
                'Adding Supabase/Upstash env vars on Vercel switches this to global cloud DB with zero code changes.',
                `Cache hits saved ~${db?.tokenStats?.estimatedTokensSaved || 0} tokens so far.`,
              ]}
            />
          </div>
          <p className="simple-sub">Add daily sales, pending bills, or upload a CSV. Pulse reads directly from this database.</p>
        </div>

        <div className="rec-head-btns">
          <input ref={csvRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => { void handleCsv(e.target.files?.[0]); e.target.value = ''; }} />
          <input ref={docRef} type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" hidden onChange={(e) => { void handleScanBill(e.target.files?.[0]); e.target.value = ''; }} />
          <button type="button" className="btn-ghost-xs" disabled={docBusy} onClick={() => docRef.current?.click()}>
            {docBusy ? 'Scanning…' : 'Scan Bill (Doc AI)'}
          </button>
          <button type="button" className="btn-ghost-xs" onClick={() => csvRef.current?.click()}>+ Upload CSV</button>
          <button type="button" className="btn-ghost-xs" disabled={busy} onClick={async () => { setBusy(true); await dbSeedPreset('shop'); await onRefresh(); flash('Loaded real editable Shop sample rows.'); setBusy(false); }}>
            Sample Shop
          </button>
          <button type="button" className="btn-ghost-xs" disabled={busy} onClick={async () => { setBusy(true); await dbSeedPreset('freelance'); await onRefresh(); flash('Loaded real editable Freelance sample rows.'); setBusy(false); }}>
            Sample Freelance
          </button>
          {records.length > 0 && (
            <button type="button" className="btn-ghost-xs" disabled={busy} onClick={async () => { setBusy(true); await dbReset(); await onRefresh(); flash('Database cleared.'); setBusy(false); }}>
              Clear
            </button>
          )}
          <button type="button" className="btn-primary-sm" onClick={onGoPulse}>Scan Pulse →</button>
        </div>
      </div>

      {/* Simple Summary Strip */}
      <div className="simple-kpi-row">
        <div className="simple-kpi"><span>Total Billed</span><strong>{formatInrShort(summary.revenue)}</strong></div>
        <div className={`simple-kpi ${summary.overdue > 0 ? 'is-danger' : ''}`}><span>Pending / Overdue</span><strong>{formatInrShort(summary.overdue)}</strong><small>{summary.overdueCount} items</small></div>
        <div className="simple-kpi"><span>Total Cost</span><strong>{formatInrShort(summary.cost)}</strong></div>
        <div className={`simple-kpi ${summary.waste > 0 ? 'is-warn' : ''}`}><span>Waste / Loss</span><strong>{formatInrShort(summary.waste)}</strong></div>
        <div className="simple-kpi is-ok"><span>Recovered</span><strong>{formatInrShort(db?.recoveredTotal || 0)}</strong><small>{summary.count} entries</small></div>
      </div>

      {msg && <div className="simple-toast">{msg}</div>}

      {docResult && (
        <div className="biz-summary-box" style={{ borderColor: '#157a41', background: '#f4faf6', marginBottom: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
            <span className="section-label" style={{ color: '#157a41' }}>DOCUMENT AI · EXTRACTED BILL</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="btn-ghost-xs" onClick={() => { void navigator.clipboard.writeText(docResult); flash('Copied extracted text.'); }}>Copy</button>
              <button type="button" className="btn-ghost-xs" onClick={() => setDocResult(null)}>Close</button>
            </div>
          </div>
          <pre style={{ margin: 0, fontSize: 11.5, whiteSpace: 'pre-wrap', maxHeight: 180, overflowY: 'auto' }}>{docResult}</pre>
        </div>
      )}

      {/* Quick Add Form */}
      <form className="rec-add-form" onSubmit={(e) => void handleAdd(e)}>
        <input className="field-input" value={item} onChange={(e) => setItem(e.target.value)} placeholder="Item / client (e.g. Milk waste, Ravi INV-12)" required />
        <select className="field-input" value={type} onChange={(e) => setType(e.target.value)}>
          <option value="sale">Sale</option>
          <option value="invoice">Invoice</option>
          <option value="expense">Expense</option>
          <option value="waste">Waste / Loss</option>
          <option value="project">Project</option>
        </select>
        <input className="field-input" type="number" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="₹ Billed" />
        <input className="field-input" type="number" min="0" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="₹ Cost" />
        <input className="field-input" type="number" min="0" value={waste} onChange={(e) => setWaste(e.target.value)} placeholder="₹ Waste" />
        <select className="field-input" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="paid">Paid</option>
          <option value="pending">Pending</option>
          <option value="overdue">Overdue</option>
        </select>
        <input className="field-input" type="number" min="0" value={daysDue} onChange={(e) => setDaysDue(e.target.value)} placeholder="Days late" />
        <button type="submit" className="btn-primary-sm" disabled={busy}>+ Save</button>
      </form>

      {/* Real Database Table */}
      <div className="rec-table-wrap">
        {records.length === 0 ? (
          <div className="biz-empty">
            <h3>No records yet — start real or load a sample</h3>
            <p>Add your first sale above, send a WhatsApp voice note/bill photo, upload a CSV, or click <strong>Sample Shop</strong> / <strong>Sample Freelance</strong>.</p>
          </div>
        ) : (
          <table className="rich-table rec-table">
            <thead>
              <tr>
                <th>Item / Client</th>
                <th>Type</th>
                <th>Billed</th>
                <th>Cost</th>
                <th>Waste</th>
                <th>Status</th>
                <th>Source</th>
                <th style={{ textAlign: 'right' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {records.map((r) => {
                const isLate = /overdue|pending|unpaid/.test(r.status) || r.days_due >= 15;
                return (
                  <tr key={r.id}>
                    <td><strong>{r.item}</strong>{r.note ? <div className="rec-note">{r.note}</div> : null}</td>
                    <td><span className="biz-tag">{r.type}</span></td>
                    <td>{r.amount ? formatInrShort(r.amount) : '—'}</td>
                    <td>{r.cost ? formatInrShort(r.cost) : '—'}</td>
                    <td className={r.waste > 0 ? 'txt-danger' : ''}>{r.waste ? formatInrShort(r.waste) : '—'}</td>
                    <td>
                      <span className={`pulse-sev ${isLate ? 'is-high' : 'is-low'}`}>
                        {r.status}{r.days_due > 0 ? ` · ${r.days_due}d` : ''}
                      </span>
                    </td>
                    <td><span className="rec-src">{r.source || 'app'}</span></td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {isLate && (
                        <button type="button" className="btn-emerald-sm" style={{ marginRight: 5 }} onClick={() => void handleMarkPaid(r)}>
                          <CheckIcon /> Paid
                        </button>
                      )}
                      <button type="button" className="icon-tiny" title="Delete row" onClick={() => void handleDelete(r)}>
                        <CloseIcon />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Scan History */}
      {db && db.scans.length > 0 && (
        <div className="rec-history">
          <span className="section-label">RECENT PULSE CHECKS ({db.scans.length})</span>
          <div className="rec-history-grid">
            {db.scans.slice(0, 6).map((sc) => (
              <div key={sc.id} className="rec-hist-card">
                <div className="pulse-flaw-top">
                  <span className={`pulse-sev ${sc.shopStatus === 'ALERT' ? 'is-high' : sc.shopStatus === 'HEALTHY' ? 'is-low' : 'is-med'}`}>{sc.shopStatus}</span>
                  <small>{new Date(sc.ts).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</small>
                </div>
                <strong>{sc.headline}</strong>
                <small>{sc.healthPct !== null ? `${sc.healthPct}% health · ` : ''}{sc.flawCount} issues{sc.hasCamera ? ' · cam' : ''}</small>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
