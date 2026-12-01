// Ganhos da pessoa (remuneração variável). Só Master/Diretoria vê e edita (o banco também recusa os demais).
import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Plus, Save, Trash2, Wallet } from 'lucide-react';
import { Select } from '../../ui';
import { useAdminState } from '../../../context/AdminStateContext';
import { isUserDirector } from '../../../utils/accessPermissions';
import { goalRewardService, type StoredRewardRule } from '../../../services/goalRewardService';
import { EARNING_METRIC_LABELS, MONEY_METRICS, REWARD_TEMPLATES, evaluateRule, suggestedTemplates, type EarningMetric, type RewardKind } from '../../../utils/goalEarnings';

const KIND_LABELS: Record<RewardKind, string> = {
  per_unit: 'Valor fixo por unidade', unit_tiers: 'Valor por unidade, por faixa', percent_tiers: 'Percentual (% sobre o valor)', levels: 'Níveis', goal_bonus: 'Bônus ao bater a meta', trigger_bonus: 'Bônus por gatilho',
};
const input: React.CSSProperties = { height: 32, borderRadius: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', padding: '0 8px', fontSize: '0.8rem', fontFamily: 'inherit', width: '100%', boxSizing: 'border-box' };
const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));

type Draft = StoredRewardRule & { _dirty?: boolean; _new?: boolean };

export const RewardRuleEditor: React.FC<{ collaboratorId: string; collaboratorName: string; jobRoles: string[]; role: string; periodId?: string }> = ({ collaboratorId, collaboratorName, jobRoles, role, periodId }) => {
  const { currentUser, venues = [] } = useAdminState();
  const canEdit = Boolean(currentUser && isUserDirector(currentUser as any));
  const masterId = currentUser?.masterId || currentUser?.id;
  const [rules, setRules] = useState<Draft[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);

  useEffect(() => {
    if (!canEdit) return;
    setLoading(true);
    void goalRewardService.listFor(collaboratorId).then(r => { setRules(r); setLoading(false); });
  }, [collaboratorId, canEdit]);

  if (!canEdit) return null;

  const suggested = suggestedTemplates(jobRoles, role);
  const templates = [...REWARD_TEMPLATES].sort((a, b) => Number(suggested.includes(b.id)) - Number(suggested.includes(a.id)));
  const patch = (id: string, p: Partial<Draft>) => setRules(rs => rs.map(r => (r.id === id ? { ...r, ...p, _dirty: true } : r)));
  const patchCfg = (id: string, cfg: Partial<Draft['config']>) => setRules(rs => rs.map(r => (r.id === id ? { ...r, config: { ...r.config, ...cfg }, _dirty: true } : r)));

  const addFromTemplate = (tid: string) => {
    const t = REWARD_TEMPLATES.find(x => x.id === tid)!;
    const base = t.make();
    setRules(rs => [...rs, { ...base, id: `new-${Date.now()}`, collaboratorId, periodId: null, _dirty: true, _new: true }]);
    setPicking(false);
  };

  const save = async (r: Draft) => {
    if (!masterId) return;
    setBusy(r.id);
    try {
      const saved = await goalRewardService.save(masterId, collaboratorId, { ...r, id: r._new ? undefined : r.id, periodId: r.periodId || null }, currentUser?.id);
      setRules(rs => rs.map(x => (x.id === r.id ? saved : x)));
      toast.success('Ganho salvo.');
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível salvar.'); }
    finally { setBusy(null); }
  };
  const remove = async (r: Draft) => {
    if (r._new) { setRules(rs => rs.filter(x => x.id !== r.id)); return; }
    setBusy(r.id);
    try { await goalRewardService.remove(r.id); setRules(rs => rs.filter(x => x.id !== r.id)); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível excluir.'); }
    finally { setBusy(null); }
  };

  const bandEditor = (r: Draft) => {
    const isLevels = r.kind === 'levels';
    const bands: any[] = (isLevels ? r.config.levels : r.config.tiers) || [];
    const setBands = (b: any[]) => patchCfg(r.id, isLevels ? { levels: b } : { tiers: b });
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ display: 'grid', gridTemplateColumns: `${isLevels ? '1.2fr ' : ''}1fr 1fr 80px 28px`, gap: 6, fontSize: '0.64rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase' }}>
          {isLevels && <span>Nível</span>}<span>De</span><span>Até (vazio = sem limite)</span><span>%</span><span />
        </div>
        {bands.map((b, i) => (
          <div key={i} style={{ display: 'grid', gridTemplateColumns: `${isLevels ? '1.2fr ' : ''}1fr 1fr 80px 28px`, gap: 6 }}>
            {isLevels && <input style={input} value={b.name || ''} onChange={e => setBands(bands.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />}
            <input style={input} inputMode="decimal" value={b.from ?? ''} onChange={e => setBands(bands.map((x, j) => (j === i ? { ...x, from: num(e.target.value) ?? 0 } : x)))} />
            <input style={input} inputMode="decimal" value={b.to ?? ''} onChange={e => setBands(bands.map((x, j) => (j === i ? { ...x, to: num(e.target.value) } : x)))} />
            <input style={input} inputMode="decimal" value={b.rate !== undefined ? +(b.rate * 100).toFixed(4) : ''} onChange={e => setBands(bands.map((x, j) => (j === i ? { ...x, rate: (num(e.target.value) ?? 0) / 100 } : x)))} />
            <button type="button" aria-label="Remover faixa" onClick={() => setBands(bands.filter((_, j) => j !== i))} style={{ border: 'none', background: 'none', color: '#EF4444', cursor: 'pointer' }}><Trash2 size={13} /></button>
          </div>
        ))}
        <button type="button" onClick={() => { const last = bands[bands.length - 1]; setBands([...bands, isLevels ? { name: `Nível ${bands.length + 1}`, from: last?.to ?? 0, to: null, rate: 0 } : { from: last?.to ?? 0, to: null, rate: 0 }]); }}
          style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 4, border: 'none', background: 'none', color: 'var(--adm-accent)', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}>
          <Plus size={12} /> {isLevels ? 'Nível' : 'Faixa'}
        </button>
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 6, padding: 14, borderRadius: 14, border: '1px solid rgba(16,185,129,0.35)', background: 'rgba(16,185,129,0.05)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Wallet size={15} color="#10B981" />
        <span style={{ flex: 1, fontWeight: 800, color: 'var(--adm-text-title)', fontSize: '0.88rem' }}>Ganhos de {collaboratorName.split(' ')[0]}</span>
        <span style={{ fontSize: '0.66rem', color: 'var(--adm-text-muted)' }}>Visível só para a pessoa e a Diretoria</span>
      </div>
      {loading && <Loader2 size={14} className="animate-spin" />}
      {!loading && rules.length === 0 && <div style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>Sem ganhos definidos. Adicione um modelo abaixo e ajuste.</div>}

      {rules.map(r => (
        <div key={r.id} style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 12, borderRadius: 12, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr 1fr', gap: 8 }}>
            <input style={input} value={r.name} onChange={e => patch(r.id, { name: e.target.value })} />
            <Select value={r.metric} onChange={e => patch(r.id, { metric: e.target.value as EarningMetric })} aria-label="Base">
              {(Object.keys(EARNING_METRIC_LABELS) as EarningMetric[]).map(m => <option key={m} value={m}>{EARNING_METRIC_LABELS[m]}</option>)}
            </Select>
            <Select value={r.venueId || 'all'} onChange={e => patch(r.id, { venueId: e.target.value === 'all' ? null : e.target.value })} aria-label="Casa">
              <option value="all">Todas as casas</option>
              {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
            </Select>
          </div>
          <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--adm-text-muted)' }}>{KIND_LABELS[r.kind]}</div>
          {r.kind === 'per_unit' && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.78rem' }}>R$ por {EARNING_METRIC_LABELS[r.metric].toLowerCase()}
              <input style={{ ...input, width: 110 }} inputMode="decimal" value={r.config.amountPerUnit ?? ''} onChange={e => patchCfg(r.id, { amountPerUnit: num(e.target.value) ?? 0 })} />
            </label>
          )}
          {(r.kind === 'percent_tiers' || r.kind === 'levels') && bandEditor(r)}
          {r.kind === 'unit_tiers' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {(r.config.unitTiers || []).map((t, i) => (
                <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.78rem' }}>
                  A partir de <input style={{ ...input, width: 80 }} inputMode="numeric" value={t.from} onChange={e => patchCfg(r.id, { unitTiers: (r.config.unitTiers || []).map((x, j) => (j === i ? { ...x, from: num(e.target.value) ?? 0 } : x)) })} />
                  {EARNING_METRIC_LABELS[r.metric].toLowerCase()}, cada um vale R$
                  <input style={{ ...input, width: 90 }} inputMode="decimal" value={t.amount} onChange={e => patchCfg(r.id, { unitTiers: (r.config.unitTiers || []).map((x, j) => (j === i ? { ...x, amount: num(e.target.value) ?? 0 } : x)) })} />
                  <button type="button" aria-label="Remover faixa" onClick={() => patchCfg(r.id, { unitTiers: (r.config.unitTiers || []).filter((_, j) => j !== i) })} style={{ border: 'none', background: 'none', color: '#EF4444', cursor: 'pointer' }}><Trash2 size={13} /></button>
                </div>
              ))}
              <button type="button" onClick={() => { const list = r.config.unitTiers || []; const last = list[list.length - 1]; patchCfg(r.id, { unitTiers: [...list, { from: (last?.from || 0) + 10, amount: (last?.amount || 0) + 1 }] }); }}
                style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 4, border: 'none', background: 'none', color: 'var(--adm-accent)', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}><Plus size={12} /> Faixa</button>
              <div style={{ display: 'flex', gap: 6 }}>
                {(['all', 'marginal'] as const).map(m => (
                  <button key={m} type="button" onClick={() => patchCfg(r.id, { mode: m })} style={{ flex: 1, padding: '6px 8px', borderRadius: 8, cursor: 'pointer', fontSize: '0.72rem', fontWeight: 700, border: `1px solid ${(r.config.mode || 'all') === m ? '#10B981' : 'var(--adm-border)'}`, background: (r.config.mode || 'all') === m ? 'rgba(16,185,129,0.1)' : 'transparent', color: 'var(--adm-text-body)' }}>
                    {m === 'all' ? 'Ao atingir a faixa, todos valem o novo valor' : 'Cada um vale o valor da faixa em que caiu'}
                  </button>
                ))}
              </div>
            </div>
          )}
          {r.kind === 'percent_tiers' && (r.config.tiers || []).length === 1 && r.metric === 'revenue' && (
            <div style={{ fontSize: '0.7rem', color: 'var(--adm-text-muted)' }}>Faixa única = {((r.config.tiers![0].rate || 0) * 100).toLocaleString('pt-BR')}% do valor de cada contrato fechado.</div>
          )}
          <RuleSimulator rule={r} />
          {r.kind === 'goal_bonus' && (
            <div style={{ display: 'flex', gap: 10, fontSize: '0.78rem', alignItems: 'center' }}>
              Alvo <input style={{ ...input, width: 110 }} inputMode="decimal" value={r.config.target ?? ''} onChange={e => patchCfg(r.id, { target: num(e.target.value) ?? 0 })} />
              Bônus R$ <input style={{ ...input, width: 110 }} inputMode="decimal" value={r.config.bonus ?? ''} onChange={e => patchCfg(r.id, { bonus: num(e.target.value) ?? 0 })} />
            </div>
          )}
          {r.kind === 'trigger_bonus' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {(r.config.triggers || []).map((t, i) => (
                <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.78rem' }}>
                  Ao passar de <input style={{ ...input, width: 120 }} inputMode="decimal" value={t.at} onChange={e => patchCfg(r.id, { triggers: (r.config.triggers || []).map((x, j) => (j === i ? { ...x, at: num(e.target.value) ?? 0 } : x)) })} />
                  ganha R$ <input style={{ ...input, width: 100 }} inputMode="decimal" value={t.bonus} onChange={e => patchCfg(r.id, { triggers: (r.config.triggers || []).map((x, j) => (j === i ? { ...x, bonus: num(e.target.value) ?? 0 } : x)) })} />
                  <button type="button" aria-label="Remover gatilho" onClick={() => patchCfg(r.id, { triggers: (r.config.triggers || []).filter((_, j) => j !== i) })} style={{ border: 'none', background: 'none', color: '#EF4444', cursor: 'pointer' }}><Trash2 size={13} /></button>
                </div>
              ))}
              <button type="button" onClick={() => patchCfg(r.id, { triggers: [...(r.config.triggers || []), { at: 0, bonus: 0 }] })} style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 4, border: 'none', background: 'none', color: 'var(--adm-accent)', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}><Plus size={12} /> Gatilho</button>
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.74rem', color: 'var(--adm-text-body)' }}>
              <input type="checkbox" checked={r.active} onChange={e => patch(r.id, { active: e.target.checked })} style={{ accentColor: '#10B981' }} /> Ativo
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.74rem', color: 'var(--adm-text-body)' }}>
              <input type="checkbox" checked={Boolean(r.periodId)} disabled={!periodId} onChange={e => patch(r.id, { periodId: e.target.checked ? periodId || null : null })} style={{ accentColor: '#10B981' }} /> Só neste período
            </label>
            <button type="button" onClick={() => void remove(r)} disabled={busy === r.id} style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 4, border: '1px solid rgba(239,68,68,0.4)', background: 'transparent', color: '#EF4444', borderRadius: 8, padding: '5px 10px', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}><Trash2 size={12} /> Excluir</button>
            <button type="button" onClick={() => void save(r)} disabled={!r._dirty || busy === r.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, border: 'none', background: r._dirty ? '#10B981' : 'var(--adm-bg-input)', color: r._dirty ? '#fff' : 'var(--adm-text-muted)', borderRadius: 8, padding: '6px 12px', fontSize: '0.74rem', fontWeight: 700, cursor: r._dirty ? 'pointer' : 'default' }}>
              {busy === r.id ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} Salvar
            </button>
          </div>
        </div>
      ))}

      {picking ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 6 }}>
          {templates.map(t => (
            <button key={t.id} type="button" onClick={() => addFromTemplate(t.id)} style={{ textAlign: 'left', padding: '8px 10px', borderRadius: 10, border: `1px solid ${suggested.includes(t.id) ? '#10B981' : 'var(--adm-border)'}`, background: 'var(--adm-bg-card)', cursor: 'pointer' }}>
              <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{t.title}{suggested.includes(t.id) ? ' · sugerido' : ''}</div>
              <div style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)' }}>{t.hint}</div>
            </button>
          ))}
        </div>
      ) : (
        <button type="button" onClick={() => setPicking(true)} style={{ alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 10, border: '1px dashed #10B981', background: 'transparent', color: '#10B981', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}>
          <Plus size={13} /> Adicionar ganho
        </button>
      )}
    </div>
  );
};

/** Simulador: a Diretoria digita um resultado e vê o ganho na hora (antes de salvar). */
const RuleSimulator: React.FC<{ rule: Draft }> = ({ rule }) => {
  const [v, setV] = useState('');
  const qty = Number(v.replace(/\./g, '').replace(',', '.'));
  const isMoney = MONEY_METRICS.includes(rule.metric);
  const out = v.trim() && Number.isFinite(qty) ? evaluateRule(rule, { total: { scheduled: qty, attendances: qty, closings: qty, revenue: qty, entries: qty, upsell_revenue: qty, upsell_count: qty, team_revenue: qty, team_closings: qty }, byVenue: new Map() }) : null;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.74rem', color: 'var(--adm-text-muted)', padding: '6px 8px', borderRadius: 8, background: 'var(--adm-bg-input)' }}>
      Simular: se fizer
      <input value={v} onChange={e => setV(e.target.value)} inputMode="decimal" placeholder={isMoney ? 'R$' : 'qtd.'} style={{ ...input, width: 110, height: 28 }} />
      {out && <span>→ ganha <strong style={{ color: '#10B981' }}>{out.earned.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</strong>{out.next ? ` · faltam ${out.next.missing.toLocaleString('pt-BR')} para +${out.next.extra.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}` : ''}</span>}
    </div>
  );
};
