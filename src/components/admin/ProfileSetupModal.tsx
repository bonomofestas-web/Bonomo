import React, { useEffect, useState } from 'react';
import { useAdminState } from '../../context/AdminStateContext';
import { supabase, isSupabaseConfigured } from '../../lib/supabase';
import { maskPhoneInput } from '../../utils/phoneFormatter';
import { ImageUploadField } from './ImageUploadField';

/** Primeiro acesso de quem foi convidado só pelo e-mail: a própria pessoa informa nome, telefone e foto. */
export const ProfileSetupModal: React.FC = () => {
  const { currentUser, updateCurrentUserProfile } = useAdminState();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const id = currentUser?.id;
    if (!id || !isSupabaseConfigured) return;
    let alive = true;
    supabase.from('collaborators').select('needs_profile').eq('id', id).maybeSingle()
      .then(({ data }) => { if (alive) setOpen(Boolean(data?.needs_profile)); });
    return () => { alive = false; };
  }, [currentUser?.id]);

  if (!open || !currentUser) return null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return setError('Informe o seu nome.');
    setBusy(true); setError('');
    const { error: err } = await supabase.from('collaborators')
      .update({ name: name.trim(), phone: phone.trim() || null, avatar_url: avatarUrl || null, needs_profile: false })
      .eq('id', currentUser.id);
    setBusy(false);
    if (err) return setError('Não foi possível salvar. Tente de novo.');
    updateCurrentUserProfile({ name: name.trim(), phone: phone.trim() || undefined, avatarUrl: avatarUrl || undefined });
    setOpen(false);
  };

  const input: React.CSSProperties = { width: '100%', boxSizing: 'border-box', height: '40px', borderRadius: '10px', border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)', color: 'var(--adm-text-title)', padding: '0 12px', fontSize: '0.86rem' };
  const label: React.CSSProperties = { display: 'block', fontSize: '0.76rem', fontWeight: 700, color: 'var(--adm-text-muted)', marginBottom: '6px' };

  return (
    <div role="dialog" aria-modal="true" aria-label="Complete o seu perfil" style={{ position: 'fixed', inset: 0, zIndex: 9500, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
      <form onSubmit={save} style={{ width: '100%', maxWidth: '420px', maxHeight: '92vh', overflowY: 'auto', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: '16px', padding: '22px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>Complete o seu perfil</h2>
          <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: 'var(--adm-text-muted)' }}>Esses dados são seus: só você pode preencher e alterar.</p>
        </div>
        <label><span style={label}>Nome</span><input style={input} value={name} onChange={e => setName(e.target.value)} autoFocus required /></label>
        <label><span style={label}>WhatsApp / Telefone</span><input style={input} value={phone} onChange={e => setPhone(maskPhoneInput(e.target.value))} placeholder="(21) 99999-9999" /></label>
        <ImageUploadField label="Foto de perfil" value={avatarUrl} onChange={setAvatarUrl} folder="avatars" shape="circle" aspectRatio="1:1" previewHeight="88px" placeholder="Adicionar foto" />
        {error && <span role="alert" style={{ color: '#dc2626', fontSize: '0.76rem' }}>{error}</span>}
        <button type="submit" className="adm-btn-primary" disabled={busy} style={{ height: '40px', borderRadius: '10px', fontWeight: 800, justifyContent: 'center' }}>Salvar e entrar</button>
      </form>
    </div>
  );
};
