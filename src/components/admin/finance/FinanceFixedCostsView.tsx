import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Repeat, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Select, DateField, Switch } from '../../ui';
import { useAdminState } from '../../../context/AdminStateContext';
import { useUnitScope } from '../../../hooks/useUnitScope';
import { financeService, type FixedCost } from '../../../services/financeService';

const money2 = (v: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0);
const box: React.CSSProperties = { border: '1px solid var(--adm-border)', borderRadius: 14, background: 'var(--adm-bg-card, #fff)' };
const lab: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.72rem', fontWeight: 700, color: 'var(--adm-text-muted)' };
const iconBtn: React.CSSProperties = { width: 30, height: 30, borderRadius: 8, border: '1px solid var(--adm-border)', background: 'transparent', cursor: 'pointer', color: 'var(--adm-text-muted)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' };
const todayIso = () => new Date().toISOString().slice(0, 10);

const Form: React.FC<{ initial: FixedCost | null; masterId: string; onClose: () => void; onSaved: () => void }> = ({ initial, masterId, onClose, onSaved }) => {
  const { unitVenues: venues } = useUnitScope();
  const [description, setDescription] = useState(initial?.description || '');
  const [supplier, setSupplier] = useState(initial?.supplier || '');
  const [amount, setAmount] = useState(initial ? String(initial.amount).replace('.', ',') : '');
  const [day, setDay] = useState(String(initial?.day || 5));
  const [venueId, setVenueId] = useState(initial?.venueId || '');
  const [startDate, setStartDate] = useState(initial?.startDate || todayIso());
  const [endDate, setEndDate] = useState(initial?.endDate || '');
  const [saving, setSaving] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const value = Number(amount.replace(/\./g, '').replace(',', '.')) || 0;
    const r = await financeService.saveFixedCost(masterId, { id: initial?.id, venueId: venueId || null, description, supplier, amount: value, day: Number(day) || 5, startDate, endDate: endDate || null, active: initial?.active ?? true });
    if (r.success) await financeService.generateFixedPayables(masterId);
    setSaving(false);
    if (!r.success) { toast.error(r.message || 'Não foi possível salvar.'); return; }
    toast.success('Saída fixa salva.');
    onSaved();
  };
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={onClose}>
      <form onSubmit={save} onClick={e => e.stopPropagation()} style={{ ...box, width: 440, maxWidth: '100%', padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <strong style={{ fontSize: '1rem', color: 'var(--adm-text-title)' }}>{initial ? 'Editar saída fixa' : 'Nova saída fixa'}</strong>
          <button type="button" onClick={onClose} aria-label="Fechar" style={iconBtn}><X size={15} /></button>
        </div>
        <label style={lab}>Descrição<input className="adm-input" autoFocus value={description} onChange={e => setDescription(e.target.value)} placeholder="Ex.: Equipe de cozinha, aluguel" /></label>
        <label style={lab}>Fornecedor ou pessoa (opcional)<input className="adm-input" value={supplier} onChange={e => setSupplier(e.target.value)} /></label>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <label style={lab}>Valor por mês (R$)<input className="adm-input" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.,]/g, ''))} placeholder="0,00" /></label>
          <label style={lab}>Dia do vencimento<input className="adm-input" type="number" min={1} max={28} value={day} onChange={e => setDay(e.target.value)} /></label>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <label style={lab}>Começa em<DateField className="adm-input" required value={startDate} onChange={e => setStartDate(e.target.value)} /></label>
          <label style={lab}>Termina em (opcional)<DateField className="adm-input" value={endDate} onChange={e => setEndDate(e.target.value)} /></label>
        </div>
        <label style={lab}>Negócio
          <Select className="adm-input" value={venueId} onChange={e => setVenueId(e.target.value)}>
            <option value="">Geral (todos os negócios)</option>
            {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </Select>
        </label>
        <button type="submit" disabled={saving} className="btn-primary" style={{ opacity: saving ? 0.6 : 1 }}>{saving ? 'Salvando...' : 'Salvar'}</button>
      </form>
    </div>
  );
};

/** Diretoria > Saídas fixas: valores que se repetem todo mês (equipe, aluguel). Viram contas a pagar no calendário financeiro. */
export const FinanceFixedCostsView: React.FC = () => {
  const { currentUser } = useAdminState();
  const { unitVenues: venues } = useUnitScope();
  const masterId = currentUser?.masterId || currentUser?.id || '';
  const [items, setItems] = useState<FixedCost[] | null>(null);
  const [editing, setEditing] = useState<FixedCost | 'new' | null>(null);

  const load = useCallback(async () => { setItems(await financeService.listFixedCosts(masterId)); }, [masterId]);
  useEffect(() => { void load(); }, [load]);

  const toggle = async (c: FixedCost, active: boolean) => {
    const r = await financeService.saveFixedCost(masterId, { ...c, active });
    if (!r.success) { toast.error(r.message || 'Não foi possível salvar.'); return; }
    if (active) await financeService.generateFixedPayables(masterId);
    void load();
  };
  const remove = async (c: FixedCost) => {
    if (!window.confirm(`Excluir "${c.description}"? As contas ainda a pagar deste modelo serão canceladas; o que já foi pago continua no histórico.`)) return;
    const r = await financeService.deleteFixedCost(masterId, c.id);
    if (!r.success) { toast.error(r.message || 'Não foi possível excluir.'); return; }
    void load();
  };
  const total = (items || []).filter(c => c.active).reduce((a, c) => a + c.amount, 0);

  return (
    <div style={{ padding: '24px 32px 60px', display: 'flex', flexDirection: 'column', gap: 16, maxWidth: 900 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--adm-text-title)', display: 'flex', alignItems: 'center', gap: 8 }}><Repeat size={17} /> Saídas fixas</div>
          <div style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)', marginTop: 2 }}>Valores que saem todo mês (equipe, aluguel, assinaturas). Cada mês entra sozinho como conta a pagar no calendário financeiro; as saídas avulsas continuam sendo lançadas por lá.</div>
        </div>
        <button type="button" className="btn-primary" onClick={() => setEditing('new')} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Plus size={14} /> Nova saída fixa</button>
      </div>
      <div style={{ ...box, padding: '6px 16px' }}>
        {items === null ? <div style={{ padding: 20, color: 'var(--adm-text-muted)', fontSize: '0.82rem' }}>Carregando...</div>
          : items.length === 0 ? <div style={{ padding: 20, color: 'var(--adm-text-muted)', fontSize: '0.82rem' }}>Nenhuma saída fixa cadastrada.</div>
          : items.map(c => (
            <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 0', borderTop: '1px solid var(--adm-border)', flexWrap: 'wrap', opacity: c.active ? 1 : 0.55 }}>
              <div style={{ flex: 1, minWidth: 180 }}>
                <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{c.description}</div>
                <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>
                  Todo dia {c.day} · {c.venueId ? venues.find(v => v.id === c.venueId)?.name || 'Negócio' : 'Geral'}{c.supplier ? ` · ${c.supplier}` : ''}{c.endDate ? ` · até ${c.endDate.split('-').reverse().join('/')}` : ''}
                </div>
              </div>
              <strong style={{ fontSize: '0.9rem', color: '#DC2626', fontVariantNumeric: 'tabular-nums' }}>{money2(c.amount)}</strong>
              <Switch checked={c.active} onChange={e => void toggle(c, e.target.checked)} size="sm" aria-label="Ativa" />
              <button type="button" style={iconBtn} aria-label="Editar" onClick={() => setEditing(c)}><Pencil size={14} /></button>
              <button type="button" style={iconBtn} aria-label="Excluir" onClick={() => void remove(c)}><Trash2 size={14} /></button>
            </div>
          ))}
        {items && items.length > 0 && <div style={{ padding: '12px 0', borderTop: '2px solid var(--adm-border)', display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', fontWeight: 800, color: 'var(--adm-text-title)' }}><span>Total por mês (ativas)</span><span style={{ color: '#DC2626' }}>{money2(total)}</span></div>}
      </div>
      {editing && <Form initial={editing === 'new' ? null : editing} masterId={masterId} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} />}
    </div>
  );
};
