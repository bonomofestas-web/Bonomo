import React, { useState, useEffect } from 'react';

interface SafeAvatarProps {
  src?: string | null;
  name?: string;
  size?: number;
  className?: string;
  style?: React.CSSProperties;
  border?: string;
  borderRadius?: string;
}

export const SafeAvatar: React.FC<SafeAvatarProps> = ({
  src,
  name = 'Lead',
  size = 36,
  className = '',
  style = {},
  border = '1.5px solid var(--adm-border)',
  borderRadius = '50%',
}) => {
  const [hasError, setHasError] = useState(false);

  // Reseta erro quando o src da imagem mudar
  useEffect(() => {
    setHasError(false);
  }, [src]);

  // Iniciais do nome: se tamanho <= 28px, exibe apenas a PRIMEIRA inicial
  const getInitials = (n: string) => {
    if (!n) return 'L';
    const clean = n.replace(/[^a-zA-ZÀ-ÿ\s]/g, '').trim();
    if (!clean) return (size <= 28 ? n.slice(0, 1) : n.slice(0, 2)).toUpperCase();
    const parts = clean.split(/\s+/).filter(Boolean);
    if (size <= 28) {
      return (parts[0]?.[0] || 'L').toUpperCase();
    }
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  };

  const isInvalidUrl = !src || src.trim() === '' || hasError;

  // Cor estável por nome: a mesma pessoa sempre tem a mesma cor de monograma
  const MONO_PALETTE = ['#2563EB', '#059669', '#EA580C', '#9333EA', '#DB2777', '#0891B2', '#CA8A04', '#4F46E5'];
  const monoColor = MONO_PALETTE[Array.from(name || 'L').reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) >>> 0, 7) % MONO_PALETTE.length];

  if (isInvalidUrl) {
    return (
      <div
        className={className}
        style={{
          width: `${size}px`,
          height: `${size}px`,
          borderRadius,
          background: `${monoColor}1F`,
          color: monoColor,
          fontWeight: 800,
          fontSize: `${Math.max(size * 0.36, 10)}px`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
          border: `1.5px solid ${monoColor}40`,
          userSelect: 'none',
          letterSpacing: '0.5px',
          ...style,
        }}
        title={name}
      >
        {getInitials(name)}
      </div>
    );
  }

  return (
    <img
      src={src!}
      alt={name}
      referrerPolicy="no-referrer"
      loading="lazy"
      decoding="async"
      onError={() => setHasError(true)}
      className={className}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        borderRadius,
        objectFit: 'cover',
        border,
        flexShrink: 0,
        ...style,
      }}
    />
  );
};
