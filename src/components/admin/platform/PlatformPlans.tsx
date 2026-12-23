// Central de Gestão > Planos: preços, limites e módulos que o cliente recebe ao assinar.
import React, { useCallback, useEffect, useState } from 'react';
import { PlatformCoupons } from './PlatformCoupons';
import { Copy, EyeOff, Eye, Loader2, Package, Pencil, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { platformService, type SaasPlan, type StartMode } from '../../../services/platformService';
import { START_MODES } from './PlatformAccess';
import { LIMITS, MODULES, moduleOn } from '../../../utils/entitlements';
import { Checkbox, Select, Switch } from '../../ui';
import {
  Empty, Field, PageHeader, Pill, SideWindow, SummaryRow, card, field, grid, h2, money, moneyInput, muted, num, parseMoney, primary, secondary, textarea,
} from './platformUi';

/** null = não escolhido; 'unlimited' = sem limite marcado de propósito. */
type Limit = string | 'unlimited' | null;
interface Draft {
  id: string; name: string; description: string; monthly: string; semiannual: string; annual: string;
  whiteLabel: boolean; active: boolean; upgradeVisible: boolean; limits: Record<string, Limit>; modules: Record<string, boolean>;
  startModes: StartMode[]; startDefault: StartMode; trialDays: string; refundDays: string;
}

const toDraft = (p?: SaasPlan): Draft => ({
  id: p?.id || '', name: p?.name || '', description: p?.description || '',
  monthly: moneyInput(p?.price_monthly), semiannual: moneyInput(p?.price_semiannual), annual: moneyInput(p?.price_annual),
  whiteLabel: Boolean(p?.white_label), active: p ? p.active : true, upgradeVisible: Boolean(p?.features?.upgrade_visible),
  limits: Object.fromEntries(LIMITS.map(l => {
    const v = p?.features?.limits?.[l.id];
    return [l.id, v === undefined ? null : v === null ? 'unlimited' : String(v)];
  })),
  modules: Object.fromEntries(MODULES.map(m => [m.id, moduleOn(p?.features?.modules, m.id)])),
  startModes: p?.features?.start?.modes?.length ? p.features.start.modes : START_MODES.map(m => m.id),
  startDefault: p?.features?.start?.default || 'pay_now',
  trialDays: String(p?.features?.start?.trial_days ?? 14), refundDays: String(p?.features?.start?.refund_days ?? 7),
});

const limitText = (p: SaasPlan, id: string) => {
  const v = p.features?.limits?.[id];
  return v == null ? 'Ilimitado' : num(v);
};
const modulesOn = (p: SaasPlan) => MODULES.filter(m => moduleOn(p.features?.modules, m.id));

const PlanWindow: React.FC<{ initial: Draft; onClose: () => void; onSaved: () => Promise<void> }> = ({ initial, onClose, onSaved }) => {
  const [d, setD] = useState<Draft>(initial);
  const [step, setStep] = useState('id');
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD(x => ({ ...x, [k]: v }));

  const missing = LIMITS.filter(l => !d.limits[l.id]);
  const prices = [d.monthly, d.semiannual, d.annual].map(v => (v ? parseMoney(v) : 0));
  const badPrice = prices.some(v => !Number.isFinite(v) || v < 0);
  const onModules = MODULES.filter(m => d.modules[m.id]).length;
  const perMonth = (total: number, months: number) => {
    if (!total) return 'Deixe em branco se não vender neste ciclo.';
    const each = total / months;
    const off = prices[0] ? Math.round((1 - each / prices[0]) * 100) : 0;
    return `Equivale a ${money(each)} por mês${off > 0 ? ` · ${off}% de desconto sobre o mensal` : ''}`;
  };

  const save = async () => {
    if (!d.name.trim()) { setStep('id'); toast.error('Dê um nome ao plano.'); return; }
    if (badPrice) { setStep('price'); toast.error('Há um preço inválido.'); return; }
    if (!d.startModes.length) { setStep('start'); toast.error('Marque pelo menos um modo de início.'); return; }
    if (missing.length) { setStep('limits'); toast.error(`Defina o limite de: ${missing.map(l => l.label.toLowerCase()).join(', ')}.`); return; }
    setBusy(true);
    try {
      await platformService.savePlan({
        id: d.id, name: d.name, description: d.description, price_monthly: prices[0], price_semiannual: prices[1], price_annual: prices[2],
        white_label: d.whiteLabel, active: d.active,
        features: { upgrade_visible: d.upgradeVisible, start: { modes: d.startModes, default: d.startModes.includes(d.startDefault) ? d.startDefault : d.startModes[0], trial_days: Number(d.trialDays) || 14, refund_days: Number(d.refundDays) || 0 }, modules: d.modules, limits: Object.fromEntries(LIMITS.map(l => [l.id, d.limits[l.id] === 'unlimited' ? null : Number(d.limits[l.id])])) },
      });
      await onSaved();
      toast.success('Plano salvo.');
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível salvar o plano.');
      setBusy(false);
    }
  };

  const steps = [
    { id: 'id', label: 'Identificação', hint: 'Nome e disponibilidade', done: Boolean(d.name.trim()) },
    { id: 'price', label: 'Preços', hint: 'Mensal, semestral e anual', done: !badPrice && prices.some(v => v > 0) },
    { id: 'start', label: 'Início e teste', hint: 'Paga já, teste grátis, reembolso', done: d.startModes.length > 0 },
    { id: 'limits', label: 'Limites', hint: 'O máximo de cada recurso', done: missing.length === 0 },
    { id: 'modules', label: 'Módulos', hint: 'As telas liberadas', done: onModules > 0 },
  ];
  const index = steps.findIndex(s => s.id === step);

  return (
    <SideWindow
      title={d.id ? 'Editar plano' : 'Novo plano'} sub={d.name || 'Sem nome ainda'} icon={<Package size={19} />}
      steps={steps} active={step} onPick={setStep} onClose={onClose}
      summary={<>
        <SummaryRow title="Mensal" value={prices[0] ? money(prices[0]) : '—'} />
        <SummaryRow title="Limites definidos" value={`${LIMITS.length - missing.length} de ${LIMITS.length}`} />
        <SummaryRow title="Módulos" value={`${onModules} de ${MODULES.length}`} />
        <SummaryRow title="Marca própria" value={d.whiteLabel ? 'Sim' : 'Não'} />
      </>}
      footer={<>
        {index > 0 && <button type="button" style={{ ...secondary, marginRight: 'auto' }} onClick={() => setStep(steps[index - 1].id)}>Voltar</button>}
        {index < steps.length - 1 && <button type="button" style={secondary} onClick={() => setStep(steps[index + 1].id)}>Próximo</button>}
        <button type="button" style={primary} disabled={busy} onClick={() => void save()}>{busy && <Loader2 size={14} className="animate-spin" />} Salvar plano</button>
      </>}
    >
      {step === 'id' && <>
        <Field title="Nome do plano"><input style={field} value={d.name} onChange={e => set('name', e.target.value)} placeholder="Essencial, Profissional..." autoFocus /></Field>
        <Field title="Para quem é (aparece na escolha do plano)"><textarea style={textarea} rows={3} value={d.description} onChange={e => set('description', e.target.value)} /></Field>
        <Checkbox checked={d.active} onChange={e => set('active', e.target.checked)} label="Disponível para novos clientes" />
        <Checkbox checked={d.whiteLabel} onChange={e => set('whiteLabel', e.target.checked)} label="Inclui marca própria (nome e logo do cliente)" />
        <Checkbox checked={d.upgradeVisible} onChange={e => set('upgradeVisible', e.target.checked)} label="Mostrar na página de upgrade dos clientes (deixe desmarcado em plano sob medida)" />
      </>}

      {step === 'price' && <div style={grid}>
        <Field title="Mensal (R$)"><input style={field} inputMode="decimal" value={d.monthly} onChange={e => set('monthly', e.target.value)} placeholder="0,00" autoFocus /></Field>
        <Field title="Semestral (R$, total do período)" hint={perMonth(prices[1], 6)}><input style={field} inputMode="decimal" value={d.semiannual} onChange={e => set('semiannual', e.target.value)} placeholder="0,00" /></Field>
        <Field title="Anual (R$, total do período)" hint={perMonth(prices[2], 12)}><input style={field} inputMode="decimal" value={d.annual} onChange={e => set('annual', e.target.value)} placeholder="0,00" /></Field>
      </div>}

      {step === 'start' && <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={muted}>Escolha de que jeitos uma conta pode começar neste plano. Na ficha de cada cliente a Gestão ainda pode ajustar.</div>
        {START_MODES.map(m => (
          <div key={m.id} style={{ ...card, padding: 14, display: 'flex', alignItems: 'center', gap: 12 }}>
            <Switch checked={d.startModes.includes(m.id)} onChange={e => set('startModes', e.target.checked ? [...d.startModes, m.id] : d.startModes.filter(x => x !== m.id))} />
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: '0.84rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{m.name}</span>
              <span style={{ ...muted, display: 'block', fontSize: '0.72rem' }}>{m.hint}</span>
            </span>
          </div>
        ))}
        <div style={grid}>
          <Field title="Modo padrão"><Select value={d.startDefault} onChange={e => set('startDefault', e.target.value as StartMode)}>{START_MODES.filter(m => d.startModes.includes(m.id)).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}</Select></Field>
          <Field title="Dias de teste"><input style={field} inputMode="numeric" value={d.trialDays} onChange={e => set('trialDays', e.target.value.replace(/\D/g, ''))} /></Field>
          <Field title="Dias para pedir reembolso"><input style={field} inputMode="numeric" value={d.refundDays} onChange={e => set('refundDays', e.target.value.replace(/\D/g, ''))} /></Field>
        </div>
      </div>}

      {step === 'limits' && <div style={{ ...grid, gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }}>
        {LIMITS.map(l => {
          const v = d.limits[l.id];
          const unlimited = v === 'unlimited';
          return (
            <div key={l.id} style={{ ...card, padding: 14, display: 'flex', flexDirection: 'column', gap: 8, borderColor: v ? 'var(--adm-border)' : '#F59E0B' }}>
              <div>
                <div style={{ ...h2, fontSize: '0.84rem' }}>{l.label}</div>
                <div style={{ ...muted, fontSize: '0.7rem' }}>{l.unit}</div>
              </div>
              <input style={{ ...field, opacity: unlimited ? 0.45 : 1 }} inputMode="numeric" aria-label={l.label} disabled={unlimited}
                value={unlimited || v === null ? '' : v} placeholder={unlimited ? 'sem limite' : 'quantos?'}
                onChange={e => { const n = e.target.value.replace(/\D/g, ''); set('limits', { ...d.limits, [l.id]: n === '' ? null : n }); }} />
              <Checkbox checked={unlimited} onChange={e => set('limits', { ...d.limits, [l.id]: e.target.checked ? 'unlimited' : null })} label="Ilimitado" />
            </div>
          );
        })}
      </div>}

      {step === 'modules' && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 10 }}>
        {MODULES.map(m => (
          <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', borderRadius: 14, border: '1px solid var(--adm-border)', opacity: d.modules[m.id] ? 1 : 0.55 }}>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: '0.83rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{m.label}</span>
              <span style={{ ...muted, display: 'block', fontSize: '0.7rem' }}>{m.hint}</span>
            </span>
            <Switch checked={d.modules[m.id]} onChange={e => set('modules', { ...d.modules, [m.id]: e.target.checked })} aria-label={m.label} />
          </div>
        ))}
      </div>}
    </SideWindow>
  );
};

export const PlatformPlans: React.FC = () => {
  const [plans, setPlans] = useState<SaasPlan[] | null>(null);
  const [edit, setEdit] = useState<Draft | null>(null);
  const load = useCallback(async () => setPlans(await platformService.plans()), []);
  useEffect(() => { void load(); }, [load]);
  const close = useCallback(() => setEdit(null), []);

  if (!plans) return <div style={muted}><Loader2 size={16} className="animate-spin" /></div>;

  const toggle = async (p: SaasPlan) => {
    try {
      await platformService.savePlan({ id: p.id, name: p.name, active: !p.active });
      await load();
      toast.success(p.active ? 'Plano fora de venda. Quem já assina continua igual.' : 'Plano de volta à venda.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível salvar.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <PageHeader sub="Mudar um plano vale só para quem assinar depois. O Fundador é a exceção: vale na hora para todos os fundadores.">
        <button type="button" style={primary} onClick={() => setEdit(toDraft())}><Plus size={14} /> Novo plano</button>
      </PageHeader>

      {plans.length === 0 && <Empty icon={<Package size={28} />} title="Nenhum plano ainda" text="Crie o primeiro plano para escolher no cadastro do cliente." />}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: 14 }}>
        {plans.map(p => (
          <div key={p.id} style={{ ...card, display: 'flex', flexDirection: 'column', gap: 14, opacity: p.active ? 1 : 0.6 }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ ...h2, fontSize: '1.05rem' }}>{p.name}</div>
                {p.description && <div style={{ ...muted, fontSize: '0.74rem' }}>{p.description}</div>}
              </div>
              {!p.active && <Pill color="#94A3B8">Fora de venda</Pill>}
              {p.white_label && <Pill color="#7C3AED">Marca própria</Pill>}
            </div>
            <div>
              <span style={{ fontSize: '1.7rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{money(p.price_monthly)}</span>
              <span style={muted}> /mês</span>
              <div style={{ ...muted, fontSize: '0.72rem' }}>
                Semestral {p.price_semiannual ? money(p.price_semiannual) : '—'} · Anual {p.price_annual ? money(p.price_annual) : '—'}
              </div>
            </div>
            <div style={{ display: 'grid', gap: 6 }}>
              {LIMITS.map(l => <SummaryRow key={l.id} title={l.label} value={limitText(p, l.id)} />)}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
              {modulesOn(p).length === MODULES.length
                ? <Pill color="#10B981">Todos os módulos</Pill>
                : modulesOn(p).map(m => <Pill key={m.id} color="#3B82F6">{m.label}</Pill>)}
            </div>
            <div style={{ marginTop: 'auto', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', borderTop: '1px solid var(--adm-border)', paddingTop: 12 }}>
              <span style={{ ...muted, flex: 1 }}>{p.accounts} {p.accounts === 1 ? 'cliente' : 'clientes'}</span>
              <button type="button" style={secondary} onClick={() => setEdit(toDraft(p))}><Pencil size={13} /> Editar</button>
              <button type="button" style={secondary} title="Duplicar" aria-label="Duplicar" onClick={() => setEdit({ ...toDraft(p), id: '', name: `${p.name} (cópia)`, active: true })}><Copy size={13} /></button>
              <button type="button" style={secondary} title={p.active ? 'Tirar de venda' : 'Voltar a vender'} aria-label={p.active ? 'Tirar de venda' : 'Voltar a vender'} onClick={() => void toggle(p)}>
                {p.active ? <EyeOff size={13} /> : <Eye size={13} />}
              </button>
            </div>
          </div>
        ))}
      </div>

      {edit && <PlanWindow initial={edit} onClose={close} onSaved={load} />}

      <PlatformCoupons plans={plans} />
    </div>
  );
};
