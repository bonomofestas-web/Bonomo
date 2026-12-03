import { usePhotoCrop } from '../ui/PhotoCropModal';
import { toast } from 'sonner';
import React, { useRef, useState } from 'react';
import { Upload, Image as ImageIcon, X, Loader2, Check, AlertCircle } from 'lucide-react';
import { cloudflareR2Service } from '../../lib/cloudflareR2';

interface ImageUploadFieldProps {
  label: string;
  value?: string;
  onChange: (base64OrUrl: string) => void;
  onUploadingChange?: (uploading: boolean) => void;
  placeholder?: string;
  helperText?: string;
  aspectRatio?: '1:1' | '16:9' | '9:16' | '4:3';
  previewHeight?: string;
  folder?: string;
  /** 'circle' = foto de perfil: preview redondo. */
  shape?: 'rect' | 'circle';
}

export const ImageUploadField: React.FC<ImageUploadFieldProps> = ({
  label,
  value,
  onChange,
  onUploadingChange,
  placeholder,
  helperText,
  aspectRatio = '16:9',
  previewHeight = '120px',
  folder = 'images',
  shape = 'rect',
}) => {
  const isCircle = shape === 'circle';
  // foto de perfil passa sempre pela tela de posicionar/zoom
  const isProfilePhoto = isCircle || folder === 'avatars';
  const { cropPhoto, cropModal } = usePhotoCrop();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadSuccess, setUploadSuccess] = useState(false);

  const [localPreview, setLocalPreview] = useState<string>('');
  const [uploadError, setUploadError] = useState<string>('');

  const setUploadingState = (uploading: boolean) => {
    setIsUploading(uploading);
    if (onUploadingChange) onUploadingChange(uploading);
  };

  // Fast client-side image compression and conversion to WebP
  const compressImage = (file: File): Promise<{ base64: string; blob: Blob }> => {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const result = e.target?.result as string;
        if (!result) return resolve({ base64: '', blob: file });

        const img = new Image();
        img.onload = () => {
          try {
            const canvas = document.createElement('canvas');
            const maxDimension = aspectRatio === '1:1' ? 480 : 1280;
            let { width, height } = img;

            if (width > maxDimension || height > maxDimension) {
              if (width > height) {
                height = Math.round((height * maxDimension) / width);
                width = maxDimension;
              } else {
                width = Math.round((width * maxDimension) / height);
                height = maxDimension;
              }
            }

            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.imageSmoothingEnabled = true;
              ctx.imageSmoothingQuality = 'high';
              ctx.drawImage(img, 0, 0, width, height);

              const compressedBase64 = canvas.toDataURL('image/webp', 0.85);

              canvas.toBlob(
                (blob) => {
                  resolve({
                    base64: compressedBase64,
                    blob: blob || file,
                  });
                },
                'image/webp',
                0.85
              );
            } else {
              resolve({ base64: result, blob: file });
            }
          } catch {
            resolve({ base64: result, blob: file });
          }
        };
        img.onerror = () => resolve({ base64: result, blob: file });
        img.src = result;
      };
      reader.onerror = () => resolve({ base64: '', blob: file });
      reader.readAsDataURL(file);
    });
  };

  const handleFile = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      toast.warning('Por favor, selecione um arquivo de imagem válido (.jpg, .png, .webp).');
      return;
    }

    setUploadError('');
    setUploadingState(true);
    setUploadSuccess(false);

    try {
      // 1. Instant compression (converts camera photos into ~80-120KB WebP)
      const { base64: compressedBase64, blob: compressedBlob } = await compressImage(file);

      // Temporary local preview while uploading to R2
      if (compressedBase64) {
        setLocalPreview(compressedBase64);
      }

      // 2. Direct upload of WebP to Cloudflare R2
      const webpFile = new File([compressedBlob], `${file.name.split('.')[0]}.webp`, {
        type: 'image/webp',
      });
      const r2Url = await cloudflareR2Service.uploadFile(webpFile, folder);

      if (r2Url && r2Url.startsWith('http')) {
        onChange(r2Url);
        setLocalPreview('');
        setUploadSuccess(true);
        setTimeout(() => setUploadSuccess(false), 2500);
      } else {
        throw new Error('Servidor não retornou uma URL válida.');
      }
    } catch (err: any) {
      console.error('[ImageUploadField] Falha no upload R2:', err);
      setUploadError('Erro ao enviar imagem. Tente novamente.');
      setLocalPreview('');
    } finally {
      setUploadingState(false);
    }
  };

  const pickFile = async (file: File) => {
    if (!isProfilePhoto || !file.type.startsWith('image/')) return void handleFile(file);
    const cropped = await cropPhoto(file);
    if (cropped) void handleFile(cropped);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // permite escolher o mesmo arquivo de novo
    if (file) void pickFile(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      void pickFile(e.dataTransfer.files[0]);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontFamily: "'Poppins', sans-serif" }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <label style={{
          fontSize: '0.74rem',
          fontWeight: 600,
          color: 'var(--adm-text-title)',
          textTransform: 'uppercase',
          letterSpacing: '0.5px',
        }}>
          {label}
        </label>
        
      </div>

      {uploadError && (
        <div style={{
          padding: '8px 12px',
          background: 'rgba(239, 68, 68, 0.1)',
          border: '1px solid rgba(239, 68, 68, 0.3)',
          borderRadius: '8px',
          color: '#EF4444',
          fontSize: '0.74rem',
          marginBottom: '8px',
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
        }}>
          <AlertCircle size={13} color="#EF4444" />
          <span>{uploadError}</span>
        </div>
      )}

      {(localPreview || value) ? (
        <div style={{
          position: 'relative',
          borderRadius: '12px',
          overflow: 'hidden',
          border: '1px solid var(--adm-border)',
          background: 'var(--adm-bg-input)',
          display: 'flex',
          alignItems: 'center',
          gap: '14px',
          padding: '10px 12px',
        }}>
          <img
            src={localPreview || value}
            alt="Preview"
            style={{
              width: (aspectRatio === '1:1' || isCircle) ? (previewHeight || '64px') : '90px',
              height: previewHeight || '64px',
              objectFit: 'cover',
              borderRadius: isCircle ? '50%' : '8px',
              flexShrink: 0,
              border: '1px solid var(--adm-border)',
            }}
          />

          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--adm-text-title)', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <span>{localPreview ? 'Enviando...' : (isCircle ? 'Foto de perfil' : 'Imagem salva')}</span>
              {isUploading && (
                <span style={{ fontSize: '0.68rem', color: '#D4AF37', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <Loader2 size={11} className="animate-spin" /> Otimizando & Enviando...
                </span>
              )}
              {uploadSuccess && (
                <span style={{ fontSize: '0.68rem', color: '#22C55E', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                  <Check size={11} /> Salvo
                </span>
              )}
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                style={{
                  background: 'var(--adm-bg-elevated)',
                  border: '1px solid var(--adm-border)',
                  color: 'var(--adm-text-title)',
                  borderRadius: '8px',
                  padding: '5px 10px',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <Upload size={12} /> Trocar Arquivo
              </button>

              <button
                type="button"
                onClick={() => onChange('')}
                style={{
                  background: 'rgba(239, 68, 68, 0.1)',
                  border: '1px solid rgba(239, 68, 68, 0.3)',
                  color: 'var(--adm-red)',
                  borderRadius: '8px',
                  padding: '5px 10px',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
              >
                <X size={12} /> Remover
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div
          onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => !isUploading && fileInputRef.current?.click()}
          style={{
            border: `1.5px dashed ${isDragging ? 'var(--adm-accent)' : 'var(--adm-border)'}`,
            borderRadius: isCircle ? '50%' : '12px',
            ...(isCircle ? { width: previewHeight || '96px', height: previewHeight || '96px', alignSelf: 'flex-start', boxSizing: 'border-box' as const } : {}),
            padding: isCircle ? '8px' : '16px',
            textAlign: 'center',
            cursor: isUploading ? 'wait' : 'pointer',
            background: isDragging ? 'var(--adm-accent-bg)' : 'var(--adm-bg-input)',
            transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, transform 0.15s ease',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '6px',
          }}
        >
          {isUploading ? (
            <>
              <Loader2 size={22} className="animate-spin" color="var(--adm-accent)" />
              <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--adm-accent)' }}>
                Otimizando e enviando imagem...
              </div>
            </>
          ) : (
            <>
              <ImageIcon size={22} color="var(--adm-text-muted)" />
              <div style={{ fontSize: isCircle ? '0.68rem' : '0.78rem', fontWeight: 600, color: 'var(--adm-text-title)' }}>
                {placeholder || 'Clique para selecionar ou arraste uma foto'}
              </div>
              {!isCircle && (
                <div style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)' }}>
                  JPG, PNG ou WebP • Otimização automática e instantânea
                </div>
              )}
            </>
          )}
        </div>
      )}

      {helperText && (
        <div style={{ fontSize: '0.68rem', color: 'var(--adm-text-muted)', marginTop: '2px' }}>
          {helperText}
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        style={{ display: 'none' }}
      />
      {cropModal}
    </div>
  );
};
