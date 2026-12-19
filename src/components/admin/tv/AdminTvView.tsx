import React, { useEffect, useState } from 'react';
import { Copy, ExternalLink, Pencil, Plus, RefreshCw, Trash2, Tv } from 'lucide-react';
import { toast } from 'sonner';
import { useAdminState } from '../../../context/AdminStateContext';
import { useUnitScope } from '../../../hooks/useUnitScope';
import { tvLink, tvService, type TvScreen } from '../../../services/tvService';
import { DEFAULT_RULES } from '../../../types/tv';
import { Checkbox, Switch } from '../../ui';
import { TvEditor, tvButton, tvPrimary } from './TvEditor';
import { newSlide } from './tvTemplates';

const AdminTvView: React.FC = () => {
  // `venues` do contexto ja vem restrito a conta e as unidades da pessoa
  const { scopedMasterId, venues } = useAdminState();
  const { unitId } = useUnitScope();
  const [screens, setScreens] = useState<TvScreen[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<TvScreen | null>(null);

  const [creating, setCreating] = useState<string[] | null>(null); // unidades marcadas para a TV nova

  const fail = (err: unknown) => setError(err instanceof Error ? err.message : 'Não foi possível concluir.');
  const replace = (s: TvScreen) => setScreens(list => list.map(x => (x.id === s.id ? s : x)));

  useEffect(() => {
    if (!scopedMasterId) return;
    let on = true;
    setLoading(true);
    tvService.listScreens(scopedMasterId)
      .then(r => { if (on) setScreens(r); })
      .catch(err => { if (on) fail(err); })
      .finally(() => { if (on) setLoading(false); });
    return () => { on = false; };
  }, [scopedMasterId]);

  const create = async (venueIds: string[]) => {
    if (!scopedMasterId || !venueIds.length) return;
    setError('');
    try {
      const saved = await tvService.saveScreen({
        masterId: scopedMasterId, name: `TV ${venues.filter(v => venueIds.includes(v.id)).map(v => v.name).join(' + ')}`, venueIds, theme: 'dark',
        slides: ['goals', 'intake', 'journey', 'tastings', 'team', 'opportunities'].map(newSlide), rules: DEFAULT_RULES, audioVolume: 40, position: screens.length,
      });
      setScreens(s => [...s, saved]);
      setCreating(null);
      setEditing(saved);
    } catch (err) { fail(err); }
  };

  const copy = (s: TvScreen) => {
    void navigator.clipboard.writeText(tvLink(s))
      .then(() => toast.success('Link copiado.'))
      .catch(() => window.prompt('Copie o link da TV:', tvLink(s)));
  };

  const setLink = async (s: TvScreen, change: { enabled?: boolean; renew?: boolean }) => {
    if (change.renew && !window.confirm('Gerar um link novo? A TV que usa o link atual para de funcionar.')) return;
    try { replace(await tvService.setLink(s.masterId, s.id, change)); } catch (err) { fail(err); }
  };

  const remove = async (s: TvScreen) => {
    if (!window.confirm(`Excluir a tela "${s.name}"? O link dela para de funcionar.`)) return;
    try {
      await tvService.deleteScreen(s.masterId, s.id);
      setScreens(list => list.filter(x => x.id !== s.id));
    } catch (err) { fail(err); }
  };

  if (editing) {
    return (
      <TvEditor
        key={editing.id}
        screen={editing}
        venues={venues}
        onBack={() => setEditing(null)}
        onSave={async screen => { replace(await tvService.saveScreen(screen)); }}
      />
    );
  }

  return (
    <div style={{ padding: 24, maxWidth: 1100, margin: '0 auto', width: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <div>
          <h1 style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--adm-text-title)', margin: 0 }}>Modo TV</h1>
          <p style={{ margin: '4px 0 0', color: 'var(--adm-text-muted)', fontSize: '0.85rem' }}>
            Telas com metas, time e oportunidades. Cada uma tem um link que abre em qualquer navegador, sem login: só mostra, não acessa nada.
          </p>
        </div>
        <button style={tvPrimary} onClick={() => setCreating([])}><Plus size={15} /> Nova tela</button>
      </div>

      {creating && (
        <div style={{ background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 12, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <strong style={{ color: 'var(--adm-text-title)' }}>De qual unidade é a TV?</strong>
          <span style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)' }}>Marque uma unidade. Para uma TV unificada, marque as duas (ou mais) que ela vai somar.</span>
          {venues.map(v => (
            <Checkbox
              key={v.id}
              checked={creating.includes(v.id)}
              onChange={e => setCreating(e.target.checked ? [...creating, v.id] : creating.filter(id => id !== v.id))}
              label={v.name}
            />
          ))}
          <div style={{ display: 'flex', gap: 8 }}>
            <button style={{ ...tvPrimary, opacity: creating.length ? 1 : 0.5 }} disabled={!creating.length} onClick={() => void create(creating)}>
              {creating.length > 1 ? 'Criar TV unificada' : 'Criar TV'}
            </button>
            <button style={tvButton} onClick={() => setCreating(null)}>Cancelar</button>
          </div>
        </div>
      )}

      {error && <div style={{ color: '#ef4444', fontSize: '0.85rem' }}>{error}</div>}
      {loading && <div style={{ color: 'var(--adm-text-muted)' }}>Carregando...</div>}
      {!loading && !error && screens.length === 0 && (
        <div style={{ border: '1px dashed var(--adm-border)', borderRadius: 12, padding: 40, textAlign: 'center', color: 'var(--adm-text-muted)' }}>
          Nenhuma tela ainda. Crie a primeira: ela já vem com os slides montados.
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 14 }}>
        {screens.filter(s => !unitId || s.venueIds.includes(unitId)).sort((a, b) => a.venueIds.length - b.venueIds.length || a.name.localeCompare(b.name)).map(s => (
          <div key={s.id} style={{ background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 12, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--adm-text-title)', fontWeight: 700 }}>
              <Tv size={17} /> {s.name}
              {s.venueIds.length > 1 && <span style={{ fontSize: '0.68rem', fontWeight: 700, color: '#0284a8', border: '1px solid #0284a8', borderRadius: 999, padding: '1px 7px' }}>Unificada</span>}
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>
              {venues.filter(v => s.venueIds.includes(v.id)).map(v => v.name).join(', ') || 'Sem unidade'}
              {' · '}{s.slides.length} {s.slides.length === 1 ? 'slide' : 'slides'}
            </div>
            <Switch checked={s.linkEnabled} onChange={e => void setLink(s, { enabled: e.target.checked })} label={s.linkEnabled ? 'Link ativo' : 'Link desligado'} />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button style={tvPrimary} onClick={() => window.open(tvLink(s), '_blank', 'noopener')} disabled={!s.linkEnabled}><ExternalLink size={14} /> Abrir TV</button>
              <button style={tvButton} onClick={() => copy(s)} disabled={!s.linkEnabled}><Copy size={14} /> Copiar link</button>
              <button style={tvButton} onClick={() => setEditing(s)}><Pencil size={14} /> Editar</button>
              <button style={tvButton} onClick={() => void setLink(s, { renew: true })} title="Gerar um link novo"><RefreshCw size={14} /> Novo link</button>
              <button style={{ ...tvButton, color: '#ef4444' }} onClick={() => void remove(s)}><Trash2 size={14} /> Excluir</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default AdminTvView;
