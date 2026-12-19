/** Detalhe de cada número do dashboard: a lista que formou o valor (fonte única com o cálculo). */
export interface DrillItem {
  id: string;
  leadId?: string;       // quando existe, o nome abre a ficha do lead
  name: string;
  detail?: string;       // etapa, tipo do agendamento, origem...
  when?: string;         // data ISO ou yyyy-mm-dd
  who?: string;          // responsável
  /** Chave de outro detalhe: a linha abre a lista de dentro (ex.: pessoa -> leads dela). */
  drill?: string;
  value?: number;        // valor em reais, quando o número é financeiro
  photo?: string;        // foto de quem fez
  hideWhen?: boolean;    // a data já está descrita no detalhe
}

export interface DrillResult {
  title: string;
  items: DrillItem[];
  note?: string;
  /** soma dos valores, quando o número é financeiro */
  sumValue?: boolean;
}

export type DrillFn = (key: string) => DrillResult | null;
