// Historico de alteracoes de um contrato (somente leitura: o banco grava, ninguem edita).
import React, { useEffect, useState } from 'react';
import { History } from 'lucide-react';
import { eventTimeService, type ContractHistoryEntry } from '../../../services/eventTimeService';

const LABEL: Record<string, string> = {
  event_date: 'Data da festa', event_schedule: 'Data e horário da festa', event_time: 'Horário da festa', event_end_time: 'Término da festa', guest_count: 'Convidados', event_type: 'Tipo de evento',
  package_name: 'Pacote', contract_title: 'Título', venue_id: 'Negócio', total_amount: 'Valor total', signal_amount: 'Sinal', entry_amount: 'Entrada',
  balance_amount: 'Saldo', payment_terms: 'Condições de pagamento', payment_summary: 'Resumo do pagamento', client_snapshot: 'Dados do contratante',
  commercial_fields_snapshot: 'Dados comerciais', sdr_name: 'SDR', closer_name: 'Closer', approval_status: 'Situação', rejection_reason: 'Motivo da devolução',
  closed_at: 'Data do fechamento', notes: 'Observações', handover_notes: 'Passagem para o pós-venda', contract_file_url: 'Contrato assinado',
  payment_file_url: 'Comprovante', attachments: 'Anexos', card_guest_count: 'Convidados (ficha do cliente)', card_event_date: 'Data da festa (ficha do cliente)',
};
const STATUS: Record<string, string> = { pending_approval: 'Em fechamento', approved: 'Aprovado', completed: 'Concluído', canceled: 'Cancelado', rejected: 'Devolvido' };

const show = (field: string, v?: string) => {
  if (v === undefined || v === '') return 'vazio';
  if (/_amount$/.test(field)) return Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  if (/event_date$|closed_at$/.test(field)) { const m = v.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[3]}/${m[2]}/${m[1]}`; }
  if (field === 'approval_status') return STATUS[v] || v;
  if (field === 'venue_id') return 'outro negócio';
  return v;
};

export const ContractHistory: React.FC<{ contractId: string; masterId: string; refreshKey?: unknown; onlyFields?: string[] }> = ({ contractId, masterId, refreshKey, onlyFields }) => {
  const [rows, setRows] = useState<ContractHistoryEntry[] | null>(null);
  useEffect(() => {
    let alive = true;
    setRows(null);
    void eventTimeService.history(contractId, masterId).then(r => { if (alive) setRows(r); });
    return () => { alive = false; };
  }, [contractId, masterId, refreshKey]);

  const list = (rows || []).filter(r => !onlyFields || onlyFields.includes(r.field));
  return (
    <div style={{ border: '1px solid var(--adm-border)', borderRadius: 10, padding: 14, display: 'flex', flexDirection: 'column', gap: 8, flexShrink: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.74rem', fontWeight: 800, color: 'var(--adm-text-title)', textTransform: 'uppercase' }}>
        <History size={14} /> Histórico de alterações
      </div>
      {rows === null && <span style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>Carregando...</span>}
      {rows !== null && !list.length && <span style={{ fontSize: '0.76rem', color: 'var(--adm-text-muted)' }}>Nenhuma alteração registrada.</span>}
      <div style={{ maxHeight: 220, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
        {list.map(r => (
          <div key={r.id} style={{ fontSize: '0.76rem', borderTop: '1px solid var(--adm-border)', paddingTop: 6 }}>
            <div style={{ color: 'var(--adm-text-title)' }}>
              <strong>{LABEL[r.field] || r.field}</strong>
              {r.oldValue === undefined && r.newValue === undefined ? ' alterado' : `: ${show(r.field, r.oldValue)} para ${show(r.field, r.newValue)}`}
            </div>
            <div style={{ color: 'var(--adm-text-muted)' }}>
              {r.authorName} · {new Date(r.createdAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}{r.reason ? ` · ${r.reason}` : ''}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
