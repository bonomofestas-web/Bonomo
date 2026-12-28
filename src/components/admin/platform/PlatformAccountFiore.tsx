// O que o cliente tem de Fiore: seguir o plano ou um ajuste só desta conta.
import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { platformService, type FioreMode, type FioreModeState } from '../../../services/platformService';
import { Select } from '../../ui/Select';
import { card, label, muted } from './platformUi';

const NAMES = { sem: 'sem Fiore', analista: 'Fiore Analista', construtor: 'Fiore Analista e Construtor' };

export const PlatformAccountFiore: React.FC<{ accountId: string }> = ({ accountId }) => {
  const [state, setState] = useState<FioreModeState | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setState(null);
    void platformService.fioreMode(accountId).then(s => { if (alive) setState(s); });
    return () => { alive = false; };
  }, [accountId]);

  if (!state) return null;
  const save = async (mode: FioreMode) => {
    setBusy(true);
    try { setState(await platformService.setFioreMode(accountId, mode)); toast.success('Fiore atualizado nesta conta.'); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Não consegui salvar.'); }
    finally { setBusy(false); }
  };

  return (
    <div style={card}>
      <div style={{ ...label, marginBottom: 10 }}>Fiore desta conta</div>
      <div style={{ maxWidth: 320 }}>
        <Select value={state.mode} disabled={busy} aria-label="Fiore desta conta" onChange={e => void save(e.target.value as FioreMode)}>
          <option value="plano">Seguir o plano</option>
          <option value="sem">Sem Fiore</option>
          <option value="analista">Analista</option>
          <option value="construtor">Analista e Construtor</option>
        </Select>
      </div>
      <div style={{ ...muted, marginTop: 8 }}>Hoje vale: {NAMES[state.effective]}. Para cada pessoa, o dono da conta escolhe o nível até esse teto.</div>
    </div>
  );
};
