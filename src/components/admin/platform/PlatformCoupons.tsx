// Central de Gestão > Planos: cupons de desconto do cadastro de cliente. Tudo gravado e conferido no banco.
import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Pencil, Plus, Power, Tag } from 'lucide-react';
import { toast } from 'sonner';
import { DateField, MultiSelect, Select } from '../../ui';
import { platformService, type CouponType, type SaasCoupon, type SaasCycle, type SaasPlan } from '../../../services/platformService';
import { Dialog, Empty, Field, Pill, Table, card, dayBr, field, h2, money, moneyInput, muted, parseMoney, primary, secondary } from './platformUi';

const CYCLE_LABEL: Record<SaasCycle, string> = { monthly: 'Mensal', semiannual: 'Semestral', annual: 'Anual' };
const TYPE_LABEL: Record<CouponType, string> = { percent: 'Percentual (%)', fixed: 'Valor fixo (R$)', free: 'Gratuito (100%)' };

interface Draft { id: string; code: string; description: string; type: CouponType; value: string; plans: string[]; cycles: string[]; from: string; until: string; max: string; active: boolean }
const toDraft = (c?: SaasCoupon): Draft => ({
  id: c?.id || '', code: c?.code || '', description: c?.description || '', type: c?.discount_type || 'percent',
  value: c ? (c.discount_type === 'percent' ? String(c.discount_value).replace('.', ',') : moneyInput(c.discount_value)) : '',
  plans: c?.plan_ids || [], cycles: c?.cycles || [], from: c?.valid_from || '', until: c?.valid_until || '', max: c?.max_redemptions ? String(c.max_redemptions) : '', active: c?.active ?? true,
});

const discountText = (c: SaasCoupon) => (c.discount_type === 'free' ? 'Gratuito' : c.discount_type === 'percent' ? `${Number(c.discount_value)}%` : money(Number(c.discount_value)));

const CouponDialog: React.FC<{ initial: Draft; plans: SaasPlan[]; onClose: () => void; onSaved: () => void }> = ({ initial, plans, onClose, onSaved }) => {
  const [d, setD] = useState<Draft>(initial);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD(x => ({ ...x, [k]: v }));
  const save = async () => {
    setBusy(true);
    try {
      await platformService.saveCoupon({
        id: d.id || undefined, code: d.code.trim().toUpperCase(), description: d.description, discount_type: d.type,
        discount_value: d.type === 'free' ? 0 : parseMoney(d.value || '0'), plan_ids: d.plans, cycles: d.cycles,
        valid_from: d.from || null, valid_until: d.until || null, max_redemptions: d.max ? Number(d.max) : null, active: d.active,
      });
      toast.success('Cupom salvo.');
      onSaved(); onClose();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível salvar o cupom.'); setBusy(false); }
  };
  return (
    <Dialog title={d.id ? 'Editar cupom' : 'Novo cupom'} sub="Quem já usou o cupom mantém o desconto que recebeu." onClose={onClose} width={560} icon={<Tag size={18} />}
      footer={<><button type="button" style={secondary} onClick={onClose} disabled={busy}>Cancelar</button><button type="button" style={primary} disabled={busy} onClick={() => void save()}>{busy && <Loader2 size={14} className="animate-spin" />} Salvar cupom</button></>}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
        <Field title="Código" hint={d.id ? 'O código não muda depois de criado.' : 'Letras, números, - ou _ (3 a 32). Salvo em maiúsculas.'}>
          <input style={{ ...field, textTransform: 'uppercase' }} value={d.code} disabled={!!d.id} maxLength={32} onChange={e => set('code', e.target.value)} />
        </Field>
        <Field title="Descrição (opcional)"><input style={field} value={d.description} maxLength={120} onChange={e => set('description', e.target.value)} /></Field>
        <Field title="Tipo de desconto">
          <Select value={d.type} aria-label="Tipo de desconto" onChange={(e: any) => set('type', e.target.value as CouponType)}>
            {(Object.keys(TYPE_LABEL) as CouponType[]).map(t => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
          </Select>
        </Field>
        {d.type !== 'free' && <Field title={d.type === 'percent' ? 'Percentual' : 'Valor do desconto'}><input style={field} inputMode="decimal" value={d.value} onChange={e => set('value', e.target.value)} placeholder={d.type === 'percent' ? '10' : '50,00'} /></Field>}
        <Field title="Planos" hint="Nenhum marcado = vale para todos."><MultiSelect label="Planos" allLabel="Todos" options={plans.map(p => ({ id: p.id, label: p.name }))} value={d.plans} onChange={v => set('plans', v)} /></Field>
        <Field title="Ciclos" hint="Nenhum marcado = vale para todos."><MultiSelect label="Ciclos" allLabel="Todos" options={(Object.keys(CYCLE_LABEL) as SaasCycle[]).map(c => ({ id: c, label: CYCLE_LABEL[c] }))} value={d.cycles} onChange={v => set('cycles', v)} /></Field>
        <Field title="Vale a partir de"><DateField value={d.from} onChange={(e: any) => set('from', e?.target?.value || '')} /></Field>
        <Field title="Vale até"><DateField value={d.until} onChange={(e: any) => set('until', e?.target?.value || '')} /></Field>
        <Field title="Limite de usos" hint="Vazio = sem limite."><input style={field} inputMode="numeric" value={d.max} onChange={e => set('max', e.target.value.replace(/\D/g, ''))} /></Field>
      </div>
    </Dialog>
  );
};

export const PlatformCoupons: React.FC<{ plans: SaasPlan[] }> = ({ plans }) => {
  const [list, setList] = useState<SaasCoupon[] | null>(null);
  const [edit, setEdit] = useState<Draft | null>(null);
  const load = useCallback(async () => { try { setList(await platformService.coupons()); } catch { setList([]); } }, []);
  useEffect(() => { void load(); }, [load]);
  const toggle = async (c: SaasCoupon) => {
    try { await platformService.saveCoupon({ id: c.id, discount_type: c.discount_type, discount_value: c.discount_value, plan_ids: c.plan_ids || [], cycles: c.cycles || [], description: c.description, valid_from: c.valid_from, valid_until: c.valid_until, max_redemptions: c.max_redemptions, active: !c.active }); await load(); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível salvar.'); }
  };
  const planName = (ids: string[] | null) => (ids && ids.length ? plans.filter(p => ids.includes(p.id)).map(p => p.name).join(', ') : 'Todos');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div style={{ flex: 1 }}>
          <div style={h2}>Cupons de desconto</div>
          <div style={muted}>Usados no checkout do cadastro de cliente. Um cupom por cadastro, sempre conferido no servidor.</div>
        </div>
        <button type="button" style={primary} onClick={() => setEdit(toDraft())}><Plus size={14} /> Novo cupom</button>
      </div>
      {list === null ? <div style={muted}><Loader2 size={16} className="animate-spin" /></div> : list.length === 0
        ? <Empty icon={<Tag size={26} />} title="Nenhum cupom ainda" text="Crie um cupom para aplicar no cadastro de um cliente." />
        : (
          <div style={card}>
            <Table head={['Código', 'Desconto', 'Planos', 'Validade', 'Usos', 'Situação', '']} align={['left', 'left', 'left', 'left', 'left', 'left', 'right']} rows={list.map(c => [
              <strong key="c">{c.code}</strong>, discountText(c), planName(c.plan_ids),
              c.valid_from || c.valid_until ? `${c.valid_from ? dayBr(c.valid_from) : '…'} a ${c.valid_until ? dayBr(c.valid_until) : '…'}` : 'Sem prazo',
              `${c.redemptions_count}${c.max_redemptions ? ` / ${c.max_redemptions}` : ''}`,
              c.active ? <Pill key="s" color="#10B981">Ativo</Pill> : <Pill key="s" color="#94A3B8">Desativado</Pill>,
              <span key="a" style={{ display: 'inline-flex', gap: 6 }}>
                <button type="button" style={secondary} title="Editar" aria-label="Editar" onClick={() => setEdit(toDraft(c))}><Pencil size={13} /></button>
                <button type="button" style={secondary} title={c.active ? 'Desativar' : 'Ativar'} aria-label={c.active ? 'Desativar' : 'Ativar'} onClick={() => void toggle(c)}><Power size={13} /></button>
              </span>,
            ])} />
          </div>
        )}
      {edit && <CouponDialog initial={edit} plans={plans} onClose={() => setEdit(null)} onSaved={() => void load()} />}
    </div>
  );
};
