// Aviso fixo no topo para quem atende (Especialista na casa de festas, Closer nas demais contas) e ainda não configurou a agenda
// de disponibilidade, enquanto a unidade estiver no modo livre. Pode ser fechado; volta na próxima vez que entrar no sistema.
import React, { useEffect, useState } from 'react';
import { CalendarClock, X } from 'lucide-react';
import { useAdminState } from '../../context/AdminStateContext';
import { cachedSpecialistAvailability } from '../../services/specialistAvailabilityService';
import { collaboratorVenueIds } from '../../utils/accessPermissions';
import { bySegment } from '../../utils/segment';

const DISMISS_KEY = 'f5_spec_notice_dismissed';

export const SpecialistAgendaNotice: React.FC<{ onConfigure: () => void }> = ({ onConfigure }) => {
  const { currentUser, viewingAsCollaborator, venueAgendaConfigs, venues } = useAdminState() as any;
  const me = viewingAsCollaborator || currentUser;
  const [, tick] = useState(0);
  const [dismissed, setDismissed] = useState(() => { try { return sessionStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; } });
  useEffect(() => {
    const on = () => tick(n => n + 1);
    window.addEventListener('f5:specialist-availability', on);
    return () => window.removeEventListener('f5:specialist-availability', on);
  }, []);

  if (dismissed || !me?.id) return null;
  const jobs: string[] = (me.jobRoles || []) as string[];
  const isSpecialist = String(me.role || '').toLowerCase().includes('closer') || jobs.some(j => j.endsWith(':closer'));
  if (!isSpecialist) return null;
  const rows = cachedSpecialistAvailability();
  if (!(window as any).__f5SpecLoaded && rows.length === 0) return null; // ainda carregando: não pisca o aviso
  const myVenues: string[] = collaboratorVenueIds(me);
  const venueIds: string[] = myVenues.length ? myVenues : (venues || []).map((v: any) => v.id);
  const needs = (venueAgendaConfigs || []).some((c: any) => venueIds.includes(c.venueId) && (['visitsRule', 'tastingsRule'] as const).some(k => {
    const rule = c[k];
    if (!rule || rule.disabled) return false;
    const free = rule.mode === 'free' || (!rule.mode && (rule.isFreeMode || c.isFreeMode));
    const kind = k === 'visitsRule' ? 'visit' : 'tasting';
    return free && !rows.some(r => r.userId === me.id && r.venueId === c.venueId && r.kind === kind && r.active);
  }));
  if (!needs) return null;

  const close = () => { try { sessionStorage.setItem(DISMISS_KEY, '1'); } catch { /* sem armazenamento: fecha só agora */ } setDismissed(true); };
  return (
    <div role="alert" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, flexWrap: 'wrap', flexShrink: 0, padding: '8px 14px', background: '#B45309', color: '#fff', fontSize: '0.8rem', fontWeight: 700 }}>
      <CalendarClock size={16} />
      <span>Atenção: para receber {bySegment('visitas e degustações', 'agendamentos')}, configure a sua agenda de disponibilidade.</span>
      <button type="button" onClick={() => { onConfigure(); }} style={{ border: 'none', borderRadius: 9, cursor: 'pointer', background: '#fff', color: '#92400E', padding: '5px 12px', fontSize: '0.76rem', fontWeight: 800, fontFamily: 'inherit' }}>Configurar</button>
      <button type="button" onClick={close} aria-label="Fechar aviso" style={{ background: 'transparent', border: 'none', color: '#fff', cursor: 'pointer', display: 'flex', padding: 2 }}><X size={16} /></button>
    </div>
  );
};
