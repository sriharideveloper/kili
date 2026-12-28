import { useEffect, useRef, useState } from 'react';
import { createCompany, deleteCompany, type CompanyInfo } from '../services/dbClient';
import { CloseIcon } from './Icons';

interface CompanySwitcherProps {
  companies: CompanyInfo[];
  activeId: string;
  onSelect: (company: CompanyInfo) => void;
  onListChange: (list: CompanyInfo[], nextActiveId?: string) => void;
}

export function CompanySwitcher({ companies, activeId, onSelect, onListChange }: CompanySwitcherProps) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [industry, setIndustry] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  const active = companies.find((c) => c.id === activeId) || companies[0] || { id: 'main', name: 'My Business', industry: 'SMB' };

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setAdding(false);
      }
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    const list = await createCompany(name.trim(), industry.trim() || 'SMB');
    setBusy(false);
    if (list && list.length > 0) {
      const created = list[list.length - 1];
      setName('');
      setIndustry('');
      setAdding(false);
      setOpen(false);
      onListChange(list, created.id);
    }
  };

  const handleDelete = async (id: string) => {
    if (companies.length <= 1 || busy) return;
    setBusy(true);
    const list = await deleteCompany(id);
    setBusy(false);
    if (list && list.length > 0) {
      onListChange(list, id === activeId ? list[0].id : activeId);
    }
  };

  return (
    <div className="comp-wrap" ref={ref}>
      <button
        type="button"
        className="comp-trigger"
        onClick={() => setOpen((v) => !v)}
        title="Switch or add company (isolated data, shared account limits)"
      >
        <span className="comp-dot" />
        <span className="comp-name">{active.name}</span>
        <span className="comp-caret">▾</span>
      </button>

      {open && (
        <div className="comp-menu" role="menu">
          <div className="comp-menu-head">
            <span>COMPANIES ({companies.length}/10)</span>
            <small>Isolated data · Shared quota</small>
          </div>

          <ul className="comp-list">
            {companies.map((c) => (
              <li key={c.id} className={`comp-row ${c.id === active.id ? 'is-active' : ''}`}>
                <button
                  type="button"
                  className="comp-pick"
                  onClick={() => {
                    onSelect(c);
                    setOpen(false);
                  }}
                >
                  <strong>{c.name}</strong>
                  <small>{c.industry}</small>
                </button>
                {companies.length > 1 && (
                  <button
                    type="button"
                    className="icon-tiny"
                    title="Delete company"
                    onClick={() => void handleDelete(c.id)}
                  >
                    <CloseIcon />
                  </button>
                )}
              </li>
            ))}
          </ul>

          {adding ? (
            <form className="comp-add-form" onSubmit={(e) => void handleAdd(e)}>
              <input
                className="field-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Company name (e.g. Cafe Brew)"
                autoFocus
                required
              />
              <input
                className="field-input"
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                placeholder="Industry (optional)"
              />
              <div className="comp-add-btns">
                <button type="button" className="btn-ghost-xs" onClick={() => setAdding(false)}>Cancel</button>
                <button type="submit" className="btn-primary-sm" disabled={busy}>{busy ? 'Adding…' : 'Create'}</button>
              </div>
            </form>
          ) : (
            <button type="button" className="comp-new-btn" onClick={() => setAdding(true)}>
              + Add Company (Free)
            </button>
          )}
        </div>
      )}
    </div>
  );
}
