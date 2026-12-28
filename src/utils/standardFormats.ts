// Formatos do "Agendamento" padrão. Não têm configuração própria: só mudam o nome e a capa.
// O formato vai gravado na chave do tipo (padrao_<formato>).
export const STANDARD_FORMATS: { id: string; label: string }[] = [
  { id: 'reuniao', label: 'Reunião' },
  { id: 'online', label: 'Reunião online' },
  { id: 'visita', label: 'Visita' },
  { id: 'degustacao', label: 'Degustação' },
  { id: 'atendimento', label: 'Atendimento' },
  { id: 'entrega', label: 'Entrega' },
  { id: 'execucao', label: 'Execução de serviço' },
  { id: 'foto-video', label: 'Foto e vídeo' },
  { id: 'aula', label: 'Aula e treinamento' },
];
export const DEFAULT_MAIN_FORMATS = ['reuniao', 'online', 'visita'];

export const isStandardKey = (key?: string | null) => key === 'padrao' || Boolean(key?.startsWith('padrao_'));
export const standardKeyOf = (format: string) => `padrao_${format}`;
export const standardLabel = (key: string) => STANDARD_FORMATS.find(f => standardKeyOf(f.id) === key)?.label || 'Agendamento';
