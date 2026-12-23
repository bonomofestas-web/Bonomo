// Central de Gestão: módulos, limites e marca de um plano ou de um cliente.
import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { platformService, type ClientAccess, type PlanStartOptions, type StartMode, type StartState, type TestState } from '../../../services/platformService';
import { cloudflareR2Service } from '../../../lib/cloudflareR2';
import { LIMITS, MODULES, moduleDefault, moduleOn } from '../../../utils/entitlements';
import { DateField, Select, Switch } from '../../ui';
import { AMBER, RED, card, dayBr, iconBtn, label, muted, num, todayBr } from './platformUi';

export type Features = { modules?: Record<string, boolean>; limits?: Record<string, number | null> };

const field: React.CSSProperties = {
  width: '100%', padding: '9px 12px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)',
  color: 'var(--adm-text-title)', fontSize: '0.84rem', fontFamily: 'inherit', outline: 'none',
};
const primary: React.CSSProperties = { ...iconBtn, width: 'auto', padding: '0 14px', gap: 6, fontSize: '0.8rem', fontWeight: 700, background: 'var(--adm-accent)', color: '#fff', borderColor: 'var(--adm-accent)' };

/**
 * Interruptores de módulo e campos de limite. `value` é o que este nível define; `base` é o que vem de cima
 * (o plano, no cliente). Só o que difere da base é gravado.
 */
export const AccessEditor: React.FC<{
  value: Features; base: Features; baseName: string; usage?: Record<string, number>; onChange: (v: Features) => void;
  /** O que veio na compra não pode ser tirado nem reduzido. */
  lockBought?: boolean;
}> = ({ value, base, baseName, usage, onChange, lockBought }) => {
  const inherited = (id: string) => base.modules?.[id] ?? moduleDefault(id);
  const toggle = (id: string, on: boolean) => {
    const modules = { ...value.modules };
    if (on === inherited(id)) delete modules[id]; else modules[id] = on;
    onChange({ ...value, modules });
  };
  const limit = (id: string, text: string) => {
    const limits = { ...value.limits };
    const digits = text.replace(/\D/g, '');
    if (digits === '') delete limits[id]; else limits[id] = Number(digits);
    onChange({ ...value, limits });
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={label}>Módulos liberados</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 8 }}>
        {MODULES.map(m => {
          const on = value.modules?.[m.id] ?? inherited(m.id);
          const changed = value.modules?.[m.id] !== undefined;
          const locked = lockBought && on && inherited(m.id);
          return (
            <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 12, border: `1px solid ${changed ? 'var(--adm-accent)' : 'var(--adm-border)'}`, opacity: on ? 1 : 0.6 }}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: '0.82rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{m.label}</span>
                <span style={{ ...muted, display: 'block', fontSize: '0.68rem' }}>{changed ? `diferente do ${baseName}` : locked ? 'comprado' : m.hint}</span>
              </span>
              <Switch checked={on} disabled={locked} onChange={e => toggle(m.id, e.target.checked)} aria-label={m.label} />
            </div>
          );
        })}
      </div>
      <div style={label}>Limites (em branco segue o {baseName})</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 10 }}>
        {LIMITS.map(l => {
          const own = value.limits?.[l.id];
          const effective = own ?? base.limits?.[l.id] ?? null;
          const used = usage?.[l.id];
          const over = effective != null && used != null && used >= effective;
          return (
            <div key={l.id} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{l.label}</span>
              <input style={field} inputMode="numeric" aria-label={l.label} value={own ?? ''} onChange={e => limit(l.id, e.target.value)}
                placeholder={base.limits?.[l.id] != null ? `${baseName}: ${base.limits[l.id]}` : 'sem limite'} />
              <span style={{ ...muted, fontSize: '0.68rem', color: over ? (used! > effective! ? RED : AMBER) : undefined }}>
                {used != null ? `em uso: ${num(used)}${effective != null ? ` de ${num(effective)}` : ''} · ` : ''}{l.unit}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

/** Bloco "Acesso e marca" do cadastro do cliente. `refresh` muda quando o plano é trocado. */
const addDays = (iso: string, days: number) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + days); return d.toLocaleDateString('en-CA'); };

/** Teste do cliente: define, estende ou encerra o prazo. Só a plataforma grava (o banco recusa qualquer outra pessoa). */
const TestCard: React.FC<{ masterId: string }> = ({ masterId }) => {
  const [state, setState] = useState<TestState | null | undefined>(undefined);
  const [until, setUntil] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { const s = await platformService.testState(masterId).catch(() => null); setState(s); setUntil(s?.until || ''); }, [masterId]);
  useEffect(() => { void load(); }, [load]);
  const apply = async (value: string | null, ok: string) => {
    setBusy(true);
    try { await platformService.setTest(masterId, value); toast.success(ok); await load(); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível salvar.'); } finally { setBusy(false); }
  };
  if (state === undefined) return null;
  return (
    <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ fontWeight: 800, color: 'var(--adm-text-title)', fontSize: '0.95rem' }}>Teste do cliente</div>
      <div style={muted}>
        {state ? (state.expired ? `Teste encerrado em ${dayBr(state.until)}: a pessoa entra e vê tudo, mas não consegue registrar nada.` : `Em teste até ${dayBr(state.until)} (${state.days_left} dia(s) restantes).`) : 'Conta fora de teste (ativa).'}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: 190 }}>
          <span style={label}>Termina em</span>
          <DateField style={{ width: '100%' }} value={until} onChange={e => setUntil(e.target.value)} />
        </div>
        <button type="button" style={primary} disabled={busy || !until} onClick={() => void apply(until, 'Prazo do teste salvo.')}>Salvar prazo</button>
        <button type="button" style={iconBtn_} disabled={busy} onClick={() => void apply(addDays(state && !state.expired ? state.until : todayBr(), 7), 'Teste estendido em 7 dias.')}>+7 dias</button>
        {state && <button type="button" style={iconBtn_} disabled={busy} onClick={() => { if (window.confirm('Encerrar o teste e deixar a conta ativa?')) void apply(null, 'Conta ativada (fora de teste).'); }}>Ativar conta (sair do teste)</button>}
        {!state && <button type="button" style={iconBtn_} disabled={busy} onClick={() => void apply(addDays(todayBr(), 7), 'Conta colocada em teste por 7 dias.')}>Colocar em teste (7 dias)</button>}
      </div>
    </div>
  );
};
const iconBtn_: React.CSSProperties = { ...iconBtn, width: 'auto', height: 36, padding: '0 14px', fontSize: '0.8rem', fontWeight: 700 };

export const START_MODES: { id: StartMode; name: string; hint: string }[] = [
  { id: 'pay_now', name: 'Começa pagando', hint: 'A cobrança começa hoje, sem teste.' },
  { id: 'free_trial', name: 'Teste grátis, sem cartão', hint: 'Usa de graça pelo período; depois é preciso ativar o plano.' },
  { id: 'card_trial', name: 'Teste grátis com cartão', hint: 'Cartão cadastrado, nada cobrado agora; a cobrança começa no fim do teste.' },
  { id: 'paid_trial', name: 'Paga já, com reembolso no prazo', hint: 'Cobra hoje e devolve se a pessoa desistir dentro do prazo.' },
];

/** Como a conta começa no plano. Sem gateway de pagamento: guarda a escolha, as datas e o reembolso; o cartão é só um marcador (marca e 4 últimos dígitos). */
const StartCard: React.FC<{ masterId: string }> = ({ masterId }) => {
  const [state, setState] = useState<StartState | null | undefined>(undefined);
  const [mode, setMode] = useState<StartMode>('free_trial');
  const [days, setDays] = useState('14');
  const [refundDays, setRefundDays] = useState('7');
  const [brand, setBrand] = useState('');
  const [last4, setLast4] = useState('');
  const [busy, setBusy] = useState(false);
  const [planStart, setPlanStart] = useState<PlanStartOptions | null>(null);
  const load = useCallback(async () => {
    const [s, acc] = await Promise.all([platformService.startState(masterId).catch(() => null), platformService.clientAccess(masterId).catch(() => null)]);
    setState(s);
    const ps = acc?.plan_features?.start || null;
    setPlanStart(ps);
    if (s) setMode(s.mode);
    else if (ps?.default) setMode(ps.default);
    if (ps?.trial_days) setDays(String(ps.trial_days));
    if (ps?.refund_days != null) setRefundDays(String(ps.refund_days));
  }, [masterId]);
  useEffect(() => { void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); await load(); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível salvar.'); } finally { setBusy(false); }
  };
  if (state === undefined) return null;
  const trial = mode === 'free_trial' || mode === 'card_trial';
  const current = START_MODES.find(m => m.id === state?.mode);
  return (
    <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ fontWeight: 800, color: 'var(--adm-text-title)', fontSize: '0.95rem' }}>Início do plano</div>
      <div style={muted}>
        {current ? <>
          {current.name}.
          {state?.first_charge_on && state.mode !== 'pay_now' && state.mode !== 'paid_trial' ? ` Primeira cobrança em ${dayBr(state.first_charge_on)}.` : ''}
          {state?.card_on_file ? ` Cartão ${state.card_brand || ''} final ${state.card_last4}.` : ''}
          {state?.refunded_at ? ` Reembolsado em ${dayBr(state.refunded_at)}${state.refund_amount ? ` (R$ ${Number(state.refund_amount).toFixed(2).replace('.', ',')})` : ''}.` : state?.refund_until ? (state.refund_open ? ` Reembolso possível até ${dayBr(state.refund_until)}.` : ` Prazo de reembolso encerrou em ${dayBr(state.refund_until)}.`) : ''}
        </> : 'Modo de início ainda não definido para esta conta.'}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: 280 }}>
          <span style={label}>Modo</span>
          <Select value={mode} onChange={e => setMode(e.target.value as StartMode)}>
            {START_MODES.filter(m => !planStart?.modes?.length || planStart.modes.includes(m.id) || m.id === state?.mode).map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
          </Select>
        </div>
        {trial && <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: 110 }}><span style={label}>Dias de teste</span><input style={field} inputMode="numeric" value={days} onChange={e => setDays(e.target.value.replace(/\D/g, ''))} /></div>}
        {mode === 'paid_trial' && <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: 130 }}><span style={label}>Dias p/ reembolso</span><input style={field} inputMode="numeric" value={refundDays} onChange={e => setRefundDays(e.target.value.replace(/\D/g, ''))} /></div>}
        {mode === 'card_trial' && <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: 130 }}><span style={label}>Bandeira</span><input style={field} value={brand} onChange={e => setBrand(e.target.value)} placeholder="Visa" /></div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: 110 }}><span style={label}>Final do cartão</span><input style={field} inputMode="numeric" maxLength={4} value={last4} onChange={e => setLast4(e.target.value.replace(/\D/g, ''))} placeholder="0000" /></div>
        </>}
        <button type="button" style={primary} disabled={busy || (trial && !Number(days)) || (mode === 'card_trial' && last4.length !== 4)}
          onClick={() => { if (window.confirm('Aplicar este modo de início? As datas de teste e de cobrança da conta serão refeitas.')) void run(() => platformService.setStart(masterId, { mode, days: Number(days) || undefined, refund_days: Number(refundDays) || 0, card_brand: brand, card_last4: last4 }), 'Início do plano salvo.'); }}>Aplicar</button>
      </div>
      <div style={muted}>{START_MODES.find(m => m.id === mode)?.hint}</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {(state?.mode === 'free_trial' || state?.mode === 'card_trial') && <button type="button" style={iconBtn_} disabled={busy}
          onClick={() => { if (window.confirm('Encerrar o teste e começar a cobrar agora?')) void run(() => platformService.startConvert(masterId), 'Conta ativada e cobrança iniciada.'); }}>Converter em plano pago</button>}
        {state?.refund_open && <button type="button" style={{ ...iconBtn_, color: RED }} disabled={busy}
          onClick={() => { if (window.confirm('Reembolsar o valor pago e cancelar a conta? O dinheiro precisa ser devolvido por fora; aqui fica só o registro.')) void run(() => platformService.refund(masterId, null, ''), 'Reembolso registrado e conta cancelada.'); }}>Registrar reembolso</button>}
      </div>
    </div>
  );
};
export const ClientAccessCard: React.FC<{ masterId: string; refresh: string }> = ({ masterId, refresh }) => {
  const [data, setData] = useState<ClientAccess | null>(null);
  const [features, setFeatures] = useState<Features>({});
  const [brand, setBrand] = useState({ name: '', logo: '' });
  const [trial, setTrial] = useState<Features>({});
  const [trialUntil, setTrialUntil] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const d = await platformService.clientAccess(masterId);
    setData(d);
    if (d) {
      setFeatures(d.features || {});
      setTrial(d.trial_features || {});
      setTrialUntil(d.trial_until || '');
      setBrand({ name: d.brand_name || '', logo: d.brand_logo_url || '' });
    }
  }, [masterId]);
  useEffect(() => { void load(); }, [load, refresh]);

  if (!data) return <div style={{ ...card, ...muted }}>Salve o cadastro do cliente para definir o acesso e a marca.</div>;

  // O que o cliente tem de forma permanente: a compra mais os ajustes dele
  const owned: Features = { modules: { ...data.plan_features.modules, ...features.modules }, limits: { ...data.plan_features.limits, ...features.limits } };
  const extraModules = MODULES.filter(m => !moduleOn(owned.modules, m.id));
  const extraLimits = LIMITS.filter(l => owned.limits?.[l.id] != null);
  const today = new Date().toLocaleDateString('en-CA');
  const trialOn = Boolean(trialUntil) && trialUntil >= today;
  const trialPicked = extraModules.some(m => trial.modules?.[m.id]) || extraLimits.some(l => trial.limits?.[l.id] != null);

  const save = async () => {
    const reduced = data.frozen ? LIMITS.find(l => {
      const own = features.limits?.[l.id];
      const bought = data.plan_features.limits?.[l.id];
      return own != null && (bought == null || own < bought);
    }) : undefined;
    if (reduced) { toast.error(`${reduced.label}: o limite não pode ficar abaixo do que o cliente comprou.`); return; }
    if (trialPicked && !trialUntil) { toast.error('Escolha até quando vale o teste.'); return; }
    setBusy(true);
    try {
      await platformService.saveClientAccess(masterId, { features, trial_features: trial, trial_until: trialUntil, brand_name: brand.name, brand_logo_url: brand.logo });
      await load();
      toast.success('Acesso salvo. Vale na próxima vez que o cliente abrir o sistema.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível salvar.');
    } finally {
      setBusy(false);
    }
  };

  const upload = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    try {
      const url = await cloudflareR2Service.uploadFile(file, 'platform/brand');
      setBrand(b => ({ ...b, logo: url }));
    } catch {
      toast.error('Não foi possível enviar a imagem.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{ flex: 1, fontWeight: 800, color: 'var(--adm-text-title)', fontSize: '0.95rem' }}>Acesso e marca</span>
        <button type="button" style={primary} disabled={busy} onClick={() => void save()}>{busy && <Loader2 size={14} className="animate-spin" />} Salvar acesso</button>
      </div>

      <StartCard masterId={masterId} />
      <TestCard masterId={masterId} />

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'flex-end' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: '1 1 240px' }}>
          <span style={label}>Nome que aparece para o cliente</span>
          <input style={field} value={brand.name} onChange={e => setBrand({ ...brand, name: e.target.value })} placeholder="F5 System" />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={label}>Logo no menu</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {brand.logo && <img src={brand.logo} alt="Logo do cliente" style={{ height: 34, maxWidth: 140, objectFit: 'contain', borderRadius: 8, background: '#0B1220', padding: 4 }} />}
            <label style={{ ...iconBtn, width: 'auto', padding: '0 12px', gap: 6, fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}>
              <Upload size={13} /> Enviar imagem
              <input type="file" accept="image/*" hidden onChange={e => void upload(e.target.files?.[0])} />
            </label>
            {brand.logo && <button type="button" style={{ ...iconBtn, width: 'auto', padding: '0 10px', fontSize: '0.76rem' }} onClick={() => setBrand({ ...brand, logo: '' })}>Tirar</button>}
          </div>
        </div>
      </div>

      <AccessEditor value={features} base={data.plan_features} baseName="plano" usage={data.usage} onChange={setFeatures} lockBought={data.frozen} />

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, borderTop: '1px solid var(--adm-border)', paddingTop: 16 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
          <div style={{ flex: '1 1 240px' }}>
            <div style={{ fontWeight: 800, color: 'var(--adm-text-title)', fontSize: '0.88rem' }}>Teste por período</div>
            <div style={{ ...muted, fontSize: '0.72rem' }}>Libera a mais, até a data escolhida. Não tira nada do que o cliente já tem.</div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <span style={label}>Vale até</span>
            <DateField value={trialUntil} min={today} onChange={e => setTrialUntil(e.target.value)} aria-label="Teste vale até" />
          </div>
        </div>
        {trialUntil && !trialOn && <div style={{ fontSize: '0.74rem', fontWeight: 700, color: AMBER }}>Teste encerrado. Escolha uma nova data para liberar de novo.</div>}
        {!extraModules.length && !extraLimits.length && <div style={{ ...muted, fontSize: '0.76rem' }}>Este cliente já tem tudo liberado.</div>}
        {extraModules.length > 0 && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 8 }}>
          {extraModules.map(m => (
            <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 12, border: `1px solid ${trial.modules?.[m.id] ? 'var(--adm-accent)' : 'var(--adm-border)'}` }}>
              <span style={{ flex: 1, fontSize: '0.82rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{m.label}</span>
              <Switch checked={Boolean(trial.modules?.[m.id])} aria-label={`Testar ${m.label}`}
                onChange={e => setTrial(t => { const modules = { ...t.modules }; if (e.target.checked) modules[m.id] = true; else delete modules[m.id]; return { ...t, modules }; })} />
            </div>
          ))}
        </div>}
        {extraLimits.length > 0 && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 10 }}>
          {extraLimits.map(l => (
            <div key={l.id} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{l.label}</span>
              <input style={field} inputMode="numeric" aria-label={`Teste de ${l.label}`} value={trial.limits?.[l.id] ?? ''} placeholder={`hoje: ${owned.limits?.[l.id]}`}
                onChange={e => { const n = e.target.value.replace(/\D/g, ''); setTrial(t => { const limits = { ...t.limits }; if (n) limits[l.id] = Number(n); else delete limits[l.id]; return { ...t, limits }; }); }} />
            </div>
          ))}
        </div>}
      </div>
    </div>
  );
};
