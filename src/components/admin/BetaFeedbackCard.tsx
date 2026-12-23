// Caixa de feedback do beta: qualquer membro da conta envia, a Gestão lê na Central.
import React, { useState } from 'react';
import { Loader2, MessageSquareHeart } from 'lucide-react';
import { toast } from 'sonner';
import { FEEDBACK_KINDS, feedbackService, type FeedbackKind } from '../../services/billingService';

export const BetaFeedbackCard: React.FC = () => {
  const [kind, setKind] = useState<FeedbackKind>('idea');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try { await feedbackService.send(kind, text); setText(''); toast.success('Recebemos. Obrigado por ajudar a melhorar o sistema.'); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Não foi possível enviar.'); }
    finally { setBusy(false); }
  };
  return (
    <div style={{ background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16, padding: 24, boxShadow: 'var(--adm-shadow)' }}>
      <h3 style={{ margin: '0 0 4px', fontSize: '1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}><MessageSquareHeart size={16} style={{ verticalAlign: -3 }} /> Feedback do beta</h3>
      <p style={{ margin: '0 0 12px', fontSize: '0.82rem', color: 'var(--adm-text-muted)' }}>Conte o que achou, o que travou ou o que gostaria de ver. A equipe lê tudo.</p>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        {FEEDBACK_KINDS.map(k => (
          <button key={k.id} type="button" onClick={() => setKind(k.id)} style={{ padding: '7px 12px', borderRadius: 999, border: '1px solid var(--adm-border)', background: kind === k.id ? 'var(--adm-accent)' : 'transparent', color: kind === k.id ? '#fff' : 'var(--adm-text-title)', fontWeight: 700, fontSize: '0.78rem', cursor: 'pointer', fontFamily: 'inherit' }}>{k.label}</button>
        ))}
      </div>
      <textarea value={text} onChange={e => setText(e.target.value)} rows={4} maxLength={2000} placeholder="Escreva aqui" style={{ width: '100%', padding: '10px 12px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', fontFamily: 'inherit', fontSize: '0.88rem', boxSizing: 'border-box', resize: 'vertical' }} />
      <button type="button" disabled={busy || text.trim().length < 3} onClick={() => void send()} style={{ marginTop: 10, padding: '10px 16px', borderRadius: 10, border: 'none', background: 'var(--adm-accent)', color: '#fff', fontWeight: 800, cursor: 'pointer', opacity: text.trim().length < 3 ? 0.5 : 1, fontFamily: 'inherit' }}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : 'Enviar feedback'}
      </button>
    </div>
  );
};
