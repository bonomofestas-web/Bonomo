// Minha conta: nome e foto da conta de gestão (e-mail só leitura).
import { usePhotoCrop } from '../../ui/PhotoCropModal';
import React, { useRef, useState } from 'react';
import { Camera, Check, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { cloudflareR2Service } from '../../../lib/cloudflareR2';
import { platformService, type PlatformProfile as Profile } from '../../../services/platformService';
import { Avatar, card, iconBtn, label, muted } from './platformUi';

export const PlatformProfile: React.FC<{ profile: Profile | null; onSaved: (p: Profile) => void }> = ({ profile, onSaved }) => {
  const [name, setName] = useState(profile?.name || '');
  const [avatar, setAvatar] = useState<string | null>(profile?.avatar_url || null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const { cropPhoto, cropModal } = usePhotoCrop();
  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;
    if (!picked.type.startsWith('image/')) { toast.error('Escolha uma imagem.'); return; }
    const file = await cropPhoto(picked);
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { toast.error('Imagem acima de 5 MB.'); return; }
    setUploading(true);
    try {
      const url = await cloudflareR2Service.uploadFile(file, 'platform/profile');
      setAvatar(url);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível enviar a foto.');
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    if (name.trim().length < 2) { toast.error('Informe um nome.'); return; }
    setSaving(true);
    try {
      const p = await platformService.updateMyProfile(name.trim(), avatar);
      onSaved(p);
      toast.success('Conta atualizada.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  const dirty = name.trim() !== (profile?.name || '') || (avatar || null) !== (profile?.avatar_url || null);

  return (
    <div style={{ ...card, maxWidth: 560, display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
        <div style={{ position: 'relative' }}>
          <Avatar name={name || 'Gestão'} url={avatar} size={88} />
          <button type="button" onClick={() => fileRef.current?.click()} aria-label="Trocar foto" style={{ ...iconBtn, position: 'absolute', right: -4, bottom: -4, borderRadius: 999 }}>
            {uploading ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />}
          </button>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={onFile} style={{ display: 'none' }} />
          {cropModal}
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{name || 'Gestão'}</div>
          <div style={muted}>{profile?.email}</div>
          {avatar && (
            <button type="button" onClick={() => setAvatar(null)} style={{ marginTop: 6, background: 'none', border: 'none', padding: 0, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>
              <Trash2 size={12} /> Remover foto
            </button>
          )}
        </div>
      </div>

      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span style={label}>Nome exibido</span>
        <input value={name} onChange={e => setName(e.target.value)} maxLength={80} style={{
          padding: '10px 12px', borderRadius: 12, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)',
          color: 'var(--adm-text-title)', fontSize: '0.9rem', fontFamily: 'inherit', outline: 'none',
        }} />
      </label>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span style={label}>E-mail de acesso</span>
        <input value={profile?.email || ''} disabled style={{
          padding: '10px 12px', borderRadius: 12, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)',
          color: 'var(--adm-text-muted)', fontSize: '0.9rem', fontFamily: 'inherit',
        }} />
      </label>
      <div style={{ ...muted, fontSize: '0.72rem' }}>O e-mail e a senha da gestão não são alterados por aqui. Para trocar a senha, peça uma nova pelo script da plataforma.</div>

      <button type="button" onClick={() => void save()} disabled={!dirty || saving || uploading} style={{
        alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 8, padding: '10px 18px', borderRadius: 12, border: 'none',
        cursor: dirty ? 'pointer' : 'default', background: 'var(--adm-accent)', color: '#fff', fontWeight: 700, fontSize: '0.86rem', opacity: dirty ? 1 : 0.5,
      }}>
        {saving ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />} Salvar
      </button>
    </div>
  );
};
