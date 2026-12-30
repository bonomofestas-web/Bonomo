// Pedido de avatar personalizado: formulário guiado, um assunto por tela. O cliente indica setor e negócio;
// a equipe do F5 confirma ou ajusta ao montar. Rascunho fica neste navegador até enviar.
import React, { useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Bot, Check, HeartHandshake, Loader2, Paperclip, Send, TrendingUp, X } from 'lucide-react';
import { toast } from 'sonner';
import { Select } from '../../ui';
import { useAdminState } from '../../../context/AdminStateContext';
import { avatarService, type Attachment } from '../../../services/avatarService';
import { cloudflareR2Service } from '../../../lib/cloudflareR2';
import { ImageUploadField } from '../ImageUploadField';
import { AgentFunnelPicker } from './AgentFunnelPicker';

type Area = 'comercial' | 'pos_venda';
interface Form { area: Area | ''; venueId: string; funnelIds: string[]; name: string; photo: string; brief: string; tasks: string[]; tone: string; schedule: string; info: string; files: Attachment[] }

const EMPTY: Form = { area: '', venueId: '', funnelIds: [], name: '', photo: '', brief: '', tasks: [], tone: 'Próximo', schedule: 'Sempre', info: '', files: [] };
const TASKS: Record<Area, string[]> = {
  comercial: ['Atender novos contatos', 'Qualificar o cliente', 'Agendar visita e degustação', 'Fazer follow-up', 'Recuperar clientes sumidos', 'Tirar dúvidas de preço e pacote'],
  pos_venda: ['Tirar dúvidas do cliente', 'Lembrar pagamentos', 'Ajudar a organizar a festa', 'Confirmar presença e detalhes', 'Pedir avaliação depois do evento'],
};
const TONES = [
  { id: 'Formal', help: 'Educado e objetivo, sem gírias.' },
  { id: 'Próximo', help: 'Gentil e acolhedor, como um bom atendente.' },
  { id: 'Descontraído', help: 'Leve e animado, com linguagem do dia a dia.' },
];
const SCHEDULES = [
  { id: 'Sempre', help: 'Atende a qualquer hora, todos os dias.' },
  { id: 'Só fora do expediente', help: 'Cobre noites, fins de semana e feriados.' },
  { id: 'Só no expediente', help: 'Trabalha junto com a equipe, no horário comercial.' },
];
const STEPS = ['Onde vai trabalhar', 'Quem é', 'O que deve fazer', 'Como fala', 'Materiais', 'Conferir e enviar'];

const input: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '12px 14px', borderRadius: 12, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input, var(--adm-bg-card))', color: 'var(--adm-text-title)', fontSize: '0.95rem', fontFamily: 'inherit' };
const muted: React.CSSProperties = { fontSize: '0.8rem', color: 'var(--adm-text-muted)', lineHeight: 1.5 };
const label: React.CSSProperties = { fontSize: '0.78rem', fontWeight: 800, color: 'var(--adm-text-title)', display: 'block', marginBottom: 6 };
const ghost: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, height: 42, padding: '0 18px', borderRadius: 12, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontWeight: 700, fontSize: '0.85rem', cursor: 'pointer', fontFamily: 'inherit' };
const primary: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 8, height: 42, padding: '0 22px', borderRadius: 12, border: 'none', background: 'linear-gradient(135deg, #7C3AED, #A855F7)', color: '#fff', fontWeight: 800, fontSize: '0.88rem', cursor: 'pointer', fontFamily: 'inherit' };
const choice = (on: boolean): React.CSSProperties => ({ textAlign: 'left', padding: 16, borderRadius: 14, cursor: 'pointer', fontFamily: 'inherit', border: `2px solid ${on ? '#7C3AED' : 'var(--adm-border)'}`, background: on ? 'color-mix(in srgb, #7C3AED 8%, var(--adm-bg-card))' : 'var(--adm-bg-card)', color: 'var(--adm-text-title)' });

export const AvatarRequestWizard: React.FC<{ left: number | null; onClose: () => void; onSent: () => void }> = ({ left, onClose, onSent }) => {
  const { venues: scopedVenues, funnels, currentUser } = useAdminState() as any;
  const draftKey = `f5_avatar_request_${currentUser?.id || 'x'}`;
  const [f, setF] = useState<Form>(() => { try { return { ...EMPTY, ...JSON.parse(localStorage.getItem(draftKey) || '{}') }; } catch { return EMPTY; } });
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [sent, setSent] = useState(false);
  const venues: Array<{ id: string; name: string }> = scopedVenues || [];
  useEffect(() => { if (!f.venueId && venues.length === 1) setF(s => ({ ...s, venueId: venues[0].id })); }, [venues, f.venueId]);
  useEffect(() => { try { localStorage.setItem(draftKey, JSON.stringify(f)); } catch { /* sem memória local */ } }, [f, draftKey]);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF(s => ({ ...s, [k]: v }));
  // Sem funil o avatar não conecta: só funis do negócio e do setor escolhidos
  const funnelOptions: Array<{ id: string; name: string }> = f.area && f.venueId
    ? (funnels || []).filter((x: any) => x.venueId === f.venueId && Boolean(x.isPostSale) === (f.area === 'pos_venda')) : [];
  const funnelIds = f.funnelIds.filter(id => funnelOptions.some(o => o.id === id));

  const okStep = [
    Boolean(f.area && f.venueId && funnelIds.length),
    f.name.trim().length > 1 && !uploading,
    f.brief.trim().length >= 10,
    Boolean(f.tone && f.schedule),
    !uploading,
    true,
  ];
  const next = () => { if (okStep[step]) setStep(s => Math.min(STEPS.length - 1, s + 1)); };

  const addFiles = async (list: FileList | null) => {
    if (!list || !list.length) return;
    setUploading(true);
    try {
      const up: Attachment[] = [];
      for (const file of Array.from(list).slice(0, 6 - f.files.length)) up.push({ name: file.name, url: await cloudflareR2Service.uploadFile(file, 'avatar-requests') });
      set('files', [...f.files, ...up].slice(0, 6));
    } catch (e: any) { toast.error(e.message || 'Não foi possível enviar o arquivo.'); } finally { setUploading(false); }
  };

  const send = async () => {
    setBusy(true);
    try {
      await avatarService.requestCustom(f.name.trim(), f.photo, f.brief.trim(), f.files, { area: f.area, venueId: f.venueId, funnelIds, tasks: f.tasks, tone: f.tone, schedule: f.schedule, info: f.info.trim() });
      try { localStorage.removeItem(draftKey); } catch { /* sem memória local */ }
      setSent(true);
      onSent();
    } catch (e: any) { toast.error(e.message || 'Não foi possível enviar o pedido.'); } finally { setBusy(false); }
  };

  const venueName = venues.find(v => v.id === f.venueId)?.name || '';
  const areaName = f.area === 'comercial' ? 'Comercial' : f.area === 'pos_venda' ? 'Pós-venda' : '';

  return (
    <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, zIndex: 3000, background: 'rgba(8,6,16,0.6)', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div style={{ width: 'min(760px, 100%)', maxHeight: '94vh', overflow: 'auto', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 22, boxShadow: '0 30px 80px rgba(0,0,0,0.4)', display: 'flex', flexDirection: 'column' }}>
        <div style={{ padding: '20px 24px 0', display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ width: 40, height: 40, borderRadius: 12, display: 'grid', placeItems: 'center', background: 'color-mix(in srgb, #7C3AED 14%, transparent)', color: '#7C3AED' }}><Bot size={20} /></span>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 800, fontSize: '1.05rem', color: 'var(--adm-text-title)' }}>Pedir avatar personalizado</div>
            <div style={muted}>{sent ? 'Pedido enviado' : `Passo ${step + 1} de ${STEPS.length}: ${STEPS[step]}`}{left != null && left < 100 && !sent ? ` · restam ${left} no seu plano` : ''}</div>
          </div>
          <button type="button" aria-label="Fechar" onClick={onClose} style={{ ...ghost, height: 36, padding: '0 10px' }}><X size={16} /></button>
        </div>
        {!sent && <div style={{ display: 'flex', gap: 4, padding: '14px 24px 0' }}>{STEPS.map((_, i) => <span key={i} style={{ flex: 1, height: 4, borderRadius: 4, background: i <= step ? '#7C3AED' : 'var(--adm-border)' }} />)}</div>}

        <div style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16, minHeight: 320 }}
          onKeyDown={e => { if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement) && step < STEPS.length - 1) { e.preventDefault(); next(); } }}>
          {sent ? (
            <div style={{ textAlign: 'center', padding: '24px 0', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
              <span style={{ width: 64, height: 64, borderRadius: 20, display: 'grid', placeItems: 'center', background: 'linear-gradient(135deg, #7C3AED, #A855F7)', color: '#fff' }}><Check size={32} /></span>
              <div style={{ fontWeight: 800, fontSize: '1.2rem', color: 'var(--adm-text-title)' }}>Pedido enviado</div>
              <p style={{ ...muted, maxWidth: 460, margin: 0 }}>A equipe do F5 vai montar o {f.name || 'seu avatar'}. Você acompanha aqui o andamento: Solicitado, Em configuração e Em treinamento. Quando ficar pronto, você recebe um aviso por e-mail e WhatsApp.</p>
              <button type="button" style={primary} onClick={onClose}>Entendi</button>
            </div>
          ) : step === 0 ? (<>
            <div style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Onde o avatar vai trabalhar?</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
              <button type="button" style={choice(f.area === 'comercial')} onClick={() => setF(s => ({ ...s, area: 'comercial', tasks: [] }))}>
                <TrendingUp size={22} color="#7C3AED" /><div style={{ fontWeight: 800, marginTop: 8 }}>Comercial</div><div style={muted}>Atende quem ainda não fechou: responde, qualifica, agenda e faz follow-up.</div>
              </button>
              <button type="button" style={choice(f.area === 'pos_venda')} onClick={() => setF(s => ({ ...s, area: 'pos_venda', tasks: [] }))}>
                <HeartHandshake size={22} color="#7C3AED" /><div style={{ fontWeight: 800, marginTop: 8 }}>Pós-venda</div><div style={muted}>Cuida de quem já é cliente: dúvidas, pagamentos e organização do evento.</div>
              </button>
            </div>
            <div>
              <span style={label}>Em qual negócio?</span>
              <Select value={f.venueId} style={input} onChange={e => set('venueId', e.target.value)}>
                <option value="">Escolha o negócio</option>
                {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
              </Select>
            </div>
            {f.area && f.venueId && (
              <div>
                <span style={label}>Em qual funil ele vai atender? (pelo menos um)</span>
                <AgentFunnelPicker options={funnelOptions} value={funnelIds} onChange={ids => set('funnelIds', ids)} />
                {funnelOptions.length === 0 && <p style={{ ...muted, margin: '6px 0 0' }}>Crie um funil neste negócio antes de pedir o avatar.</p>}
              </div>
            )}
            <p style={{ ...muted, margin: 0 }}>A equipe do F5 confirma o setor, o negócio e o funil ao montar o avatar.</p>
          </>) : step === 1 ? (<>
            <div style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Quem é o seu avatar?</div>
            <div><span style={label}>Nome</span><input autoFocus style={input} maxLength={80} value={f.name} onChange={e => set('name', e.target.value)} placeholder="Ex.: Sofia" /></div>
            <ImageUploadField label="Foto (opcional)" value={f.photo} folder="avatars" shape="circle" aspectRatio="1:1" previewHeight="96px" onChange={v => set('photo', v)} onUploadingChange={setUploading} />
          </>) : step === 2 ? (<>
            <div style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>O que {f.name || 'o avatar'} deve fazer?</div>
            <div>
              <textarea autoFocus style={{ ...input, minHeight: 130, resize: 'vertical' }} maxLength={1000} value={f.brief} onChange={e => set('brief', e.target.value)}
                placeholder="Descreva com clareza: com quem ele fala, o que precisa conseguir e o que nunca deve fazer." />
              <div style={{ ...muted, textAlign: 'right' }}>{f.brief.length}/1000</div>
            </div>
            {f.area && (
              <div>
                <span style={label}>Tarefas principais (marque quantas quiser)</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {TASKS[f.area].map(t => {
                    const on = f.tasks.includes(t);
                    return <button key={t} type="button" onClick={() => set('tasks', on ? f.tasks.filter(x => x !== t) : [...f.tasks, t])} style={{ ...choice(on), padding: '8px 14px', borderRadius: 999, fontSize: '0.82rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 6 }}>{on && <Check size={13} />}{t}</button>;
                  })}
                </div>
              </div>
            )}
          </>) : step === 3 ? (<>
            <div style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Como {f.name || 'o avatar'} fala e quando atende?</div>
            <span style={label}>Tom de voz</span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
              {TONES.map(t => <button key={t.id} type="button" style={choice(f.tone === t.id)} onClick={() => set('tone', t.id)}><div style={{ fontWeight: 800 }}>{t.id}</div><div style={muted}>{t.help}</div></button>)}
            </div>
            <span style={label}>Quando atua</span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10 }}>
              {SCHEDULES.map(t => <button key={t.id} type="button" style={choice(f.schedule === t.id)} onClick={() => set('schedule', t.id)}><div style={{ fontWeight: 800 }}>{t.id}</div><div style={muted}>{t.help}</div></button>)}
            </div>
          </>) : step === 4 ? (<>
            <div style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Materiais para a equipe montar o avatar</div>
            <div>
              <span style={label}>Informações úteis (opcional)</span>
              <textarea style={{ ...input, minHeight: 120, resize: 'vertical' }} maxLength={4000} value={f.info} onChange={e => set('info', e.target.value)}
                placeholder="Preços, pacotes, regras, perguntas frequentes, links..." />
            </div>
            <div>
              <label style={{ ...ghost, cursor: 'pointer' }}>
                {uploading ? <Loader2 size={15} className="spin" /> : <Paperclip size={15} />} Anexar arquivos ({f.files.length}/6)
                <input type="file" multiple hidden disabled={uploading || f.files.length >= 6} onChange={e => { void addFiles(e.target.files); e.target.value = ''; }} />
              </label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 10 }}>
                {f.files.map(x => (
                  <span key={x.url} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem', color: 'var(--adm-text-title)' }}>
                    <Paperclip size={13} /> <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.name}</span>
                    <button type="button" aria-label={`Remover ${x.name}`} onClick={() => set('files', f.files.filter(y => y.url !== x.url))} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--adm-text-muted)', display: 'flex' }}><X size={14} /></button>
                  </span>
                ))}
              </div>
            </div>
          </>) : (<>
            <div style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Confira antes de enviar</div>
            <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
              {f.photo ? <img src={f.photo} alt="" style={{ width: 64, height: 64, borderRadius: '50%', objectFit: 'cover' }} /> : <span style={{ width: 64, height: 64, borderRadius: '50%', display: 'grid', placeItems: 'center', background: 'color-mix(in srgb, #7C3AED 14%, transparent)', color: '#7C3AED' }}><Bot size={28} /></span>}
              <div><div style={{ fontWeight: 800, fontSize: '1.05rem', color: 'var(--adm-text-title)' }}>{f.name}</div><div style={muted}>{areaName} · {venueName} · {funnelOptions.filter(o => funnelIds.includes(o.id)).map(o => o.name).join(', ')}</div></div>
            </div>
            {[['O que deve fazer', f.brief], ['Tarefas', f.tasks.join(', ') || 'Nenhuma marcada'], ['Tom de voz', f.tone], ['Quando atua', f.schedule], ['Informações úteis', f.info || 'Nenhuma'], ['Anexos', f.files.map(x => x.name).join(', ') || 'Nenhum']].map(([k, v]) => (
              <div key={k} style={{ borderTop: '1px solid var(--adm-border)', paddingTop: 10 }}>
                <div style={{ ...label, marginBottom: 2 }}>{k}</div>
                <div style={{ fontSize: '0.86rem', color: 'var(--adm-text-title)', whiteSpace: 'pre-wrap' }}>{v}</div>
              </div>
            ))}
          </>)}
        </div>

        {!sent && (
          <div style={{ padding: '0 24px 22px', display: 'flex', justifyContent: 'space-between', gap: 10 }}>
            <button type="button" style={{ ...ghost, visibility: step === 0 ? 'hidden' : 'visible' }} onClick={() => setStep(s => Math.max(0, s - 1))}><ArrowLeft size={15} /> Voltar</button>
            {step < STEPS.length - 1
              ? <button type="button" style={{ ...primary, opacity: okStep[step] ? 1 : 0.5, cursor: okStep[step] ? 'pointer' : 'not-allowed' }} disabled={!okStep[step]} onClick={next}>Continuar <ArrowRight size={15} /></button>
              : <button type="button" style={primary} disabled={busy} onClick={() => void send()}>{busy ? <Loader2 size={15} className="spin" /> : <Send size={15} />} Enviar pedido</button>}
          </div>
        )}
      </div>
    </div>
  );
};
