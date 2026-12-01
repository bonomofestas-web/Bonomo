// Infraestrutura: Supabase, Cloudflare R2 e Vercel em detalhe (consumo, limite, projeção, custo e onde agir).
import React, { useMemo, useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Cloud, Database, GitCommit, Globe, HardDrive, Layers, Server, Timer, Users, Zap, XCircle } from 'lucide-react';
import {
  formatBytes, PLATFORM_LIMITS, PLATFORM_PRICES, projectMonth,
  type DbHealth, type R2Usage, type SupabaseUsage, type UsageSnapshot, type VercelUsage,
} from '../../../services/platformService';
import {
  ACCENT, AMBER, BarList, ConfigureCard, Gauge, GREEN, MeasureButton, Pill, RED, SectionHeader, Table, Tabs,
  ago, card, compact, dateTime, label, muted, num, pct, usd,
} from './platformUi';

type Tab = 'supabase' | 'r2' | 'vercel';

interface Props {
  db: DbHealth | null;
  sb: UsageSnapshot<SupabaseUsage> | null;
  r2: UsageSnapshot<R2Usage> | null;
  vercel: UsageSnapshot<VercelUsage> | null;
  measuring: string | null;
  onMeasure: (what: Tab | 'db') => void;
  accountName: Map<string, string>;
}

const Measured: React.FC<{ at?: string | null; cached?: boolean }> = ({ at, cached }) =>
  at ? <span style={{ ...muted, fontSize: '0.7rem' }}>Medido {ago(at)}{cached ? ' (cache)' : ''}</span> : null;

const ErrorLine: React.FC<{ text?: string }> = ({ text }) => text ? (
  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.76rem', color: RED }}><AlertTriangle size={13} />{text}</div>
) : null;

/* ───────────────────────── Supabase ───────────────────────── */
const SupabaseTab: React.FC<Props> = ({ db, sb, measuring, onMeasure }) => {
  const d = sb?.data;
  const routes = d?.routes_24h?.rows || [];
  const hourly = d?.hourly_24h?.rows || [];
  const bytes24h = hourly.reduce((a, r) => a + Number(r.bytes || 0), 0);
  const req24h = hourly.reduce((a, r) => a + Number(r.requests || 0), 0);
  const egressMonthEstimate = bytes24h * 30;
  const statuses = d?.statuses_24h?.rows || [];
  const errors24h = statuses.filter(s => Number(s.status) >= 400).reduce((a, s) => a + Number(s.requests || 0), 0);
  const health = Array.isArray(d?.health) ? d!.health : [];
  const apiCounts = d?.api_counts_7d?.result || [];
  const apiTotals = useMemo(() => {
    const t: Record<string, number> = {};
    apiCounts.forEach(row => Object.entries(row).forEach(([k, v]) => { if (k !== 'timestamp' && typeof v === 'number') t[k] = (t[k] || 0) + v; }));
    return t;
  }, [apiCounts]);
  const deadHeavy = (db?.tables || []).filter(t => t.rows > 1000 && t.dead_rows / Math.max(1, t.rows) > 0.2);
  const seqHeavy = (db?.tables || []).filter(t => t.seq_scans > 1000 && t.seq_scans > t.idx_scans * 2 && t.rows > 5000);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>
            {d?.project?.name || 'Projeto Supabase'} {d?.project?.region && <span style={muted}>· {d.project.region}</span>}
            {d?.project?.status && <span style={{ marginLeft: 8 }}><Pill color={d.project.status === 'ACTIVE_HEALTHY' ? GREEN : AMBER}>{d.project.status}</Pill></span>}
          </div>
          <div style={muted}>Plano Pro · Postgres {db?.pg_version || d?.project?.db_version || '—'}{d?.ref ? ` · ref ${d.ref}` : ''}</div>
        </div>
        <Measured at={sb?.taken_at} cached={sb?.cached} />
        <MeasureButton busy={measuring === 'supabase' || measuring === 'db'} onClick={() => { onMeasure('db'); onMeasure('supabase'); }} />
      </div>

      {/* medidores */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 12 }}>
        <Gauge title="Banco de dados" icon={<Database size={16} />} used={db?.db_bytes ?? null} limit={PLATFORM_LIMITS.supabaseDbBytes}
          cost={db && db.db_bytes > PLATFORM_LIMITS.supabaseDbBytes ? `Excedente: ${usd(((db.db_bytes - PLATFORM_LIMITS.supabaseDbBytes) / 1024 ** 3) * PLATFORM_PRICES.supabaseDbPerGb)}/mês` : undefined}
          hint={p => p >= 85 ? 'Perto do incluído: arquivar mensagens antigas (lead_activities) e remover índices sem uso.' : p >= 60 ? 'Crescendo: acompanhe as maiores tabelas abaixo.' : 'Bem abaixo dos 8 GB do plano.'} />
        <Gauge title="Egress da API (estimado)" icon={<Globe size={16} />} used={bytes24h ? egressMonthEstimate : null} limit={PLATFORM_LIMITS.supabaseEgressBytes}
          note={d?.configured ? (d.hourly_24h?.error ? `Logs indisponíveis: ${d.hourly_24h.error}` : 'Sem dados de logs.') : 'Precisa do SUPABASE_ACCESS_TOKEN.'}
          hint={p => `Últimas 24 h: ${formatBytes(bytes24h)} × 30 dias. ${p >= 60 ? 'Alto: veja as rotas que mais trafegam abaixo.' : 'Folga no plano.'} O número oficial está na página de uso do Supabase.`} />
        <Gauge title="Conexões do banco" icon={<Server size={16} />} used={db?.connections_total ?? null} limit={db?.max_connections || 60} format={n => num(n)}
          hint={p => p >= 85 ? 'Quase no máximo: risco de "too many connections". Use o pooler ou suba a instância.' : `${num(db?.connections?.active)} ativas, ${num(db?.connections?.idle)} ociosas.`} />
        <Gauge title="Usuários ativos (MAU)" icon={<Users size={16} />} used={db?.mau ?? null} limit={PLATFORM_LIMITS.supabaseMau} format={n => num(n)}
          hint={() => `${num(db?.auth_users)} usuários de login no total.`} />
        <Gauge title="Realtime" icon={<Zap size={16} />} used={db?.realtime_subscriptions ?? null} limit={PLATFORM_LIMITS.supabaseRealtimeConnections} format={n => num(n)}
          note="Inscrições ativas do Realtime (canais abertos)."
          hint={p => p >= 60 ? 'Muitas inscrições: abas abertas demais ou canais sem filtro.' : 'Inscrições ativas nas tabelas (aprox. das conexões).'} />
        <Gauge title="Storage do Supabase" icon={<HardDrive size={16} />} used={db ? db.storage_buckets.reduce((a, b) => a + Number(b.bytes || 0), 0) : null} limit={PLATFORM_LIMITS.supabaseStorageBytes}
          hint={p => p >= 30 ? 'Mídia deveria estar no R2: revisar o que está indo para o Storage.' : 'Uso pequeno: a mídia vai para o R2.'} />
      </div>

      {/* saúde */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 12, alignItems: 'start' }}>
        <div style={card}>
          <SectionHeader icon={<Activity size={15} />} title="Saúde dos serviços" />
          {!d?.configured ? <div style={muted}>Precisa do SUPABASE_ACCESS_TOKEN.</div> : health.length === 0 ? <ErrorLine text={(d?.health as { error?: string })?.error || 'Sem resposta.'} /> : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
              {health.map(h => (
                <div key={h.name} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.8rem' }}>
                  {h.healthy ? <CheckCircle2 size={15} color={GREEN} /> : <XCircle size={15} color={RED} />}
                  <span style={{ fontWeight: 700, color: 'var(--adm-text-title)', textTransform: 'capitalize' }}>{h.name}</span>
                  <span style={muted}>{h.status}</span>
                </div>
              ))}
            </div>
          )}
          <div style={{ ...label, margin: '14px 0 8px' }}>Banco</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8, fontSize: '0.8rem' }}>
            <div>Cache (tabelas): <strong style={{ color: (db?.cache_hit_table ?? 100) < 95 ? AMBER : GREEN }}>{db?.cache_hit_table != null ? `${db.cache_hit_table}%` : '—'}</strong></div>
            <div>Cache (índices): <strong style={{ color: (db?.cache_hit_index ?? 100) < 95 ? AMBER : GREEN }}>{db?.cache_hit_index != null ? `${db.cache_hit_index}%` : '—'}</strong></div>
            <div>Conexões: <strong>{num(db?.connections_total)}</strong> / {num(db?.max_connections)}</div>
            <div>Requisições 24 h: <strong>{compact(req24h)}</strong></div>
            <div>Erros 24 h: <strong style={{ color: errors24h ? AMBER : 'inherit' }}>{num(errors24h)}</strong></div>
            <div>Tráfego 24 h: <strong>{formatBytes(bytes24h)}</strong></div>
          </div>
          {(db?.cache_hit_table ?? 100) < 95 && <div style={{ ...muted, marginTop: 8, color: AMBER }}>Cache abaixo de 95%: o banco está lendo do disco. Considere subir a instância ou reduzir consultas grandes.</div>}
        </div>

        <div style={card}>
          <SectionHeader icon={<Timer size={15} />} title="WhatsApp e agendamentos" />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8, fontSize: '0.8rem', marginBottom: 12 }}>
            <div>Eventos 24 h: <strong>{num(db?.inbox?.received_24h)}</strong></div>
            <div>Na fila: <strong style={{ color: (db?.inbox?.pending || 0) > 20 ? RED : 'inherit' }}>{num(db?.inbox?.pending)}</strong></div>
            <div>Com erro 24 h: <strong style={{ color: (db?.inbox?.errors_24h || 0) > 0 ? AMBER : 'inherit' }}>{num(db?.inbox?.errors_24h)}</strong></div>
            <div>Mais antigo na fila: <strong>{db?.inbox?.oldest_pending ? ago(db.inbox.oldest_pending) : '—'}</strong></div>
          </div>
          <Table dense head={['Job (pg_cron)', 'Agenda', 'Última', 'Falhas 24h']} align={['left', 'left', 'left', 'right']}
            empty="Sem jobs (pg_cron não instalado neste ambiente)."
            rows={(db?.cron || []).map(j => [
              <span style={{ fontWeight: 700 }}>{j.name}{!j.active && <span style={{ ...muted, marginLeft: 6 }}>pausado</span>}</span>,
              <code style={{ fontSize: '0.72rem' }}>{j.schedule}</code>,
              <span style={{ color: j.last_status === 'failed' ? RED : 'inherit' }}>{j.last_run ? `${ago(j.last_run)} · ${j.last_status}` : '—'}</span>,
              <span style={{ color: j.failures_24h ? RED : 'inherit', fontWeight: 700 }}>{num(j.failures_24h)} / {num(j.runs_24h)}</span>,
            ])} />
        </div>
      </div>

      {/* tráfego */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: 12, alignItems: 'start' }}>
        <div style={card}>
          <SectionHeader icon={<Globe size={15} />} title="Rotas que mais trafegam (24 h)" sub="Bytes de resposta da API = egress. É onde cortar consumo." />
          {!d?.configured ? <div style={muted}>Precisa do SUPABASE_ACCESS_TOKEN.</div> : d.routes_24h?.error ? <ErrorLine text={`Logs: ${d.routes_24h.error}`} /> : (
            <BarList format={formatBytes} rows={routes.slice(0, 15).map(r => ({
              key: r.path, label: <code style={{ fontSize: '0.74rem' }}>{r.path}</code>, value: Number(r.bytes || 0),
              sub: `${compact(r.requests)} req${r.errors ? ` · ${num(r.errors)} erros` : ''}`,
            }))} />
          )}
        </div>
        <div style={card}>
          <SectionHeader icon={<Activity size={15} />} title="Requisições por serviço (7 dias)" />
          {!d?.configured ? <div style={muted}>Precisa do SUPABASE_ACCESS_TOKEN.</div> : d.api_counts_7d?.error ? <ErrorLine text={d.api_counts_7d.error} /> : (
            <BarList format={compact} rows={Object.entries(apiTotals).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ key: k, label: k.replace(/_/g, ' '), value: v }))} />
          )}
          <div style={{ ...label, margin: '14px 0 8px' }}>Códigos de resposta (24 h)</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {statuses.map(s => <Pill key={s.status} color={Number(s.status) >= 500 ? RED : Number(s.status) >= 400 ? AMBER : GREEN}>{s.status}: {compact(s.requests)}</Pill>)}
            {statuses.length === 0 && <span style={muted}>—</span>}
          </div>
        </div>
      </div>

      {/* tabelas */}
      <div style={card}>
        <SectionHeader icon={<Layers size={15} />} title="Maiores tabelas" sub="Linhas mortas altas = falta de vacuum. Muitas leituras sequenciais = falta índice." />
        <Table
          head={['Tabela', 'Total', 'Dados', 'Índices', 'Linhas', 'Mortas', 'Leitura seq.', 'Por índice', 'Último vacuum']}
          align={['left', 'right', 'right', 'right', 'right', 'right', 'right', 'right', 'left']}
          rows={(db?.tables || []).map(t => [
            <strong style={{ color: 'var(--adm-text-title)' }}>{t.name}</strong>,
            <strong>{formatBytes(t.total_bytes)}</strong>, formatBytes(t.table_bytes), formatBytes(t.index_bytes), num(t.rows),
            <span style={{ color: t.rows > 1000 && t.dead_rows / Math.max(1, t.rows) > 0.2 ? AMBER : 'inherit' }}>{num(t.dead_rows)}</span>,
            <span style={{ color: t.seq_scans > t.idx_scans * 2 && t.rows > 5000 ? AMBER : 'inherit' }}>{compact(t.seq_scans)}</span>,
            compact(t.idx_scans), <span style={muted}>{t.last_autovacuum ? ago(t.last_autovacuum) : '—'}</span>,
          ])}
        />
        {(deadHeavy.length > 0 || seqHeavy.length > 0) && (
          <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {deadHeavy.map(t => <div key={`d${t.name}`} style={{ ...muted, color: AMBER }}>{t.name}: {pct((t.dead_rows / t.rows) * 100)} de linhas mortas. Rodar VACUUM nela.</div>)}
            {seqHeavy.map(t => <div key={`s${t.name}`} style={{ ...muted, color: AMBER }}>{t.name}: muita leitura sequencial. Falta índice para alguma consulta frequente.</div>)}
          </div>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: 12, alignItems: 'start' }}>
        <div style={card}>
          <SectionHeader icon={<Timer size={15} />} title="Consultas mais pesadas" sub="Tempo total acumulado desde o último reset das estatísticas." />
          <Table dense head={['Consulta', 'Chamadas', 'Total', 'Média']} align={['left', 'right', 'right', 'right']}
            rows={(db?.queries || []).map(q => [
              <code style={{ fontSize: '0.7rem', wordBreak: 'break-all', color: 'var(--adm-text-body)' }}>{q.query}</code>,
              compact(q.calls), `${compact(q.total_ms / 1000)} s`, `${q.mean_ms} ms`,
            ])} />
        </div>
        <div style={card}>
          <SectionHeader icon={<Database size={15} />} title="Índices sem uso" sub="Ocupam espaço e deixam a escrita mais lenta. Candidatos a remover." />
          <Table dense head={['Índice', 'Tabela', 'Tamanho']} align={['left', 'left', 'right']}
            empty="Nenhum índice ocioso relevante."
            rows={(db?.unused_indexes || []).map(i => [<code style={{ fontSize: '0.72rem' }}>{i.index}</code>, i.table, formatBytes(i.bytes)])} />
          <div style={{ ...label, margin: '14px 0 8px' }}>Buckets do Storage</div>
          <Table dense head={['Bucket', 'Arquivos', 'Tamanho']} align={['left', 'right', 'right']}
            rows={(db?.storage_buckets || []).map(b => [b.name, num(b.files), formatBytes(b.bytes)])} />
        </div>
      </div>

      {!d?.configured && (
        <ConfigureCard title="Conectar a API de gestão do Supabase" missing={d?.missing || ['SUPABASE_ACCESS_TOKEN']}
          steps={[
            <>Supabase → foto no canto → <strong>Account preferences → Access Tokens → Generate new token</strong>.</>,
            <>Projeto: só o de produção. Permissão: <strong>Read-only</strong> (a seção de Analytics/Logs precisa ficar com leitura).</>,
            <>Vercel → projeto → Settings → Environment Variables → <code>SUPABASE_ACCESS_TOKEN</code> (Production, Sensitive) → Redeploy.</>,
          ]} />
      )}
      {d?.dashboard_usage_url && (
        <a href={d.dashboard_usage_url} target="_blank" rel="noreferrer" style={{ fontSize: '0.8rem', fontWeight: 700, color: ACCENT }}>Abrir a página de uso oficial do Supabase (egress, MAU e fatura)</a>
      )}
    </div>
  );
};

/* ───────────────────────── Cloudflare R2 ───────────────────────── */
const R2Tab: React.FC<Props> = ({ r2, measuring, onMeasure, accountName }) => {
  const d = r2?.data;
  const ops = d?.operations;
  const bytes = d?.configured ? Number(d.total_bytes || 0) : null;
  const classA = ops?.class_a ?? null;
  const classB = ops?.class_b ?? null;
  const gb = (bytes || 0) / 1024 ** 3;
  const storageCost = Math.max(0, gb - PLATFORM_LIMITS.r2Bytes / 1024 ** 3) * PLATFORM_PRICES.r2PerGbMonth;
  const aProj = classA != null ? projectMonth(classA) : 0;
  const bProj = classB != null ? projectMonth(classB) : 0;
  const opsCost = Math.max(0, aProj - PLATFORM_LIMITS.r2ClassA) / 1e6 * PLATFORM_PRICES.r2PerMillionA + Math.max(0, bProj - PLATFORM_LIMITS.r2ClassB) / 1e6 * PLATFORM_PRICES.r2PerMillionB;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>Bucket {d?.bucket || '—'}</div>
          <div style={muted}>Faixa gratuita: 10 GB, 1 mi operações A e 10 mi B por mês · saída de dados grátis</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: '0.7rem', ...label }}>Custo projetado no mês</div>
          <div style={{ fontWeight: 800, fontSize: '1.1rem', color: storageCost + opsCost > 0 ? AMBER : GREEN }}>{usd(storageCost + opsCost)}</div>
        </div>
        <Measured at={r2?.taken_at} cached={r2?.cached} />
        <MeasureButton busy={measuring === 'r2'} onClick={() => onMeasure('r2')} />
      </div>

      {!d?.configured ? (
        <ConfigureCard title="Credenciais do R2 ausentes neste ambiente" missing={d?.missing}
          steps={['As chaves do R2 já existem na produção. Se aparecer isto na produção, confira as variáveis CLOUDFLARE_R2_* na Vercel.']} />
      ) : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 12 }}>
            <Gauge title="Armazenamento" icon={<HardDrive size={16} />} used={bytes} limit={PLATFORM_LIMITS.r2Bytes}
              cost={storageCost > 0 ? `Excedente: ${usd(storageCost)}/mês` : 'Dentro da faixa gratuita'}
              hint={p => p >= 85 ? 'Passando dos 10 GB: revisar a limpeza diária (r2-cleanup) e mídias antigas.' : p >= 60 ? 'Aproximando do gratuito: confira as pastas maiores.' : `${num(d.files)} arquivos.`} />
            <Gauge title="Operações Classe A (escrita)" icon={<Zap size={16} />} used={classA} limit={PLATFORM_LIMITS.r2ClassA} format={compact} monthly
              note={ops?.configured === false ? 'Precisa do CLOUDFLARE_API_TOKEN.' : ops?.error ? `Erro: ${ops.error}` : 'Sem dados.'}
              hint={p => p >= 60 ? 'Muitas gravações/listagens: verifique uploads repetidos e listagens do bucket.' : 'Uploads, listagens e cópias no mês.'} />
            <Gauge title="Operações Classe B (leitura)" icon={<Activity size={16} />} used={classB} limit={PLATFORM_LIMITS.r2ClassB} format={compact} monthly
              note={ops?.configured === false ? 'Precisa do CLOUDFLARE_API_TOKEN.' : ops?.error ? `Erro: ${ops.error}` : 'Sem dados.'}
              hint={p => p >= 60 ? 'Muitas leituras: confira cache de imagens (proxy-image) e avatares recarregando.' : 'Downloads e consultas de arquivos no mês.'} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 12, alignItems: 'start' }}>
            <div style={card}>
              <SectionHeader icon={<Layers size={15} />} title="Por pasta" />
              <BarList format={formatBytes} rows={Object.entries(d.by_folder || {}).sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 15).map(([k, v]) => ({ key: k, label: k, value: v.bytes, sub: `${num(v.files)} arq.` }))} />
            </div>
            <div style={card}>
              <SectionHeader icon={<Users size={15} />} title="Por conta" sub="Quando o caminho do arquivo identifica a unidade/conta." />
              <BarList format={formatBytes} color="#7C3AED" rows={Object.entries(d.by_account || {}).sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 15).map(([k, v]) => ({ key: k, label: k === 'sem_conta' ? 'Não identificado' : accountName.get(k) || k, value: v.bytes, sub: `${num(v.files)} arq.` }))} />
            </div>
            <div style={card}>
              <SectionHeader icon={<HardDrive size={15} />} title="Por tipo de arquivo" />
              <BarList format={formatBytes} color="#0EA5E9" rows={Object.entries(d.by_type || {}).sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 12).map(([k, v]) => ({ key: k, label: k.toUpperCase(), value: v.bytes, sub: `${num(v.files)} arq.` }))} />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 12, alignItems: 'start' }}>
            <div style={card}>
              <SectionHeader icon={<Zap size={15} />} title="Operações do mês por tipo" sub={ops?.period_start ? `Desde ${dateTime(ops.period_start)}` : undefined} />
              {ops?.configured === false ? <div style={muted}>Precisa do CLOUDFLARE_API_TOKEN.</div> : ops?.error ? <ErrorLine text={ops.error} /> : (
                <BarList format={compact} rows={Object.entries(ops?.by_action || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ key: k, label: k, value: v }))} />
              )}
              {ops?.by_status && Object.keys(ops.by_status).length > 0 && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 12 }}>
                  {Object.entries(ops.by_status).map(([k, v]) => <Pill key={k} color={k === 'success' ? GREEN : RED}>{k}: {compact(v)}</Pill>)}
                </div>
              )}
            </div>
            <div style={card}>
              <SectionHeader icon={<HardDrive size={15} />} title="Pastas com os maiores arquivos" sub="Só a pasta (o nome do arquivo não aparece)." />
              <Table dense head={['Pasta', 'Maior arquivo']} align={['left', 'right']}
                rows={(d.largest_folders || []).map(l => [<code style={{ fontSize: '0.72rem', wordBreak: 'break-all' }}>{l.key}</code>, formatBytes(l.bytes)])} />
            </div>
          </div>

          {ops?.configured === false && (
            <ConfigureCard title="Conectar as métricas de operações do R2" missing={['CLOUDFLARE_API_TOKEN']}
              steps={[
                <>Cloudflare → foto no canto → <strong>My Profile → API Tokens → Create Token</strong>.</>,
                <>Use <strong>Create Custom Token</strong> com a permissão <strong>Account → Account Analytics → Read</strong>, só na sua conta.</>,
                <>Vercel → Environment Variables → <code>CLOUDFLARE_API_TOKEN</code> (Production, Sensitive) → Redeploy.</>,
              ]}
              link={{ href: 'https://dash.cloudflare.com/profile/api-tokens', text: 'Abrir API Tokens da Cloudflare' }} />
          )}
        </>
      )}
    </div>
  );
};

/* ───────────────────────── Vercel ───────────────────────── */
const VercelTab: React.FC<Props> = ({ vercel, measuring, onMeasure }) => {
  const d = vercel?.data;
  const deployments = Array.isArray(d?.deployments) ? d!.deployments : [];
  const services = Object.entries(d?.billing?.services || {}).sort((a, b) => b[1].cost - a[1].cost || b[1].quantity - a[1].quantity);
  const findQty = (re: RegExp) => services.filter(([k]) => re.test(k)).reduce((a, [, v]) => a + v.quantity, 0);
  const transferGb = findQty(/transfer|bandwidth/i);
  const edgeReq = findQty(/edge request/i);
  const invocations = findQty(/invocation/i);
  const fnCount = d?.functions?.length ?? 12;
  const okDeploys = deployments.filter(x => x.state === 'READY').length;
  const buildTimes = deployments.filter(x => x.ready_at && x.building_at).map(x => ((x.ready_at as number) - (x.building_at as number)) / 1000);
  const avgBuild = buildTimes.length ? buildTimes.reduce((a, b) => a + b, 0) / buildTimes.length : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ fontWeight: 800, color: 'var(--adm-text-title)' }}>{d?.project?.name || 'Projeto Vercel'} {d?.project?.framework && <span style={muted}>· {d.project.framework}</span>}</div>
          <div style={muted}>Plano Hobby{d?.project?.region ? ` · funções em ${d.project.region}` : ''}{d?.project?.node_version ? ` · Node ${d.project.node_version}` : ''}{d?.project?.domains?.length ? ` · ${d.project.domains.join(', ')}` : ''}</div>
        </div>
        {d?.billing?.total_cost != null && (
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '0.7rem', ...label }}>Custo no mês</div>
            <div style={{ fontWeight: 800, fontSize: '1.1rem', color: d.billing.total_cost > 0 ? AMBER : GREEN }}>{usd(d.billing.total_cost)}</div>
          </div>
        )}
        <Measured at={vercel?.taken_at} cached={vercel?.cached} />
        <MeasureButton busy={measuring === 'vercel'} onClick={() => onMeasure('vercel')} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 12 }}>
        <Gauge title="Funções serverless" icon={<Server size={16} />} used={fnCount} limit={PLATFORM_LIMITS.vercelFunctions} format={n => num(n)}
          hint={p => p >= 100 ? 'No teto do Hobby: rota nova precisa entrar no api/hub.ts (roteador).' : 'Rotas novas devem ir para o api/hub.ts.'} />
        <Gauge title="Transferência de dados" icon={<Globe size={16} />} used={transferGb ? transferGb * 1024 ** 3 : null} limit={PLATFORM_LIMITS.vercelTransferBytes} monthly
          note={d?.configured ? (d.billing?.error ? `Cobrança: ${d.billing.error}` : 'Sem linha de transferência na cobrança.') : 'Precisa do VERCEL_TOKEN.'}
          hint={p => p >= 60 ? 'Alto: confira imagens pesadas no app da debutante e cache dos assets.' : 'Folga no plano.'} />
        <Gauge title="Requisições de borda" icon={<Zap size={16} />} used={edgeReq || null} limit={PLATFORM_LIMITS.vercelEdgeRequests} format={compact} monthly
          note={d?.configured ? 'Sem linha de requisições na cobrança.' : 'Precisa do VERCEL_TOKEN.'} />
        <Gauge title="Invocações de função" icon={<Activity size={16} />} used={invocations || null} limit={PLATFORM_LIMITS.vercelInvocations} format={compact} monthly
          note={d?.configured ? 'Sem linha de invocações na cobrança.' : 'Precisa do VERCEL_TOKEN.'}
          hint={p => p >= 60 ? 'Muitas chamadas: o webhook do WhatsApp é a maior fonte.' : 'Webhook do WhatsApp, upload, presign e hub.'} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 12, alignItems: 'start' }}>
        <div style={card}>
          <SectionHeader icon={<Cloud size={15} />} title="Uso e custo do mês por serviço" sub={d?.billing?.period_start ? `Desde ${dateTime(d.billing.period_start)}` : undefined} />
          {!d?.configured ? <div style={muted}>Precisa do VERCEL_TOKEN.</div> : d.billing?.error ? <ErrorLine text={`Cobrança: ${d.billing.error}`} /> : (
            <Table dense head={['Serviço', 'Consumo', 'Custo']} align={['left', 'right', 'right']}
              empty="Sem cobrança registrada no mês."
              rows={services.map(([k, v]) => [k, `${compact(v.quantity)}${v.unit ? ` ${v.unit}` : ''}`, usd(v.cost)])} />
          )}
        </div>
        <div style={card}>
          <SectionHeader icon={<Server size={15} />} title={`Funções (${fnCount} de ${d?.functions_limit ?? 12})`} />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {(d?.functions || []).map(f => <code key={f} style={{ fontSize: '0.72rem', padding: '3px 8px', borderRadius: 8, background: 'var(--adm-bg-input)' }}>api/{f}</code>)}
          </div>
          <div style={{ ...label, margin: '14px 0 8px' }}>Crons (Hobby: no máximo diário)</div>
          <Table dense head={['Rota', 'Agenda (UTC)']} rows={(d?.crons || []).map(c => [<code style={{ fontSize: '0.72rem' }}>{c.path}</code>, <code style={{ fontSize: '0.72rem' }}>{c.schedule}</code>])} />
          <div style={{ ...muted, marginTop: 8 }}>O reprocessamento do WhatsApp a cada 10 min roda no pg_cron do Supabase (ver aba Supabase).</div>
        </div>
      </div>

      <div style={card}>
        <SectionHeader icon={<GitCommit size={15} />} title="Últimos deploys"
          sub={deployments.length ? `${okDeploys} de ${deployments.length} prontos${avgBuild ? ` · build médio ${Math.round(avgBuild)} s` : ''}` : undefined} />
        {!d?.configured ? <div style={muted}>Precisa do VERCEL_TOKEN.</div> : !Array.isArray(d.deployments) ? <ErrorLine text={(d.deployments as { error?: string })?.error} /> : (
          <Table dense head={['Estado', 'Commit', 'Ambiente', 'Autor', 'Quando', 'Build']} align={['left', 'left', 'left', 'left', 'left', 'right']}
            rows={deployments.map(x => [
              <Pill color={x.state === 'READY' ? GREEN : x.state === 'ERROR' || x.state === 'CANCELED' ? RED : AMBER}>{x.state}</Pill>,
              <span><code style={{ fontSize: '0.72rem' }}>{x.sha || '—'}</code> {x.commit || ''}</span>,
              x.target || 'preview', x.author || '—', ago(x.created_at),
              x.ready_at && x.building_at ? `${Math.round(((x.ready_at as number) - (x.building_at as number)) / 1000)} s` : '—',
            ])} />
        )}
      </div>

      {!d?.configured && (
        <ConfigureCard title="Conectar a API da Vercel" missing={d?.missing || ['VERCEL_TOKEN', 'VERCEL_PROJECT_ID']}
          steps={[
            <>Vercel → foto no canto → <strong>Account Settings → Tokens → Create</strong>. Escopo: a conta/time do projeto. Validade: 1 ano.</>,
            <>Vercel → projeto → <strong>Settings → General</strong> → copie o <strong>Project ID</strong>. Se o projeto estiver num time, copie também o <strong>Team ID</strong> (Team Settings → General).</>,
            <>Environment Variables (Production, Sensitive): <code>VERCEL_TOKEN</code>, <code>VERCEL_PROJECT_ID</code> e, se houver, <code>VERCEL_TEAM_ID</code> → Redeploy.</>,
          ]}
          link={{ href: 'https://vercel.com/account/tokens', text: 'Abrir Tokens da Vercel' }} />
      )}
      {d?.dashboard_usage_url && (
        <a href={d.dashboard_usage_url} target="_blank" rel="noreferrer" style={{ fontSize: '0.8rem', fontWeight: 700, color: ACCENT }}>Abrir a página de uso oficial da Vercel</a>
      )}
    </div>
  );
};

export const PlatformInfra: React.FC<Props & { initialTab?: Tab }> = props => {
  const [tab, setTab] = useState<Tab>(props.initialTab || 'supabase');
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <Tabs value={tab} onChange={id => setTab(id as Tab)} tabs={[
        { id: 'supabase', label: <><Database size={14} />Supabase</> },
        { id: 'r2', label: <><HardDrive size={14} />Cloudflare R2</> },
        { id: 'vercel', label: <><Cloud size={14} />Vercel</> },
      ]} />
      {tab === 'supabase' && <SupabaseTab {...props} />}
      {tab === 'r2' && <R2Tab {...props} />}
      {tab === 'vercel' && <VercelTab {...props} />}
    </div>
  );
};

