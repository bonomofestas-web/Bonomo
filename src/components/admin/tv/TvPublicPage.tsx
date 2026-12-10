// Link externo da TV (/tv/<token>): sem login e sem acesso ao banco. So le o que o servidor entrega.
import React, { useEffect, useRef, useState } from 'react';
import type { TvData, TvFill, TvScreenView, TvWaiting } from '../../../types/tv';
import { TvStage, type TvStageHandle } from './TvStage';
import { supabase } from '../../../lib/supabase';

const LIVE_MS = 8_000;
const FULL_MS = 60_000;

export const TvPublicPage: React.FC<{ token: string }> = ({ token }) => {
  const [screen, setScreen] = useState<TvScreenView | null>(null);
  const [data, setData] = useState<TvData | null>(null);
  const [waiting, setWaiting] = useState<TvWaiting[]>([]);
  const [fills, setFills] = useState<TvFill[]>([]);
  const [error, setError] = useState('');
  const stage = useRef<TvStageHandle>(null);
  const cursor = useRef<string | undefined>(undefined);

  useEffect(() => {
    let on = true;
    let timer = 0;
    let lastFull = 0;
    // sinal instantâneo: o banco avisa pelo canal que chegou novidade; a consulta de 8s continua como reserva
    let busy = false;
    let again = false;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    const loop = async () => {
      if (busy) { again = true; return; }
      busy = true;
      window.clearTimeout(timer);
      const full = Date.now() - lastFull >= FULL_MS;
      try {
        const res = await fetch('/api/tv', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token, part: full ? 'full' : 'live', since: cursor.current }),
        });
        const body = await res.json().catch(() => ({}));
        if (!on) return;
        if (res.status === 404) { setScreen(null); setError(body.error || 'Link inválido.'); }
        else if (res.ok) {
          setError('');
          if (body.channel && !channel) channel = supabase.channel(body.channel).on('broadcast', { event: 'ping' }, () => void loop()).subscribe();
          if (body.screen) { setScreen(body.screen); setData(body.data); lastFull = Date.now(); }
          setWaiting(body.waiting || []);
          setFills(body.fills || []);
          cursor.current = body.cursor;
          stage.current?.push(body.events || []);
          // venda ou agendamento novo: atualiza os numeros no proximo ciclo
          if ((body.events || []).some((e: any) => e.type !== 'new_lead')) lastFull = 0;
        }
      } catch {
        // rede caiu: mantem o que esta na tela e tenta de novo
      }
      busy = false;
      // sinal que chegou durante a consulta: busca de novo logo em seguida
      if (on) timer = window.setTimeout(loop, again ? 1000 : LIVE_MS);
      again = false;
    };
    void loop();
    return () => { on = false; window.clearTimeout(timer); if (channel) void supabase.removeChannel(channel); };
  }, [token]);

  useEffect(() => { document.title = screen?.name || 'Modo TV'; }, [screen?.name]);

  if (!screen) {
    return (
      <div style={{ position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#070b14', color: '#94a3b8', fontSize: '1.2rem', padding: 24, textAlign: 'center' }}>
        {error || 'Carregando a tela...'}
      </div>
    );
  }
  return <TvStage ref={stage} screen={screen} data={data} waiting={waiting} fills={fills} memory={token.slice(0, 12)} gate />;
};

export default TvPublicPage;
