// Mostra, enquanto a pessoa digita, se o endereço está livre.
import React, { useEffect, useState } from 'react';
import { CircleCheck, CircleX, Loader2 } from 'lucide-react';
import { landingService, SLUG_MESSAGE, type SlugStatus as Status } from '../../services/landingService';

/** Com `venueId`, confere o endereço do site daquele negócio; sem ele, o da tela de login. */
export const useSlugStatus = (slug: string, venueId?: string): Status | 'checking' | null => {
  const [result, setResult] = useState<{ key: string; status: Status | null }>({ key: '', status: null });
  const key = `${venueId || ''}:${slug}`;
  useEffect(() => {
    if (!slug) return;
    let alive = true;
    const t = window.setTimeout(() => void landingService.slugStatus(slug, venueId).then(status => { if (alive) setResult({ key, status }); }), 350);
    return () => { alive = false; window.clearTimeout(t); };
  }, [key, slug, venueId]);
  if (!slug) return null;
  return result.key === key ? result.status : 'checking';
};

export const SlugStatus: React.FC<{ status: Status | 'checking' | null }> = ({ status }) => {
  if (!status) return null;
  if (status === 'checking') return <span style={{ display: 'inline-flex', gap: 5, alignItems: 'center', color: 'var(--adm-text-muted)' }}><Loader2 size={13} className="animate-spin" /> Consultando</span>;
  const ok = status === 'free';
  const Icon = ok ? CircleCheck : CircleX;
  return <span role="status" style={{ display: 'inline-flex', gap: 5, alignItems: 'center', color: ok ? '#10B981' : '#EF4444' }}><Icon size={13} /> {SLUG_MESSAGE[status]}</span>;
};
