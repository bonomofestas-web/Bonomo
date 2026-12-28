export type SourceType = 'form' | 'whatsapp_api' | 'referral' | 'tracking_link';

export interface WhatsAppSubSource {
  id: string;
  name: string; // Ex: "Instagram", "Google Ads", "TikTok", "Site Oficial", "Bio do Insta"
  keyword: string; // Ex: "instagram", "insta", "quero orçamento", "festa15"
  funnelId?: string; // Funil de destino específico (se vazio, usa o funil padrão da origem)
  color?: string; // Cor opcional para badge
}

export type FormFieldType = 'text' | 'phone' | 'email' | 'date' | 'number' | 'select' | 'multi_select' | 'textarea';

/**
 * Campo do formulário. O `id` diz onde o valor é gravado no lead:
 * nativos (name, phone, email, eventType, eventDate, estimatedGuests, desiredPeriod, notes)
 * ou `cf_<id do campo personalizado do funil>` (custom_field_values do lead).
 */
export interface FormField {
  id: string;
  label: string;
  type: FormFieldType;
  required: boolean;
  placeholder?: string;
  options?: string[]; // For select type
  step?: 1 | 2; // Modo conversa: 1 = chat inicial (cria o lead), 2 = perguntas uma a uma (libera o lead)
}

export interface SourceConfiguration {
  // WhatsApp API specifics
  whatsappDisplayName?: string;
  instanceName?: string;
  connectedPhone?: string;
  connectedProfileName?: string;
  connectedAvatar?: string;
  defaultStageId?: string;
  subSources?: WhatsAppSubSource[]; // Sub-origens inteligentes mapeadas por palavra-chave
  isConnected?: boolean;
  connectionStatus?: 'connected' | 'disconnected' | 'connecting';
  token?: string;
  instanceToken?: string;
  senderFunnelIds?: string[]; // Funis (alem do de origem) em que este numero pode enviar mensagens

  // Form specifics
  title?: string;
  description?: string;
  fields?: FormField[];
  themeColor?: string;
  successMessage?: string;
  buttonText?: string;
  mode?: 'simple' | 'conversation'; // conversa em 2 etapas
  consent?: { text: string; linkLabel?: string; linkUrl?: string; required?: boolean };
  afterSubmit?: 'message' | 'redirect'; // Depois do envio: mostra a mensagem ou leva para outra página
  redirectUrl?: string;

  // Referral specifics
  systemManaged?: boolean;

  // Conexao fixa do Financeiro (uma por casa)
  /** 'calls' = número só de ligação */
  role?: 'financeiro' | 'calls';
  fixed?: boolean;

  // Legacy Tracking Link specifics (mantido para compatibilidade histórica)
  targetPhone?: string;
  message?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
}

export interface Source {
  id: string;
  venueId: string; // Casa de Festa obrigatória
  masterId?: string; // Master dono da origem (isolamento entre contas)
  name: string;
  type: SourceType;
  funnelId?: string; // Funil de destino opcional (se vazio, leads chegam sem funil)
  whatsappInstanceId?: string;
  status: 'active' | 'inactive';
  /** Número que faz e recebe ligações (limitado pelo plano: limite call_numbers). */
  callsEnabled?: boolean;
  slug?: string;
  configuration: SourceConfiguration;
  createdAt?: string;
  updatedAt?: string;

  // Calculated / Joined metrics for UI
  totalEvents?: number;
  totalViews?: number;
  totalClicks?: number;
  totalSubmits?: number;
  totalLeads?: number;
}

export type SourceEventType = 'link_click' | 'form_view' | 'form_submit' | 'lead_created';

export interface SourceEvent {
  id: string;
  sourceId: string;
  venueId: string;
  eventType: SourceEventType;
  leadId?: string;
  metadata?: Record<string, any>;
  createdAt?: string;
}
