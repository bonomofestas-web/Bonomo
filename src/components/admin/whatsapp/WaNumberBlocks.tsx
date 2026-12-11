import React from 'react';
import { ArrowRightLeft, Smartphone } from 'lucide-react';
import { formatPhone } from '../../../utils/phoneFormatter';
import { messageSourceId } from '../../../utils/senderResolver';
import type { LeadActivity } from '../../../types/admin';

/**
 * Chat unico em blocos por TELEFONE: o bloco so se divide quando a conversa e encerrada ou muda o numero (o nosso ou o do cliente).
 * Registros de visualizacao ficam dentro do bloco. Recebe os itens ja desenhados (mesmo indice).
 */
const KOMMO = 'kommo';

/** Número do cliente de uma mensagem: `label` é "WhatsApp 1", "WhatsApp 2"... */
export interface ClientNumber { tail: string; label: string; phone: string }

export function groupByNumber(
  acts: LeadActivity[], sources: any[], dark: boolean, originId: string | undefined,
  activeSenderId: string | undefined, nodes: React.ReactNode[],
  clientOf?: (a: LeadActivity) => ClientNumber | null,
): React.ReactNode {
  const sourceOf = (id: string) => sources.find(s => s.id === id);
  const digitsOf = (id: string) => String(sourceOf(id)?.configuration?.connectedPhone || sourceOf(id)?.configuration?.whatsappNumber || '').replace(/\D/g, '');
  // o mesmo numero recadastrado em outra instancia continua no mesmo bloco
  const keyOf = (id: string) => digitsOf(id).slice(-8) || id;
  const isEnd = (a: LeadActivity) => Boolean((a.metadata as any)?.isSessionEnd) || /conversa encerrada|atendimento finalizado/i.test(a.title || '');
  const isMessage = (a: LeadActivity) => a.type === 'contact' && !isEnd(a) && !(a.metadata as any)?.isViewAudit && a.title !== 'Mensagem Visualizada';

  type Group = { chip: string; client: ClientNumber | null; start: number; end: number; closed: boolean };
  const groups: (Group | { marker: number })[] = [];
  let open: Group | null = null;
  // mensagem sem numero identificado segue o bloco anterior (ou a origem do lead)
  let last = originId || '';
  // mensagem sem numero do cliente segue a anterior
  let lastClient: ClientNumber | null = null;
  acts.forEach((a, i) => {
    // histórico importado do Kommo: bloco próprio "Indefinido" (não tem número do F5)
    const chip = isMessage(a) ? ((a.metadata as any)?.importedFrom === 'kommo' ? KOMMO : (messageSourceId(a, sources) || last)) : last;
    if (isMessage(a)) last = chip;
    const client: ClientNumber | null = (isMessage(a) && clientOf?.(a)) || lastClient;
    if (isMessage(a)) lastClient = client;
    if (!nodes[i]) return;
    if (isEnd(a)) {
      // o aviso de encerramento fica fora, logo abaixo da caixa que ele fecha
      if (open) open.closed = true;
      open = null;
      groups.push({ marker: i });
    } else if (open && (!isMessage(a) || (keyOf(open.chip) === keyOf(chip) && (!open.client || !client || open.client.tail === client.tail)))) {
      open.end = i;
      if (isMessage(a)) { open.chip = chip; open.client = client; }
    } else if (isMessage(a) && chip) {
      open = { chip, client, start: i, end: i, closed: false };
      groups.push(open);
    } else {
      groups.push({ marker: i });
    }
  });

  const nameOf = (id: string) => (id === KOMMO ? 'Indefinido' : String(sourceOf(id)?.name || 'WhatsApp').replace(/\(?F5 System\)?/gi, '').trim());
  const phoneOf = (id: string) => (digitsOf(id) ? formatPhone(digitsOf(id)) : '');

  // caixa creme, sem sombra; os baloes recebidos ficam um tom abaixo para nao sumirem
  const border = dark ? 'rgba(255,255,255,0.18)' : '#ddd3c2';
  const line = dark ? 'rgba(255,255,255,0.10)' : '#ebe3d4';
  const muted: React.CSSProperties = { fontSize: '0.70rem', fontWeight: 600, color: dark ? '#8696a0' : '#667781' };
  const boxStyle = {
    display: 'flex', flexDirection: 'column', gap: 'inherit', width: '100%', margin: '14px 0', flexShrink: 0,
    background: dark ? '#111b21' : '#fffdf8', border: `1px solid ${border}`, borderRadius: '10px',
    '--wa-in-bg': '#f4efe4',
  } as React.CSSProperties;

  const blocks = groups.filter((g): g is Group => 'chip' in g);

  return (
    <>
      {groups.map(g => {
        if ('marker' in g) return <React.Fragment key={`o-${acts[g.marker].id}`}>{nodes[g.marker]}</React.Fragment>;
        const next = blocks[blocks.indexOf(g) + 1];
        const ourChange = Boolean(next && keyOf(next.chip) !== keyOf(g.chip));
        const clientChange = Boolean(next?.client && g.client && next.client.tail !== g.client.tail);
        const switched = !g.closed && (ourChange || clientChange);
        // ultimo bloco aberto, mas o envio agora sai por outro numero (ex.: lead mudou de funil)
        const outdated = !g.closed && !next && Boolean(activeSenderId && keyOf(activeSenderId) !== keyOf(g.chip));
        const started = acts[g.start].timestamp ? new Date(acts[g.start].timestamp).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '';
        return (
          <React.Fragment key={`c-${acts[g.start].id}`}>
          <div style={boxStyle}>
            <div style={{ ...muted, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', padding: '9px 14px', borderBottom: `1px solid ${line}`, marginBottom: '6px' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', minWidth: 0, flexWrap: 'wrap' }}>
                <Smartphone size={14} style={{ flexShrink: 0 }} />
                <strong style={{ fontSize: '0.78rem', color: dark ? '#e9edef' : '#111b21' }}>{nameOf(g.chip)}</strong>
                <span>{phoneOf(g.chip)}</span>
                {g.client && (
                  <span style={{ padding: '2px 8px', borderRadius: 999, border: `1px solid ${border}`, whiteSpace: 'nowrap', color: dark ? '#e9edef' : '#111b21' }}>
                    Cliente: <strong>{g.client.label}</strong> {g.client.phone}
                  </span>
                )}
              </span>
              <span style={{ whiteSpace: 'nowrap' }}>{started ? `Desde ${started}` : ''}</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'inherit', padding: g.closed || switched ? '0 14px 14px' : '0 14px' }}>{nodes.slice(g.start, g.end + 1)}</div>
            {!g.closed && !switched && (
              <div style={{ ...muted, textAlign: 'right', padding: '8px 14px', color: outdated ? muted.color : '#10b981' }}>
                {outdated ? `Histórico. A próxima mensagem sairá por ${nameOf(activeSenderId!)}` : `Conversa por ${nameOf(g.chip)}`}
              </div>
            )}
          </div>
          {switched && next && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '12px', width: '100%', margin: '6px 0' }}>
              <div style={{ flex: 1, height: '1px', background: line }} />
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '6px 16px', borderRadius: '999px', background: dark ? 'rgba(245,158,11,0.12)' : '#fffbeb', border: `1px solid ${dark ? 'rgba(245,158,11,0.3)' : '#fde68a'}`, color: dark ? '#fbbf24' : '#92400e', fontSize: '0.74rem', fontWeight: 600 }}>
                <ArrowRightLeft size={14} style={{ flexShrink: 0 }} />
                {ourChange
                  ? <span>Conversa encerrada: continuou por <strong>{nameOf(next.chip)}</strong>{phoneOf(next.chip) ? ` (${phoneOf(next.chip)})` : ''}</span>
                  : <span>Continuou no <strong>{next.client?.label}</strong> do cliente ({next.client?.phone})</span>}
                {acts[next.start].timestamp && <span style={{ opacity: 0.7, fontSize: '0.68rem' }}>• {new Date(acts[next.start].timestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>}
              </div>
              <div style={{ flex: 1, height: '1px', background: line }} />
            </div>
          )}
          </React.Fragment>
        );
      })}
    </>
  );
}
