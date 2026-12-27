import React, { useState } from 'react';
import { ChevronDown, ChevronRight, ExternalLink, FileText, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { useAdminState } from '../../../context/AdminStateContext';
import { contractService } from '../../../services/contractService';
import { cloudflareR2Service } from '../../../lib/cloudflareR2';
import type { Client, ClientUpsellSale, Contract } from '../../../types/admin';

export interface AddendumRow { client: Client; sale: ClientUpsellSale }

const brl = (n: number) => (Number(n) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const day = (iso?: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : 'sem data');
const KIND: Record<string, string> = { sinal: 'Sinal', entrada: 'Entrada', parcela: 'Parcela', cartao: 'Cartão', saldo: 'Saldo final', pos_evento: 'Pós-evento' };

/** Aditivos: cada venda adicional com o contrato a que pertence, o plano de pagamento e o arquivo assinado. */
export const AddendumList: React.FC<{ rows: AddendumRow[]; masterId: string; canAttach: (sale: ClientUpsellSale) => boolean; onOpenContract: (c: Contract) => void }> = ({ rows, masterId, canAttach, onOpenContract }) => {
  const { venues, currentUser, updateClientUpsellSale } = useAdminState() as any;
  const [openId, setOpenId] = useState<string | null>(null);
  const [contracts, setContracts] = useState<Record<string, Contract | null>>({});
  const [sendingId, setSendingId] = useState<string | null>(null);

  const toggle = (row: AddendumRow) => {
    setOpenId(prev => (prev === row.sale.id ? null : row.sale.id));
    if (contracts[row.client.id] === undefined) {
      void contractService.getContractByClientId(row.client.id, masterId).then(c => setContracts(prev => ({ ...prev, [row.client.id]: c || null })));
    }
  };

  const attach = async (row: AddendumRow, file: File) => {
    setSendingId(row.sale.id);
    try {
      const url = await cloudflareR2Service.uploadFile(file, 'contracts');
      updateClientUpsellSale(row.client.id, row.sale.id, { additive: { name: file.name, url, uploadedAt: new Date().toISOString(), byName: currentUser?.name } });
      toast.success('Aditivo anexado.');
    } catch {
      toast.error('Não foi possível enviar o arquivo.');
    } finally {
      setSendingId(null);
    }
  };

  if (!rows.length) return <div style={{ textAlign: 'center', padding: '60px 20px', color: 'var(--adm-text-muted)', fontSize: '0.84rem' }}>Nenhuma venda adicional. Cada venda extra registrada aparece aqui para receber o aditivo.</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {rows.map(row => {
        const { client, sale } = row;
        const open = openId === sale.id;
        const contract = contracts[client.id];
        const venue = (venues || []).find((v: any) => v.id === client.venueId);
        const line: React.CSSProperties = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: '0.78rem', color: 'var(--adm-text-title)' };
        const action: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 8, border: '1px solid var(--adm-border)', background: 'transparent', color: 'var(--adm-text-title)', fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer', textDecoration: 'none' };
        return (
          <div key={`${client.id}:${sale.id}`} style={{ border: '1px solid var(--adm-border)', borderRadius: 12, background: 'var(--adm-bg-card)' }}>
            <button type="button" onClick={() => toggle(row)} aria-expanded={open}
              style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '12px 14px', background: 'transparent', border: 'none', cursor: 'pointer', textAlign: 'left', color: 'var(--adm-text-title)' }}>
              {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              <span style={{ flex: '1 1 220px', minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: '0.84rem', fontWeight: 800 }}>Aditivo: {sale.title}</span>
                <span style={{ display: 'block', fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>{client.name}{venue ? ` · ${venue.name}` : ''} · vendido em {day(sale.saleDate)} por {sale.responsibleName || 'sem responsável'}</span>
              </span>
              <span style={{ fontSize: '0.84rem', fontWeight: 800 }}>{brl(sale.value)}</span>
              <span style={{ fontSize: '0.7rem', fontWeight: 800, padding: '3px 8px', borderRadius: 6, border: '1px solid var(--adm-border)', color: sale.additive ? 'var(--adm-text-muted)' : '#D97706' }}>
                {sale.additive ? 'Aditivo anexado' : 'Falta o aditivo'}
              </span>
            </button>
            {open && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: '0 14px 14px 41px' }}>
                <div style={line}>
                  <strong>Contrato:</strong>
                  {contract === undefined ? <span>Carregando...</span> : contract ? (
                    <>
                      <span>{(contract as any).contractCode || (contract as any).code || 'sem número'} · {brl(contract.totalAmount)}</span>
                      <button type="button" style={action} onClick={() => onOpenContract(contract)}><FileText size={13} /> Ver contrato</button>
                    </>
                  ) : <span>Cliente sem contrato aprovado vinculado.</span>}
                </div>
                <div style={{ ...line, flexDirection: 'column', alignItems: 'flex-start', gap: 3 }}>
                  <strong>Pagamento:</strong>
                  {sale.paymentStatus === 'pago' ? <span>Pago à vista{sale.paymentMethod ? ` (${sale.paymentMethod})` : ''}</span>
                    : sale.schedule?.length ? sale.schedule.map(i => (
                      <span key={`${i.kind}:${i.seq}`}>{KIND[i.kind] || i.kind}{i.totalSeq > 1 ? ` ${i.seq}/${i.totalSeq}` : ''} · {day(i.dueDate)} · {brl(i.amount)}</span>
                    )) : <span>A receber{sale.firstDueDate ? ` a partir de ${day(sale.firstDueDate)}` : ''}</span>}
                </div>
                <div style={line}>
                  {sale.additive && (
                    <a href={sale.additive.url} target="_blank" rel="noopener noreferrer" style={action}><ExternalLink size={13} /> Abrir {sale.additive.name}</a>
                  )}
                  {canAttach(sale) && (
                    <label style={action}>
                      <Upload size={13} /> {sendingId === sale.id ? 'Enviando...' : sale.additive ? 'Trocar arquivo' : 'Anexar aditivo'}
                      <input type="file" accept=".pdf,image/*,.doc,.docx" hidden disabled={sendingId === sale.id}
                        onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void attach(row, f); }} />
                    </label>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
