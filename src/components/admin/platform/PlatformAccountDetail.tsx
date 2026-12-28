// Detalhe de uma conta (Master): unidades, instâncias de WhatsApp, números por unidade e cada usuário.
import React, { useEffect, useState } from 'react';
import { ArrowLeft, Bot, Building2, Loader2, MessageCircle, Users, Wifi, HardDrive, Database } from 'lucide-react';
import { formatBytes, platformService, type PlatformAccount, type PlatformAccountDetail as Detail } from '../../../services/platformService';
import { Avatar, card, dateTime, iconBtn, label, muted, num, Pill, Stat, Table, GREEN, RED, AMBER } from './platformUi';
import { UsersBrowser } from './PlatformUsers';
import { PlatformAccountAvatars } from './PlatformAccountAvatars';
import { PlatformAccountFiore } from './PlatformAccountFiore';

const instanceColor = (s: string | null) => {
  const v = String(s || '').toLowerCase();
  if (['active', 'connected', 'open', 'online'].includes(v)) return GREEN;
  if (['connecting', 'qrcode', 'pending'].includes(v)) return AMBER;
  return RED;
};

export const PlatformAccountDetail: React.FC<{ accountId: string; summary?: PlatformAccount; r2Bytes?: number | null; onBack: () => void }> = ({ accountId, summary, r2Bytes, onBack }) => {
  const [data, setData] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void platformService.accountDetail(accountId).then(d => { if (alive) { setData(d); setLoading(false); } });
    return () => { alive = false; };
  }, [accountId]);

  const acc = data?.account;
  const users = data?.users || [];
  const onlineNow = users.filter(u => u.state !== 'offline').length;
  const people = users.filter(u => !u.is_agent);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <button type="button" onClick={onBack} style={{ ...iconBtn, width: 'auto', padding: '0 12px', gap: 6, fontSize: '0.78rem', fontWeight: 700, alignSelf: 'flex-start' }}>
        <ArrowLeft size={14} /> Todas as contas
      </button>

      {loading && <div style={{ ...card, display: 'flex', alignItems: 'center', gap: 8, ...muted }}><Loader2 size={14} className="animate-spin" /> Carregando conta...</div>}

      {!loading && acc && (
        <>
          <div style={{ ...card, display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
            <Avatar name={acc.name} url={acc.avatar_url} size={64} />
            <div style={{ flex: 1, minWidth: 200 }}>
              <div style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{acc.name}</div>
              <div style={muted}>{acc.email} · conta criada em {dateTime(acc.created_at)}</div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              {!acc.active && <Pill color="#94A3B8">Inativa</Pill>}
              {summary?.is_platform && <Pill color="#7C3AED">CRM da F5</Pill>}
              <Pill color={onlineNow > 0 ? GREEN : '#94A3B8'}>{onlineNow} online</Pill>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 12 }}>
            <Stat title="Negócios" icon={<Building2 size={12} />} value={num(data?.venues.length)} />
            <Stat title="Usuários" icon={<Users size={12} />} value={num(people.length)} sub={`${people.filter(u => u.active).length} ativos`} />
            <Stat title="Avatares de IA" icon={<Bot size={12} />} value={num(users.length - people.length)} sub={`${users.filter(u => u.is_agent && u.active).length} ligados`} />
            <Stat title="Online" icon={<Wifi size={12} />} value={num(onlineNow)} tone={onlineNow ? GREEN : undefined} />
            <Stat title="Mensagens 30d" icon={<MessageCircle size={12} />} value={num(data?.venues.reduce((a, v) => a + v.messages_30d, 0))} />
            <Stat title="Banco (aprox.)" icon={<Database size={12} />} value={formatBytes(summary?.db_bytes_approx)} />
            <Stat title="Mídias R2" icon={<HardDrive size={12} />} value={r2Bytes != null ? formatBytes(r2Bytes) : '—'} />
          </div>

          <div style={card}>
            <div style={{ ...label, marginBottom: 10 }}>Negócios</div>
            <Table
              head={['Negócio', 'Equipe', 'Contatos', 'Leads', 'Clientes', 'Contratos', 'Msgs 30d', 'WhatsApp', 'Criada em']}
              align={['left', 'right', 'right', 'right', 'right', 'right', 'right', 'left', 'left']}
              rows={(data?.venues || []).map(v => [
                <strong style={{ color: 'var(--adm-text-title)' }}>{v.name}</strong>,
                num(v.collaborators), num(v.contacts), num(v.leads), num(v.clients), num(v.contracts), num(v.messages_30d),
                v.instances.length === 0 ? <span style={muted}>nenhuma</span> : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                    {v.instances.map((i, k) => (
                      <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.76rem' }}>
                        <span style={{ width: 8, height: 8, borderRadius: 999, background: instanceColor(i.status) }} />{i.name}
                        <span style={{ color: 'var(--adm-text-muted)' }}>{i.status || 'desconhecido'}</span>
                      </span>
                    ))}
                  </div>
                ),
                <span style={muted}>{dateTime(v.created_at)}</span>,
              ])}
            />
          </div>

          <PlatformAccountFiore accountId={accountId} />

          <PlatformAccountAvatars accountId={accountId} />

          <div>
            <div style={{ ...label, marginBottom: 10 }}>Usuários da conta</div>
            <UsersBrowser users={users} showAccountFilter={false} />
          </div>
          <div style={{ ...muted, fontSize: '0.72rem' }}>A Central mostra só números e identificação de usuários. Para ver dados de uma conta, peça acesso ao Master dela.</div>
        </>
      )}
    </div>
  );
};
