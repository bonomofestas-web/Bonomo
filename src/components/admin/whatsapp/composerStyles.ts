// Medidas únicas da área de escrever (WhatsApp, Histórico e Tarefas): a base é a do WhatsApp.
import type { CSSProperties } from 'react';

/** Linha de atalhos acima da caixa (instância, atalhos do histórico, tipo e data da tarefa). */
export const COMPOSER_ROW: CSSProperties = { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minHeight: 28 };

export const COMPOSER_CHIP: CSSProperties = {
  display: 'inline-flex', alignItems: 'center', gap: 7, height: 28, padding: '0 10px', borderRadius: 8, border: '1px solid var(--adm-border)',
  background: 'var(--adm-bg-card)', color: 'var(--adm-text-title)', fontSize: '0.72rem', fontWeight: 700, fontFamily: 'inherit', cursor: 'pointer', whiteSpace: 'nowrap',
};

export const composerPill = (dark: boolean, mobile: boolean): CSSProperties => ({
  display: 'flex', alignItems: 'center', gap: 4, width: '100%', boxSizing: 'border-box',
  background: dark ? '#202c33' : '#ffffff', border: dark ? '1px solid rgba(255,255,255,0.08)' : '1px solid #d1d7db',
  borderRadius: mobile ? 22 : 20, padding: mobile ? '2px 4px 2px 2px' : '2px 6px 2px 4px', boxShadow: dark ? 'none' : '0 1px 2px rgba(11,20,26,0.08)',
});

/** Botão redondo dentro da caixa (anexo, emoji, microfone, enviar). */
export const composerButton = (dark: boolean, mobile: boolean): CSSProperties => ({
  width: mobile ? 36 : 34, height: mobile ? 36 : 34, borderRadius: '50%', border: 'none', background: 'transparent', padding: 0,
  color: dark ? '#8696a0' : '#54656f', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, cursor: 'pointer',
});

export const composerText = (dark: boolean, mobile: boolean): CSSProperties => ({
  flex: 1, minWidth: 0, minHeight: mobile ? 28 : 24, maxHeight: 120, padding: mobile ? '6px 4px' : '4px 4px', border: 'none', outline: 'none', resize: 'none',
  background: 'transparent', color: dark ? '#e9edef' : '#111b21', fontSize: mobile ? 16 : '0.86rem', lineHeight: 1.45, fontFamily: 'inherit', overflowY: 'auto',
});
