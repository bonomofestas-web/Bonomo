import { useIsMobile } from '../../hooks/useIsMobile';
import React, { useEffect, useState } from 'react';
import { X, ChevronLeft, ChevronRight, Check } from 'lucide-react';
import { AdminWhatsAppWorkspaceView } from './AdminWhatsAppWorkspaceView';
import { AdminTaskCompletionModal } from './AdminTaskCompletionModal';
import { TaskPanelContext } from './LeadTaskPanel';

export interface WorkspaceItem {
  /** Identificador do item (tarefa, proposta...) */
  key: string;
  leadId: string;
  funnelId?: string;
  title: string;
  subtitle?: string;
  /** Item ja resolvido (esconde o botao de concluir) */
  done?: boolean;
  /** Tarefa: abre como aba ao lado da ficha do lead, em vez de aparecer na barra de cima */
  taskId?: string;
  /** Descricao do que executar: aparece resumida, com "Ver mais" abrindo o texto inteiro */
  description?: string;
}

interface Props {
  items: WorkspaceItem[];
  startIndex?: number;
  onClose: () => void;
  /** "Concluir e ir para a proxima": o chamador marca o item como feito; o painel avanca sozinho */
  onComplete?: (item: WorkspaceItem, feedback?: string) => void;
  /** Ao concluir, pede o resultado da execucao (mesmo modal das tarefas) antes de seguir */
  requireFeedback?: boolean;
  completeLabel?: string;
  /** Faixa extra logo abaixo do titulo (ex.: dados da proposta) */
  headerExtra?: (item: WorkspaceItem) => React.ReactNode;
  /** Sem a barra de cima: o X da propria conversa fecha o painel todo (dashboard, Agenda) */
  bare?: boolean;
}

const iconBtn = (disabled: boolean): React.CSSProperties => ({
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 32, height: 32, borderRadius: 8,
  border: '1px solid var(--adm-border)', background: 'transparent', color: disabled ? 'var(--adm-text-muted)' : 'var(--adm-text-title)',
  cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.45 : 1,
});

/**
 * Painel grande sobre a tela atual: titulo do item no topo, ficha do lead de um lado e o WhatsApp completo do outro (sem a lista
 * de conversas). Seta para pular para o proximo item, que ja abre o lead dele. Serve para resolver follow-ups sem sair da tela
 * inicial e para conversar com o lead de uma proposta.
 */
export const LeadWorkspaceModal: React.FC<Props> = ({ items, startIndex = 0, onClose, onComplete, completeLabel = 'Concluir e ir para a próxima', headerExtra, requireFeedback = false, bare = false }) => {
  const [index, setIndex] = useState(Math.min(Math.max(startIndex, 0), Math.max(items.length - 1, 0)));
  const [doneKeys, setDoneKeys] = useState<Set<string>>(new Set());
  const [askingFeedback, setAskingFeedback] = useState(false);
  const [showDescription, setShowDescription] = useState(false);
  const item = items[index];
  const isMobile = useIsMobile();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !askingFeedback) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, askingFeedback]);

  if (!item) return null;
  const hasPrev = index > 0;
  const hasNext = index < items.length - 1;
  const isDone = item.done || doneKeys.has(item.key);

  const finishComplete = (feedback?: string) => {
    onComplete?.(item, feedback);
    setDoneKeys(prev => new Set(prev).add(item.key));
    if (hasNext) setIndex(index + 1); else onClose();
  };
  const complete = () => {
    if (requireFeedback) setAskingFeedback(true);
    else finishComplete();
  };

  const taskPanel = item.taskId ? { taskId: item.taskId, done: isDone, onComplete: onComplete ? complete : undefined } : null;

  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 1300, background: 'rgba(15,23,42,0.55)', backdropFilter: 'blur(2px)' }}
      onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div data-tour="lead-workspace" style={{ position: 'absolute', inset: isMobile ? 0 : '3vh 3vw', paddingTop: isMobile ? 'env(safe-area-inset-top)' : 0, display: 'flex', flexDirection: 'column', borderRadius: isMobile ? 0 : 16, overflow: 'hidden', background: 'var(--adm-bg-card, #fff)', border: isMobile ? 'none' : '1px solid var(--adm-border)', boxShadow: '0 24px 60px rgba(0,0,0,0.35)' }}>
        {!bare && (
        <header style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 8 : 12, flexWrap: isMobile ? 'wrap' : 'nowrap', padding: isMobile ? '8px 10px' : '10px 16px', borderBottom: '1px solid var(--adm-border)', background: 'var(--adm-bg-surface, #F8FAFC)', flexShrink: 0 }}>
          {isMobile && <button type="button" onClick={onClose} aria-label="Voltar" style={{ ...iconBtn(false), width: 40, height: 40, flexShrink: 0 }}><ChevronLeft size={22} /></button>}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '0.95rem', fontWeight: 800, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.taskId ? 'Tarefas' : item.title}</div>
            {item.subtitle && <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.subtitle}</div>}
            {item.description && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0, marginTop: 2 }}>
                <span style={{ flex: 1, minWidth: 0, fontSize: '0.74rem', color: 'var(--adm-text-body, var(--adm-text-muted))', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {item.description.replace(/\s+/g, ' ')}
                </span>
                <button type="button" onClick={() => setShowDescription(true)} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--adm-accent)', fontSize: '0.72rem', fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0 }}>
                  Ver mais
                </button>
              </div>
            )}
          </div>
          {items.length > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button type="button" onClick={() => hasPrev && setIndex(index - 1)} disabled={!hasPrev} aria-label="Item anterior" title="Anterior" style={iconBtn(!hasPrev)}><ChevronLeft size={17} /></button>
              <span style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--adm-text-muted)', minWidth: 44, textAlign: 'center' }}>{index + 1} de {items.length}</span>
              <button type="button" onClick={() => hasNext && setIndex(index + 1)} disabled={!hasNext} aria-label="Próximo item" title="Próximo" style={iconBtn(!hasNext)}><ChevronRight size={17} /></button>
            </div>
          )}
          {onComplete && !isDone && (
            <button type="button" onClick={complete} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 8, border: 'none', background: '#059669', color: '#fff', fontSize: '0.78rem', fontWeight: 800, cursor: 'pointer', whiteSpace: 'nowrap' }}>
              <Check size={14} /> {hasNext ? completeLabel : 'Concluir'}
            </button>
          )}
          {isDone && <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#059669' }}>Concluída</span>}
          {!isMobile && <button type="button" onClick={onClose} aria-label="Fechar" title="Fechar (Esc)" style={iconBtn(false)}><X size={16} /></button>}
        </header>
        )}
        {headerExtra && <div style={{ flexShrink: 0, borderBottom: '1px solid var(--adm-border)' }}>{headerExtra(item)}</div>}
        <div key={item.key} className="f5-fade-in" style={{ flex: 1, minHeight: 0 }}>
          {/* key = lead: ao pular para o proximo item o painel reabre ja no lead dele (com esmaecimento leve, sem piscar) */}
          <TaskPanelContext.Provider value={taskPanel}>
            <AdminWhatsAppWorkspaceView key={item.leadId} initialLeadId={item.leadId} activeFunnelId={item.funnelId} isEmbeddedInFunnel hideConversationList onClose={bare || isMobile ? onClose : undefined} />
          </TaskPanelContext.Provider>
        </div>
      </div>

      {showDescription && item.description && (
        <div
          style={{ position: 'fixed', inset: 0, zIndex: 1400, background: 'rgba(15,23,42,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
          onMouseDown={e => { e.stopPropagation(); if (e.target === e.currentTarget) setShowDescription(false); }}
        >
          <div style={{ width: '100%', maxWidth: 520, maxHeight: '70vh', display: 'flex', flexDirection: 'column', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 14, boxShadow: '0 24px 60px rgba(0,0,0,0.3)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: '1px solid var(--adm-border)' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: '0.7rem', fontWeight: 800, color: 'var(--adm-text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>O que executar</div>
                <div style={{ fontSize: '0.92rem', fontWeight: 800, color: 'var(--adm-text-title)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.title}</div>
              </div>
              <button type="button" onClick={() => setShowDescription(false)} aria-label="Fechar" style={iconBtn(false)}><X size={16} /></button>
            </div>
            <div style={{ padding: 16, overflowY: 'auto', fontSize: '0.84rem', lineHeight: 1.55, color: 'var(--adm-text-title)', whiteSpace: 'pre-wrap' }}>
              {item.description}
            </div>
          </div>
        </div>
      )}

      <AdminTaskCompletionModal
        isOpen={askingFeedback}
        taskTitle={item.title}
        onClose={() => setAskingFeedback(false)}
        onConfirm={(feedback) => {
          setAskingFeedback(false);
          finishComplete(feedback);
        }}
      />
    </div>
  );
};
