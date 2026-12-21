import { isServices } from './segment';
// Fonte unica de cor e rotulo para Visita e Degustacao.
// Antes cada tela usava uma cor (visita azul ou verde, degustacao dourada ou laranja).

export type AppointmentKind = 'visit' | 'tasting';

export interface AppointmentTheme {
  kind: AppointmentKind;
  /** Nome curto: "Visita" / "Degustação". */
  label: string;
  /** Nome completo para titulos: "Visita Comercial" / "Degustação Gastronômica". */
  fullLabel: string;
  /** Cor principal (icone, borda, destaque). */
  color: string;
  /** Fundo suave (chips, cards). */
  soft: string;
  /** Borda suave. */
  border: string;
  /** Texto sobre o fundo suave (contraste AA em fundo claro). */
  text: string;
}

export const APPOINTMENT_THEMES: Record<AppointmentKind, AppointmentTheme> = {
  visit: {
    kind: 'visit',
    label: 'Visita',
    fullLabel: 'Visita Comercial',
    color: '#0EA5E9',
    soft: 'rgba(14, 165, 233, 0.10)',
    border: 'rgba(14, 165, 233, 0.35)',
    text: '#0369A1',
  },
  tasting: {
    kind: 'tasting',
    label: 'Degustação',
    fullLabel: 'Degustação Gastronômica',
    color: '#D97706',
    soft: 'rgba(217, 119, 6, 0.10)',
    border: 'rgba(217, 119, 6, 0.35)',
    text: '#B45309',
  },
};

export const getAppointmentTheme = (kind?: string | null): AppointmentTheme => {
  if (kind === 'tasting' || kind === 'degustacao') return APPOINTMENT_THEMES.tasting;
  return isServices() ? { ...APPOINTMENT_THEMES.visit, label: 'Reunião', fullLabel: 'Reunião ou visita' } : APPOINTMENT_THEMES.visit;
};

/** Tema de qualquer tipo: visita e degustação como sempre; tipo criado pela unidade usa a cor e o nome dele. */
export const themeForType = (key: string, color?: string, label?: string): AppointmentTheme => {
  if (key === 'visit' || key === 'tasting') return getAppointmentTheme(key);
  const c = color || '#8B5CF6';
  return { kind: 'visit', label: label || key, fullLabel: label || key, color: c, soft: `${c}1A`, border: `${c}59`, text: c };
};
