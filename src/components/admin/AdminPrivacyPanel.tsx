// Privacidade e dados: o que o sistema coleta, por quê, e (só o responsável principal) baixar os dados e apagar a conta.
import React, { useCallback, useEffect, useState } from 'react';
import { Download, ExternalLink, Loader2, Lock, Trash2, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { privacyService, type DeletionStatus } from '../../services/privacyService';

const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16, padding: 24, boxShadow: 'var(--adm-shadow)' };
const input: React.CSSProperties = { width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', fontSize: '0.88rem', fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box' };
const btn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 8, padding: '10px 16px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontSize: '0.84rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' };
const danger: React.CSSProperties = { ...btn, background: '#DC2626', borderColor: '#DC2626', color: '#fff' };
const muted: React.CSSProperties = { color: 'var(--adm-text-muted)', fontSize: '0.82rem', lineHeight: 1.55 };

const COLLECTED: Array<{ what: string; why: string }> = [
  { what: 'Cadastro da empresa e da equipe (nome, e-mail, telefone, cargo, foto)', why: 'Criar a conta, dar acesso e cobrar o plano.' },
  { what: 'Acesso: senha protegida, entradas, presença online e tela em uso', why: 'Proteger a conta e mostrar à equipe quem está online.' },
  { what: 'Contatos e leads (nome, telefone, e-mail, documento, anotações, etapa, origem)', why: 'Atendimento e gestão comercial da sua empresa.' },
  { what: 'Conversas de WhatsApp, áudios, imagens, vídeos e documentos', why: 'Mostrar e responder as conversas dentro do sistema.' },
  { what: 'Agenda, tarefas, contratos e financeiro', why: 'Os registros que a sua equipe lança no dia a dia.' },
  { what: 'Trechos de conversa enviados ao provedor de IA (só se houver avatar ativo)', why: 'Gerar as respostas do avatar.' },
  { what: 'Registros técnicos de funcionamento e erros', why: 'Corrigir falhas e manter o sistema estável.' },
];

const when = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });

export const PrivacyPanel: React.FC = () => {
  const [status, setStatus] = useState<DeletionStatus | null>(null);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState('');

  const load = useCallback(() => { void privacyService.deletionStatus().then(setStatus).catch(() => setStatus(null)); }, []);
  useEffect(load, [load]);

  const doExport = async () => {
    setBusy('export');
    try { await privacyService.exportAll(setProgress); toast.success('Arquivo gerado.'); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível exportar.'); }
    finally { setBusy(null); setProgress(''); }
  };
  const doRequest = async () => {
    setBusy('request');
    try { setStatus(await privacyService.requestDeletion(confirm)); setConfirm(''); toast.success('Exclusão agendada. Você tem 15 dias para desistir.'); window.location.reload(); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível pedir a exclusão.'); }
    finally { setBusy(null); }
  };
  const doCancel = async () => {
    setBusy('cancel');
    try { setStatus(await privacyService.cancelDeletion()); toast.success('Exclusão cancelada. Sua conta voltou ao normal.'); window.location.reload(); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível cancelar.'); }
    finally { setBusy(null); }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={card}>
        <h3 style={{ margin: '0 0 4px', fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Privacidade e dados</h3>
        <p style={{ ...muted, margin: '0 0 16px' }}>O que o sistema guarda da sua empresa e para que serve cada coisa.</p>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {COLLECTED.map(c => (
            <div key={c.what} style={{ padding: '10px 0', borderTop: '1px solid var(--adm-border)' }}>
              <div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{c.what}</div>
              <div style={muted}>{c.why}</div>
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
          <a href="/termos" target="_blank" rel="noreferrer" style={{ ...btn, textDecoration: 'none' }}><ExternalLink size={14} />Termos de Uso</a>
          <a href="/privacidade" target="_blank" rel="noreferrer" style={{ ...btn, textDecoration: 'none' }}><ExternalLink size={14} />Política de Privacidade</a>
        </div>
      </div>

      {status && !status.is_owner && (
        <div style={card}>
          <p style={{ ...muted, margin: 0 }}>Baixar os dados e apagar a conta são ações do responsável principal da empresa. Para pedir qualquer um dos dois, fale com ele.</p>
        </div>
      )}

      {status?.is_owner && (
        <>
          <div style={card}>
            <h3 style={{ margin: '0 0 4px', fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Baixar meus dados</h3>
            <p style={{ ...muted, margin: '0 0 14px' }}>Gera um arquivo com todos os registros da empresa. Senhas e chaves de acesso não entram. Arquivos de mídia ficam de fora; só os registros são exportados.</p>
            <button type="button" style={btn} onClick={doExport} disabled={busy !== null}>
              {busy === 'export' ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
              {busy === 'export' ? `Preparando ${progress}` : 'Baixar arquivo'}
            </button>
          </div>

          <div style={{ ...card, borderColor: 'rgba(220,38,38,0.35)' }}>
            <h3 style={{ margin: '0 0 4px', fontSize: '1rem', fontWeight: 800, color: '#DC2626' }}>Apagar a conta por completo</h3>
            {status.pending ? (
              <>
                <p style={{ ...muted, margin: '0 0 14px' }}>
                  A exclusão está agendada para {when(status.pending.scheduled_for)}. Até lá você pode desistir e a conta volta ao normal.
                </p>
                <button type="button" style={btn} onClick={doCancel} disabled={busy !== null}>
                  {busy === 'cancel' ? <Loader2 size={14} className="animate-spin" /> : <Undo2 size={14} />}Cancelar a exclusão
                </button>
              </>
            ) : (
              <>
                <p style={{ ...muted, margin: '0 0 10px' }}>
                  Apaga contatos, leads, conversas, arquivos, contratos, equipe, conexões de WhatsApp e avatares. A conta fica bloqueada por 15 dias, tempo em que você pode desistir. Depois disso, não há volta. Ficam guardados apenas o registro de cobrança e pagamentos e o comprovante da exclusão, sem conteúdo.
                </p>
                <p style={{ ...muted, margin: '0 0 14px' }}>Antes, baixe seus dados. Para confirmar, digite o nome da empresa: <strong>{status.company}</strong></p>
                <input style={{ ...input, marginBottom: 12 }} value={confirm} onChange={e => setConfirm(e.target.value)} placeholder="Nome da empresa" />
                <button type="button" style={{ ...danger, opacity: confirm.trim() ? 1 : 0.5 }} onClick={doRequest} disabled={busy !== null || !confirm.trim()}>
                  {busy === 'request' ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}Pedir exclusão da conta
                </button>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
};

/** Tela cheia enquanto a exclusão está agendada: só o responsável pode desistir ou baixar os dados. */
export const AccountDeletionLock: React.FC<{ scheduledFor: string }> = ({ scheduledFor }) => {
  const [status, setStatus] = useState<DeletionStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState('');
  useEffect(() => { void privacyService.deletionStatus().then(setStatus).catch(() => setStatus(null)); }, []);

  const cancel = async () => {
    setBusy('cancel');
    try { await privacyService.cancelDeletion(); window.location.reload(); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível cancelar.'); setBusy(null); }
  };
  const exportData = async () => {
    setBusy('export');
    try { await privacyService.exportAll(setProgress); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível exportar.'); }
    finally { setBusy(null); setProgress(''); }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 100000, background: 'var(--adm-bg-page, #0b0912)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div style={{ ...card, maxWidth: 480, width: '100%', textAlign: 'center' }}>
        <Lock size={28} color="#DC2626" />
        <h2 style={{ margin: '12px 0 6px', fontSize: '1.15rem', color: 'var(--adm-text-title)' }}>Conta em processo de exclusão</h2>
        <p style={{ ...muted, margin: '0 0 18px' }}>
          Esta conta será apagada por completo em {when(scheduledFor)}. Até lá o acesso está bloqueado.
          {status?.is_owner ? ' Se você desistiu, cancele abaixo e tudo volta ao normal.' : ' Quem pode cancelar é o responsável principal da empresa.'}
        </p>
        {status?.is_owner && (
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button type="button" style={btn} onClick={exportData} disabled={busy !== null}>
              {busy === 'export' ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}{busy === 'export' ? `Preparando ${progress}` : 'Baixar meus dados'}
            </button>
            <button type="button" style={{ ...btn, background: 'var(--adm-accent)', borderColor: 'var(--adm-accent)', color: '#fff' }} onClick={cancel} disabled={busy !== null}>
              {busy === 'cancel' ? <Loader2 size={14} className="animate-spin" /> : <Undo2 size={14} />}Cancelar a exclusão
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
