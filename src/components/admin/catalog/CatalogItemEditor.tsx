import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Boxes, Check, FileText, HandCoins, Image as ImageIcon, Info, ListChecks, Lock, Plus, Rocket, Send, Sliders, Sparkles, Tag, Trash2, Upload, Wrench, X, Paperclip } from 'lucide-react';
import { productCatalogService, type CatalogFile, type CatalogFileRole, type CatalogItem } from '../../../services/productCatalogService';
import type { CatalogArea } from '../../../utils/accessPermissions';
import { DateField, MoneyField, MultiSelect, Select } from '../../ui';
import { useAdminState } from '../../../context/AdminStateContext';
import { money, publishProblem, deleteQuestion, isVideo, MAX_VIDEO_MB } from './catalogFormat';

type Draft = Partial<CatalogItem> & { includesText: string; excludesText: string };

const lines = (t: string) => t.split('\n').map(s => s.trim()).filter(Boolean);

const STEPS = [
  { title: 'Básico', hint: 'O que é e quem vende', Icon: Tag },
  { title: 'Detalhes', hint: 'O que o cliente leva', Icon: ListChecks },
  { title: 'Fotos e vídeos', hint: 'A cara do item', Icon: ImageIcon },
  { title: 'Preço', hint: 'Quanto custa', Icon: HandCoins },
  { title: 'Arquivos', hint: 'Materiais e o que pode ir ao cliente', Icon: Paperclip },
  { title: 'Publicar', hint: 'Conferir e salvar', Icon: Rocket },
];

/** Lista montada item a item: escreve e aperta Enter. */
const ListInput: React.FC<{ value: string; onChange(v: string): void; placeholder: string; ok?: boolean }> = ({ value, onChange, placeholder, ok }) => {
  const [text, setText] = useState('');
  const items = lines(value);
  const add = () => { if (!text.trim()) return; onChange([...items, ...lines(text)].join('\n')); setText(''); };
  return (
    <div className="pc-listbox">
      {items.map((t, i) => (
        <div key={i} className="pc-listrow">
          {ok ? <Check size={15} color="#10b981" /> : <X size={15} color="#ef4444" />}
          <span>{t}</span>
          <button type="button" aria-label={`Tirar ${t}`} onClick={() => onChange(items.filter((_, n) => n !== i).join('\n'))}><X size={13} /></button>
        </div>
      ))}
      <div className="pc-bar" style={{ flexWrap: 'nowrap' }}>
        <input className="pc-input pc-grow" value={text} placeholder={placeholder} onChange={e => setText(e.target.value)} onBlur={add}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
        <button type="button" className="pc-btn icon" aria-label="Adicionar" onClick={add}><Plus size={15} /></button>
      </div>
    </div>
  );
};

const Choice: React.FC<{ on: boolean; onClick(): void; icon: React.ReactNode; title: string; text: string; disabled?: boolean }> = ({ on, onClick, icon, title, text, disabled }) => (
  <button type="button" className={`pc-choice${on ? ' on' : ''}`} aria-pressed={on} disabled={disabled} onClick={onClick}>
    <span className="pc-choice-icon">{icon}</span>
    <span><strong>{title}</strong><small>{text}</small></span>
    {on && <Check size={18} className="pc-choice-check" />}
  </button>
);

/** Área de envio: clicar ou arrastar os arquivos. */
const Drop: React.FC<{ label: string; hint: string; accept: string; multiple?: boolean; onFiles(list: FileList | null): void }> = ({ label, hint, accept, multiple = true, onFiles }) => {
  const [over, setOver] = useState(false);
  return (
    <label className={`pc-drop${over ? ' over' : ''}`} onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={e => { e.preventDefault(); setOver(false); onFiles(e.dataTransfer.files); }}>
      <Upload size={20} /><strong>{label}</strong><small>{hint}</small>
      <input type="file" hidden accept={accept} multiple={multiple} onChange={e => { onFiles(e.target.files); e.target.value = ''; }} />
    </label>
  );
};

export const CatalogItemEditor: React.FC<{
  id: string | null; area: CatalogArea; masterId: string; defaultVenueId: string; categories: string[];
  venues: Array<{ id: string; name: string }>;
  onCancel(): void; onSaved(id: string): void; onDeleted(): void;
}> = ({ id, area, masterId, defaultVenueId, categories, venues, onCancel, onSaved, onDeleted }) => {
  const [draft, setDraft] = useState<Draft | null>(id ? null : {
    venue_id: defaultVenueId || (venues.length === 1 ? venues[0].id : ''), area, kind: 'servico', name: '', price_mode: 'fixo',
    status: 'rascunho', faq: [], includesText: '', excludesText: '',
  });
  const [files, setFiles] = useState<CatalogFile[]>([]);
  const [savedStatus, setSavedStatus] = useState('rascunho');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(0);
  const { funnels } = useAdminState();
  const [error, setError] = useState('');
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!id) return;
    productCatalogService.get(masterId, id)
      .then(({ item, files: list }) => {
        setDraft({ ...item, includesText: item.includes.join('\n'), excludesText: item.excludes.join('\n') });
        setSavedStatus(item.status);
        setFiles(list);
      })
      .catch(e => setError(e?.message || 'Não foi possível abrir o item.'));
  }, [id, masterId]);

  if (!draft) return <div className="pc-page"><p className="pc-muted">{error || 'Carregando...'}</p></div>;

  const set = (patch: Partial<Draft>) => setDraft(d => ({ ...d!, ...patch }));
  const setFile = (url: string, patch: Partial<CatalogFile>) => setFiles(list => list.map(f => (f.url === url ? { ...f, ...patch } : f)));
  const removeFile = (url: string) => setFiles(list => list.filter(f => f.url !== url));

  const upload = async (list: FileList | null, role: CatalogFileRole) => {
    if (!list?.length) return;
    setError('');
    for (const file of Array.from(list)) {
      setUploading(n => n + 1);
      try {
        const done = await productCatalogService.upload(masterId, file, role);
        setFiles(prev => [...(role === 'capa' ? prev.filter(f => f.role !== 'capa') : prev), done]);
      } catch (e: any) {
        setError(`Não foi possível enviar ${file.name}: ${e?.message || 'erro no envio'}`);
      } finally {
        setUploading(n => n - 1);
      }
    }
  };

  const save = async (status: CatalogItem['status']) => {
    if (!draft.venue_id) { setStep(0); setError('Escolha o negócio.'); return; }
    if (!draft.name?.trim()) { setStep(0); setError('Informe o nome.'); return; }
    const problem = status === 'publicado' ? publishProblem(draft, files) : '';
    if (problem) { setStep(3); setError(problem); return; }
    setBusy(true); setError('');
    try {
      const { includesText, excludesText, ...item } = draft;
      onSaved(await productCatalogService.save(
        { ...item, status, includes: lines(includesText), excludes: lines(excludesText), faq: (draft.faq || []).filter(f => f.q.trim() && f.a.trim()) },
        files,
      ));
    } catch (e: any) {
      setError(e?.message || 'Não foi possível salvar.');
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!id || !window.confirm(deleteQuestion(draft.name || ''))) return;
    setBusy(true);
    try { await productCatalogService.remove(masterId, id); onDeleted(); }
    catch (e: any) { setError(e?.message || 'Não foi possível apagar.'); setBusy(false); }
  };

  const docCard = (f: CatalogFile) => (
    <div className={`pc-doc ${f.sendable ? 'send' : 'internal'}`} key={f.url}>
      <div className="pc-bar" style={{ flexWrap: 'nowrap' }}>
        <FileText size={20} />
        <input className="pc-input pc-grow" value={f.title || ''} onChange={e => setFile(f.url, { title: e.target.value })} placeholder="Título" aria-label="Título do material" />
        <button type="button" className="pc-btn danger icon" aria-label="Remover arquivo" onClick={() => removeFile(f.url)}><Trash2 size={14} /></button>
      </div>
      <span className="pc-muted">{f.file_name}</span>
      <textarea className="pc-input" rows={2} value={f.how_to_use || ''} onChange={e => setFile(f.url, { how_to_use: e.target.value })}
        placeholder="Como usar: o que há neste arquivo e para que serve" aria-label="Como usar" />
      <div className="pc-seg" role="group" aria-label="Este arquivo pode ir ao cliente?">
        <button type="button" className={f.sendable ? '' : 'on internal'} aria-pressed={!f.sendable} onClick={() => setFile(f.url, { sendable: false })}><Lock size={13} />Uso interno</button>
        <button type="button" className={f.sendable ? 'on send' : ''} aria-pressed={Boolean(f.sendable)} onClick={() => setFile(f.url, { sendable: true })}><Send size={13} />Pode enviar ao cliente</button>
      </div>
    </div>
  );

  const field = (label: string, node: React.ReactNode) => <div className="pc-field"><span>{label}</span>{node}</div>;
  const cover = files.find(f => f.role === 'capa');
  const gallery = files.filter(f => f.role === 'galeria');
  const docs = files.filter(f => f.role === 'material' || f.role === 'tabela');
  // pipelines principais do negócio e da área (subfunil acompanha o principal)
  const pipelines = funnels.filter(f => f.venueId === draft.venue_id && !f.parentFunnelId && Boolean(f.isPostSale) === (area === 'pos_venda'));
  const faq = draft.faq || [];
  const published = savedStatus === 'publicado';
  const moneyStyle: React.CSSProperties = { width: '100%', boxSizing: 'border-box', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: 12, padding: '16px 14px', color: 'var(--adm-text-title)', fontSize: '1.4rem', fontWeight: 800 };
  const next = () => {
    if (step === 0 && !draft.name?.trim()) { setError('Informe o nome.'); return; }
    if (step === 0 && !draft.venue_id) { setError('Escolha o negócio.'); return; }
    setError(''); setStep(step + 1);
  };
  const go = (i: number) => { setError(''); setStep(i); };

  const checks = [
    { ok: Boolean(draft.name?.trim() && draft.venue_id), text: 'Nome e negócio', step: 0 },
    { ok: Boolean(draft.description?.trim() || draft.summary?.trim()), text: 'Descrição', step: 1 },
    { ok: Boolean(draft.includesText.trim()), text: 'O que inclui', step: 1 },
    { ok: Boolean(cover), text: 'Foto de capa', step: 2 },
    { ok: draft.price_mode === 'fixo' ? draft.price != null : Boolean(draft.price_text?.trim() || files.some(f => f.role === 'tabela')), text: 'Preço', step: 3 },
    { ok: docs.length > 0, text: 'Arquivos de apoio', step: 4 },
  ];
  const StepIcon = STEPS[step].Icon;

  return (
    <div className="pc-page pc-wizard">
      <div className="pc-bar">
        <button type="button" className="pc-btn" onClick={onCancel}><ArrowLeft size={15} />Sair</button>
        <strong>{id ? draft.name || 'Editar item' : area === 'pos_venda' ? 'Novo item do pós-venda' : 'Novo item comercial'}</strong>
        <div className="pc-bar" style={{ marginLeft: 'auto' }}>
          {id && <button type="button" className="pc-btn danger" disabled={busy} onClick={remove}><Trash2 size={14} />Apagar</button>}
          {id && step < 5 && <button type="button" className="pc-btn" disabled={busy || uploading > 0} onClick={() => save(savedStatus as CatalogItem['status'])}>{busy ? 'Salvando...' : 'Salvar'}</button>}
        </div>
      </div>

      <nav className="pc-steps" aria-label="Etapas">
        {STEPS.map(({ title, Icon }, i) => (
          <button key={title} type="button" className={`pc-step${i === step ? ' on' : ''}${i < step ? ' done' : ''}`} aria-current={i === step ? 'step' : undefined} onClick={() => go(i)}>
            <span>{i < step ? <Check size={15} /> : <Icon size={15} />}</span><b>{title}</b>
          </button>
        ))}
      </nav>

      <div className="pc-panel">
        <header><span><StepIcon size={20} /></span><div><h3>{STEPS[step].title}</h3><p>{STEPS[step].hint}</p></div></header>

        {step === 0 && <>
          <div className="pc-two">
            <Choice on={draft.kind === 'servico'} onClick={() => set({ kind: 'servico' })} icon={<Wrench size={22} />} title="Serviço" text="Festa, pacote, decoração. Não tem estoque." />
            <Choice on={draft.kind === 'produto'} onClick={() => set({ kind: 'produto' })} icon={<Boxes size={22} />} title="Produto" text="Item físico, com estoque que baixa na venda." />
          </div>
          {field('Nome', <input className="pc-input big" autoFocus={!id} value={draft.name || ''} onChange={e => set({ name: e.target.value })} placeholder="Ex.: Festa de 15 Anos Completa" />)}
          <div className="pc-two">
            {field('Negócio', <Select value={draft.venue_id || ''} disabled={Boolean(id)} onChange={e => set({ venue_id: e.target.value })} placeholder="Escolha o negócio">
              {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
            </Select>)}
            {field('Categoria', <><input className="pc-input" list="pc-categories" value={draft.category || ''} onChange={e => set({ category: e.target.value })} placeholder="Ex.: Pacotes, Adicionais" />
              <datalist id="pc-categories">{categories.map(c => <option key={c} value={c} />)}</datalist></>)}
          </div>
          {field('Pipelines que vendem este item', <MultiSelect
            label="Pipelines" allLabel="Todas as pipelines do negócio" options={pipelines.map(f => ({ id: f.id, label: f.name }))} value={draft.funnel_ids || []} onChange={v => set({ funnel_ids: v })} />)}
          {field('Resumo (aparece no cartão)', <input className="pc-input" maxLength={160} value={draft.summary || ''} onChange={e => set({ summary: e.target.value })} placeholder="Uma frase que vende" />)}
        </>}

        {step === 1 && <>
          {field('Descrição completa', <textarea className="pc-input" rows={5} value={draft.description || ''} onChange={e => set({ description: e.target.value })} placeholder="Conte como funciona, para quem é e o que torna especial" />)}
          <div className="pc-two">
            {field('O que inclui', <ListInput ok value={draft.includesText} onChange={v => set({ includesText: v })} placeholder="Escreva e aperte Enter" />)}
            {field('O que não inclui', <ListInput value={draft.excludesText} onChange={v => set({ excludesText: v })} placeholder="Escreva e aperte Enter" />)}
          </div>
        </>}

        {step === 2 && <>
          <div style={{ maxWidth: 520 }}>
            <div className="pc-field"><span>Capa</span>
              {cover
                ? <div className="pc-photo big" style={{ backgroundImage: `url("${cover.url}")` }}><button type="button" className="pc-btn icon danger" aria-label="Remover capa" onClick={() => removeFile(cover.url)}><X size={14} /></button></div>
                : <Drop label="Enviar a capa" hint="Arraste ou clique. Foto deitada fica melhor." accept="image/jpeg,image/png,image/webp" multiple={false} onFiles={l => void upload(l, 'capa')} />}
            </div>
          </div>
          <div className="pc-field"><span>Galeria de fotos e vídeos</span>
            <Drop label="Adicionar fotos e vídeos" hint={`Várias de uma vez. Vídeo MP4 ou MOV até ${MAX_VIDEO_MB} MB. Tudo da galeria pode ir ao cliente.`} accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime" onFiles={l => void upload(l, 'galeria')} />
            {uploading > 0 && <span className="pc-muted">Enviando... vídeos podem demorar alguns minutos.</span>}
            {gallery.length > 0 && <div className="pc-media">{gallery.map(f => (
              <figure key={f.url}>
                {isVideo(f) ? <video src={f.url} controls preload="metadata" /> : <div className="pc-photo" style={{ backgroundImage: `url("${f.url}")`, cursor: 'default' }} />}
                <button type="button" className="pc-btn icon danger" aria-label={isVideo(f) ? 'Remover vídeo' : 'Remover foto'} onClick={() => removeFile(f.url)}><X size={13} /></button>
                <textarea className="pc-input" rows={2} value={f.how_to_use || ''} onChange={e => setFile(f.url, { how_to_use: e.target.value })}
                  placeholder={isVideo(f) ? 'O que este vídeo mostra' : 'O que esta foto mostra'} aria-label="Descrição" />
              </figure>
            ))}</div>}
          </div>
        </>}

        {step === 3 && <>
          <div className="pc-two">
            <Choice on={draft.price_mode === 'fixo'} onClick={() => set({ price_mode: 'fixo' })} icon={<Tag size={22} />} title="Preço fixo" text="Um valor só. Preenche a ficha sozinho." />
            <Choice on={draft.price_mode === 'variavel'} onClick={() => set({ price_mode: 'variavel' })} icon={<Sliders size={22} />} title="Preço variável" text="Depende de data, convidados... O time preenche o valor." />
          </div>
          {draft.price_mode === 'fixo' && field('Valor', <MoneyField value={draft.price ?? null} onCommit={v => set({ price: v })} aria-label="Valor" style={moneyStyle} />)}
          {field(draft.price_mode === 'variavel' ? 'Explicação do preço' : 'Observação do preço (opcional)',
            <textarea className="pc-input" rows={draft.price_mode === 'variavel' ? 5 : 2} value={draft.price_text || ''} onChange={e => set({ price_text: e.target.value })} placeholder="Do que o preço depende, valores, acréscimos" />)}
          <div className="pc-two">
            {field('Condições de pagamento', <textarea className="pc-input" rows={2} value={draft.payment_terms || ''} onChange={e => set({ payment_terms: e.target.value })} />)}
            {field('Válido até', <DateField value={draft.valid_until || ''} onChange={e => set({ valid_until: e.target.value })} />)}
          </div>
          <Drop label="Anexar tabela de preço" hint="Foto, PDF ou planilha. Aparece na etapa Arquivos para definir se pode enviar." accept="image/*,.pdf,.xlsx,.xls,.csv,.txt,.doc,.docx" onFiles={l => void upload(l, 'tabela')} />
          {files.some(f => f.role === 'tabela') && <div className="pc-files">{files.filter(f => f.role === 'tabela').map(docCard)}</div>}
        </>}

        {step === 4 && <>
          <div className="pc-explain">
            <div><Lock size={18} /><span><strong>Uso interno</strong>Para consultar e saber responder. Não vai ao cliente: vale para o time e para os avatares.</span></div>
            <div><Send size={18} /><span><strong>Pode enviar ao cliente</strong>O time e os avatares podem mandar o arquivo na conversa.</span></div>
          </div>
          <Drop label="Adicionar arquivos" hint="PDF, foto, planilha, apresentação ou vídeo. Entram como internos." accept="image/*,.pdf,.xlsx,.xls,.csv,.txt,.doc,.docx,.ppt,.pptx,video/mp4" onFiles={l => void upload(l, 'material')} />
          {docs.length > 0 && <div className="pc-docs">{docs.map(docCard)}</div>}
          <div className="pc-field"><span><Sparkles size={12} /> Perguntas frequentes e argumentos de venda</span>
            {faq.map((f, i) => (
              <div className="pc-file" key={i}>
                <div className="pc-bar" style={{ flexWrap: 'nowrap' }}>
                  <input className="pc-input pc-grow" value={f.q} onChange={e => set({ faq: faq.map((x, n) => (n === i ? { ...x, q: e.target.value } : x)) })} placeholder="Pergunta ou objeção" aria-label="Pergunta" />
                  <button type="button" className="pc-btn danger icon" aria-label="Remover pergunta" onClick={() => set({ faq: faq.filter((_, n) => n !== i) })}><Trash2 size={14} /></button>
                </div>
                <textarea className="pc-input" rows={2} value={f.a} onChange={e => set({ faq: faq.map((x, n) => (n === i ? { ...x, a: e.target.value } : x)) })} placeholder="Resposta" aria-label="Resposta" />
              </div>
            ))}
            <button type="button" className="pc-btn" style={{ alignSelf: 'flex-start' }} onClick={() => set({ faq: [...faq, { q: '', a: '' }] })}><Plus size={14} />Adicionar pergunta</button>
          </div>
        </>}

        {step === 5 && <>
          <div className="pc-review">
            <div className="pc-card" style={{ cursor: 'default', transform: 'none' }}>
              <div className="pc-cover" style={cover ? { backgroundImage: `url("${cover.url}")` } : undefined}>{!cover && <ImageIcon size={30} />}</div>
              <div className="pc-card-body">
                <h3>{draft.name || 'Sem nome'}</h3><p>{draft.summary}</p>
                <span className="pc-price">{draft.price_mode === 'fixo' && draft.price != null ? money(Number(draft.price)) : 'Sob consulta'}</span>
              </div>
            </div>
            <div className="pc-stack">
              {checks.map(c => (
                <button key={c.text} type="button" className={`pc-check${c.ok ? ' ok' : ''}`} onClick={() => go(c.step)}>
                  {c.ok ? <Check size={16} /> : <Info size={16} />}<span>{c.text}</span><small>{c.ok ? 'Pronto' : 'Falta'}</small>
                </button>
              ))}
              <span className="pc-muted">{docs.filter(f => f.sendable).length} arquivo(s) podem ir ao cliente, {docs.filter(f => !f.sendable).length} de uso interno.</span>
            </div>
          </div>
        </>}
      </div>

      {error && <p role="alert" style={{ color: '#ef4444', margin: 0, fontSize: '0.84rem' }}>{error}</p>}

      <div className="pc-footer">
        <button type="button" className="pc-btn" disabled={step === 0} onClick={() => go(step - 1)}><ArrowLeft size={15} />Voltar</button>
        <span className="pc-muted">{uploading > 0 ? 'Enviando arquivos...' : `Etapa ${step + 1} de ${STEPS.length}`}</span>
        {step < 5
          ? <button type="button" className="pc-btn primary" onClick={next}>Continuar<ArrowRight size={15} /></button>
          : <div className="pc-bar">
              <button type="button" className="pc-btn" disabled={busy || uploading > 0} onClick={() => save(published ? 'arquivado' : 'rascunho')}>{published ? 'Arquivar' : 'Salvar rascunho'}</button>
              <button type="button" className="pc-btn primary" disabled={busy || uploading > 0} onClick={() => save('publicado')}><Rocket size={14} />{busy ? 'Salvando...' : published ? 'Salvar alterações' : 'Publicar'}</button>
            </div>}
      </div>
    </div>
  );
};
