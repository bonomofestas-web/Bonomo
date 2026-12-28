// Suporte da Gestão no estilo WhatsApp: à esquerda chamados (#TKT) e implementações (#IMP); à direita a ficha com
// Detalhes, Mensagens (com o cliente, por dentro do app) e Histórico (o que já foi feito, para qualquer pessoa da equipe acompanhar).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bot, Building2, Check, ClipboardList, Download, History, Loader2, MessageSquare, Paperclip, Search, Send, Tag, Wrench, X } from 'lucide-react';
import { avatarService } from '../../../services/avatarService';
import { agentService, asAccount } from '../../../services/agentService';
import { toast } from 'sonner';
import { supabase } from '../../../lib/supabase';
import { IMP_STAGES, SUPPORT_STATUS, platformSupportService, type SupportDetail, type SupportRow, type SupportStatus } from '../../../services/platformSupportService';
import { AvatarSetupPanel } from './AvatarSetupPanel';
import { playNotificationSound } from '../../../utils/notificationSound';
import { ago, card, label, muted, secondary } from './platformUi';

type Filter = 'all' | 'ticket' | 'implementation' | 'open' | 'resolved';
type Tab = 'details' | 'messages' | 'history';
const TONE: Record<SupportStatus, string> = { new: '#F59E0B', in_progress: '#3B82F6', resolved: '#10B981' };
const input: React.CSSProperties = { width: '100%', boxSizing: 'border-box', padding: '9px 12px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input, var(--adm-bg-card))', color: 'var(--adm-text-title)', fontSize: '0.84rem', fontFamily: 'inherit' };
const pill = (color: string): React.CSSProperties => ({ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 8px', borderRadius: 999, fontSize: '0.66rem', fontWeight: 800, color, border: `1px solid ${color}`, whiteSpace: 'nowrap' });
const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
/** Baixa o anexo direto (sem abrir); se o navegador bloquear, abre em outra aba. */
const download = async (url: string, name: string) => {
  try {
    const blob = await (await fetch(url)).blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name || 'arquivo';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } catch { window.open(url, '_blank', 'noopener'); }
};
const FileRow: React.FC<{ name: string; url: string }> = ({ name, url }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px', borderRadius: 10, border: '1px solid var(--adm-border)' }}>
    <Paperclip size={14} color="var(--adm-text-muted)" />
    <a href={url} target="_blank" rel="noopener noreferrer" style={{ flex: 1, minWidth: 0, fontSize: '0.82rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</a>
    <button type="button" onClick={() => void download(url, name)} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, height: 28, padding: '0 10px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}><Download size={12} /> Baixar</button>
  </div>
);
const FORM_LABEL: Record<string, string> = { tasks: 'Tarefas', tone: 'Tom de voz', schedule: 'Quando atua', info: 'Informações úteis' };

export const PlatformSupportInbox: React.FC<{ onOpenAccount?: (id: string) => void }> = ({ onOpenAccount }) => {
  const [rows, setRows] = useState<SupportRow[] | null>(null);
  const [filter, setFilter] = useState<Filter>('open');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<SupportDetail | null>(null);
  const [tab, setTab] = useState<Tab>('details');
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [tagDraft, setTagDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  const loadList = useCallback(async () => { try { setRows(await platformSupportService.list()); } catch (e: any) { toast.error(e.message); setRows([]); } }, []);
  const loadDetail = useCallback(async (id: string) => { try { setDetail(await platformSupportService.detail(id)); } catch (e: any) { toast.error(e.message); } }, []);
  useEffect(() => { void loadList(); }, [loadList]);
  useEffect(() => { if (openId) void loadDetail(openId); else setDetail(null); }, [openId, loadDetail]);
  // Tempo real: mensagem nova ou chamado alterado atualiza a lista e a ficha aberta
  useEffect(() => {
    const ch = supabase.channel('platform-support-inbox')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'support_tickets' }, () => { void loadList(); if (openId) void loadDetail(openId); })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'support_ticket_messages' }, (p: any) => { if (p?.new?.sender_role !== 'dev') playNotificationSound('support'); void loadList(); if (openId) void loadDetail(openId); })
      .subscribe();
    return () => { void supabase.removeChannel(ch); };
  }, [openId, loadList, loadDetail]);
  useEffect(() => { if (tab === 'messages') endRef.current?.scrollIntoView({ block: 'end' }); }, [tab, detail?.messages.length]);

  const shown = useMemo(() => (rows || []).filter(r => {
    if (filter === 'ticket' && r.kind !== 'ticket') return false;
    if (filter === 'implementation' && r.kind !== 'implementation') return false;
    if (filter === 'open' && r.status === 'resolved') return false;
    if (filter === 'resolved' && r.status !== 'resolved') return false;
    const t = q.trim().toLowerCase();
    return !t || [r.code, r.title, r.account, r.user_name, ...(r.tags || [])].some(x => String(x || '').toLowerCase().includes(t.replace(/^#/, '')));
  }), [rows, filter, q]);

  const act = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try { await fn(); if (ok) toast.success(ok); if (openId) await loadDetail(openId); await loadList(); } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };
  const moveStage = async (stage: string) => {
    const av = detail?.avatar;
    if (!av || !t || stage === t.stage || stage === 'pronto') return;
    const label = IMP_STAGES.find(x => x.id === stage)?.label || stage;
    if (!window.confirm(`Mover ${av.name} para "${label}"?${stage !== 'pendente' ? ' O cliente recebe o aviso desta etapa.' : ''}`)) return;
    await act(async () => {
      if (stage === 'em_configuracao' && !av.agent_id) await avatarService.provision(av.id);
      else await avatarService.setStatus(av.id, stage as any, null);
      if (stage === 'configurado' && av.agent_id && t.master_id) await asAccount(t.master_id, () => agentService.update({ agentId: av.agent_id!, active: true }));
      if (stage === 'em_configuracao' || stage === 'configurado') await avatarService.notifyReady(av.id, stage).catch(() => false);
      await platformSupportService.note(t.id, `Etapa movida manualmente para ${label}.`).catch(() => undefined);
    }, `Etapa: ${label}.`);
  };
  const t = detail?.ticket;
  const isImp = t?.kind === 'implementation';
  const stageIdx = IMP_STAGES.findIndex(s => s.id === t?.stage);

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(300px, 380px) 1fr', gap: 0, height: 'calc(100vh - 150px)', minHeight: 520, border: '1px solid var(--adm-border)', borderRadius: 18, overflow: 'hidden', background: 'var(--adm-bg-card)' }}>
      {/* Lista */}
      <div style={{ borderRight: '1px solid var(--adm-border)', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8, borderBottom: '1px solid var(--adm-border)' }}>
          <div style={{ position: 'relative' }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--adm-text-muted)' }} />
            <input style={{ ...input, paddingLeft: 30 }} placeholder="Buscar #IMP, #TKT, conta, etiqueta..." value={q} onChange={e => setQ(e.target.value)} />
          </div>
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            {([['open', 'Abertos'], ['all', 'Todos'], ['implementation', '#IMP'], ['ticket', '#TKT'], ['resolved', 'Resolvidos']] as Array<[Filter, string]>).map(([id, l]) => (
              <button key={id} type="button" onClick={() => setFilter(id)} style={{ ...secondary, height: 28, padding: '0 10px', fontSize: '0.72rem', background: filter === id ? 'var(--adm-accent)' : 'var(--adm-bg-card)', color: filter === id ? 'var(--brand-on, #fff)' : 'var(--adm-text-title)', borderColor: filter === id ? 'var(--adm-accent)' : 'var(--adm-border)' }}>{l}</button>
            ))}
          </div>
        </div>
        <div style={{ flex: 1, overflowY: 'auto' }}>
          {!rows && <div style={{ padding: 16 }}><Loader2 size={16} className="spin" /></div>}
          {rows && shown.length === 0 && <div style={{ ...muted, padding: 16 }}>Nenhum chamado aqui.</div>}
          {shown.map(r => (
            <button key={r.id} type="button" onClick={() => { setOpenId(r.id); setTab('details'); }}
              style={{ width: '100%', textAlign: 'left', display: 'flex', gap: 10, padding: '12px 14px', border: 'none', borderBottom: '1px solid var(--adm-border)', cursor: 'pointer', fontFamily: 'inherit',
                background: openId === r.id ? 'color-mix(in srgb, var(--adm-accent) 10%, transparent)' : 'transparent' }}>
              <span style={{ width: 38, height: 38, borderRadius: 12, flex: 'none', display: 'grid', placeItems: 'center', background: r.kind === 'implementation' ? 'rgba(124,58,237,.14)' : 'rgba(var(--brand-rgb, 59, 130, 246),.14)', color: r.kind === 'implementation' ? '#7C3AED' : 'var(--brand, #3B82F6)' }}>
                {r.kind === 'implementation' ? <Bot size={18} /> : <Wrench size={18} />}
              </span>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <b style={{ fontSize: '0.8rem', color: 'var(--adm-text-title)' }}>{r.code}</b>
                  <span style={{ ...muted, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.account || '—'}</span>
                  <span style={{ ...muted, fontSize: '0.66rem' }}>{ago(r.last_at)}</span>
                </span>
                <span style={{ display: 'block', fontSize: '0.8rem', fontWeight: r.unread ? 800 : 600, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.title}</span>
                <span style={{ display: 'flex', gap: 4, marginTop: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span style={pill(TONE[r.status])}>{SUPPORT_STATUS[r.status]}</span>
                  {r.kind === 'implementation' && r.stage && <span style={pill('#7C3AED')}>{IMP_STAGES.find(s => s.id === r.stage)?.label}</span>}
                  {(r.tags || []).slice(0, 3).map(tg => <span key={tg} style={{ ...muted, fontSize: '0.66rem' }}>#{tg}</span>)}
                  {r.unread && <span style={{ width: 8, height: 8, borderRadius: 999, background: '#10B981', marginLeft: 'auto' }} />}
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* Ficha */}
      <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        {!openId ? (
          <div style={{ margin: 'auto', textAlign: 'center', ...muted }}><ClipboardList size={30} style={{ opacity: 0.5 }} /><div>Escolha um chamado à esquerda.</div></div>
        ) : !t ? (
          <div style={{ margin: 'auto' }}><Loader2 size={18} className="spin" /></div>
        ) : (<>
          <div style={{ padding: '14px 18px', borderBottom: '1px solid var(--adm-border)', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 220 }}>
                <div style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>{t.ticket_code} · {t.title || 'Chamado'}</div>
                <div style={muted}>{t.account || 'Conta'} · {t.user_name} {t.user_email ? `(${t.user_email})` : ''} · aberto {when(t.created_at)}</div>
              </div>
              {t.master_id && onOpenAccount && <button type="button" style={secondary} onClick={() => onOpenAccount(t.master_id!)}><Building2 size={14} /> Abrir conta</button>}
              <div style={{ display: 'inline-flex', gap: 4 }}>
                {(Object.keys(SUPPORT_STATUS) as SupportStatus[]).map(s => (
                  <button key={s} type="button" disabled={busy} onClick={() => void act(() => platformSupportService.setStatus(t.id, s), 'Situação atualizada.')}
                    style={{ ...secondary, height: 30, fontSize: '0.72rem', borderColor: t.status === s ? TONE[s] : 'var(--adm-border)', color: t.status === s ? TONE[s] : 'var(--adm-text-title)' }}>{SUPPORT_STATUS[s]}</button>
                ))}
              </div>
            </div>
            {isImp && (
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                {IMP_STAGES.map((s, i) => (
                  <React.Fragment key={s.id}>
                    <span role="button" tabIndex={0} title={s.id === 'pronto' ? 'O cliente libera o avatar ao terminar o treinamento' : `Mover para ${s.label}`}
                      onClick={() => void moveStage(s.id)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.74rem', fontWeight: 800, color: i <= stageIdx ? '#7C3AED' : 'var(--adm-text-muted)', cursor: s.id === 'pronto' ? 'default' : 'pointer', padding: '4px 8px', borderRadius: 999, border: `1px solid ${s.id === t.stage ? '#7C3AED' : 'transparent'}` }}>
                      <span style={{ width: 20, height: 20, borderRadius: 999, display: 'grid', placeItems: 'center', background: i <= stageIdx ? '#7C3AED' : 'var(--adm-border)', color: '#fff', fontSize: '0.62rem' }}>{i < stageIdx ? <Check size={11} /> : i + 1}</span>{s.label}
                    </span>
                    {i < IMP_STAGES.length - 1 && <span style={{ flex: '0 0 24px', height: 2, background: i < stageIdx ? '#7C3AED' : 'var(--adm-border)' }} />}
                  </React.Fragment>
                ))}
                <span style={{ ...muted, marginLeft: 8 }}>Clique numa etapa para mover. O cliente é avisado em Em configuração e Em treinamento.</span>
              </div>
            )}
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <Tag size={13} color="var(--adm-text-muted)" />
              {(t.tags || []).map(tg => (
                <span key={tg} style={{ ...pill('var(--adm-text-muted)'), gap: 6 }}>#{tg}
                  <button type="button" aria-label={`Tirar #${tg}`} onClick={() => void act(() => platformSupportService.setTags(t.id, t.tags.filter(x => x !== tg)))} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', display: 'flex', padding: 0 }}><X size={10} /></button>
                </span>
              ))}
              <input style={{ ...input, width: 140, padding: '4px 8px', fontSize: '0.74rem' }} placeholder="+ etiqueta" value={tagDraft} onChange={e => setTagDraft(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && tagDraft.trim()) { const v = tagDraft.trim().replace(/^#/, ''); setTagDraft(''); void act(() => platformSupportService.setTags(t.id, [...(t.tags || []), v])); } }} />
            </div>
            <div style={{ display: 'inline-flex', gap: 2, padding: 3, borderRadius: 10, border: '1px solid var(--adm-border)', alignSelf: 'flex-start' }}>
              {([['details', 'Detalhes', <ClipboardList key="d" size={13} />], ['messages', `Mensagens (${detail!.messages.length})`, <MessageSquare key="m" size={13} />], ['history', `Histórico (${detail!.events.length})`, <History key="h" size={13} />]] as Array<[Tab, string, React.ReactNode]>).map(([id, l, ic]) => (
                <button key={id} type="button" onClick={() => setTab(id)} style={{ ...secondary, height: 30, border: 'none', background: tab === id ? 'var(--adm-accent)' : 'transparent', color: tab === id ? 'var(--brand-on, #fff)' : 'var(--adm-text-title)' }}>{ic}{l}</button>
              ))}
            </div>
          </div>

          <div style={{ flex: 1, overflowY: 'auto', padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
            {tab === 'details' && (<>
              {isImp && detail!.avatar && (
                <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
                    {detail!.avatar.photo_url ? <img src={detail!.avatar.photo_url} alt="" style={{ width: 56, height: 56, borderRadius: '50%', objectFit: 'cover' }} /> : <span style={{ width: 56, height: 56, borderRadius: '50%', display: 'grid', placeItems: 'center', background: 'rgba(124,58,237,.14)', color: '#7C3AED' }}><Bot size={24} /></span>}
                    <div>
                      <div style={{ fontWeight: 800, fontSize: '1rem', color: 'var(--adm-text-title)' }}>{detail!.avatar.name}</div>
                      <div style={muted}>{detail!.avatar.is_custom ? 'Personalizado' : 'Do catálogo'} · {detail!.avatar.area === 'pos_venda' ? 'Pós-venda' : detail!.avatar.area === 'comercial' ? 'Comercial' : 'Setor a definir'} · {detail!.avatar.venue_name || 'Negócio a definir'}</div>
                    </div>
                  </div>
                  <div><span style={label}>O que deve fazer</span><div style={{ fontSize: '0.86rem', color: 'var(--adm-text-title)', whiteSpace: 'pre-wrap' }}>{detail!.avatar.brief || '—'}</div></div>
                  {Object.entries(FORM_LABEL).map(([k, l]) => {
                    const v = detail!.avatar!.request_form?.[k];
                    const txt = Array.isArray(v) ? v.join(', ') : String(v || '');
                    return txt ? <div key={k}><span style={label}>{l}</span><div style={{ fontSize: '0.84rem', color: 'var(--adm-text-title)', whiteSpace: 'pre-wrap' }}>{txt}</div></div> : null;
                  })}
                  {(detail!.avatar.attachments || []).length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}><span style={label}>Anexos</span>{detail!.avatar.attachments.map(a => <FileRow key={a.url} name={a.name} url={a.url} />)}</div>
                  )}
                </div>
              )}
              {isImp && detail!.avatar && t.master_id && <AvatarSetupPanel avatar={detail!.avatar} masterId={t.master_id} ticketId={t.id} onChanged={() => { void loadDetail(t.id); void loadList(); }} />}
              {!isImp && (
                <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div><span style={label}>Descrição</span><div style={{ fontSize: '0.88rem', color: 'var(--adm-text-title)', whiteSpace: 'pre-wrap' }}>{t.description}</div></div>
                  <div style={muted}>Módulo: {t.module}{t.venue_name ? ` · ${t.venue_name}` : ''}</div>
                  {t.image_url && <a href={t.image_url} target="_blank" rel="noopener noreferrer"><img src={t.image_url} alt="Print" style={{ maxWidth: '100%', borderRadius: 12, border: '1px solid var(--adm-border)' }} /></a>}
                  {t.video_url && <video src={t.video_url} controls style={{ maxWidth: '100%', borderRadius: 12 }} />}
                  {(t.attachments || []).map(a => <FileRow key={a.url} name={a.name} url={a.url} />)}
                </div>
              )}
            </>)}

            {tab === 'messages' && (<>
              {detail!.messages.length === 0 && <div style={muted}>Nenhuma mensagem ainda. Escreva abaixo: o cliente recebe no Suporte do F5.</div>}
              {detail!.messages.map(m => {
                const mine = m.sender_role === 'dev';
                return (
                  <div key={m.id} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '75%', padding: '8px 12px', borderRadius: 14, background: mine ? 'var(--adm-accent)' : 'var(--adm-bg-input, rgba(127,127,127,.1))', color: mine ? 'var(--brand-on, #fff)' : 'var(--adm-text-title)', fontSize: '0.84rem', whiteSpace: 'pre-wrap' }}>
                    <div style={{ fontSize: '0.66rem', fontWeight: 800, opacity: 0.8 }}>{m.sender_name}</div>
                    {m.message}
                    <div style={{ fontSize: '0.6rem', opacity: 0.7, textAlign: 'right', marginTop: 2 }}>{when(m.created_at)}</div>
                  </div>
                );
              })}
              <div ref={endRef} />
            </>)}

            {tab === 'history' && (<>
              {detail!.events.length === 0 && <div style={muted}>Sem registros ainda.</div>}
              {detail!.events.map(e => (
                <div key={e.id} style={{ display: 'flex', gap: 10 }}>
                  <span style={{ width: 8, height: 8, borderRadius: 999, marginTop: 6, flex: 'none', background: e.kind === 'note' ? 'var(--adm-accent)' : e.kind === 'status' ? '#7C3AED' : 'var(--adm-text-muted)' }} />
                  <div>
                    <div style={{ fontSize: '0.84rem', color: 'var(--adm-text-title)', whiteSpace: 'pre-wrap' }}>{e.text}</div>
                    <div style={muted}>{e.author_name || 'Sistema'} · {when(e.created_at)}</div>
                  </div>
                </div>
              ))}
            </>)}
          </div>

          {tab === 'messages' && (
            <form onSubmit={e => { e.preventDefault(); const v = text.trim(); if (!v) return; setText(''); void act(() => platformSupportService.send(t.id, v)); }}
              style={{ display: 'flex', gap: 8, padding: 12, borderTop: '1px solid var(--adm-border)' }}>
              <input style={input} placeholder="Mensagem para o cliente (ele recebe no Suporte do F5)" value={text} onChange={e => setText(e.target.value)} />
              <button type="submit" style={{ ...secondary, background: 'var(--adm-accent)', color: 'var(--brand-on, #fff)', borderColor: 'var(--adm-accent)' }} disabled={busy || !text.trim()}><Send size={14} /></button>
            </form>
          )}
          {tab === 'history' && (
            <form onSubmit={e => { e.preventDefault(); const v = note.trim(); if (!v) return; setNote(''); void act(() => platformSupportService.note(t.id, v), 'Registrado no histórico.'); }}
              style={{ display: 'flex', gap: 8, padding: 12, borderTop: '1px solid var(--adm-border)' }}>
              <input style={input} placeholder="Registrar o que foi feito (só a equipe vê)" value={note} onChange={e => setNote(e.target.value)} />
              <button type="submit" style={secondary} disabled={busy || !note.trim()}>Registrar</button>
            </form>
          )}
        </>)}
      </div>
    </div>
  );
};
