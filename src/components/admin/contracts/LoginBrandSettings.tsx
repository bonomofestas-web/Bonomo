// Tela de login do workspace: endereço, logo, cor e fotos, com prévia.
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Copy, ExternalLink, ImagePlus, Loader2, Trash2, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { useAdminState } from '../../../context/AdminStateContext';
import { brandingService, openLoginPreview, textOn, type Branding } from '../../../services/brandingService';
import { cloudflareR2Service } from '../../../lib/cloudflareR2';
import { BrandArt, BrandLogos } from '../../common/LoginBrand';
import { SlugStatus, useSlugStatus } from '../../sites/SlugStatus';

const muted = 'var(--adm-text-muted)';
const strong = 'var(--adm-text-title)';
const input: React.CSSProperties = { width: '100%', boxSizing: 'border-box', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)', borderRadius: 8, color: strong, padding: '9px 10px', fontSize: '0.86rem', fontFamily: 'inherit', outline: 'none' };
const label: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.78rem', fontWeight: 700, color: muted };
const ghost: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, border: '1px solid var(--adm-border)', borderRadius: 9, background: 'transparent', color: strong, fontWeight: 800, fontSize: '0.78rem', padding: '8px 12px', cursor: 'pointer', fontFamily: 'inherit' };
const icon: React.CSSProperties = { border: 'none', borderRadius: 6, background: 'rgba(2,6,23,0.7)', color: '#fff', width: 24, height: 24, display: 'grid', placeItems: 'center', cursor: 'pointer', padding: 0 };
const slugify = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 40);

export const LoginBrandSettings: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { scopedMasterId } = useAdminState();
  const [brand, setBrand] = useState<Branding | null | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const logoInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const slugState = useSlugStatus(brand?.slug.replace(/-+$/, '') || '');

  useEffect(() => {
    void brandingService.mine().then(b => setBrand(b ? { ...b, slug: b.slug || slugify(b.name).replace(/-+$/, '') } : null));
  }, []);

  const patch = (p: Partial<Branding>) => setBrand(b => (b ? { ...b, ...p } : b));
  const upload = async (files: FileList | null, kind: 'logo' | 'photo') => {
    if (!files?.length || !brand) return;
    setSending(true);
    try {
      const chosen = Array.from(files).slice(0, kind === 'logo' ? 1 : 8 - brand.images.length);
      const urls: string[] = [];
      for (const file of chosen) urls.push(await cloudflareR2Service.uploadFile(file, `branding/${scopedMasterId}`));
      setBrand(b => (b ? (kind === 'logo' ? { ...b, logoUrl: urls[0], logoMode: 'custom' } : { ...b, images: [...b.images, ...urls].slice(0, 8) }) : b));
    } catch {
      toast.error('Não foi possível enviar a imagem.');
    } finally {
      setSending(false);
    }
  };
  const movePhoto = (i: number, d: 1 | -1) => {
    if (!brand) return;
    const next = [...brand.images];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    patch({ images: next });
  };
  const save = async () => {
    if (!brand) return;
    setSaving(true);
    try {
      setBrand(await brandingService.save({ ...brand, slug: brand.slug.replace(/-+$/, '') }));
      toast.success('Tela de login salva.');
    } catch (e) {
      toast.error(e instanceof Error && e.message ? e.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  };

  const address = brand?.slug ? `${brand.slug}.app.sistemaf5.com.br` : '';
  const color = brand?.accentColor || '#0B1526';
  const locked = !brand?.allowed || !brand?.canEdit;

  return createPortal(
    <div style={{ position: 'fixed', inset: 0, zIndex: 4000, background: 'rgba(2,6,23,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
      <div role="dialog" aria-modal="true" aria-label="Tela de login" style={{ width: '100%', maxWidth: 980, maxHeight: '94vh', display: 'flex', flexDirection: 'column', background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 18px', borderBottom: '1px solid var(--adm-border)' }}>
          <strong style={{ flex: 1, color: strong }}>Tela de login</strong>
          <button type="button" aria-label="Fechar" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: muted }}><X size={16} /></button>
        </div>

        {brand === undefined ? <div style={{ padding: 40, textAlign: 'center', color: muted }}><Loader2 size={20} className="animate-spin" /></div>
          : !brand ? <p style={{ padding: 24, margin: 0, color: muted }}>Não foi possível carregar a marca deste workspace.</p>
          : (
            <div style={{ overflowY: 'auto', padding: 18, display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'flex-start' }}>
              <div style={{ flex: '1 1 320px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
                {!brand.allowed && <p style={{ margin: 0, fontSize: '0.8rem', color: '#F59E0B', fontWeight: 700 }}>A marca própria ainda não está liberada para este plano.</p>}
                {brand.allowed && !brand.canEdit && <p style={{ margin: 0, fontSize: '0.8rem', color: muted }}>Só o responsável principal do workspace altera a marca.</p>}

                <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.86rem', fontWeight: 800, color: strong, cursor: 'pointer' }}>
                  <input type="checkbox" checked={brand.enabled} disabled={locked} onChange={e => patch({ enabled: e.target.checked })} />
                  Usar a minha marca
                </label>

                <label style={label}>
                  Endereço de acesso
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <input style={{ ...input, flex: 1 }} value={brand.slug} disabled={locked} maxLength={40} onChange={e => patch({ slug: slugify(e.target.value) })} placeholder="suaempresa" />
                    <span style={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}>.app.sistemaf5.com.br</span>
                  </div>
                  {!locked && <SlugStatus status={slugState} />}
                  {brand.enabled && address && <button type="button" style={{ ...ghost, alignSelf: 'flex-start' }} onClick={() => { void navigator.clipboard?.writeText(`https://${address}`); toast.success('Endereço copiado.'); }}><Copy size={13} /> Copiar endereço</button>}
                </label>

                <div style={label}>
                  Logo
                  <div style={{ display: 'flex', gap: 8 }}>
                    {([['venues', 'Logos dos negócios'], ['custom', 'Uma logo só']] as const).map(([id, text]) => (
                      <button key={id} type="button" disabled={locked} aria-pressed={brand.logoMode === id} onClick={() => patch({ logoMode: id })} style={{ ...ghost, flex: 1, borderColor: brand.logoMode === id ? 'var(--adm-accent)' : 'var(--adm-border)', background: brand.logoMode === id ? 'var(--adm-accent-bg)' : 'transparent' }}>{text}</button>
                    ))}
                  </div>
                  {brand.logoMode === 'custom' && (
                    <button type="button" style={ghost} disabled={locked || sending} onClick={() => logoInput.current?.click()}><Upload size={13} /> {brand.logoUrl ? 'Trocar logo' : 'Enviar logo'}</button>
                  )}
                  <input ref={logoInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={e => { void upload(e.target.files, 'logo'); e.target.value = ''; }} />
                </div>

                <label style={label}>
                  Cor da marca
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input type="color" value={brand.accentColor || '#0284C7'} disabled={locked} onChange={e => patch({ accentColor: e.target.value })} style={{ width: 56, height: 36, border: '1px solid var(--adm-border)', borderRadius: 8, background: 'transparent', padding: 2, cursor: 'pointer' }} />
                    <span style={{ fontSize: '0.8rem' }}>{brand.accentColor || 'Padrão'}</span>
                    {brand.accentColor && <button type="button" style={ghost} disabled={locked} onClick={() => patch({ accentColor: '' })}>Voltar ao padrão</button>}
                  </div>
                </label>

                <div style={label}>
                  Fundo do lado do acesso
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    {([['', 'Branco'], ['#F7F4EF', 'Creme'], ['#EEF2F7', 'Cinza claro'], ['#0B1526', 'Azul escuro'], ['#09090B', 'Preto']] as const).map(([value, name]) => (
                      <button key={name} type="button" title={name} aria-label={name} disabled={locked} aria-pressed={(brand.backgroundColor || '') === value} onClick={() => patch({ backgroundColor: value })}
                        style={{ width: 32, height: 32, borderRadius: 8, cursor: 'pointer', padding: 0, background: value || '#FFFFFF', border: (brand.backgroundColor || '') === value ? '2.5px solid var(--adm-accent)' : '1px solid var(--adm-border)' }} />
                    ))}
                    <input type="color" aria-label="Outra cor de fundo" title="Outra cor" value={brand.backgroundColor || '#FFFFFF'} disabled={locked} onChange={e => patch({ backgroundColor: e.target.value })} style={{ width: 44, height: 32, border: '1px solid var(--adm-border)', borderRadius: 8, background: 'transparent', padding: 2, cursor: 'pointer' }} />
                  </div>
                </div>

                <label style={label}>
                  Frase sobre as fotos (opcional)
                  <input style={input} value={brand.headline} disabled={locked} maxLength={90} onChange={e => patch({ headline: e.target.value })} />
                </label>

                <div style={label}>
                  Fotos do lado direito ({brand.images.length} de 8)
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                    {brand.images.map((src, i) => (
                      <div key={src} style={{ position: 'relative', aspectRatio: '1', borderRadius: 10, overflow: 'hidden', border: '1px solid var(--adm-border)' }}>
                        <img src={src} alt={`Foto ${i + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                        {!locked && (
                          <div style={{ position: 'absolute', inset: 'auto 4px 4px 4px', display: 'flex', justifyContent: 'space-between' }}>
                            <button type="button" aria-label="Mover para antes" style={{ ...icon, visibility: i ? 'visible' : 'hidden' }} onClick={() => movePhoto(i, -1)}><ArrowLeft size={12} /></button>
                            <button type="button" aria-label="Remover foto" style={icon} onClick={() => patch({ images: brand.images.filter(x => x !== src) })}><Trash2 size={12} /></button>
                            <button type="button" aria-label="Mover para depois" style={{ ...icon, visibility: i < brand.images.length - 1 ? 'visible' : 'hidden' }} onClick={() => movePhoto(i, 1)}><ArrowRight size={12} /></button>
                          </div>
                        )}
                      </div>
                    ))}
                    {brand.images.length < 8 && (
                      <button type="button" aria-label="Adicionar fotos" disabled={locked || sending} onClick={() => photoInput.current?.click()} style={{ aspectRatio: '1', borderRadius: 10, border: '1.5px dashed var(--adm-border)', background: 'transparent', color: muted, cursor: 'pointer', display: 'grid', placeItems: 'center' }}>
                        {sending ? <Loader2 size={18} className="animate-spin" /> : <ImagePlus size={20} />}
                      </button>
                    )}
                  </div>
                  <input ref={photoInput} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={e => { void upload(e.target.files, 'photo'); e.target.value = ''; }} />
                </div>
              </div>

              <div style={{ flex: '1 1 420px', minWidth: 0, position: 'sticky', top: 0 }}>
                <div style={{ fontSize: '0.78rem', fontWeight: 700, color: muted, marginBottom: 6 }}>Prévia</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.25fr', height: 340, background: '#fff', borderRadius: 14, overflow: 'hidden', border: '1px solid var(--adm-border)', padding: 6, gap: 6 }}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 10, minWidth: 0, borderRadius: 10, background: brand.backgroundColor || '#FFFFFF' }}>
                    <div style={{ marginBottom: 6, maxWidth: '100%', overflow: 'hidden' }}><BrandLogos brand={brand} size={38} /></div>
                    <div style={{ width: '100%', height: 24, borderRadius: 6, background: '#F1F5F9' }} />
                    <div style={{ width: '100%', height: 24, borderRadius: 6, background: '#F1F5F9' }} />
                    <div style={{ width: '100%', borderRadius: 6, background: color, color: textOn(color), textAlign: 'center', fontSize: '0.7rem', fontWeight: 800, padding: '7px 0' }}>Entrar</div>
                    <div style={{ fontSize: '0.56rem', color: '#94A3B8', marginTop: 8 }}>Feito com F5 System</div>
                  </div>
                  <div style={{ borderRadius: 10, overflow: 'hidden' }}><BrandArt brand={brand} logoSize={48} /></div>
                </div>
              </div>
            </div>
          )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '12px 18px', borderTop: '1px solid var(--adm-border)' }}>
          {brand && <button type="button" style={{ ...ghost, marginRight: 'auto' }} disabled={sending} onClick={() => openLoginPreview(brand)}><ExternalLink size={13} /> Ver prévia em nova aba</button>}
          <button type="button" style={ghost} onClick={onClose}>Fechar</button>
          <button type="button" disabled={!brand || locked || saving || sending} onClick={() => void save()} style={{ border: 'none', borderRadius: 9, background: 'var(--adm-accent)', color: '#fff', fontWeight: 800, fontSize: '0.8rem', padding: '9px 20px', cursor: 'pointer', opacity: !brand || locked || saving || sending ? 0.55 : 1 }}>{saving ? 'Salvando' : 'Salvar'}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
