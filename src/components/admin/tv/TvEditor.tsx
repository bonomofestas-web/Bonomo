import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ChevronLeft, ChevronRight, Play, Plus, Repeat, Save, Square, Trash2, Upload, Volume2, X } from 'lucide-react';
import { Checkbox, MultiSelect, Select, Switch } from '../../ui';
import { cloudflareR2Service } from '../../../lib/cloudflareR2';
import { useAdminState } from '../../../context/AdminStateContext';
import { tvService, type TvMedia, type TvScreen } from '../../../services/tvService';
import { TV_COLS, TV_FILL_STEPS, TV_MAX_MEDIA_SECONDS, TV_ROWS, fillId, type TvFill, type TvAlertKey, type TvBlock, type TvData, type TvPeriod, type TvChart, type TvRules, type TvSlide, type TvSoundId, type TvWaiting } from '../../../types/tv';
import { BLOCK_LABEL, chartOptions, TvBlockContent, blockStyle } from './TvBlocks';
import { TvStage, type TvStageHandle } from './TvStage';
import { SOUND_LABEL, playAlertSound } from './tvSounds';
import { BLOCK_OPTIONS, SLIDE_TEMPLATES, newSlide } from './tvTemplates';
import { TvBlockPicker } from './TvBlockPicker';
import './tv.css';

const ALERT_LABEL: Record<TvAlertKey, string> = {
  sale: 'Venda realizada',
  tasting: 'Degustação marcada',
  visit: 'Visita agendada',
  new_lead: 'Nova oportunidade (lead)',
  waiting: 'Lead sem resposta',
  fill: 'Degustação enchendo',
};

const card: React.CSSProperties = {
  background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 12, padding: 16,
  display: 'flex', flexDirection: 'column', gap: 12,
};
const input: React.CSSProperties = {
  background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: 8, padding: '8px 10px',
  color: 'var(--adm-text-title)', fontSize: '0.85rem', width: '100%', boxSizing: 'border-box',
};
export const tvButton: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 12px', borderRadius: 8, cursor: 'pointer',
  background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', color: 'var(--adm-text-title)', fontSize: '0.82rem', fontWeight: 600,
};
export const tvPrimary: React.CSSProperties = { ...tvButton, background: '#0284a8', borderColor: '#0284a8', color: '#fff' };
const label: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.74rem', color: 'var(--adm-text-muted)', fontWeight: 600 };

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/** Meses (12 para tras, 2 para frente) ou semanas (12 para tras, 4 para frente) que podem ser fixados. */
const periodChoices = (mode: 'month' | 'week') => {
  const now = new Date();
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const short = (d: Date) => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  if (mode === 'month') {
    return Array.from({ length: 15 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() + 2 - i, 1);
      return { value: iso(d).slice(0, 7), label: d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }) };
    });
  }
  const monday = now.getDate() - ((now.getDay() + 6) % 7);
  return Array.from({ length: 17 }, (_, i) => {
    const start = new Date(now.getFullYear(), now.getMonth(), monday + (4 - i) * 7);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    return { value: iso(start), label: `Semana de ${short(start)} a ${short(end)}` };
  });
};

export const TvEditor: React.FC<{
  screen: TvScreen;
  venues: Array<{ id: string; name: string }>;
  onBack: () => void;
  onSave: (screen: TvScreen) => Promise<void>;
}> = ({ screen, venues, onBack, onSave }) => {
  const { funnels } = useAdminState();
  const [draft, setDraft] = useState(screen);
  const [slideId, setSlideId] = useState(screen.slides[0]?.id || '');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [preview, setPreview] = useState<{ data: TvData | null; waiting: TvWaiting[]; fills: TvFill[] }>({ data: null, waiting: [], fills: [] });
  const [testing, setTesting] = useState<TvAlertKey | 'screen' | null>(null);
  // null = fechado; 'add' = quadro novo; id = trocar o conteudo daquele quadro
  const [picker, setPicker] = useState<string | null>(null);
  const [media, setMedia] = useState<TvMedia[]>([]);
  const stopSound = useRef<() => void>(() => {});
  const gridRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<TvStageHandle>(null);

  const slide: TvSlide | undefined = draft.slides.find(x => x.id === slideId) || draft.slides[0];
  const slideIndex = draft.slides.findIndex(x => x.id === slide?.id);
  const blocks = slide?.blocks || [];
  const selected = blocks.find(b => b.id === selectedId);

  const set = (patch: Partial<TvScreen>) => { setSaved(false); setDraft(d => ({ ...d, ...patch })); };
  const setRules = (patch: Partial<TvRules>) => { setSaved(false); setDraft(d => ({ ...d, rules: { ...d.rules, ...patch } })); };
  const setSlide = (patch: Partial<TvSlide> | ((s: TvSlide) => Partial<TvSlide>)) => {
    setSaved(false);
    setDraft(d => ({ ...d, slides: d.slides.map(x => (x.id === slide?.id ? { ...x, ...(typeof patch === 'function' ? patch(x) : patch) } : x)) }));
  };
  const setBlock = (id: string, patch: Partial<TvBlock>) =>
    setSlide(x => ({ blocks: x.blocks.map(b => (b.id === id ? { ...b, ...patch } : b)) }));
  const setConfig = (patch: TvBlock['config']) => selected && setBlock(selected.id, { config: { ...selected.config, ...patch } });

  // Numeros reais na pre-visualizacao (mesmo calculo do link externo)
  const dataKey = JSON.stringify([draft.venueIds, draft.rules.periodMode, draft.rules.periodRef, draft.rules.showValues, draft.rules.showClientNames, draft.rules.excludedFunnelIds, draft.slides.flatMap(x => x.blocks.map(b => `${b.type}:${b.config.funnelId || ''}:${(b.config.venueIds || []).join('+')}`))]);
  useEffect(() => {
    const t = window.setTimeout(() => {
      tvService.preview(draft.venueIds, draft.slides, draft.rules)
        .then(r => { setPreview(r); setError(''); })
        .catch(err => setError(err instanceof Error ? err.message : 'Não foi possível carregar os números.'));
    }, 600);
    return () => window.clearTimeout(t);
  }, [dataKey]);

  // abriu pelo botao "Testar": dispara o aviso escolhido
  useEffect(() => {
    if (!testing || testing === 'screen') return;
    const t = window.setTimeout(() => stageRef.current?.test(testing), 150);
    return () => window.clearTimeout(t);
  }, [testing]);

  const addSlide = (template: string) => {
    const next = newSlide(template);
    set({ slides: [...draft.slides, next] });
    setSlideId(next.id);
    setSelectedId(null);
  };

  const moveSlide = (delta: number) => {
    const to = slideIndex + delta;
    if (to < 0 || to >= draft.slides.length) return;
    const slides = [...draft.slides];
    [slides[slideIndex], slides[to]] = [slides[to], slides[slideIndex]];
    set({ slides });
  };

  const pickBlock = (option: (typeof BLOCK_OPTIONS)[number]) => {
    if (picker === 'add') {
      const id = `${option.type}-${Date.now()}`;
      setSlide(x => ({ blocks: [...x.blocks, { id, type: option.type, x: 0, y: 0, w: 4, h: 3, config: { ...option.config } }] }));
      setSelectedId(id);
    } else if (picker) {
      setBlock(picker, { type: option.type, config: { ...option.config } });
    }
    setPicker(null);
  };

  // Biblioteca de audios da conta
  useEffect(() => {
    tvService.listMedia(draft.masterId).then(setMedia).catch(err => setError(err.message));
    return () => stopSound.current();
  }, [draft.masterId]);

  const listen = (rule: Parameters<typeof playAlertSound>[0]) => {
    stopSound.current();
    stopSound.current = playAlertSound(rule);
  };

  const addMedia = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 30 * 1024 * 1024) { setError('Arquivo muito grande. O limite é 30 MB.'); return; }
    setBusy('media');
    setError('');
    try {
      const duration = await new Promise<number | undefined>(resolve => {
        const probe = new Audio(URL.createObjectURL(file));
        probe.onloadedmetadata = () => resolve(Number.isFinite(probe.duration) ? probe.duration : undefined);
        probe.onerror = () => resolve(undefined);
      });
      const url = await cloudflareR2Service.uploadFile(file, 'tv');
      const saved = await tvService.addMedia(draft.masterId, { name: file.name.replace(/\.[^.]+$/, ''), url, duration });
      setMedia(list => [saved, ...list]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao guardar o áudio.');
    } finally {
      setBusy(null);
    }
  };

  const removeMedia = async (m: TvMedia) => {
    if (!window.confirm(`Tirar "${m.name}" da biblioteca? As telas que já usam este áudio continuam tocando.`)) return;
    try {
      await tvService.deleteMedia(draft.masterId, m.id);
      setMedia(list => list.filter(x => x.id !== m.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível excluir.');
    }
  };

  const unitFunnels = funnels.filter(f => !f.venueId || draft.venueIds.includes(f.venueId));

  // Arrastar (mover) e puxar o canto (redimensionar), encaixando na grade
  const startDrag = (e: React.PointerEvent, block: TvBlock, mode: 'move' | 'resize') => {
    e.preventDefault();
    e.stopPropagation();
    setSelectedId(block.id);
    const rect = gridRef.current!.getBoundingClientRect();
    const cw = rect.width / TV_COLS;
    const ch = rect.height / TV_ROWS;
    const origin = { x: e.clientX, y: e.clientY };
    const move = (ev: PointerEvent) => {
      const dx = Math.round((ev.clientX - origin.x) / cw);
      const dy = Math.round((ev.clientY - origin.y) / ch);
      setBlock(block.id, mode === 'move'
        ? { x: clamp(block.x + dx, 0, TV_COLS - block.w), y: clamp(block.y + dy, 0, TV_ROWS - block.h) }
        : { w: clamp(block.w + dx, 2, TV_COLS - block.x), h: clamp(block.h + dy, 2, TV_ROWS - block.y) });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const upload = async (file: File | undefined, key: string, apply: (url: string) => void) => {
    if (!file) return;
    if (file.size > 30 * 1024 * 1024) { setError('Arquivo muito grande. O limite é 30 MB.'); return; }
    setBusy(key);
    setError('');
    try {
      apply(await cloudflareR2Service.uploadFile(file, 'tv'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao enviar o arquivo.');
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (!draft.venueIds.length) { setError('Escolha ao menos uma unidade.'); return; }
    setBusy('save');
    setError('');
    try {
      await onSave({ ...draft, name: draft.name.trim() || 'Tela sem nome' });
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button style={tvButton} onClick={onBack}><ArrowLeft size={15} /> Voltar</button>
        <input style={{ ...input, maxWidth: 260, fontWeight: 700 }} value={draft.name} onChange={e => set({ name: e.target.value })} aria-label="Nome da tela" />
        <span style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Mostrar dados de</span>
        <Select value={draft.rules.periodMode} aria-label="Mês ou semana" onChange={e => setRules({ periodMode: e.target.value as 'month' | 'week', periodRef: '' })}>
          <option value="month">Mês</option>
          <option value="week">Semana</option>
        </Select>
        <Select value={draft.rules.periodRef || 'current'} aria-label="Qual período" onChange={e => setRules({ periodRef: e.target.value === 'current' ? '' : e.target.value })}>
          <option value="current">{draft.rules.periodMode === 'week' ? 'Semana atual (vira sozinha)' : 'Mês atual (vira sozinho)'}</option>
          {periodChoices(draft.rules.periodMode).map(p => <option key={p.value} value={p.value}>{p.label}</option>)}
        </Select>
        <div style={{ flex: 1 }} />
        <button style={tvButton} onClick={() => setTesting('screen')}><Play size={15} /> Ver em tela cheia</button>
        <button style={tvPrimary} onClick={save} disabled={busy !== null}>
          <Save size={15} /> {busy === 'save' ? 'Salvando...' : saved ? 'Salvo' : 'Salvar'}
        </button>
      </div>
      {error && <div style={{ color: '#ef4444', fontSize: '0.82rem' }}>{error}</div>}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {draft.slides.map((x, i) => (
          <button key={x.id} style={x.id === slide?.id ? tvPrimary : tvButton} onClick={() => { setSlideId(x.id); setSelectedId(null); }}>
            {i + 1}. {x.name}
          </button>
        ))}
        <Select value="" placeholder="Novo slide" aria-label="Novo slide" onChange={e => e.target.value && addSlide(e.target.value)}>
          {Object.entries(SLIDE_TEMPLATES).map(([id, t]) => <option key={id} value={id}>{t.label}</option>)}
        </Select>
      </div>

      {slide && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input style={{ ...input, maxWidth: 220 }} value={slide.name} onChange={e => setSlide({ name: e.target.value })} aria-label="Nome do slide" />
          <input style={{ ...input, width: 80 }} type="number" min={5} value={slide.seconds} onChange={e => setSlide({ seconds: Number(e.target.value) })} aria-label="Segundos deste slide" />
          <span style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>segundos</span>
          <button style={tvButton} onClick={() => moveSlide(-1)} disabled={slideIndex === 0} aria-label="Mover slide para antes"><ChevronLeft size={15} /></button>
          <button style={tvButton} onClick={() => moveSlide(1)} disabled={slideIndex === draft.slides.length - 1} aria-label="Mover slide para depois"><ChevronRight size={15} /></button>
          <button
            style={{ ...tvButton, color: '#ef4444' }}
            disabled={draft.slides.length < 2}
            onClick={() => {
              if (!window.confirm(`Excluir o slide "${slide.name}"?`)) return;
              set({ slides: draft.slides.filter(x => x.id !== slide.id) });
              setSlideId(draft.slides.find(x => x.id !== slide.id)?.id || '');
              setSelectedId(null);
            }}
          ><Trash2 size={15} /> Excluir slide</button>
          <div style={{ flex: 1 }} />
          <button style={tvPrimary} onClick={() => setPicker('add')}><Plus size={15} /> Adicionar quadro</button>
        </div>
      )}

      <div
        ref={gridRef}
        className="tv-root"
        data-theme={draft.theme}
        style={{ width: '100%', maxWidth: 1200, aspectRatio: '16 / 9', alignSelf: 'center', padding: 8, borderRadius: 12, boxSizing: 'border-box', touchAction: 'none' }}
        onPointerDown={() => setSelectedId(null)}
      >
        <div className="tv-grid">
          {blocks.map(b => (
            <div
              key={b.id}
              className="tv-block"
              style={{ ...blockStyle(b), cursor: 'move', outline: b.id === selectedId ? '2px solid var(--tv-accent)' : undefined }}
              onPointerDown={e => startDrag(e, b, 'move')}
            >
              <TvBlockContent block={b} data={preview.data} waiting={preview.waiting} rules={draft.rules} />
              {b.id === selectedId && (
                <button
                  onPointerDown={ev => ev.stopPropagation()}
                  onClick={() => setPicker(b.id)}
                  style={{ ...tvPrimary, position: 'absolute', top: 6, right: 6, zIndex: 2 }}
                ><Repeat size={14} /> Trocar</button>
              )}
              <div
                onPointerDown={e => startDrag(e, b, 'resize')}
                title="Redimensionar"
                style={{ position: 'absolute', right: 0, bottom: 0, width: 18, height: 18, cursor: 'nwse-resize', borderRight: '3px solid var(--tv-accent)', borderBottom: '3px solid var(--tv-accent)', borderBottomRightRadius: 12 }}
              />
            </div>
          ))}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14, alignItems: 'start' }}>
        <div style={card}>
          <strong style={{ color: 'var(--adm-text-title)' }}>Bloco selecionado</strong>
          {!selected && <span style={{ fontSize: '0.82rem', color: 'var(--adm-text-muted)' }}>Clique em um bloco para ajustar. Arraste para mover, puxe o canto para redimensionar.</span>}
          {selected && (
            <>
              <button style={{ ...tvPrimary, alignSelf: 'flex-start' }} onClick={() => setPicker(selected.id)}><Repeat size={15} /> Trocar o que aparece</button>
              {draft.venueIds.length > 1 && !['image', 'clock', 'text', 'waiting'].includes(selected.type) && (
                <div style={label}>Unidades deste bloco
                  <MultiSelect
                    label="Unidades"
                    allLabel="Todas da tela"
                    options={draft.venueIds.map(id => ({ id, label: venues.find(v => v.id === id)?.name || 'Unidade' }))}
                    value={(selected.config.venueIds || []).filter(id => draft.venueIds.includes(id))}
                    onChange={ids => setConfig({ venueIds: ids.length === draft.venueIds.length ? undefined : ids })}
                  />
                  <span style={{ fontSize: '0.72rem', color: 'var(--adm-text-muted)' }}>Deixe em "Todas da tela" para somar tudo, ou escolha uma unidade para este bloco mostrar só ela.</span>
                </div>
              )}
              {selected.type !== 'image' && selected.type !== 'clock' && (
                <label style={label}>Título
                  <input style={input} value={selected.config.title ?? BLOCK_LABEL[selected.type]} onChange={e => setConfig({ title: e.target.value })} />
                </label>
              )}
              {selected.type === 'goal' && (
                <label style={label}>Meta
                  <Select value={selected.config.metric || 'closings'} onChange={e => setConfig({ metric: e.target.value as 'revenue' | 'closings' })}>
                    <option value="closings">Fechamentos</option>
                    <option value="revenue">Faturamento</option>
                  </Select>
                </label>
              )}
              {chartOptions(selected.type).length > 0 && (
                <label style={label}>Tipo de gráfico
                  <Select value={selected.config.chart || chartOptions(selected.type)[0].value} onChange={e => setConfig({ chart: e.target.value as TvChart })}>
                    {chartOptions(selected.type).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </Select>
                </label>
              )}
              {selected.type === 'ranking' && (
                <label style={label}>Pódio de
                  <Select value={selected.config.role || 'closer'} onChange={e => setConfig({ role: e.target.value as 'closer' | 'sdr' })}>
                    <option value="closer">Vendas (Closer)</option>
                    <option value="sdr">Agendamentos (SDR)</option>
                  </Select>
                </label>
              )}
              {(selected.type === 'intake' || selected.type === 'journey') && (
                <label style={label}>Leads que entraram
                  <Select value={selected.config.period || 'month'} onChange={e => setConfig({ period: e.target.value as TvPeriod })}>
                    <option value="month">Período da tela</option>
                    <option value="today">Hoje</option>
                    <option value="week">Semana atual</option>
                    <option value="quarter">Últimos 90 dias</option>
                  </Select>
                </label>
              )}
              {selected.type === 'tastingDates' && (
                <label style={label}>Vagas por data (vazio usa a agenda da unidade)
                  <input style={input} type="number" min={1} value={selected.config.capacity || ''} onChange={e => setConfig({ capacity: Number(e.target.value) || undefined })} />
                </label>
              )}
              {selected.type === 'numbers' && (
                <label style={label}>Período
                  <Select value={selected.config.period || 'month'} onChange={e => setConfig({ period: e.target.value as 'today' | 'week' | 'month' })}>
                    <option value="month">Período da tela</option>
                    <option value="today">Hoje</option>
                    <option value="week">Semana atual</option>
                  </Select>
                </label>
              )}
              {selected.type === 'funnel' && (
                <label style={label}>Funil
                  <Select value={selected.config.funnelId || ''} placeholder="Escolha o funil" onChange={e => setConfig({ funnelId: e.target.value })}>
                    {unitFunnels.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                  </Select>
                </label>
              )}
              {selected.type === 'text' && (
                <label style={label}>Recado
                  <textarea style={{ ...input, minHeight: 90, resize: 'vertical' }} value={selected.config.text || ''} onChange={e => setConfig({ text: e.target.value })} />
                </label>
              )}
              {selected.type === 'image' && (
                <label style={{ ...tvButton, alignSelf: 'flex-start' }}>
                  <Upload size={15} /> {busy === 'image' ? 'Enviando...' : 'Enviar imagem'}
                  <input type="file" accept="image/*" hidden onChange={e => void upload(e.target.files?.[0], 'image', url => setConfig({ imageUrl: url }))} />
                </label>
              )}
              <button style={{ ...tvButton, alignSelf: 'flex-start', color: '#ef4444' }} onClick={() => { setSlide({ blocks: blocks.filter(b => b.id !== selected.id) }); setSelectedId(null); }}>
                <Trash2 size={15} /> Remover bloco
              </button>
            </>
          )}
        </div>

        <div style={card}>
          <strong style={{ color: 'var(--adm-text-title)' }}>Tela</strong>
          <div style={label}>Unidade desta tela (marque mais de uma para uma TV unificada)
            {venues.map(v => (
              <Checkbox
                key={v.id}
                checked={draft.venueIds.includes(v.id)}
                onChange={e => set({ venueIds: e.target.checked ? [...draft.venueIds, v.id] : draft.venueIds.filter(id => id !== v.id) })}
                label={v.name}
              />
            ))}
          </div>
          {unitFunnels.length > 0 && (
            <div style={label}>Funis que contam nos números
              {unitFunnels.map(f => (
                <Checkbox
                  key={f.id}
                  checked={!draft.rules.excludedFunnelIds.includes(f.id)}
                  onChange={e => setRules({ excludedFunnelIds: e.target.checked ? draft.rules.excludedFunnelIds.filter(id => id !== f.id) : [...draft.rules.excludedFunnelIds, f.id] })}
                  label={draft.venueIds.length > 1 && f.venueId ? `${f.name} · ${venues.find(v => v.id === f.venueId)?.name || ''}` : f.name}
                />
              ))}
              <span style={{ fontWeight: 500 }}>Desmarque os de pós-venda ou base antiga: os leads deles não entram na entrada, no time, no pódio nem nos avisos. Vendas e meta continuam vindo dos contratos.</span>
            </div>
          )}
          <label style={label}>Fundo
            <Select value={draft.theme} onChange={e => set({ theme: e.target.value as 'dark' | 'light' })}>
              <option value="dark">Escuro</option>
              <option value="light">Claro</option>
            </Select>
          </label>
          <Switch checked={draft.rules.showValues} onChange={e => setRules({ showValues: e.target.checked })} label="Mostrar valores em R$" />
          <Switch checked={draft.rules.showClientNames} onChange={e => setRules({ showClientNames: e.target.checked })} label="Mostrar nome completo do cliente" />
          <div style={label}>Música de fundo (opcional)
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <label style={tvButton}>
                <Upload size={15} /> {busy === 'music' ? 'Enviando...' : draft.audioUrl ? 'Trocar música' : 'Importar música'}
                <input type="file" accept="audio/*" hidden onChange={e => void upload(e.target.files?.[0], 'music', url => set({ audioUrl: url }))} />
              </label>
              {draft.audioUrl && <button style={tvButton} onClick={() => set({ audioUrl: undefined })}><Trash2 size={15} /> Remover</button>}
            </div>
            {draft.audioUrl && <audio controls src={draft.audioUrl} style={{ width: '100%' }} />}
          </div>
          <label style={label}>Volume da música: {draft.audioVolume}%
            <input type="range" min={0} max={100} value={draft.audioVolume} onChange={e => set({ audioVolume: Number(e.target.value) })} />
          </label>
        </div>

        <div style={card}>
          <strong style={{ color: 'var(--adm-text-title)' }}>Meus áudios</strong>
          <span style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>Ficam guardados para usar em qualquer aviso e tela. Música longa toca só os primeiros {TV_MAX_MEDIA_SECONDS} segundos.</span>
          <label style={{ ...tvPrimary, alignSelf: 'flex-start' }}>
            <Upload size={15} /> {busy === 'media' ? 'Enviando...' : 'Enviar áudio'}
            <input type="file" accept="audio/*,video/mp4" hidden onChange={e => { void addMedia(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          {media.map(m => (
            <div key={m.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.82rem', color: 'var(--adm-text-title)' }}>
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.name}</span>
              <button style={tvButton} onClick={() => listen({ sound: 'custom', soundUrl: m.url })} aria-label={`Ouvir ${m.name}`} title="Ouvir"><Volume2 size={15} /></button>
              <button style={tvButton} onClick={() => stopSound.current()} aria-label="Parar" title="Parar"><Square size={13} /></button>
              <button style={{ ...tvButton, color: '#ef4444' }} onClick={() => void removeMedia(m)} aria-label={`Excluir ${m.name}`} title="Excluir"><Trash2 size={15} /></button>
            </div>
          ))}
        </div>

        <div style={card}>
          <strong style={{ color: 'var(--adm-text-title)' }}>Avisos</strong>
          <span style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>Aparecem por cima de qualquer slide. "Testar" mostra como fica, sem gravar nada.</span>
          {(Object.keys(ALERT_LABEL) as TvAlertKey[]).map(key => {
            const cfg = draft.rules.alerts[key];
            const patch = (p: Partial<typeof cfg>) => setRules({ alerts: { ...draft.rules.alerts, [key]: { ...cfg, ...p } } });
            return (
              <div key={key} style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingBottom: 10, borderBottom: '1px solid var(--adm-border)', fontSize: '0.82rem', color: 'var(--adm-text-title)' }}>
                <Switch checked={cfg.enabled} onChange={e => patch({ enabled: e.target.checked })} label={ALERT_LABEL[key]} />
                {cfg.enabled && (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <Select
                      value={cfg.sound === 'custom' ? `media:${cfg.soundUrl || ''}` : cfg.sound}
                      aria-label={`Som de ${ALERT_LABEL[key]}`}
                      onChange={e => {
                        const value = e.target.value;
                        if (!value.startsWith('media:')) { patch({ sound: value as TvSoundId, soundUrl: undefined, soundName: undefined }); return; }
                        const m = media.find(x => `media:${x.url}` === value);
                        if (!m) return;
                        // o aviso fica na tela o tempo do audio, ate o limite
                        patch({ sound: 'custom', soundUrl: m.url, soundName: m.name, seconds: Math.max(3, Math.min(TV_MAX_MEDIA_SECONDS, Math.ceil(m.duration || TV_MAX_MEDIA_SECONDS))) });
                      }}
                    >
                      {media.map(m => <option key={m.id} value={`media:${m.url}`}>{m.name}</option>)}
                      {cfg.sound === 'custom' && !media.some(m => m.url === cfg.soundUrl) && <option value={`media:${cfg.soundUrl || ''}`}>{cfg.soundName || 'Meu áudio'}</option>}
                      {(Object.keys(SOUND_LABEL) as TvSoundId[]).filter(id => id !== 'custom').map(id => <option key={id} value={id}>{SOUND_LABEL[id]}</option>)}
                    </Select>
                    <button style={tvButton} onClick={() => listen(cfg)} aria-label="Ouvir o som" title="Ouvir"><Volume2 size={15} /></button>
                    <input style={{ ...input, width: 70 }} type="number" min={3} max={cfg.sound === 'custom' ? TV_MAX_MEDIA_SECONDS : 120} value={cfg.seconds} onChange={e => patch({ seconds: Number(e.target.value) })} aria-label={`Segundos do aviso ${ALERT_LABEL[key]}`} title="Segundos na tela" />
                    <button style={tvButton} onClick={() => setTesting(key)}><Play size={14} /> Testar</button>
                  </div>
                )}
                {key === 'fill' && cfg.enabled && (
                  <>
                    <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span style={{ color: 'var(--adm-text-muted)' }}>Avisar em</span>
                      {TV_FILL_STEPS.map(step => (
                        <Checkbox
                          key={step}
                          checked={draft.rules.fillSteps.includes(step)}
                          onChange={ev => setRules({ fillSteps: ev.target.checked ? [...draft.rules.fillSteps, step] : draft.rules.fillSteps.filter(x => x !== step) })}
                          label={`${step}%`}
                        />
                      ))}
                    </div>
                    <Checkbox checked={draft.rules.fillAll} onChange={ev => setRules({ fillAll: ev.target.checked })} label="Todas as próximas datas" />
                    {!draft.rules.fillAll && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
                        <span style={{ color: 'var(--adm-text-muted)' }}>Marque as datas que ficam no radar</span>
                        {preview.fills.map(f => (
                          <Checkbox
                            key={fillId(f)}
                            checked={draft.rules.fillDates.includes(fillId(f))}
                            onChange={ev => setRules({ fillDates: ev.target.checked ? [...draft.rules.fillDates, fillId(f)] : draft.rules.fillDates.filter(x => x !== fillId(f)) })}
                            label={`${new Date(`${f.date}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' })} · ${f.families} de ${f.capacity}${draft.venueIds.length > 1 ? ` · ${f.venue}` : ''}`}
                          />
                        ))}
                      </div>
                    )}
                    {!preview.fills.length && <span style={{ color: '#f59e0b' }}>Nenhuma data com horários definidos na agenda de degustação destas unidades.</span>}
                  </>
                )}
              </div>
            );
          })}
          <label style={label}>Alertar lead sem resposta após (minutos)
            <input style={input} type="number" min={1} value={draft.rules.waitingMinutes} onChange={e => setRules({ waitingMinutes: Math.max(1, Number(e.target.value)) })} />
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <label style={{ ...label, flex: 1 }}>Alertar das
              <input style={input} type="time" value={draft.rules.waitingStart} onChange={e => setRules({ waitingStart: e.target.value })} />
            </label>
            <label style={{ ...label, flex: 1 }}>até
              <input style={input} type="time" value={draft.rules.waitingEnd} onChange={e => setRules({ waitingEnd: e.target.value })} />
            </label>
          </div>
        </div>
      </div>

      {picker && <TvBlockPicker current={blocks.find(b => b.id === picker)} onPick={pickBlock} onClose={() => setPicker(null)} />}

      {testing && createPortal(
        <TvStage
          ref={stageRef}
          screen={draft}
          data={preview.data}
          waiting={testing === 'screen' ? preview.waiting : []}
          controls={(
            <>
              {(Object.keys(ALERT_LABEL) as TvAlertKey[]).filter(k => draft.rules.alerts[k].enabled).map(k => (
                <button key={k} className="tv-btn" onClick={() => stageRef.current?.test(k)}>{ALERT_LABEL[k]}</button>
              ))}
              <button className="tv-btn" onClick={() => setTesting(null)}><X size={15} /> Fechar</button>
            </>
          )}
        />,
        document.body,
      )}
    </div>
  );
};
