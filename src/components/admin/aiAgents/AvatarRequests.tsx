// Avatares entregues pela equipe do F5: o que está sendo preparado, pedido de avatar personalizado e pedidos de configuração da conta.
import React, { useCallback, useEffect, useState } from 'react';
import { BrainCircuit, Clock, Loader2, MessageCircle, Paperclip, Rocket, Send, ShoppingBag, X } from 'lucide-react';
import { askUpgrade } from '../../../utils/upgrade';
import { AvatarRequestWizard } from './AvatarRequestWizard';
import { toast } from 'sonner';
import { AVATAR_STATUS, REQUEST_KIND, REQUEST_STATUS, avatarService, type Attachment, type AvatarCatalog, type AvatarOverview, type CatalogItem, type MyRequest } from '../../../services/avatarService';
import { cloudflareR2Service } from '../../../lib/cloudflareR2';
import { contactSupport } from '../../../services/billingService';
import { ImageUploadField } from '../ImageUploadField';
import { useAdminState } from '../../../context/AdminStateContext';
import { agentService } from '../../../services/agentService';
import { AgentChatPane } from '../teamChat/AgentChatPane';
import { AgentFunnelPicker } from './AgentFunnelPicker';

const FIRST_MESSAGE = 'Oi, tudo bem? Me encaminha um oi para a gente começar a minha ativação.';
const dueText = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : null);

/** Depois de liberar: pré-tela para ligar o avatar a funis. Os leads que já estão no funil ficam em Standby; o avatar só entra quando o cliente escrever. */
const FunnelAfterRelease: React.FC<{ agentId: string; name: string; onClose: () => void }> = ({ agentId, name, onClose }) => {
  const { funnels } = useAdminState() as any;
  const [options, setOptions] = useState<Array<{ id: string; name: string }> | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    agentService.list().then(r => {
      const a = r.agents.find(x => x.id === agentId);
      const current: string[] = (a?.agent_funnel_ids || (a?.agent_funnel_id ? [a.agent_funnel_id] : [])) as string[];
      const first = (funnels as any[]).find(f => f.id === current[0]);
      const post = a?.role === 'pos_venda';
      setPicked(current);
      setOptions((funnels as any[]).filter(f => (!first || f.venueId === first.venueId) && Boolean(f.isPostSale) === post).map(f => ({ id: f.id, name: f.name })));
    }).catch(() => setOptions([]));
  }, [agentId, funnels]);
  const save = async () => {
    setBusy(true);
    try { await agentService.update({ agentId, funnelIds: picked }); toast.success(`${name} liberado e vinculado.`); onClose(); }
    catch (e: any) { toast.error(e.message || 'Não foi possível vincular.'); } finally { setBusy(false); }
  };
  return (
    <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, zIndex: 3000, background: 'rgba(0,0,0,0.45)', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div style={{ ...card, maxWidth: 520, width: '100%', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>{name} está liberado. Conectar em algum funil agora?</div>
        <div style={muted}>Os leads que já estão no funil ficam em Standby: nada é disparado em massa. {name} só entra na conversa quando o cliente escrever de novo.</div>
        {!options ? <Loader2 size={16} className="spin" /> : <AgentFunnelPicker options={options} value={picked} onChange={setPicked} />}
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" style={btn} onClick={onClose}>Agora não</button>
          <button type="button" className="adm-btn-primary" style={{ ...btn, border: 'none' }} disabled={busy || !picked.length} onClick={() => void save()}>{busy && <Loader2 size={13} className="spin" />} Salvar funis</button>
        </div>
      </div>
    </div>
  );
};

const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 14, padding: 16 };
const input: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontSize: '0.82rem', fontFamily: 'inherit' };
const muted: React.CSSProperties = { fontSize: '0.74rem', color: 'var(--adm-text-muted)' };
const btn: React.CSSProperties = { height: 32, padding: '0 12px', borderRadius: 8, fontWeight: 700, fontSize: '0.76rem', display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', color: 'var(--adm-text-title)', cursor: 'pointer' };

export const AvatarRequests: React.FC<{ canManage: boolean }> = ({ canManage }) => {
  const [ov, setOv] = useState<AvatarOverview | null>(null);
  const [reqs, setReqs] = useState<MyRequest[]>([]);
  const [form, setForm] = useState<null | 'avatar' | 'account'>(null);
  const [chooser, setChooser] = useState(false);
  const [files, setFiles] = useState<Attachment[]>([]);
  const [fileBusy, setFileBusy] = useState(false);
  const [catalog, setCatalog] = useState<AvatarCatalog | null>(null);
  const [openItem, setOpenItem] = useState<CatalogItem | null>(null);
  const [wizard, setWizard] = useState(false);
  const [catArea, setCatArea] = useState<'comercial' | 'pos_venda'>('comercial');
  const [name, setName] = useState('');
  const [photo, setPhoto] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [chatOf, setChatOf] = useState<{ id: string; agentId: string; name: string; first: boolean } | null>(null);
  const [funnelFor, setFunnelFor] = useState<{ agentId: string; name: string } | null>(null);

  const load = useCallback(async () => {
    try { const [o, r] = await Promise.all([avatarService.overview(), avatarService.myRequests()]); setOv(o); setReqs(r); } catch { /* sem a migração: não mostra */ }
  }, []);
  useEffect(() => { void load(); }, [load]);
  // enquanto algum avatar espera o onboarding, confere de tempos em tempos se ele já avisou que está pronto
  const waiting = Boolean(ov?.items.some(i => i.status === 'configurado' && !i.released_at));
  useEffect(() => { if (!waiting) return; const t = window.setInterval(() => void load(), 15000); return () => window.clearInterval(t); }, [waiting, load]);
  useEffect(() => { const h = () => setChooser(true); window.addEventListener('f5:new-avatar', h); return () => window.removeEventListener('f5:new-avatar', h); }, []);
  if (!ov) return null;

  const left = ov.custom_limit == null ? null : Math.max(0, ov.custom_limit - ov.custom_used);
  const canRequestAvatar = canManage && (ov.custom_limit ?? 0) > 0 && (left ?? 1) > 0;
  const preparing = ov.items.filter(i => i.status !== 'configurado');
  const activating = ov.items.filter(i => i.status === 'configurado' && !i.released_at && i.agent_id);
  const reset = () => { setForm(null); setName(''); setPhoto(''); setText(''); setFiles([]); };
  const addFiles = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setFileBusy(true);
    try {
      const up: Attachment[] = [];
      for (const f of Array.from(list).slice(0, 6 - files.length)) { const url = await cloudflareR2Service.uploadFile(f, 'avatar-requests'); up.push({ name: f.name, url }); }
      setFiles(prev => [...prev, ...up].slice(0, 6));
    } catch (e: any) { toast.error(e.message || 'Não foi possível enviar o arquivo.'); } finally { setFileBusy(false); }
  };
  const openCatalog = async () => {
    setChooser(false);
    try { setCatalog(await avatarService.catalog()); } catch (e: any) { toast.error(e.message || 'Não foi possível abrir o catálogo.'); }
  };
  const implement = async (item: CatalogItem) => {
    setBusy(true);
    try { await avatarService.requestTemplate(item.id); toast.success(`Pedido enviado: a equipe vai implementar ${item.name} na sua conta.`); setOpenItem(null); setCatalog(null); await load(); }
    catch (e: any) { toast.error(e.message || 'Não foi possível pedir.'); } finally { setBusy(false); }
  };

  const send = async () => {
    setBusy(true);
    try {
      if (form === 'avatar') { await avatarService.requestCustom(name, photo, text, files); toast.success('Pedido enviado. Nossa equipe vai configurar o seu avatar.'); }
      else { await avatarService.requestAccount('configurar_conta', name, text); toast.success('Pedido enviado para a equipe do F5.'); }
      reset(); await load();
    } catch (e: any) { toast.error(e.message || 'Não foi possível enviar.'); } finally { setBusy(false); }
  };

  if (preparing.length === 0 && activating.length === 0 && reqs.length === 0 && !chooser && !form && !catalog && !wizard) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {wizard && <AvatarRequestWizard left={left} onClose={() => setWizard(false)} onSent={() => void load()} />}
      {catalog && (
        <div role="dialog" aria-modal="true" onClick={() => { setCatalog(null); setOpenItem(null); }} style={{ position: 'fixed', inset: 0, zIndex: 3000, background: 'rgba(0,0,0,0.45)', display: 'grid', placeItems: 'center', padding: 16 }}>
          <div onClick={e => e.stopPropagation()} style={{ ...card, width: 'min(860px, 100%)', maxHeight: '90vh', overflow: 'auto', display: 'flex', flexDirection: 'column', gap: 12 }}>
            {(() => {
              const room = catalog.limit > catalog.used;
              if (openItem) {
                return (<>
                  <button type="button" style={{ ...btn, alignSelf: 'flex-start' }} onClick={() => setOpenItem(null)}>Voltar ao catálogo</button>
                  <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
                    {openItem.photo_url ? <img src={openItem.photo_url} alt={openItem.name} style={{ width: 120, height: 120, borderRadius: 24, objectFit: 'cover' }} /> : <div style={{ width: 120, height: 120, borderRadius: 24, background: 'var(--adm-border)', display: 'grid', placeItems: 'center' }}><BrainCircuit size={36} /></div>}
                    <div style={{ flex: 1, minWidth: 240 }}>
                      <div style={{ fontWeight: 800, fontSize: '1.2rem', color: 'var(--adm-text-title)' }}>{openItem.name}</div>
                      <div style={{ ...muted, fontSize: '0.84rem', marginBottom: 8 }}>{openItem.role_title}{openItem.area === 'pos_venda' ? ' · Pós-venda' : ' · Comercial'}</div>
                      <div style={{ fontSize: '0.88rem', lineHeight: 1.6, color: 'var(--adm-text-title)', whiteSpace: 'pre-wrap' }}>{openItem.description || 'Sem descrição.'}</div>
                    </div>
                  </div>
                  {openItem.requested
                    ? <div style={muted}>Este avatar já foi solicitado na sua conta.</div>
                    : room
                      ? <button type="button" className="adm-btn-primary" style={{ ...btn, border: 'none', alignSelf: 'flex-start', height: 38 }} disabled={busy} onClick={() => void implement(openItem)}>{busy ? <Loader2 size={13} className="spin" /> : <Rocket size={14} />} Implementar na minha conta</button>
                      : <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                          <span style={muted}>Você usou as implementações de avatar do seu plano.</span>
                          <button type="button" className="adm-btn-primary" style={{ ...btn, border: 'none' }} onClick={() => void contactSupport('Olá! Quero contratar mais avatares ou fazer um upgrade.')}>Entre em contato com a equipe</button>
                          <button type="button" style={btn} onClick={() => { setCatalog(null); askUpgrade('agents'); }}>Fazer upgrade</button>
                        </div>}
                </>);
              }
              return (<>
                <div style={{ display: 'flex', alignItems: 'center' }}>
                  <b style={{ flex: 1, color: 'var(--adm-text-title)', fontSize: '1rem' }}>Catálogo de avatares do F5</b>
                  <span style={{ ...muted, marginRight: 10 }}>{catalog.limit >= 100 ? 'Implementações liberadas' : `${catalog.used} de ${catalog.limit} implementações usadas`}</span>
                  <button type="button" aria-label="Fechar" style={btn} onClick={() => setCatalog(null)}><X size={14} /></button>
                </div>
                <div style={{ display: 'inline-flex', gap: 4, padding: 4, borderRadius: 12, border: '1px solid var(--adm-border)', alignSelf: 'flex-start' }}>
                  {(['comercial', 'pos_venda'] as const).map(a => (
                    <button key={a} type="button" onClick={() => setCatArea(a)} style={{ ...btn, border: 'none', background: catArea === a ? '#7C3AED' : 'transparent', color: catArea === a ? '#fff' : 'var(--adm-text-title)' }}>
                      {a === 'comercial' ? 'Comercial' : 'Pós-venda'} ({catalog.items.filter(i => i.area === a).length})
                    </button>
                  ))}
                </div>
                {catalog.items.filter(i => i.area === catArea).length === 0 && <div style={muted}>Nenhum avatar de {catArea === 'comercial' ? 'Comercial' : 'Pós-venda'} no catálogo no momento. Fale com a equipe do F5.</div>}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }}>
                  {catalog.items.filter(i => i.area === catArea).map(i => (
                    <button key={i.id} type="button" onClick={() => setOpenItem(i)} style={{ ...card, textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {i.photo_url ? <img src={i.photo_url} alt={i.name} style={{ width: 56, height: 56, borderRadius: 16, objectFit: 'cover' }} /> : <div style={{ width: 56, height: 56, borderRadius: 16, background: 'var(--adm-border)', display: 'grid', placeItems: 'center' }}><BrainCircuit size={22} /></div>}
                      <b style={{ color: 'var(--adm-text-title)' }}>{i.name}</b>
                      <span style={muted}>{i.role_title}</span>
                      {i.requested && <span style={{ ...muted, fontWeight: 800 }}>Já solicitado</span>}
                    </button>
                  ))}
                </div>
              </>);
            })()}
          </div>
        </div>
      )}
      {chooser && (
        <div role="dialog" aria-modal="true" onClick={() => setChooser(false)} style={{ position: 'fixed', inset: 0, zIndex: 3000, background: 'rgba(0,0,0,0.45)', display: 'grid', placeItems: 'center', padding: 16 }}>
          <div onClick={e => e.stopPropagation()} style={{ ...card, maxWidth: 560, width: '100%', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <b style={{ flex: 1, color: 'var(--adm-text-title)', fontSize: '1rem' }}>Novo avatar de IA</b>
              <button type="button" aria-label="Fechar" style={btn} onClick={() => setChooser(false)}><X size={14} /></button>
            </div>
            <div style={muted}>Avatares são como colaboradores com mente própria, que atuam dentro do F5. A nossa equipe monta e conecta cada um na sua conta.</div>
            <button type="button" style={{ ...btn, height: 'auto', padding: 14, justifyContent: 'flex-start', textAlign: 'left', gap: 12 }}
              onClick={() => { setChooser(false); if (canRequestAvatar) setWizard(true); else askUpgrade('custom_avatars'); }}>
              <BrainCircuit size={20} />
              <span><b style={{ display: 'block', fontSize: '0.86rem' }}>Avatar personalizado {left != null && left < 100 && canRequestAvatar ? `(restam ${left})` : ''}</b>
                <span style={muted}>{canRequestAvatar ? 'Descreva o que você quer que ele faça. Nossa equipe monta para você.' : 'Não liberado no seu plano. Toque para ver como liberar.'}</span></span>
            </button>
            <button type="button" style={{ ...btn, height: 'auto', padding: 14, justifyContent: 'flex-start', textAlign: 'left', gap: 12 }}
              onClick={() => void openCatalog()}>
              <ShoppingBag size={20} />
              <span><b style={{ display: 'block', fontSize: '0.86rem' }}>Avatar do catálogo F5</b><span style={muted}>Escolha um avatar pronto do F5 e peça a implementação na sua conta.</span></span>
            </button>
          </div>
        </div>
      )}

      {preparing.map(a => (
        <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', border: '1px solid var(--adm-border)', borderRadius: 10 }}>
          {a.photo_url ? <img src={a.photo_url} alt={a.name} style={{ width: 34, height: 34, borderRadius: '50%', objectFit: 'cover' }} /> : <div style={{ width: 34, height: 34, borderRadius: '50%', background: 'var(--adm-border)' }} />}
          <div style={{ flex: 1, minWidth: 0 }}><b style={{ fontSize: '0.82rem', color: 'var(--adm-text-title)' }}>{a.name}</b><div style={muted}>{a.is_custom ? 'Personalizado' : (a.role_title || 'Avatar padrão')}</div></div>
          <span style={{ ...muted, display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 700 }}><Clock size={12} /> Solicitado: estamos preparando o seu avatar{dueText(a.due_at) ? `, previsão até ${dueText(a.due_at)}` : ''} ({AVATAR_STATUS[a.status]})</span>
        </div>
      ))}

      {activating.map(a => {
        const ready = Boolean(a.onboarding_done_at);
        const started = Boolean(a.first_contact_at);
        return (
          <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', border: '1px solid var(--adm-accent)', borderRadius: 10, flexWrap: 'wrap' }}>
            {a.photo_url ? <img src={a.photo_url} alt={a.name} style={{ width: 34, height: 34, borderRadius: '50%', objectFit: 'cover' }} /> : <Rocket size={20} />}
            <div style={{ flex: 1, minWidth: 220 }}>
              <b style={{ fontSize: '0.82rem', color: 'var(--adm-text-title)' }}>{a.name}</b>
              <div style={muted}>{ready ? `${a.name} terminou o onboarding e está pronto para os atendimentos.` : started ? `Onboarding em andamento: continue a conversa com ${a.name}.` : `Pronto para a ativação. Converse com ${a.name} e mande: "${FIRST_MESSAGE}"`}</div>
            </div>
            {canManage && <button type="button" style={btn} onClick={() => { setChatOf({ id: a.id, agentId: a.agent_id!, name: a.name, first: !started }); if (!started) void avatarService.markContact(a.id).then(load).catch(() => undefined); }}><MessageCircle size={14} /> Conversar com {a.name}</button>}
            {canManage && ready && <button type="button" className="adm-btn-primary" style={{ ...btn, border: 'none' }} onClick={() => {
              if (!window.confirm(`Liberar ${a.name} para os atendimentos?`)) return;
              void avatarService.release(a.id).then(() => { toast.success(`${a.name} liberado.`); setFunnelFor({ agentId: a.agent_id!, name: a.name }); return load(); }).catch((e: any) => toast.error(e.message));
            }}><Rocket size={14} /> Liberar {a.name}</button>}
          </div>
        );
      })}

      {chatOf && (
        <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, zIndex: 3000, background: 'rgba(0,0,0,0.45)', display: 'grid', placeItems: 'center', padding: 16 }}>
          <div style={{ ...card, width: 'min(820px, 100%)', height: 'min(720px, 92vh)', display: 'flex', flexDirection: 'column', gap: 8, padding: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <b style={{ flex: 1, color: 'var(--adm-text-title)' }}>Ativação de {chatOf.name}</b>
              <button type="button" aria-label="Fechar" style={btn} onClick={() => { setChatOf(null); void load(); }}><X size={14} /></button>
            </div>
            {chatOf.first && <div style={{ ...muted, padding: '6px 10px', borderRadius: 8, background: 'var(--adm-bg-input)' }}>Comece mandando: "{FIRST_MESSAGE}"</div>}
            <div style={{ flex: 1, minHeight: 0 }}><AgentChatPane agentId={chatOf.agentId} variant="full" /></div>
          </div>
        </div>
      )}
      {funnelFor && <FunnelAfterRelease agentId={funnelFor.agentId} name={funnelFor.name} onClose={() => setFunnelFor(null)} />}

      {form && (
        <div style={{ border: '1px solid var(--adm-border)', borderRadius: 12, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ fontWeight: 800, fontSize: '0.82rem', color: 'var(--adm-text-title)' }}>{form === 'avatar' ? 'Avatar personalizado: descreva o que ele deve fazer' : 'Pedido de configuração da conta'}</div>
          <input style={input} value={name} maxLength={form === 'avatar' ? 80 : 160} onChange={e => setName(e.target.value)} placeholder={form === 'avatar' ? 'Nome do avatar' : 'O que você precisa? (ex.: conectar um novo número)'} />
          {form === 'avatar' && <ImageUploadField label="Foto do avatar" value={photo} folder="avatars" shape="circle" aspectRatio="1:1" previewHeight="84px" onChange={setPhoto} onUploadingChange={setUploading} />}
          <div>
            <textarea style={{ ...input, minHeight: 110, resize: 'vertical' }} value={text} maxLength={form === 'avatar' ? 1000 : 2000} onChange={e => setText(e.target.value)}
              placeholder={form === 'avatar' ? 'Descreva com clareza o que o avatar deve fazer (obrigatório, até 1000 caracteres)' : 'Explique com detalhes para a nossa equipe'} />
            <div style={{ ...muted, textAlign: 'right' }}>{text.length}/{form === 'avatar' ? 1000 : 2000}</div>
          </div>
          {form === 'avatar' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label style={{ ...btn, alignSelf: 'flex-start', cursor: 'pointer' }}>
                {fileBusy ? <Loader2 size={13} className="spin" /> : <Paperclip size={13} />} Anexar arquivos (opcional)
                <input type="file" multiple hidden disabled={fileBusy || files.length >= 6} onChange={e => { void addFiles(e.target.files); e.target.value = ''; }} />
              </label>
              {files.map(f => <span key={f.url} style={{ ...muted, display: 'flex', gap: 6, alignItems: 'center' }}>{f.name}<button type="button" aria-label={`Remover ${f.name}`} onClick={() => setFiles(prev => prev.filter(x => x.url !== f.url))} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--adm-text-muted)', display: 'flex' }}><X size={12} /></button></span>)}
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button type="button" style={btn} onClick={reset}>Cancelar</button>
            <button type="button" className="adm-btn-primary" style={{ ...btn, border: 'none' }} disabled={busy || uploading || fileBusy || !name.trim() || (form === 'avatar' && !text.trim())} onClick={() => void send()}>
              {busy ? <Loader2 size={13} className="spin" /> : <Send size={13} />} Enviar pedido
            </button>
          </div>
        </div>
      )}

      {reqs.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ ...muted, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Meus pedidos</div>
          {reqs.slice(0, 8).map(r => (
            <div key={r.id} style={{ fontSize: '0.78rem', color: 'var(--adm-text-title)', display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span><b>{r.title}</b> <span style={muted}>({REQUEST_KIND[r.kind]}) - {REQUEST_STATUS[r.status]}</span></span>
              {r.response && <span style={muted}>Resposta da equipe: {r.response}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
