// Seletor de visualização do menu (presets) e editor de presets pessoais. Fica logo abaixo do seletor de unidades.
import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Check, ChevronDown, LayoutList, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { ALL_MENU_SECTIONS, MENU_SECTION_LABELS, type MenuSectionId } from '../../services/menuPresetService';
import type { MenuPresetState } from '../../hooks/useMenuPreset';


export const MenuPresetBar: React.FC<{ preset: MenuPresetState }> = ({ preset }) => {
  const [editing, setEditing] = useState<{ id?: string; name: string; sections: MenuSectionId[] } | null>(null);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);
  const availableSections = ALL_MENU_SECTIONS.filter(s => preset.available[s]);

  const openEditor = (id?: string) => {
    const base = id ? preset.custom.find(p => p.id === id) : null;
    setEditing(base
      ? { id: base.id, name: base.name, sections: base.sections.filter(s => preset.available[s]) }
      : { name: '', sections: preset.active.sections.filter(s => preset.available[s]) });
  };

  const toggle = (s: MenuSectionId) => setEditing(e => e && ({ ...e, sections: e.sections.includes(s) ? e.sections.filter(x => x !== s) : [...e.sections, s] }));
  const move = (s: MenuSectionId, dir: -1 | 1) => setEditing(e => {
    if (!e) return e;
    const list = [...e.sections];
    const i = list.indexOf(s);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return e;
    [list[i], list[j]] = [list[j], list[i]];
    return { ...e, sections: list };
  });

  const save = async () => {
    if (!editing) return;
    if (!editing.name.trim()) { toast.error('Dê um nome ao preset.'); return; }
    if (editing.sections.length === 0) { toast.error('Escolha pelo menos uma seção.'); return; }
    setSaving(true);
    try {
      await preset.save(editing);
      toast.success('Preset salvo.');
      setEditing(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  const rowBtn: React.CSSProperties = { width: 24, height: 24, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', borderRadius: 6, border: '1px solid rgba(255,255,255,0.12)', background: 'transparent', color: '#CBD5E1', cursor: 'pointer' };
  // seções ligadas primeiro (na ordem), depois as desligadas
  const editorList: MenuSectionId[] = editing ? [...editing.sections, ...availableSections.filter(s => !editing.sections.includes(s))] : [];

  return (
    <div className="f5-preset-bar" style={{ padding: '2px 12px 10px', position: 'relative' }}>
      {/* Discreto: uma linha pequena e apagada; a lista só aparece ao clicar */}
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        title="Visualização do menu"
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 5, padding: '2px 6px', marginLeft: -6, borderRadius: 6, border: 'none',
          background: open ? 'rgba(255,255,255,0.06)' : 'transparent', color: open ? '#CBD5E1' : '#64748B', fontSize: '0.64rem', fontWeight: 600, cursor: 'pointer',
        }}
        onMouseEnter={e => { e.currentTarget.style.color = '#CBD5E1'; }}
        onMouseLeave={e => { if (!open) e.currentTarget.style.color = '#64748B'; }}
      >
        <LayoutList size={11} />
        <span>Menu: {preset.active.name}</span>
        <ChevronDown size={10} style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }} />
      </button>
      {open && (
        <>
          <div onClick={() => setOpen(false)} style={{ position: 'fixed', inset: 0, zIndex: 9998 }} />
          <div style={{ position: 'absolute', left: 8, right: 8, top: '100%', zIndex: 9999, background: '#141118', border: '1px solid rgba(var(--brand-rgb, 20, 169, 215),0.3)', borderRadius: 12, padding: 6, boxShadow: '0 12px 30px rgba(0,0,0,0.5)', display: 'flex', flexDirection: 'column', gap: 2 }}>
            {preset.presets.map(p => {
              const sel = p.id === preset.active.id;
              return (
                <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <button type="button" onClick={() => { preset.setActive(p.id); setOpen(false); }} style={{
                    flex: 1, display: 'flex', alignItems: 'center', gap: 8, padding: '7px 9px', borderRadius: 8, border: 'none', textAlign: 'left', cursor: 'pointer',
                    background: sel ? 'rgba(var(--brand-rgb, 20, 169, 215),0.16)' : 'transparent', color: sel ? 'var(--brand, #14A9D7)' : '#E2E8F0', fontSize: '0.76rem', fontWeight: sel ? 700 : 500,
                  }}>
                    <span style={{ flex: 1 }}>{p.name}</span>
                    {sel && <Check size={12} />}
                  </button>
                  {!p.builtIn && <button type="button" title="Editar" aria-label="Editar preset" onClick={() => { setOpen(false); openEditor(p.id); }} style={rowBtn}><Pencil size={11} /></button>}
                </div>
              );
            })}
            <button type="button" onClick={() => { setOpen(false); openEditor(); }} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '7px 9px', marginTop: 2, borderRadius: 8, border: 'none', borderTop: '1px solid rgba(255,255,255,0.06)', background: 'transparent', color: '#94A3B8', fontSize: '0.72rem', fontWeight: 600, cursor: 'pointer', textAlign: 'left' }}>
              <Plus size={12} /> Novo preset pessoal
            </button>
          </div>
        </>
      )}

      {editing && (
        <div onClick={() => setEditing(null)} style={{ position: 'fixed', inset: 0, zIndex: 100000, background: 'rgba(2,6,23,0.55)', display: 'grid', placeItems: 'center' }}>
          <div onClick={e => e.stopPropagation()} style={{ width: 360, maxWidth: '92vw', background: '#141118', border: '1px solid rgba(var(--brand-rgb, 20, 169, 215),0.35)', borderRadius: 16, padding: 18, color: '#F8FAFC', display: 'flex', flexDirection: 'column', gap: 12, boxShadow: '0 20px 50px rgba(0,0,0,0.6)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ flex: 1, fontWeight: 800 }}>{editing.id ? 'Editar preset' : 'Novo preset do menu'}</span>
              <button type="button" aria-label="Fechar" onClick={() => setEditing(null)} style={rowBtn}><X size={13} /></button>
            </div>
            <input value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })} placeholder="Nome (ex.: Meu dia no comercial)" maxLength={40}
              style={{ padding: '9px 12px', borderRadius: 10, border: '1px solid rgba(255,255,255,0.14)', background: 'rgba(255,255,255,0.04)', color: '#F8FAFC', fontSize: '0.84rem', outline: 'none', fontFamily: 'inherit' }} />
            <div style={{ fontSize: '0.7rem', color: '#94A3B8' }}>Ligue as seções e ajuste a ordem. Só aparecem as seções que você já tem acesso.</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {editorList.map(s => {
                const on = editing.sections.includes(s);
                const idx = editing.sections.indexOf(s);
                return (
                  <div key={s} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px', borderRadius: 10, background: on ? 'rgba(var(--brand-rgb, 20, 169, 215),0.12)' : 'rgba(255,255,255,0.03)', border: `1px solid ${on ? 'rgba(var(--brand-rgb, 20, 169, 215),0.35)' : 'rgba(255,255,255,0.06)'}` }}>
                    <button type="button" onClick={() => toggle(s)} aria-label={on ? 'Esconder' : 'Mostrar'} style={{ ...rowBtn, background: on ? 'var(--brand, #14A9D7)' : 'transparent', borderColor: on ? 'var(--brand, #14A9D7)' : 'rgba(255,255,255,0.2)', color: '#fff' }}>{on && <Check size={12} />}</button>
                    <span style={{ flex: 1, fontSize: '0.82rem', fontWeight: 600, color: on ? '#F8FAFC' : '#94A3B8' }}>{MENU_SECTION_LABELS[s]}</span>
                    {on && <>
                      <button type="button" aria-label="Subir" disabled={idx === 0} onClick={() => move(s, -1)} style={{ ...rowBtn, opacity: idx === 0 ? 0.3 : 1 }}><ArrowUp size={12} /></button>
                      <button type="button" aria-label="Descer" disabled={idx === editing.sections.length - 1} onClick={() => move(s, 1)} style={{ ...rowBtn, opacity: idx === editing.sections.length - 1 ? 0.3 : 1 }}><ArrowDown size={12} /></button>
                    </>}
                  </div>
                );
              })}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {editing.id && (
                <button type="button" onClick={() => { void preset.remove(editing.id!).then(() => { setEditing(null); toast.success('Preset excluído.'); }).catch(err => toast.error(err.message)); }}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 12px', borderRadius: 10, border: '1px solid rgba(239,68,68,0.4)', background: 'transparent', color: '#F87171', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}>
                  <Trash2 size={13} /> Excluir
                </button>
              )}
              <button type="button" onClick={() => void save()} disabled={saving}
                style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 16px', borderRadius: 10, border: 'none', background: 'var(--brand, #14A9D7)', color: 'var(--brand-on, #fff)', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer' }}>
                {saving ? <Loader2 size={13} className="animate-spin" /> : editing.id ? <Check size={13} /> : <Plus size={13} />} Salvar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
