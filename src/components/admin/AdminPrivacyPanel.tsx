// Privacidade e dados: o que o sistema coleta, por quê, e (só o responsável principal) baixar os dados e apagar a conta.
import React, { useCallback, useEffect, useState } from 'react';
import { ChevronRight, Download, FileText, Loader2, Lock, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { privacyService, EXPORT_ENABLED, EXPORT_LOCKED_NOTE, type DeletionStatus } from '../../services/privacyService';
import { LEGAL_PAGES } from '../public/legalText';

const card: React.CSSProperties = { background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16, padding: 24, boxShadow: 'var(--adm-shadow)' };
const btn: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 8, padding: '10px 16px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontSize: '0.84rem', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' };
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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={card}>
        <h3 style={{ margin: '0 0 4px', fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Termos e políticas</h3>
        <p style={{ ...muted, margin: '0 0 12px' }}>Toque em um documento para ler. Ele abre em outra aba.</p>
        {LEGAL_PAGES.map(doc => (
          <a key={doc.id} href={`/${doc.id}`} target="_blank" rel="noreferrer" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 0', borderTop: '1px solid var(--adm-border)', textDecoration: 'none', color: 'var(--adm-text-title)', fontSize: '0.86rem', fontWeight: 700 }}>
            <FileText size={15} />
            <span style={{ flex: 1 }}>{doc.title}</span>
            <ChevronRight size={15} color="var(--adm-text-muted)" />
          </a>
        ))}
      </div>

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
      </div>

      {status && !status.is_owner && (
        <div style={card}>
          <p style={{ ...muted, margin: 0 }}>Baixar os dados e cancelar a conta são ações do responsável principal da empresa. Para pedir qualquer um dos dois, fale com ele.</p>
        </div>
      )}

      {status?.is_owner && (
        <>
          <div style={card}>
            <h3 style={{ margin: '0 0 4px', fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Baixar meus dados</h3>
            <p style={{ ...muted, margin: '0 0 14px' }}>Gera um arquivo com todos os registros da empresa. Senhas e chaves de acesso não entram. Arquivos de mídia ficam de fora; só os registros são exportados.</p>
            <button type="button" style={{ ...btn, ...(EXPORT_ENABLED ? null : { opacity: 0.5, cursor: 'not-allowed' }) }} onClick={doExport} disabled={!EXPORT_ENABLED || busy !== null}>
              {busy === 'export' ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
              {busy === 'export' ? `Preparando ${progress}` : 'Baixar arquivo'}
            </button>
            {!EXPORT_ENABLED && <p style={{ ...muted, margin: '10px 0 0' }}>{EXPORT_LOCKED_NOTE}</p>}
          </div>

          <div style={card}>
            <p style={{ ...muted, margin: 0 }}>Para cancelar a conta e apagar os dados, use a seção <strong>Assinatura</strong> destas configurações.</p>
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
        <h2 style={{ margin: '12px 0 6px', fontSize: '1.15rem', color: 'var(--adm-text-title)' }}>Conta encerrada</h2>
        <p style={{ ...muted, margin: '0 0 18px' }}>
          Esta conta foi cancelada e fica guardada até {when(scheduledFor)}. Depois dessa data, todos os dados são apagados por completo e não há como recuperar.
          {status?.is_owner ? ` Para voltar a usar, reative a conta abaixo.${EXPORT_ENABLED ? ' Antes, se quiser, baixe seus dados.' : ' Para receber uma cópia dos dados, fale com o suporte.'}` : ' Quem pode reativar é o responsável principal da empresa.'}
        </p>
        {status?.is_owner && (
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button type="button" style={{ ...btn, ...(EXPORT_ENABLED ? null : { opacity: 0.5, cursor: 'not-allowed' }) }} onClick={exportData} disabled={!EXPORT_ENABLED || busy !== null}>
              {busy === 'export' ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}{busy === 'export' ? `Preparando ${progress}` : 'Baixar meus dados'}
            </button>
            <button type="button" style={{ ...btn, background: 'var(--adm-accent)', borderColor: 'var(--adm-accent)', color: '#fff' }} onClick={cancel} disabled={busy !== null}>
              {busy === 'cancel' ? <Loader2 size={14} className="animate-spin" /> : <Undo2 size={14} />}Reativar minha conta
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
