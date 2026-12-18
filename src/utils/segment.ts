// Tipo de negócio da conta aberta nesta aba. 'eventos' (casa de festas) é o padrão, inclusive no servidor.
// Preenchido quando as permissões da conta chegam; lido por regras que não são componentes React.
let services = false;
export const setSegment = (segment?: string | null) => { services = segment === 'servicos'; };
export const isServices = () => services;
/** Texto para casa de festas ou para venda de serviço. */
export const bySegment = <T,>(party: T, service: T): T => (services ? service : party);

/** Troca o termo Especialista (casa de festas) por Closer no sistema geral de serviços. */
export const sp = (text: string): string => (services ? text.replace(/Especialista/g, 'Closer').replace(/especialista/g, 'closer') : text);
