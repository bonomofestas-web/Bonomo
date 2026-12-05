// Importação de leads por CSV dentro do funil: arquivo, ligação das colunas, etapas e responsáveis, conferência e resultado.
import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { Select } from '../../ui';
import { useAdminState } from '../../../context/AdminStateContext';
import { decodeCsv, parseCsv } from '../../../utils/csv';
import { BASE_TARGETS, MULTI_TARGETS, guessMapping, norm, parseDate, parseYesNo, planRows, splitDuplicates, type PlannedLead } from '../../../services/leadImportPlan';
import { funnelPhones, importLeads, type ImportResult } from '../../../services/leadImportService';
import { controlStyle } from '../funnelViews/FunnelToolbar';
import type { CommercialFunnel } from '../../../types/admin';

const MAX_ROWS = 5000;
const muted: React.CSSProperties = { fontSize: '0.74rem', color: 'var(--adm-text-muted)', margin: 0 };
const line: React.CSSProperties = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, alignItems: 'center', fontSize: '0.8rem', color: 'var(--adm-text-title)', padding: '6px 0', borderBottom: '1px solid var(--adm-border)' };
const distinct = (values: string[]) => [...new Set(values.filter(Boolean))].sort();

type Step = 'file' | 'map' | 'assign' | 'review' | 'running' | 'done';

export const LeadImportDialog: React.FC<{ funnel: CommercialFunnel; onClose: () => void }> = ({ funnel, onClose }) => {
  const { venues, collaborators, currentUser, scopedMasterId, refreshAllData } = useAdminState();
  const stages = funnel.stages || [];
  const funnelVenues = venues.filter(v => v.active !== false && (funnel.sharedVenueIds?.length
    ? funnel.sharedVenueIds.includes(v.id) : funnel.venueId === 'all' || funnel.venueId === v.id) && !funnel.disabledVenueIds?.includes(v.id));

  const [step, setStep] = useState<Step>('file');
  const [fileName, setFileName] = useState('');
  const [csv, setCsv] = useState<{ headers: string[]; rows: string[][] }>({ headers: [], rows: [] });
  const [mapping, setMapping] = useState<string[]>([]);
  const [venueId, setVenueId] = useState(funnelVenues[0]?.id || '');
  const [stageMap, setStageMap] = useState<Record<string, string>>({});
  const [defaultStage, setDefaultStage] = useState(stages[0]?.id || '');
  const [ownerMap, setOwnerMap] = useState<Record<string, string>>({});
  const [defaultOwner, setDefaultOwner] = useState('');
  const [closerMap, setCloserMap] = useState<Record<string, string>>({});
  const [review, setReview] = useState<{ ready: PlannedLead[]; skipped: { line: number; name: string; reason: string }[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(0);
  const [result, setResult] = useState<ImportResult | null>(null);
  const stop = useRef(false);

  const targets = [...BASE_TARGETS, ...(funnel.customFields || []).map(f => ({ id: `custom:${f.id}`, label: `Campo do funil: ${f.label}` }))];
  const people = collaborators.filter(c => c.active !== false && (c.masterId === scopedMasterId || c.id === scopedMasterId))
    .sort((a, b) => a.name.localeCompare(b.name));
  const planned = useMemo(() => planRows(csv.headers, csv.rows, mapping), [csv, mapping]);
  const stageValues = distinct(planned.map(p => p.stageValue));
  const ownerValues = distinct(planned.map(p => p.ownerValue));
  const closerValues = distinct(planned.map(p => p.closerValue));
  const closerIdOf = (value: string) => (value ? closerMap[value] ?? people.find(p => norm(p.name) === norm(value))?.id ?? '' : '');
  const personById = (id: string) => { const p = people.find(x => x.id === id); return p ? { id: p.id, name: p.name } : null; };
  // sugestão pelo nome; o que a pessoa escolher tem prioridade
  const stageOf = (value: string) => stageMap[value] ?? stages.find(s => norm(s.name) === norm(value))?.id ?? defaultStage;
  const ownerIdOf = (value: string) => (value ? ownerMap[value] ?? people.find(p => norm(p.name) === norm(value))?.id ?? defaultOwner : defaultOwner);

  const read = async (file?: File) => {
    if (!file) return;
    if (!/\.(csv|txt)$/i.test(file.name)) { toast.error('Envie um arquivo CSV. No Excel, use "Salvar como" CSV.'); return; }
    const parsed = parseCsv(decodeCsv(await file.arrayBuffer()));
    if (!parsed.rows.length) { toast.error('O arquivo não tem linhas para importar.'); return; }
    if (parsed.rows.length > MAX_ROWS) { toast.error(`O arquivo tem ${parsed.rows.length} linhas. Divida em partes de até ${MAX_ROWS}.`); return; }
    setFileName(file.name);
    setCsv(parsed);
    setMapping(guessMapping(parsed.headers));
    setStageMap({}); setOwnerMap({}); setCloserMap({});
    setStep('map');
  };

  const choose = (index: number, target: string) =>
    setMapping(prev => prev.map((m, i) => (i === index ? target : !MULTI_TARGETS.includes(target) && m === target ? '' : m)));

  const conferir = async () => {
    setBusy(true);
    try {
      setReview(splitDuplicates(planned, await funnelPhones(scopedMasterId!, funnel.id)));
      setStep('review');
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível conferir.'); }
    finally { setBusy(false); }
  };

  const run = async () => {
    if (!review || !scopedMasterId || !currentUser) return;
    stop.current = false;
    setDone(0);
    setStep('running');
    const out = await importLeads(review.ready, {
      masterId: scopedMasterId, venueId, funnelId: funnel.id, userId: currentUser.id, userName: currentUser.name, fileName,
      stageOf,
      ownerOf: value => personById(ownerIdOf(value)),
      closerOf: value => personById(closerIdOf(value)),
      venue: venues.find(v => v.id === venueId) || {},
      customValue: (fieldId, value) => {
        const field = funnel.customFields?.find(f => f.id === fieldId);
        if (field?.type === 'multi_select') return value.split(/[,;|]/).map(v => v.trim()).filter(Boolean);
        if (field?.type === 'todo') return parseYesNo(value) ?? false;
        if (field?.type === 'date') return parseDate(value) || value;
        return value;
      },
    }, setDone, () => stop.current);
    setResult(out);
    setStep('done');
    void refreshAllData();
  };

  const stageSelect = (value: string, onChange: (v: string) => void) => (
    <Select value={value} onChange={e => onChange(e.target.value)}>{stages.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</Select>
  );
  const ownerSelect = (value: string, onChange: (v: string) => void) => (
    <Select value={value} onChange={e => onChange(e.target.value)}>
      <option value="">Sem responsável</option>
      {people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
    </Select>
  );
  const skippedList = (list: { line: number; name: string; reason: string }[]) => list.length > 0 && (
    <div style={{ maxHeight: 180, overflowY: 'auto', border: '1px solid var(--adm-border)', borderRadius: 8, padding: 8 }}>
      {list.slice(0, 300).map(s => <p key={s.line} style={muted}>Linha {s.line} · {s.name}: {s.reason}</p>)}
    </div>
  );

  const hasPhone = mapping.includes('phone');

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(0,0,0,0.55)', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div role="dialog" aria-label="Importar leads" style={{ width: 'min(680px, 100%)', maxHeight: '90vh', display: 'flex', flexDirection: 'column', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '14px 18px', borderBottom: '1px solid var(--adm-border)' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <strong style={{ display: 'block', color: 'var(--adm-text-title)' }}>Importar leads</strong>
            <span style={muted}>Funil {funnel.name}{fileName ? ` · ${fileName} · ${csv.rows.length} linha(s)` : ''}</span>
          </div>
          {step !== 'running' && <button type="button" aria-label="Fechar" onClick={onClose} style={{ ...controlStyle(), width: 32, padding: 0 }}><X size={15} /></button>}
        </div>

        <div style={{ padding: 18, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {step === 'file' && (
            <label onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void read(e.dataTransfer.files[0]); }}
              style={{ border: '2px dashed var(--adm-border)', borderRadius: 12, padding: 32, textAlign: 'center', cursor: 'pointer', color: 'var(--adm-text-title)', fontSize: '0.84rem' }}>
              <Upload size={26} color="var(--adm-accent)" />
              <div style={{ marginTop: 8, fontWeight: 700 }}>Escolha ou arraste o arquivo CSV</div>
              <p style={muted}>A primeira linha deve ter o nome das colunas. Até {MAX_ROWS} linhas.</p>
              <input type="file" accept=".csv,.txt,text/csv" hidden onChange={e => { void read(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
          )}

          {step === 'map' && (
            <>
              <p style={muted}>Diga onde cada coluna do arquivo entra. O código do lead é sempre gerado pelo F5.</p>
              <div>
                {csv.headers.map((h, i) => (
                  <div key={`${h}-${i}`} style={line}>
                    <div style={{ minWidth: 0 }}>
                      <strong>{h}</strong>
                      <p style={{ ...muted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{distinct(csv.rows.slice(0, 30).map(r => r[i])).slice(0, 3).join(' · ') || 'vazia'}</p>
                    </div>
                    <Select value={mapping[i] || ''} onChange={e => choose(i, e.target.value)} aria-label={`Destino da coluna ${h}`}>
                      {targets.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                    </Select>
                  </div>
                ))}
              </div>
              {!hasPhone && <p style={{ ...muted, color: '#F59E0B' }}>Ligue pelo menos uma coluna a "Telefone".</p>}
            </>
          )}

          {step === 'assign' && (
            <>
              {funnelVenues.length > 1 && (
                <div style={line}><span>Unidade dos leads</span>
                  <Select value={venueId} onChange={e => setVenueId(e.target.value)}>{funnelVenues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}</Select>
                </div>
              )}
              <div>
                <div style={line}><strong>{stageValues.length ? 'Etapa padrão (linhas sem etapa)' : 'Etapa de entrada'}</strong>{stageSelect(defaultStage, setDefaultStage)}</div>
                {stageValues.map(v => <div key={v} style={line}><span>Etapa no arquivo: {v}</span>{stageSelect(stageOf(v), id => setStageMap(m => ({ ...m, [v]: id })))}</div>)}
              </div>
              <div>
                <div style={line}><strong>{ownerValues.length ? 'Responsável padrão (linhas sem responsável)' : 'Responsável'}</strong>{ownerSelect(defaultOwner, setDefaultOwner)}</div>
                {ownerValues.map(v => <div key={v} style={line}><span>No arquivo: {v}</span>{ownerSelect(ownerIdOf(v), id => setOwnerMap(m => ({ ...m, [v]: id })))}</div>)}
              </div>
              {closerValues.length > 0 && (
                <div>
                  <div style={line}><strong>Especialista</strong><span /></div>
                  {closerValues.map(v => <div key={v} style={line}><span>No arquivo: {v}</span>{ownerSelect(closerIdOf(v), id => setCloserMap(m => ({ ...m, [v]: id })))}</div>)}
                </div>
              )}
            </>
          )}

          {step === 'review' && review && (
            <>
              <p style={{ color: 'var(--adm-text-title)', margin: 0 }}><strong>{review.ready.length}</strong> lead(s) serão criados · <strong>{review.skipped.length}</strong> ficam de fora</p>
              {review.ready.slice(0, 5).map(l => (
                <p key={l.line} style={muted}>
                  {l.name || 'Sem nome'} · {l.phone}{l.linked.length + l.extraPhones.length ? ` · ${l.linked.length + l.extraPhones.length} agregado(s)` : ''}
                  {l.commitments.map(c => ` · ${c.type === 'visit' ? 'Visita' : 'Degustação'} ${c.date.split('-').reverse().join('/')} ${c.time} (${{ completed: 'realizada', scheduled: 'agendada', cancelled: 'cancelada', no_show: 'não compareceu' }[c.status]})`)}
                </p>
              ))}
              {review.ready.some(l => l.commitments.length) && <p style={muted}><strong>{review.ready.reduce((n, l) => n + l.commitments.length, 0)}</strong> visita(s)/degustação(ões) vão para a agenda. Sem situação no arquivo, data passada entra como realizada. Sem horário, entra 12:00.</p>}
              {skippedList(review.skipped)}
              <p style={muted}>Quem ainda não está na base de contatos é cadastrado. Nenhum agente de IA assume nem envia mensagem para os leads importados.</p>
            </>
          )}

          {step === 'running' && review && (
            <>
              <p style={{ color: 'var(--adm-text-title)', margin: 0 }}>Importando {done} de {review.ready.length}. Mantenha esta tela aberta.</p>
              <div style={{ height: 8, borderRadius: 999, background: 'var(--adm-bg-input)' }}>
                <div style={{ height: 8, borderRadius: 999, background: 'var(--adm-accent)', width: `${(done / Math.max(1, review.ready.length)) * 100}%` }} />
              </div>
            </>
          )}

          {step === 'done' && result && review && (
            <>
              <p style={{ color: 'var(--adm-text-title)', margin: 0 }}>
                <strong>{result.created}</strong> lead(s) criados · <strong>{result.contactsCreated}</strong> contato(s) novos · <strong>{result.appointments}</strong> na agenda · {review.skipped.length} pulados · {result.failed.length} aviso(s)
              </p>
              {skippedList([...result.failed, ...review.skipped])}
            </>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '12px 18px', borderTop: '1px solid var(--adm-border)' }}>
          {step === 'map' && <><button type="button" onClick={() => { setStep('file'); setFileName(''); }} style={controlStyle()}>Trocar arquivo</button><button type="button" disabled={!hasPhone} onClick={() => setStep('assign')} style={controlStyle(true)}>Continuar</button></>}
          {step === 'assign' && <><button type="button" onClick={() => setStep('map')} style={controlStyle()}>Voltar</button><button type="button" disabled={busy || !venueId || !defaultStage} onClick={() => void conferir()} style={controlStyle(true)}>{busy ? 'Conferindo...' : 'Conferir'}</button></>}
          {step === 'review' && <><button type="button" onClick={() => setStep('assign')} style={controlStyle()}>Voltar</button><button type="button" disabled={!review?.ready.length} onClick={() => void run()} style={controlStyle(true)}>Importar {review?.ready.length} lead(s)</button></>}
          {step === 'running' && <button type="button" onClick={() => { stop.current = true; }} style={controlStyle()}>Parar</button>}
          {step === 'done' && <button type="button" onClick={onClose} style={controlStyle(true)}>Concluir</button>}
        </div>
      </div>
    </div>,
    document.body,
  );
};
