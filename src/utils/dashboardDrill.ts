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
  photo?: string;        // foto do responsável (nunca a do lead)
  photoName?: string;    // nome de quem está na foto (iniciais quando não há imagem)
  overlay?: string;      // participação de um agente de IA: foto dele por cima da do responsável
  overlayName?: string;
  ai?: boolean;          // a linha é de um avatar de IA (roxo)
  overlayAi?: boolean;   // um avatar de IA participou (roxo na foto dele)
  hideWhen?: boolean;    // a data já está descrita no detalhe
}

export interface DrillResult {
  title: string;
  items: DrillItem[];
  note?: string;
  ai?: boolean;          // detalhe de um avatar de IA: cabeçalho roxo
  /** soma dos valores, quando o número é financeiro */
  sumValue?: boolean;
}

export type DrillFn = (key: string) => DrillResult | null;
