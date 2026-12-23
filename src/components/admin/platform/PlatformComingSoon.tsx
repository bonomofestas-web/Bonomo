// Central de Gestão > Em breve: edita a lista que todas as contas veem em "Em breve" (imagem ou ícone, cor, texto e situação).
import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Pencil, Plus, Rocket, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { comingSoonService, type ComingSoonItem } from '../../../services/comingSoonService';
import { COMING_SOON_ICONS, ComingSoonArt, STATUS_TEXT } from '../AdminComingSoonView';
import { ImageUploadField } from '../ImageUploadField';
import { Select, Switch } from '../../ui';
import { Dialog, Field, GREEN, Pill, Table, card, field, label, muted, primary, secondary, textarea } from './platformUi';

const EMPTY: ComingSoonItem = { id: '', title: '', description: '', icon: 'sparkles', status: 'em_breve', active: true, sort_order: 100, image_url: null, color: '#8B5CF6' };
const SWATCHES = ['#8B5CF6', '#3B82F6', '#10B981', '#F59E0B', '#EF4444', '#E1306C', '#0EA5E9', '#111827'];
const slug = (s: string) => s.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const ItemWindow: React.FC<{ initial: ComingSoonItem; isNew: boolean; onClose: () => void; onSaved: () => void }> = ({ initial, isNew, onClose, onSaved }) => {
  const [d, setD] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const set = (patch: Partial<ComingSoonItem>) => setD(x => ({ ...x, ...patch }));
  const save = async () => {
    setBusy(true);
    try { await comingSoonService.save({ ...d, id: d.id.trim() || slug(d.title), image_url: d.image_url || null }); toast.success('Item salvo.'); onSaved(); }
    catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };
  return (
    <Dialog width={760} icon={<Rocket size={19} />} title={isNew ? 'Novo item em breve' : `Editar ${initial.title}`} sub="Assim aparece para os clientes, à direita." onClose={onClose}
      footer={<><button type="button" style={secondary} onClick={onClose}>Cancelar</button><button type="button" style={primary} disabled={busy || uploading || !d.title.trim()} onClick={() => void save()}>{busy ? 'Salvando...' : 'Salvar'}</button></>}>
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.25fr) minmax(0, 1fr)', gap: 20, alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Field title="Título"><input style={field} value={d.title} onChange={e => set({ title: e.target.value })} /></Field>
          <Field title="Descrição" hint={`${d.description.length}/600`}><textarea style={textarea} rows={3} maxLength={600} value={d.description} onChange={e => set({ description: e.target.value })} /></Field>
          <Field title="Ícone (usado quando não há imagem)">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {Object.entries(COMING_SOON_ICONS).map(([k, Icon]) => (
                <button key={k} type="button" aria-label={k} aria-pressed={d.icon === k} title={k} onClick={() => set({ icon: k })}
                  style={{ width: 36, height: 36, borderRadius: 10, display: 'grid', placeItems: 'center', cursor: 'pointer', border: `1.5px solid ${d.icon === k ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: d.icon === k ? 'color-mix(in srgb, var(--adm-accent) 14%, transparent)' : 'var(--adm-bg-input)', color: 'var(--adm-text-title)' }}><Icon size={17} /></button>
              ))}
            </div>
          </Field>
          <Field title="Cor de destaque">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              {SWATCHES.map(c => <button key={c} type="button" aria-label={c} aria-pressed={d.color === c} onClick={() => set({ color: c })} style={{ width: 26, height: 26, borderRadius: 999, background: c, cursor: 'pointer', border: d.color === c ? '3px solid var(--adm-text-title)' : '2px solid var(--adm-border)' }} />)}
            </div>
          </Field>
          <ImageUploadField label="Imagem (opcional)" value={d.image_url || ''} folder="images" aspectRatio="16:9" previewHeight="110px" onChange={v => set({ image_url: v || null })} onUploadingChange={setUploading} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 90px', gap: 10, alignItems: 'end' }}>
            <Field title="Situação"><Select value={d.status} onChange={e => set({ status: e.target.value as ComingSoonItem['status'] })}><option value="em_breve">Em breve</option><option value="em_teste">Em teste</option></Select></Field>
            <Field title="Visível para os clientes"><div style={{ height: 36, display: 'flex', alignItems: 'center' }}><Switch checked={d.active} onChange={e => set({ active: e.target.checked })} /></div></Field>
            <Field title="Ordem"><input style={field} inputMode="numeric" value={d.sort_order} onChange={e => set({ sort_order: Number(e.target.value.replace(/\D/g, '')) || 0 })} /></Field>
          </div>
        </div>
        <div style={{ position: 'sticky', top: 0 }}>
          <span style={label}>Prévia</span>
          <div style={{ ...card, marginTop: 6, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <ComingSoonArt item={d} height={120} />
            <div style={{ fontWeight: 800, fontSize: '1.05rem', color: 'var(--adm-text-title)' }}>{d.title || 'Título do item'}</div>
            <div style={muted}>{d.description || 'A descrição aparece aqui.'}</div>
            <span style={{ alignSelf: 'flex-start', fontSize: '0.72rem', fontWeight: 800, padding: '3px 10px', borderRadius: 999, background: `color-mix(in srgb, ${d.color || 'var(--adm-accent)'} 16%, transparent)`, color: d.color || 'var(--adm-accent)' }}>{STATUS_TEXT[d.status]}</span>
          </div>
        </div>
      </div>
    </Dialog>
  );
};

export const PlatformComingSoon: React.FC = () => {
  const [items, setItems] = useState<ComingSoonItem[] | null>(null);
  const [editing, setEditing] = useState<{ item: ComingSoonItem; isNew: boolean } | null>(null);
  const load = useCallback(async () => { try { setItems(await comingSoonService.platformItems()); } catch (e: any) { toast.error(e.message); setItems(s => s || []); } }, []);
  useEffect(() => { void load(); }, [load]);
  if (!items) return <div style={muted}><Loader2 size={16} className="spin" /></div>;
  const remove = async (it: ComingSoonItem) => { if (!window.confirm(`Apagar "${it.title}" da lista?`)) return; try { await comingSoonService.remove(it.id); await load(); } catch (e: any) { toast.error(e.message); } };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={muted}>Esta lista aparece em "Em breve" para todas as contas. Itens ocultos ficam só aqui.</div>
      <div><button type="button" style={primary} onClick={() => setEditing({ item: EMPTY, isNew: true })}><Plus size={15} /> Novo item</button></div>
      <div style={card}>
        <Table head={['', 'Item', 'Situação', 'Visível', '']} empty="Lista vazia."
          rows={items.map(it => [
            <div key="a" style={{ width: 64 }}><ComingSoonArt item={it} height={36} /></div>,
            <span key="t"><b>{it.title}</b><br /><span style={muted}>{it.description}</span></span>, STATUS_TEXT[it.status],
            <Pill key="p" color={it.active ? GREEN : '#6B7280'}>{it.active ? 'Visível' : 'Oculto'}</Pill>,
            <div key="b" style={{ display: 'flex', gap: 6 }}>
              <button type="button" style={secondary} onClick={() => setEditing({ item: it, isNew: false })}><Pencil size={14} /> Editar</button>
              <button type="button" style={secondary} aria-label={`Apagar ${it.title}`} onClick={() => void remove(it)}><Trash2 size={14} /></button>
            </div>,
          ])} />
      </div>
      {editing && <ItemWindow initial={editing.item} isNew={editing.isNew} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} />}
    </div>
  );
};
