// Visão da pessoa sobre o padrão do espaço: o que ela mexer vale por cima, o resto segue o dono.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { agendaMarkService, type AgendaMarks } from '../../../services/agendaMarkService';

export const useAgendaMarks = (masterId: string, userId: string) => {
  const [team, setTeam] = useState<AgendaMarks>({});
  const [mine, setMine] = useState<AgendaMarks>({});
  useEffect(() => {
    let alive = true;
    setTeam({}); setMine({});
    if (masterId && userId) void agendaMarkService.load(masterId, userId).then(r => { if (alive && r) { setTeam(r.team); setMine(r.mine); } });
    return () => { alive = false; };
  }, [masterId, userId]);
  const marks = useMemo<AgendaMarks>(() => ({ ...team, ...mine }), [team, mine]);
  const failed = (e: any) => toast.error(e?.message || 'Não foi possível salvar.');
  const resetMine = useCallback(() => {
    setMine({});
    agendaMarkService.save(masterId, userId, {}).catch(failed);
  }, [masterId, userId]);
  /** Grava a visão da pessoa. `team`: só o dono, vira o padrão de quem ainda não mudou. */
  const save = useCallback(async (next: AgendaMarks, asTeam: boolean) => {
    try {
      await agendaMarkService.save(masterId, userId, next);
      setMine(next);
      if (asTeam) { await agendaMarkService.save(masterId, 'default', next); setTeam(next); }
      toast.success(asTeam ? 'Salvo como padrão da equipe. Cada pessoa ainda pode ajustar a própria visão.' : 'Sua visão da agenda foi salva.');
      return true;
    } catch (e) { failed(e); return false; }
  }, [masterId, userId]);
  return { marks, hasMine: Object.keys(mine).length > 0, save, resetMine };
};
