// Faixa no topo durante o período de teste: dias restantes; vermelha quando o teste acabou (conta somente leitura).
import React, { useEffect, useState } from 'react';
import { AlertTriangle, Clock } from 'lucide-react';
import { fetchAccountStatus, type AccountTest } from '../../services/accountService';
import type { StartState } from '../../services/platformService';
import { LOCK_EVENT } from '../../lib/lockedNotice';
import { OPEN_TRIAL_GATE } from './TrialEndGate';

export const TestBadge: React.FC = () => {
  const [test, setTest] = useState<AccountTest | null>(null);
  const [start, setStart] = useState<StartState | null>(null);
  useEffect(() => {
    let on = true;
    const load = () => { void fetchAccountStatus().then(s => { if (on) { setTest(s?.test || null); setStart(s?.start || null); } }); };
    load();
    const timer = window.setInterval(load, 10 * 60_000);
    window.addEventListener(LOCK_EVENT, load);
    return () => { on = false; window.clearInterval(timer); window.removeEventListener(LOCK_EVENT, load); };
  }, []);
  if (!test) return null;
  // O aviso só aparece na segunda metade do teste (ou depois que acabou). O tamanho do teste é o maior "dias restantes" já visto neste aparelho.
  let total = test.days_left;
  try {
    const k = 'f5_trial_total';
    total = Math.max(Number(localStorage.getItem(k)) || 0, test.days_left);
    localStorage.setItem(k, String(total));
  } catch { /* sem memória local */ }
  if (!test.expired && test.days_left > Math.ceil(total / 2)) return null;
  const until = test.until.split('-').reverse().join('/');
  const expired = test.expired;
  return (
    <div role={expired ? 'alert' : 'status'} style={{
      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, flexWrap: 'wrap', flexShrink: 0, padding: '8px 14px', fontSize: '0.8rem', fontWeight: 700, textAlign: 'center',
      background: expired ? '#B91C1C' : 'var(--adm-accent)', color: '#fff',
    }}>
      {expired ? <AlertTriangle size={15} /> : <Clock size={15} />}
      <span>
        {expired
          ? `Seu teste terminou em ${until}. Você continua vendo seus dados, mas não consegue registrar nada. Fale com o F5 System para ativar o plano.`
          : `${test.days_left <= 1 ? `Seu período de teste termina hoje (${until}).` : `Período de teste: ${test.days_left} dias restantes (até ${until}).`}${start?.mode === 'card_trial' && start.first_charge_on ? ` Nada foi cobrado agora; a primeira cobrança é em ${start.first_charge_on.split('-').reverse().join('/')}.` : ''}`}
      </span>
      {(expired || test.days_left <= 3) && (
        <button type="button" onClick={() => window.dispatchEvent(new Event(OPEN_TRIAL_GATE))} style={{ background: '#fff', color: expired ? '#B91C1C' : '#1f2937', border: 'none', borderRadius: 8, padding: '4px 12px', fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit' }}>Concluir assinatura</button>
      )}
    </div>
  );
};
