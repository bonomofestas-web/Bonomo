// Gestão: montar o avatar pedido, NA conta do cliente. Passo 1 cria; passo 2 é o mesmo cartão de configuração da conta
// (chaves com permissões, webhook, foto, negócio e funis); passo 3 envia para treinamento e avisa o cliente.
// Tudo fica gravado com o master_id do cliente (trava no banco: f5_guard_agent_owner).
import React, { useCallback, useEffect, useState } from 'react';
import { Bot, Check, Loader2, Rocket, Settings2, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { agentService, asAccount, type AiAgent } from '../../../services/agentService';
import { avatarService } from '../../../services/avatarService';
import { platformSupportService, type SupportAvatar } from '../../../services/platformSupportService';
import { AccountAvatarConfig } from './AccountAvatarConfig';
import { card, muted, primary, secondary } from './platformUi';

const step = (n: number, title: string, done: boolean, icon: React.ReactNode) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: '0.9rem', color: 'var(--adm-text-title)' }}>
    <span style={{ width: 26, height: 26, borderRadius: 999, display: 'grid', placeItems: 'center', fontSize: '0.74rem', background: done ? '#10B981' : 'var(--adm-border)', color: done ? '#fff' : 'var(--adm-text-title)' }}>{done ? <Check size={14} /> : n}</span>
    {icon}{title}
  </div>
);

export const AvatarSetupPanel: React.FC<{ avatar: SupportAvatar; masterId: string; ticketId: string; onChanged: () => void }> = ({ avatar, masterId, ticketId, onChanged }) => {
  const [agent, setAgent] = useState<AiAgent | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!avatar.agent_id) return;
    try { const list = await asAccount(masterId, () => agentService.list()); setAgent(list.agents.find(x => x.id === avatar.agent_id) || null); }
    catch { /* o cartão de configuração mostra o erro */ }
  }, [avatar.agent_id, masterId]);
  useEffect(() => { void load(); }, [load]);

  const run = async (fn: () => Promise<unknown>, ok: string, note: string) => {
    setBusy(true);
    try { await fn(); await platformSupportService.note(ticketId, note).catch(() => undefined); toast.success(ok); await load(); onChanged(); }
    catch (e: any) { toast.error(e.message || 'Não foi possível concluir.'); } finally { setBusy(false); }
  };

  if (!avatar.agent_id) {
    return (
      <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {step(1, 'Criar o avatar na conta do cliente', false, <Bot size={15} />)}
        <p style={{ ...muted, margin: 0 }}>Cria {avatar.name} desligado, no setor e no negócio pedidos. A etapa passa para "Em configuração" e o cliente recebe o aviso por e-mail, WhatsApp e Suporte.</p>
        <button type="button" style={{ ...primary, alignSelf: 'flex-start' }} disabled={busy}
          onClick={() => void run(async () => { await avatarService.provision(avatar.id); await avatarService.notifyReady(avatar.id, 'em_configuracao').catch(() => false); }, 'Avatar criado na conta. Cliente avisado.', 'Avatar criado na conta do cliente.')}>
          {busy ? <Loader2 size={14} className="spin" /> : <Bot size={14} />} Criar na conta e começar a configurar
        </button>
      </div>
    );
  }

  const savedFunnels = agent ? (agent.agent_funnel_ids?.length ? agent.agent_funnel_ids : agent.agent_funnel_id ? [agent.agent_funnel_id] : []) : [];
  const placed = savedFunnels.length > 0;
  const hasKey = (agent?.keys || []).some(k => !k.revoked_at);
  const hasHook = Boolean(agent?.webhook);
  const ready = placed && hasKey && hasHook;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {step(2, 'Configurar o avatar na conta', ready, <Settings2 size={15} />)}
        <p style={{ ...muted, margin: 0 }}>Foto, negócio, funis, chave do F5 (com as permissões escolhidas) e o aviso de mensagem (webhook). É a mesma configuração da tela de Avatares, aberta na conta do cliente.</p>
        <AccountAvatarConfig masterId={masterId} agentId={avatar.agent_id} onChanged={() => { void load(); onChanged(); }} />
      </div>

      <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {step(3, 'Enviar para treinamento', avatar.status === 'configurado', <Rocket size={15} />)}
        {avatar.status !== 'configurado' ? (<>
          <p style={{ ...muted, margin: 0 }}>A etapa passa para "Em treinamento", o avatar manda a primeira mensagem ao cliente nas Mensagens e o cliente recebe o aviso por e-mail, WhatsApp e Suporte.</p>
          <button type="button" style={{ ...primary, alignSelf: 'flex-start' }} disabled={busy || !ready}
            onClick={() => void run(async () => { await avatarService.setStatus(avatar.id, 'configurado', null); await avatarService.notifyReady(avatar.id, 'configurado').catch(() => false); }, 'Enviado para treinamento. Cliente avisado.', 'Avatar enviado para treinamento.')}>
            <Rocket size={14} /> Enviar para treinamento
          </button>
          {!ready && <span style={muted}>Falta: {[!placed && 'escolher os funis', !hasKey && 'gerar a chave do F5', !hasHook && 'salvar o webhook'].filter(Boolean).join(', ')}.</span>}
        </>) : (<>
          <p style={{ ...muted, margin: 0 }}>{avatar.released_at ? 'O cliente terminou o treinamento e liberou o avatar.' : 'Aguardando o cliente concluir o treinamento pelas Mensagens e liberar o avatar.'}</p>
          {!avatar.released_at && <button type="button" style={{ ...secondary, alignSelf: 'flex-start' }} disabled={busy}
            onClick={() => void run(() => avatarService.setStatus(avatar.id, 'em_configuracao', null), 'Voltou para configuração.', 'Avatar voltou para configuração (saiu do treinamento).')}>
            <Undo2 size={14} /> Voltar para configuração
          </button>}
        </>)}
      </div>
    </div>
  );
};
