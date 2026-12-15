import type { VenueTheme, DebutanteProfile, Milestone, Referral, Guest, Appointment, Benefit, VipReward } from '../types';

// Só cores e fontes de partida. Nome e textos vêm sempre da unidade cadastrada.
export const mockThemes: VenueTheme[] = [
  {
    id: 'padrao',
    name: '',
    tagline: '',
    primaryColor: '#FF4D8D',
    secondaryColor: '#E8B4B8',
    accentColor: '#F59E0B',
    glowColor: 'rgba(255, 77, 141, 0.4)',
    bgDark: '#0B0512',
    bgCard: 'rgba(22, 11, 30, 0.85)',
    fontFamily: "'Outfit', 'Plus Jakarta Sans', sans-serif",
  },
];

const initialStart = new Date().toISOString();
const initialCycleEnd = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
const initialMaxEnd = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString();

export const mockDebutante: DebutanteProfile = {
  id: '',
  name: '',
  partyDate: '',
  partyDaysLeft: 0,
  avatarUrl: '',
  receptionMessage: '',
  validReferrals: 0,
  totalTargetReferrals: 30,
  journeyProgressPercentage: 0,
  convertedReferralSales: 0,
  baseGuestLimit: 250,
  extraGuestsUnlocked: 0,
  currentGuestLimit: 250,
  journeyCycle: {
    journeyStartDate: initialStart,
    journeyMaximumEndDate: initialMaxEnd,
    currentCycleStartDate: initialStart,
    currentCycleEndDate: initialCycleEnd,
    cycleRenewalTarget: 3,
    cycleRenewalProgress: 0,
    journeyStatus: 'active'
  },
  venueId: '',
};

export const mockMilestones: Milestone[] = [];

export const mockReferrals: Referral[] = [];

export const mockGuests: Guest[] = [];

export const mockAppointments: Appointment[] = [];

export const mockBenefits: Benefit[] = [];

export const mockVipRewards: VipReward[] = [];

