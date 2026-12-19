// Grava no cadastro real o que a pessoa respondeu nas boas-vindas. Só o que foi preenchido; nada é apagado.
import { cloudflareR2Service } from '../../lib/cloudflareR2';
import { collaboratorService } from '../../services/collaboratorService';
import { funnelService } from '../../services/funnelService';
import type { CommercialFunnel, FunnelStageConfig, Venue } from '../../types/admin';
import { funnelStages, type ObFunnelStyle, type ObSegment, type OnboardingResult } from './onboardingData';

/** As fotos chegam como endereço temporário do navegador: sobem para o armazenamento antes de gravar. */
export const uploadPicked = async (url: string): Promise<string> => {
  if (!url.startsWith('blob:')) return url;
  const blob = await (await fetch(url)).blob();
  return cloudflareR2Service.uploadFile(blob, 'onboarding');
};

// Etapas do modelo com os códigos que o sistema reconhece (entrada, visita, ganho e perdido)
const SYSTEM_STAGE: Record<string, Partial<FunnelStageConfig> & { id: string }> = {
  novo: { id: 'new_lead', isFixed: true }, contato: { id: 'in_negotiation' }, agendado: { id: 'scheduled', isMeetingStage: true },
  compareceu: { id: 'attended' }, proposta: { id: 'decision' }, negociacao: { id: 'negotiation' },
  ganho: { id: 'deal_closed', isFixed: true, isWon: true }, perdido: { id: 'lost', isFixed: true, isLoss: true },
};

const pipelineStages = (style: ObFunnelStyle, segment: ObSegment): FunnelStageConfig[] =>
  funnelStages(style, segment).map((s, order) => ({ ...SYSTEM_STAGE[s.id], name: s.name.toUpperCase(), color: s.color, order }) as FunnelStageConfig);

const filled = <T extends Record<string, string | undefined>>(data: T) => Object.fromEntries(Object.entries(data).filter(([, v]) => v && v.trim())) as Partial<T>;

export const saveOwnerAnswers = async (r: OnboardingResult, deps: {
  userId: string; venue?: Venue; emptyFunnel?: CommercialFunnel;
  updateVenue: (id: string, data: Partial<Venue>) => unknown;
}) => {
  const [avatarUrl, logoUrl, banner] = await Promise.all([r.photoUrl, r.logoUrl, r.bannerUrl].map(u => uploadPicked(u).catch(() => '')));
  await collaboratorService.upsert({ id: deps.userId, ...filled({ name: r.name, avatarUrl }) });
  if (deps.venue) {
    await deps.updateVenue(deps.venue.id, {
      ...filled({ name: r.company, address: r.address, whatsappNumber: r.whatsapp, email: r.email, tagline: r.tagline, description: r.description, logoUrl, ballroomImageUrl: banner }),
      primaryColor: r.color,
    });
  }
  // o modelo escolhido só entra em funil ainda sem nenhum lead
  if (deps.emptyFunnel) await funnelService.upsert({ id: deps.emptyFunnel.id, stages: pipelineStages(r.funnelStyle, r.segment) });
};

export const saveCollaboratorPhoto = async (userId: string, photo: string) => {
  if (!photo) return;
  const avatarUrl = await uploadPicked(photo);
  await collaboratorService.upsert({ id: userId, avatarUrl });
};
