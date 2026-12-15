import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { getCaptchaToken } from '../utils/turnstile';
import confetti from 'canvas-confetti';
import type { 
  TabType, 
  JourneySubTab,
  JourneyStatus,
  CapacityConquestReward,
  VenueTheme, 
  DebutanteProfile, 
  Milestone, 
  Referral, 
  Guest, 
  Appointment, 
  Benefit,
  VipReward,
  VipRewardStatus,
  ReferralGroup,
  GuestGroup,
  GuestStatus,
  MilestoneStatus
} from '../types';
import type { DebutanteAccount } from '../types/admin';
import { isUuid, generateUuid } from '../utils/uuid';
import { 
  mockThemes, 
  mockDebutante, 
  mockMilestones, 
  mockBenefits,
  mockVipRewards
} from '../data/mockData';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { debutanteService } from '../services/debutanteService';
import { guestService } from '../services/guestService';
import { playNotificationSound } from '../utils/audioUtils';

/**
 * SOURCE OF TRUTH: calculateVipRewards (Regra de Ativação do Primeiro Presente)
 * - Se convertedSales >= requiredSales -> 'completed' (CONQUISTADO / DOURADO)
 * - Se index === firstUncompletedIdx (ex: 1º presente Apple Watch com 0 vendas) OU convertedSales > 0 -> 'in_progress' (EM PROGRESSO / ANDAMENTO)
 * - Demais presentes futuros não iniciados -> 'locked' (BLOQUEADO)
 */
export const calculateVipRewards = (
  baseRewards: VipReward[],
  convertedSales: number
): VipReward[] => {
  const firstUncompletedIdx = baseRewards.findIndex(r => convertedSales < r.requiredSales);

  return baseRewards.map((r, index) => {
    let status: VipRewardStatus = 'locked';
    if (convertedSales >= r.requiredSales) {
      status = 'completed';
    } else if (index === firstUncompletedIdx || (convertedSales > 0 && convertedSales < r.requiredSales)) {
      status = 'in_progress';
    } else {
      status = 'locked';
    }
    return {
      ...r,
      status
    };
  });
};

export const calculateMilestones = (
  baseMilestones: Milestone[], 
  validCount: number, 
  submittedCount: number
): Milestone[] => {
  const firstUncompletedIdx = baseMilestones.findIndex(m => validCount < m.requiredReferrals);

  return baseMilestones.map((m, index) => {
    let newStatus: MilestoneStatus = 'locked';
    let tag = 'BLOQUEADO';

    if (validCount >= m.requiredReferrals) {
      newStatus = 'completed';
      tag = 'CONCLUÍDO';
    } else if (submittedCount >= m.requiredReferrals || index === firstUncompletedIdx) {
      newStatus = 'in_progress';
      tag = 'EM PROGRESSO';
    } else {
      newStatus = 'locked';
      tag = 'BLOQUEADO';
    }

    return {
      ...m,
      status: newStatus,
      badgeTag: tag
    };
  });
};

export interface ReferralResult {
  ok: boolean;
  duplicate?: boolean;
  error?: string;
}

interface AppStateContextType {
  activeTab: TabType;
  setActiveTab: (tab: TabType) => void;
  journeySubTab: JourneySubTab;
  setJourneySubTab: (tab: JourneySubTab) => void;
  currentTheme: VenueTheme;
  themes: VenueTheme[];
  switchTheme: (themeId: string) => void;
  debutante: DebutanteProfile;
  milestones: Milestone[];
  referrals: Referral[];
  guests: Guest[];
  appointments: Appointment[];
  benefits: Benefit[];
  vipRewards: VipReward[];
  convertedReferralSales: number;
  pendingReferralsCount: number;
  validatedReferralsCount: number;
  sentReferralsCount: number;
  conquestMilestone: Milestone | null;
  conquestVipReward: VipReward | null;
  conquestCapacityReward: CapacityConquestReward | null;
  cycleRenewalSuccess: boolean;
  closeConquestModal: () => void;
  closeConquestVipModal: () => void;
  closeConquestCapacityModal: () => void;
  closeCycleRenewalSuccessModal: () => void;
  // Modal UI Controls
  isReferralModalOpen: boolean;
  setIsReferralModalOpen: (open: boolean) => void;
  isSelfRegisterModalOpen: boolean;
  setIsSelfRegisterModalOpen: (open: boolean) => void;
  selectedInviteGuest: Guest | null;
  setSelectedInviteGuest: (guest: Guest | null) => void;
  // Actions
  addReferral: (data: { name: string; phone: string; age: number; group: ReferralGroup; notes?: string }) => Promise<ReferralResult>;
  validateReferral: (referralId: string) => void;
  rejectReferral: (referralId: string) => void;
  setVipSalesCount: (count: number) => void;
  // Cycle & 6-Month Timer Actions
  indicateGuestAsReferral: (guestId: string) => Promise<boolean>;
  addGuest: (data: Omit<Guest, 'id'>) => string;
  updateGuest: (guestId: string, data: Partial<Guest>) => void;
  deleteGuest: (guestId: string) => void;
  removeGuest: (guestId: string) => void;
  restoreGuest: (guestId: string) => void;
  confirmGuestByDebutante: (guestId: string) => void;
  selfRegisterGuest: (data: { name: string; phone: string; age: number; gender?: import('../types').GuestGender; group: GuestGroup; plusOnes: number; companionNames?: string[]; sweetMessage?: string }) => void;
  updateGuestStatus: (guestId: string, status: GuestStatus) => void;
  confirmGuestRsvp: (guestId: string, sweetMessage?: string, companionNames?: string[]) => void;
  declineGuestRsvp: (guestId: string, declinedMessage?: string) => void;
  updateInviteSettings: (data: { useCustomInvitePhoto: boolean; customInvitePhotoUrl?: string; receptionMessage?: string }) => void;
  updateDebutanteAvatar: (avatarUrl: string) => void;
  claimBenefit: (benefitId: string) => void;
  claimMilestoneReward: (milestoneId: string) => void;
  unreadNotificationsCount: number;
  markNotificationsAsRead: () => void;
  resetState: () => void;
  isMobileFrame: boolean;
  toggleMobileFrame: () => void;
}

const AppStateContext = createContext<AppStateContextType | undefined>(undefined);

export const AppStateProvider: React.FC<{ 
  children: React.ReactNode;
  initialAccount?: DebutanteAccount;
  initialVenue?: any;
}> = ({ children, initialAccount, initialVenue }) => {
  const [activeTab, setActiveTab] = useState<TabType>('journey');
  const [journeySubTab, setJourneySubTab] = useState<JourneySubTab>('benefits');
  const [themes] = useState<VenueTheme[]>(mockThemes);
  const [currentTheme, setCurrentTheme] = useState<VenueTheme>(() => {
    if (initialVenue) {
      return {
        ...mockThemes[0],
        id: initialVenue.id,
        name: initialVenue.name,
        tagline: initialVenue.tagline || '',
        description: initialVenue.description || '',
        address: initialVenue.address || '',
        logoUrl: initialVenue.logoUrl || initialVenue.photoUrl || '',
        photoUrl: initialVenue.ballroomImageUrl || initialVenue.photoUrl || '',
        venueBallroomUrl: initialVenue.ballroomImageUrl || initialVenue.photoUrl || '',
        yearsInBusiness: Number(initialVenue.yearsInBusiness) || 0,
        eventsCompleted: Number(initialVenue.eventsCompleted) || 0,
        guestsDelighted: Number(initialVenue.guestsDelighted) || 0,
        primaryColor: initialVenue.primaryColor || '#D4AF37',
        secondaryColor: initialVenue.secondaryColor || '#AA7C11',
        accentColor: initialVenue.accentColor || '#F3E5AB',
      };
    }
    if (initialAccount?.venueId) {
      try {
        const savedVenues = localStorage.getItem('bonomo_admin_venues_v7');
        const venuesList = savedVenues ? JSON.parse(savedVenues) : [];
        const venue = venuesList.find((v: any) => v.id === initialAccount.venueId);
        if (venue) {
          return {
            ...mockThemes[0],
            id: venue.id,
            name: venue.name,
            tagline: venue.tagline || '',
            description: venue.description || '',
            address: venue.address || '',
            logoUrl: venue.logoUrl || venue.photoUrl || '',
            photoUrl: venue.ballroomImageUrl || venue.photoUrl || '',
            venueBallroomUrl: venue.ballroomImageUrl || venue.photoUrl || '',
            yearsInBusiness: Number(venue.yearsInBusiness) || 0,
            eventsCompleted: Number(venue.eventsCompleted) || 0,
            guestsDelighted: Number(venue.guestsDelighted) || 0,
            primaryColor: venue.primaryColor || '#D4AF37',
            secondaryColor: venue.secondaryColor || '#AA7C11',
            accentColor: venue.accentColor || '#F3E5AB',
          };
        }
      } catch (e) {
        console.error('Error finding venue theme:', e);
      }
    }
    return mockThemes[0];
  });
  
  const [debutante, setDebutante] = useState<DebutanteProfile>(() => {
    if (initialAccount) {
      return {
        id: initialAccount.id,
        name: initialAccount.name,
        slug: initialAccount.slug,
        partyDate: initialAccount.partyDate,
        partyDaysLeft: initialAccount.partyDaysLeft,
        avatarUrl: initialAccount.avatarUrl,
        phone: initialAccount.phone,
        hasJourneyEnabled: initialAccount.hasJourneyEnabled,
        welcomeVideoUrl: initialAccount.welcomeVideoUrl,
        hasSeenWelcomeVideo: initialAccount.hasSeenWelcomeVideo,
        validReferrals: initialAccount.validReferrals,
        totalTargetReferrals: initialAccount.totalTargetReferrals,
        journeyProgressPercentage: initialAccount.journeyProgressPercentage,
        convertedReferralSales: initialAccount.convertedReferralSales,
        baseGuestLimit: initialAccount.baseGuestLimit,
        extraGuestsUnlocked: initialAccount.extraGuestsUnlocked,
        currentGuestLimit: initialAccount.currentGuestLimit,
        journeyCycle: initialAccount.journeyCycle,
        venueId: initialAccount.venueId,
      };
    }
    return {
      ...mockDebutante,
      hasJourneyEnabled: true,
      hasSeenWelcomeVideo: true,
    };
  });
  
  const [milestones, setMilestones] = useState<Milestone[]>(() => 
    initialAccount?.milestones && initialAccount.milestones.length > 0
      ? initialAccount.milestones
      : calculateMilestones(mockMilestones, debutante.validReferrals, 0)
  );
  
  const [referrals, setReferrals] = useState<Referral[]>(() => 
    initialAccount?.referrals || []
  );
  const [guests, setGuests] = useState<Guest[]>(() => 
    initialAccount?.guests || []
  );
  const [appointments, setAppointments] = useState<Appointment[]>(() => 
    initialAccount?.appointments || []
  );
  const [benefits, setBenefits] = useState<Benefit[]>(mockBenefits.map(b => ({ ...b, status: 'locked' as const })));
  const [convertedReferralSales, setConvertedReferralSalesState] = useState<number>(initialAccount?.convertedReferralSales || 0);
  const [vipRewards, setVipRewards] = useState<VipReward[]>(() => 
    initialAccount?.vipRewards && initialAccount.vipRewards.length > 0 
      ? initialAccount.vipRewards 
      : calculateVipRewards(mockVipRewards, initialAccount?.convertedReferralSales || 0)
  );

  // ── Dynamic Notifications & Audio Alerts Tracking ──
  const notifStorageKey = `bonomo_read_notifs_${debutante.slug || debutante.id || 'default'}`;
  const [readNotifIds, setReadNotifIds] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem(notifStorageKey) || '{}'); } catch { return {}; }
  });

  const prevNotifCountRef = useRef<number>(0);

  // Compute active notification IDs list
  const activeNotificationIds = useMemo(() => {
    const list: string[] = [];
    referrals.filter(r => r.status === 'validated').forEach(r => list.push(`val_${r.id}`));
    referrals.filter(r => r.status === 'pending').forEach(r => list.push(`pend_${r.id}`));
    const validCount = referrals.filter(r => r.status === 'validated').length;
    milestones.filter(m => validCount >= m.requiredReferrals).forEach(m => list.push(`mile_${m.id}`));
    const vipSales = convertedReferralSales || 0;
    vipRewards.filter(v => vipSales >= v.requiredSales).forEach(v => list.push(`vip_${v.id}`));
    
    // Convidado que confirmou presença ou se cadastrou via convite digital
    guests.filter(g => g.isSelfRegistered || g.origin === 'general_link' || g.status === 'confirmed').forEach(g => {
      list.push(`guest_reg_${g.id}`);
    });

    return list;
  }, [referrals, milestones, vipRewards, convertedReferralSales, guests]);

  const unreadNotificationsCount = useMemo(() => {
    return activeNotificationIds.filter((id: string) => !readNotifIds[id]).length;
  }, [activeNotificationIds, readNotifIds]);

  // Trigger audio alert when new notifications arrive
  useEffect(() => {
    if (prevNotifCountRef.current > 0 && activeNotificationIds.length > prevNotifCountRef.current) {
      playNotificationSound();
    }
    prevNotifCountRef.current = activeNotificationIds.length;
  }, [activeNotificationIds.length]);

  const markNotificationsAsRead = useCallback(() => {
    const updated: Record<string, boolean> = { ...readNotifIds };
    activeNotificationIds.forEach((id: string) => { updated[id] = true; });
    setReadNotifIds(updated);
    try { localStorage.setItem(notifStorageKey, JSON.stringify(updated)); } catch {}
  }, [activeNotificationIds, readNotifIds, notifStorageKey]);

  // Sync when initialAccount prop changes
  useEffect(() => {
    if (initialAccount) {
      setDebutante({
        id: initialAccount.id,
        name: initialAccount.name,
        slug: initialAccount.slug,
        partyDate: initialAccount.partyDate,
        partyDaysLeft: initialAccount.partyDaysLeft,
        avatarUrl: initialAccount.avatarUrl,
        phone: initialAccount.phone,
        hasJourneyEnabled: initialAccount.hasJourneyEnabled,
        welcomeVideoUrl: initialAccount.welcomeVideoUrl,
        hasSeenWelcomeVideo: initialAccount.hasSeenWelcomeVideo,
        validReferrals: initialAccount.validReferrals,
        totalTargetReferrals: initialAccount.totalTargetReferrals,
        journeyProgressPercentage: initialAccount.journeyProgressPercentage,
        convertedReferralSales: initialAccount.convertedReferralSales,
        baseGuestLimit: initialAccount.baseGuestLimit,
        extraGuestsUnlocked: initialAccount.extraGuestsUnlocked,
        currentGuestLimit: initialAccount.currentGuestLimit,
        journeyCycle: initialAccount.journeyCycle,
        venueId: initialAccount.venueId,
      });
      if (initialAccount.milestones && initialAccount.milestones.length > 0) {
        setMilestones(initialAccount.milestones);
      }
      if (initialAccount.vipRewards && initialAccount.vipRewards.length > 0) {
        setVipRewards(initialAccount.vipRewards);
      }
      setGuests(initialAccount.guests || []);
      setReferrals(initialAccount.referrals || []);
      setConvertedReferralSalesState(initialAccount.convertedReferralSales || 0);
    }
  }, [initialAccount]);

  // Realtime synchronization for active Debutante (Progress, Referrals, Guests)
  useEffect(() => {
    if (!isSupabaseConfigured || !debutante.id) return;

    let isMounted = true;
    let debounceTimer: any = null;

    const refreshActiveDeb = () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(async () => {
        if (!isMounted) return;
        const cleanSlug = debutante.slug || debutante.id;
        const fresh = await debutanteService.getBySlug(cleanSlug);
        if (fresh && isMounted) {
          setDebutante(prev => ({
            ...prev,
            validReferrals: fresh.validReferrals,
            totalTargetReferrals: fresh.totalTargetReferrals,
            journeyProgressPercentage: fresh.journeyProgressPercentage,
            convertedReferralSales: fresh.convertedReferralSales,
            baseGuestLimit: fresh.baseGuestLimit,
            extraGuestsUnlocked: fresh.extraGuestsUnlocked,
            currentGuestLimit: fresh.currentGuestLimit,
            journeyCycle: fresh.journeyCycle,
            hasJourneyEnabled: fresh.hasJourneyEnabled,
          }));
          if (fresh.guests) setGuests(fresh.guests);
          if (fresh.appointments) setAppointments(fresh.appointments);
          if (fresh.referrals) {
            // Deduplica estritamente por ID ou telefone para eliminar duplicações no envio
            const seenPhones = new Set<string>();
            const seenIds = new Set<string>();
            const deduplicated: Referral[] = [];

            fresh.referrals.forEach(r => {
              const cleanPhone = r.phone ? r.phone.replace(/\D/g, '') : '';
              if (r.id && seenIds.has(r.id)) return;
              if (cleanPhone && seenPhones.has(cleanPhone)) return;
              if (r.id) seenIds.add(r.id);
              if (cleanPhone) seenPhones.add(cleanPhone);
              deduplicated.push(r);
            });

            setReferrals(deduplicated);
          }
          if (fresh.milestones) setMilestones(fresh.milestones);
          if (fresh.vipRewards) setVipRewards(fresh.vipRewards);
          setConvertedReferralSalesState(fresh.convertedReferralSales || 0);
        }
      }, 150);
    };

    const isDebUuid = isUuid(debutante.id);
    let channelBuilder = supabase.channel(`debutante-realtime-${debutante.id}-${Date.now()}`);

    // BLINDAGEM DE EGRESS: Filtra rigorosamente eventos pelo debutante_id para que atividades globais do CRM não disparem downloads nos clientes
    if (isDebUuid) {
      channelBuilder = channelBuilder
        .on('postgres_changes', { event: '*', schema: 'public', table: 'debutantes', filter: `id=eq.${debutante.id}` }, refreshActiveDeb)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'referrals', filter: `debutante_id=eq.${debutante.id}` }, refreshActiveDeb)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'guests', filter: `debutante_id=eq.${debutante.id}` }, refreshActiveDeb)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments', filter: `debutante_id=eq.${debutante.id}` }, refreshActiveDeb)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'leads', filter: `debutante_id=eq.${debutante.id}` }, refreshActiveDeb);
    } else {
      channelBuilder = channelBuilder
        .on('postgres_changes', { event: '*', schema: 'public', table: 'debutantes' }, refreshActiveDeb)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'referrals' }, refreshActiveDeb)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'guests' }, refreshActiveDeb)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments' }, refreshActiveDeb);
    }

    const debChannel = channelBuilder.subscribe();

    // Sincronização inteligente ao focar na aba (o Realtime WebSocket já cuida das mudanças em tempo real)
    const handleFocus = () => {
      if (document.visibilityState === 'visible' && isMounted) {
        refreshActiveDeb();
      }
    };
    window.addEventListener('focus', handleFocus);

    return () => {
      isMounted = false;
      clearTimeout(debounceTimer);
      window.removeEventListener('focus', handleFocus);
      supabase.removeChannel(debChannel);
    };
  }, [debutante.id, debutante.slug]);

  const [isMobileFrame, setIsMobileFrame] = useState<boolean>(false);
  const [conquestMilestone, setConquestMilestone] = useState<Milestone | null>(null);
  const [conquestVipReward, setConquestVipReward] = useState<VipReward | null>(null);
  const [conquestCapacityReward, setConquestCapacityReward] = useState<CapacityConquestReward | null>(null);
  const [cycleRenewalSuccess, setCycleRenewalSuccess] = useState<boolean>(false);
  const [isReferralModalOpen, setIsReferralModalOpen] = useState<boolean>(false);
  const [isSelfRegisterModalOpen, setIsSelfRegisterModalOpen] = useState<boolean>(false);
  const [selectedInviteGuest, setSelectedInviteGuest] = useState<Guest | null>(null);

  const prevValidRef = useRef<number>(0);
  const prevVipSalesRef = useRef<number>(0);
  const prevCapacityRef = useRef<number>(250);

  // Apply theme variables to root :root element
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty('--primary', currentTheme.primaryColor);
    root.style.setProperty('--primary-light', currentTheme.secondaryColor);
    root.style.setProperty('--secondary', currentTheme.secondaryColor);
    root.style.setProperty('--accent', currentTheme.accentColor);
    root.style.setProperty('--glow', currentTheme.glowColor);
    root.style.setProperty('--bg-dark', currentTheme.bgDark);
    root.style.setProperty('--bg-card', currentTheme.bgCard);
    root.style.setProperty('--font-family', currentTheme.fontFamily);
  }, [currentTheme]);

  const switchTheme = (themeId: string) => {
    const found = themes.find(t => t.id === themeId);
    if (found) {
      setCurrentTheme(found);
    }
  };

  // Web Audio Synth Victory Chime (4-note ascending celebration)
  const playVictoryChime = () => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const notes = [523.25, 659.25, 783.99, 1046.50]; // C5, E5, G5, C6
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.1);
        gain.gain.setValueAtTime(0.25, ctx.currentTime + i * 0.1);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.1 + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.1);
        osc.stop(ctx.currentTime + i * 0.1 + 0.35);
      });
    } catch (e) {
      console.log('Audio autoplay prevented or unavailable:', e);
    }
  };

  // Check Cycle & 6-Month Hard Limit Status
  useEffect(() => {
    const timer = setInterval(() => {
      setDebutante(prev => {
        const now = Date.now();
        const maxEnd = new Date(prev.journeyCycle.journeyMaximumEndDate).getTime();
        const cycleEnd = new Date(prev.journeyCycle.currentCycleEndDate).getTime();

        let newStatus: JourneyStatus = prev.journeyCycle.journeyStatus;
        if (now >= maxEnd) {
          newStatus = 'closed';
        } else if (now >= cycleEnd) {
          if (prev.journeyCycle.journeyStatus === 'active') {
            newStatus = 'paused';
          }
        } else {
          if (prev.journeyCycle.journeyStatus === 'paused' && now < cycleEnd) {
            newStatus = 'active';
          }
        }

        if (newStatus !== prev.journeyCycle.journeyStatus) {
          return {
            ...prev,
            journeyCycle: {
              ...prev.journeyCycle,
              journeyStatus: newStatus
            }
          };
        }
        return prev;
      });
    }, 2000);

    return () => clearInterval(timer);
  }, []);

  // Central State Re-sync based on updated referrals array
  // IMPORTANT: Indicações de renovação (isRenewalReferral = true) NÃO contam na progressão das Metas 1, 2, 3 e 4!
  const syncStateFromReferrals = useCallback((updatedReferrals: Referral[], suppressPopup: boolean = false) => {
    const validCount = updatedReferrals.filter(r => r.status === 'validated' && !r.isRenewalReferral).length;
    const sentCount = updatedReferrals.filter(r => (r.status === 'validated' || r.status === 'pending') && !r.isRenewalReferral).length;
    const prevValid = prevValidRef.current;
    prevValidRef.current = validCount;

    const totalTarget = debutante.totalTargetReferrals;
    const newProgress = Math.min(100, Math.round((validCount / totalTarget) * 100));

    // Dynamic guest limit calculation (250 base + 10 if Meta 2 / Benefit 2 is conquered)
    const hasGuestCapacityBonus = validCount >= 10;
    const extraGuests = hasGuestCapacityBonus ? 10 : 0;
    const newGuestLimit = 250 + extraGuests;
    const prevCapacity = prevCapacityRef.current;
    prevCapacityRef.current = newGuestLimit;

    setDebutante(prev => ({
      ...prev,
      validReferrals: validCount,
      journeyProgressPercentage: newProgress,
      extraGuestsUnlocked: extraGuests,
      currentGuestLimit: newGuestLimit
    }));

    // Trigger Guest Capacity Unlocked feedback if newly conquered
    if (!suppressPopup && newGuestLimit > prevCapacity) {
      setConquestCapacityReward({
        previousLimit: prevCapacity,
        newLimit: newGuestLimit,
        bonus: 10
      });
      confetti({
        particleCount: 150,
        spread: 90,
        origin: { y: 0.5 },
        colors: ['#34D399', '#FFD700', '#FF5C9A', '#FFF']
      });
      playVictoryChime();
    }

    const newMilestones = calculateMilestones(mockMilestones, validCount, sentCount);
    setMilestones(newMilestones);

    // Check if a milestone was newly conquered with this validation
    if (!suppressPopup && validCount > prevValid) {
      const newlyConquered = newMilestones.find(
        m => validCount >= m.requiredReferrals && prevValid < m.requiredReferrals
      );

      if (newlyConquered) {
        setConquestMilestone(newlyConquered);
        confetti({
          particleCount: 140,
          spread: 85,
          origin: { y: 0.5 },
          colors: ['#FFD700', '#FF3B70', '#E8C98D', '#2CE0A3', '#FFFFFF']
        });
        playVictoryChime();
      }
    }

    // Update Benefits status based on requiredPoints
    setBenefits(prevBenefits =>
      prevBenefits.map(b => {
        let bStatus: MilestoneStatus = b.status;
        if (validCount >= b.requiredPoints) {
          bStatus = 'claimed';
        } else {
          bStatus = 'locked';
        }
        return { ...b, status: bStatus };
      })
    );
  }, [debutante.totalTargetReferrals]);

  // Update VIP Sales Count & Trigger VIP Conquest if target met
  const updateVipSales = useCallback((newCount: number, suppressPopup: boolean = false) => {
    const prevSales = prevVipSalesRef.current;
    prevVipSalesRef.current = newCount;

    setConvertedReferralSalesState(newCount);
    setDebutante(prev => ({
      ...prev,
      convertedReferralSales: newCount
    }));

    const updatedVipRewards = calculateVipRewards(mockVipRewards, newCount);
    setVipRewards(updatedVipRewards);

    if (!suppressPopup && newCount > prevSales) {
      const newlyConquered = updatedVipRewards.find(
        r => newCount >= r.requiredSales && prevSales < r.requiredSales
      );

      if (newlyConquered) {
        setConquestVipReward(newlyConquered);
        confetti({
          particleCount: 160,
          spread: 90,
          origin: { y: 0.45 },
          colors: ['#FFD700', '#F59E0B', '#E8C98D', '#FFF', '#FF3B70']
        });
        playVictoryChime();
      }
    }
  }, []);

  const setVipSalesCount = (count: number) => {
    updateVipSales(count, true);
  };

  // Helper to advance cycle renewal progress when a referral is added
  const processCycleRenewalOnReferral = () => {
    setDebutante(prev => {
      const maxEnd = new Date(prev.journeyCycle.journeyMaximumEndDate).getTime();
      const currentRenewal = prev.journeyCycle.cycleRenewalProgress;
      const nextRenewal = currentRenewal + 1;

      if (nextRenewal >= 3) {
        // Unlock new 7-day cycle!
        const now = Date.now();
        const cycleSevenDays = now + 7 * 24 * 60 * 60 * 1000;
        const cappedCycleEnd = new Date(Math.min(cycleSevenDays, maxEnd)).toISOString();

        setCycleRenewalSuccess(true);
        confetti({
          particleCount: 160,
          spread: 90,
          origin: { y: 0.45 },
          colors: ['#FFD700', '#FF5C9A', '#34D399', '#FFF']
        });
        playVictoryChime();

        return {
          ...prev,
          journeyCycle: {
            ...prev.journeyCycle,
            currentCycleStartDate: new Date(now).toISOString(),
            currentCycleEndDate: cappedCycleEnd,
            cycleRenewalProgress: 0,
            journeyStatus: 'active'
          }
        };
      } else {
        return {
          ...prev,
          journeyCycle: {
            ...prev.journeyCycle,
            cycleRenewalProgress: nextRenewal
          }
        };
      }
    });
  };

  // Nova indicacao da debutante: grava no SERVIDOR (/api/referral: contato + lead no funil + referral)
  // e so entao atualiza a tela. Sem gravacao confirmada, nao ha sucesso.
  const addReferral = async (
    data: { name: string; phone: string; age: number; group: ReferralGroup; notes?: string }
  ): Promise<ReferralResult> => {
    const isPaused = debutante.journeyCycle.journeyStatus === 'paused';
    let newRefId = generateUuid();

    if (isSupabaseConfigured) {
      try {
        const response = await fetch('/api/referral', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            debutanteId: isUuid(debutante.id) ? debutante.id : undefined,
            slug: debutante.slug,
            name: data.name,
            phone: data.phone,
            age: data.age,
            group: data.group,
            notes: data.notes,
            isRenewalReferral: isPaused,
            turnstileToken: await getCaptchaToken('referral'),
          }),
        });
        const json = await response.json().catch(() => ({}));
        if (!response.ok || !json?.ok) {
          return {
            ok: false,
            duplicate: Boolean(json?.duplicate),
            error: json?.error || 'Não foi possível enviar a indicação. Tente novamente.',
          };
        }
        if (json.referralId) newRefId = json.referralId;
      } catch {
        return { ok: false, error: 'Sem conexão com o servidor. Verifique a internet e tente novamente.' };
      }
    }

    const newRef: Referral = {
      id: newRefId,
      name: data.name,
      phone: data.phone,
      age: data.age,
      group: data.group,
      notes: data.notes,
      createdAt: new Date().toISOString().split('T')[0],
      status: 'pending',
      pointsGranted: 0,
      isRenewalReferral: isPaused
    };

    const nextList = [newRef, ...referrals];
    setReferrals(nextList);
    syncStateFromReferrals(nextList, false);

    // If journey was paused, advance renewal progress towards 3/3
    if (isPaused) {
      processCycleRenewalOnReferral();
    }

    return { ok: true };
  };

  // Simulate commercial team validating a pending referral
  const validateReferral = (referralId: string) => {
    const nextList = referrals.map(r => 
      r.id === referralId ? { ...r, status: 'validated' as const, pointsGranted: 1 } : r
    );
    setReferrals(nextList);
    syncStateFromReferrals(nextList, false);
  };

  // Simulate commercial team rejecting a pending referral
  const rejectReferral = (referralId: string) => {
    const nextList = referrals.map(r => 
      r.id === referralId ? { ...r, status: 'rejected' as const, pointsGranted: 0 } : r
    );
    setReferrals(nextList);
    syncStateFromReferrals(nextList, true);
  };

  // Guest Management
  const addGuest = (data: Omit<Guest, 'id'>): string => {
    const mainGuestId = `g_${Date.now()}`;
    const companionsList = (data.companionNames || []).filter(n => n.trim() !== '');

    // If debutante specified companions directly (Option A - Preencher agora)
    const companionGuests: Guest[] = companionsList.map((compName, idx) => ({
      id: `g_comp_${Date.now()}_${idx + 1}`,
      name: compName.trim(),
      phone: data.phone,
      age: data.age,
      group: data.group,
      status: data.status,
      plusOnes: 0,
      isCompanion: true,
      parentGuestId: mainGuestId,
      parentGuestName: data.name,
      origin: data.origin || 'manual',
      confirmedAt: data.status === 'confirmed' ? new Date().toISOString().split('T')[0] : undefined,
    }));

    const newGuest: Guest = {
      ...data,
      id: mainGuestId,
      origin: data.origin || 'manual',
      allowedCapacity: data.allowedCapacity || (companionsList.length > 0 ? companionsList.length + 1 : 1),
      plusOnes: companionsList.length,
      companionNames: companionsList.length > 0 ? companionsList : undefined,
      companionGuestIds: companionGuests.map(c => c.id),
      isLinkExpired: data.status === 'confirmed',
      confirmedAt: data.status === 'confirmed' ? new Date().toISOString().split('T')[0] : undefined
    };

    setGuests(prev => [newGuest, ...companionGuests, ...prev]);
    return mainGuestId;
  };

  const updateGuest = (guestId: string, data: Partial<Guest>) => {
    setGuests(prev => prev.map(g => g.id === guestId ? { ...g, ...data } : g));
  };

  const removeGuest = (guestId: string) => {
    setGuests(prev => prev.map(g => (g.id === guestId || g.parentGuestId === guestId) ? { ...g, isRemoved: true } : g));
    guestService.setRemovedStatus(debutante.id, guestId, true);
  };

  const restoreGuest = (guestId: string) => {
    setGuests(prev => prev.map(g => (g.id === guestId || g.parentGuestId === guestId) ? { ...g, isRemoved: false } : g));
    guestService.setRemovedStatus(debutante.id, guestId, false);
  };

  const deleteGuest = (guestId: string) => {
    // Remoção segura conforme Áudio 4: não apaga a linha do banco, apenas oculta da lista principal e envia para a aba 'Removidos'
    removeGuest(guestId);
  };

  const indicateGuestAsReferral = async (guestId: string): Promise<boolean> => {
    const targetGuest = guests.find(g => g.id === guestId);
    if (!targetGuest) return false;

    if (targetGuest.isReferred) return false;

    const cleanPhone = targetGuest.phone.replace(/\D/g, '');
    const alreadyReferred = referrals.some(r => r.phone.replace(/\D/g, '') === cleanPhone);
    if (alreadyReferred) {
      updateGuest(guestId, { isReferred: true });
      guestService.markAsReferred(debutante.id, guestId);
      return false;
    }

    const result = await addReferral({
      name: targetGuest.name,
      phone: targetGuest.phone,
      age: targetGuest.age || 14,
      group: (targetGuest.group as any) || 'Amigos',
      notes: `Indicada automaticamente da lista de convidados (${debutante.name})`,
    });
    if (!result.ok) {
      // Duplicada no servidor conta como ja indicada; qualquer outra falha nao marca a convidada
      if (result.duplicate) {
        updateGuest(guestId, { isReferred: true });
        guestService.markAsReferred(debutante.id, guestId);
      }
      return false;
    }

    updateGuest(guestId, { isReferred: true });
    guestService.markAsReferred(debutante.id, guestId);
    return true;
  };

  const confirmGuestByDebutante = (guestId: string) => {
    const today = new Date().toISOString().split('T')[0];
    setGuests(prev => {
      const target = prev.find(g => g.id === guestId);
      if (!target) return prev;

      return prev.map(g => {
        if (g.id === guestId) {
          return {
            ...g,
            status: 'confirmed' as const,
            confirmationSource: 'debutante' as const,
            isLinkExpired: true,
            confirmedAt: today
          };
        }
        if (g.parentGuestId === guestId) {
          return {
            ...g,
            status: 'confirmed' as const,
            confirmationSource: 'debutante' as const,
            isLinkExpired: true,
            confirmedAt: today
          };
        }
        return g;
      });
    });
    confetti({
      particleCount: 100,
      spread: 60,
      origin: { y: 0.6 },
      colors: ['#FFD700', '#FF5C9A', '#34D399', '#FFF']
    });
    playVictoryChime();
  };

  const updateGuestStatus = (guestId: string, status: GuestStatus) => {
    setGuests(prev => 
      prev.map(g => g.id === guestId ? { 
        ...g, 
        status, 
        isLinkExpired: status === 'confirmed' ? true : g.isLinkExpired,
        confirmedAt: status === 'confirmed' ? new Date().toISOString().split('T')[0] : undefined 
      } : g)
    );
  };

  // Self-register a guest from public invite link
  const selfRegisterGuest = (data: { name: string; phone: string; age: number; gender?: import('../types').GuestGender; group: GuestGroup; plusOnes: number; companionNames?: string[]; sweetMessage?: string }) => {
    const mainGuestId = `g_self_${Date.now()}`;
    const companionsList = (data.companionNames || []).filter(n => n.trim() !== '');
    const today = new Date().toISOString().split('T')[0];
    
    // Create independent companion guest records
    const companionGuests: Guest[] = companionsList.map((compName, idx) => ({
      id: `g_comp_${Date.now()}_${idx + 1}`,
      name: compName.trim(),
      phone: data.phone,
      age: data.age,
      gender: 'female',
      group: data.group,
      status: 'confirmed',
      plusOnes: 0,
      isCompanion: true,
      parentGuestId: mainGuestId,
      parentGuestName: data.name,
      origin: 'general_link',
      confirmationSource: 'guest',
      isLinkExpired: true,
      confirmedAt: today,
      isSelfRegistered: true
    }));

    const mainGuest: Guest = {
      id: mainGuestId,
      name: data.name,
      phone: data.phone,
      age: data.age,
      gender: data.gender || 'female',
      group: data.group,
      status: 'confirmed',
      origin: 'general_link',
      confirmationSource: 'guest',
      isLinkExpired: true,
      allowedCapacity: companionsList.length + 1,
      plusOnes: companionsList.length,
      companionNames: companionsList.length > 0 ? companionsList : undefined,
      companionGuestIds: companionGuests.map(c => c.id),
      sweetMessage: data.sweetMessage,
      isSelfRegistered: true,
      confirmedAt: today
    };

    setGuests(prev => [mainGuest, ...companionGuests, ...prev]);

    // Persist in Supabase
    if (debutante.id) {
      guestService.create(debutante.id, {
        name: data.name,
        phone: data.phone,
        age: data.age,
        gender: data.gender,
        group: data.group,
        plusOnes: companionsList.length,
        companionNames: companionsList,
        sweetMessage: data.sweetMessage,
        isSelfRegistered: true,
      });
    }

    confetti({
      particleCount: 120,
      spread: 70,
      origin: { y: 0.6 },
      colors: ['#FFD700', '#FF5C9A', '#34D399', '#FFF']
    });
    playVictoryChime();
  };

  const confirmGuestRsvp = (guestId: string, sweetMessage?: string, companionNames?: string[]) => {
    setGuests(prev => {
      const existing = prev.find(g => g.id === guestId);
      if (!existing) return prev;

      const companionsList = (companionNames || existing.companionNames || []).filter(n => n.trim() !== '');
      const today = new Date().toISOString().split('T')[0];

      const newCompanionGuests: Guest[] = companionsList.map((compName, idx) => ({
        id: `g_comp_${guestId}_${idx + 1}`,
        name: compName.trim(),
        phone: existing.phone,
        age: existing.age,
        group: existing.group,
        status: 'confirmed',
        plusOnes: 0,
        isCompanion: true,
        parentGuestId: guestId,
        parentGuestName: existing.name,
        origin: existing.origin || 'individual_link',
        confirmationSource: 'guest',
        isLinkExpired: true,
        confirmedAt: today,
        isSelfRegistered: true
      }));

      const updatedMain: Guest = {
        ...existing,
        status: 'confirmed',
        confirmationSource: 'guest',
        isLinkExpired: true,
        sweetMessage: sweetMessage || existing.sweetMessage,
        plusOnes: companionsList.length,
        companionNames: companionsList.length > 0 ? companionsList : undefined,
        companionGuestIds: newCompanionGuests.map(c => c.id),
        confirmedAt: today
      };

      const withoutOldCompanions = prev.filter(g => g.id !== guestId && g.parentGuestId !== guestId);
      return [updatedMain, ...newCompanionGuests, ...withoutOldCompanions];
    });

    guestService.updateRsvp(debutante.id, guestId, {
      status: 'confirmed',
      sweetMessage,
      companionNames,
    });
  };

  const declineGuestRsvp = (guestId: string, declinedMessage?: string) => {
    setGuests(prev => prev.map(g => g.id === guestId ? {
      ...g,
      status: 'declined' as const,
      declinedMessage: declinedMessage || g.declinedMessage
    } : g));

    guestService.updateRsvp(debutante.id, guestId, {
      status: 'declined',
      declinedMessage,
    });
  };

  const updateInviteSettings = (data: {
    useCustomInvitePhoto: boolean;
    customInvitePhotoUrl?: string;
    receptionMessage?: string;
  }) => {
    setDebutante(prev => ({
      ...prev,
      useCustomInvitePhoto: data.useCustomInvitePhoto,
      customInvitePhotoUrl: data.customInvitePhotoUrl !== undefined ? data.customInvitePhotoUrl : prev.customInvitePhotoUrl,
      receptionMessage: data.receptionMessage !== undefined ? data.receptionMessage.slice(0, 300) : prev.receptionMessage,
    }));
  };

  const updateDebutanteAvatar = (avatarUrl: string) => {
    setDebutante(prev => ({ ...prev, avatarUrl }));
    if (isSupabaseConfigured && debutante.id) {
      void debutanteService.publicSave(debutante.id, { avatarUrl });
    }
  };

  // Claim a Benefit
  const claimBenefit = (benefitId: string) => {
    setBenefits(prev => 
      prev.map(b => b.id === benefitId ? {
        ...b,
        status: 'claimed',
        voucherCode: `CUPOM-${b.id.toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`,
        conquestDate: new Date().toISOString().split('T')[0]
      } : b)
    );
  };

  // Claim a Milestone Reward
  const claimMilestoneReward = (milestoneId: string) => {
    setMilestones(prev => 
      prev.map(m => m.id === milestoneId ? {
        ...m,
        status: 'completed',
        claimed: true,
        conquestDate: new Date().toISOString().split('T')[0]
      } : m)
    );
  };

  /**
   * RESET (Rule 17 & 18):
   * ALWAYS resets to ZERO state:
   * submittedCount = 0, validatedCount = 0, pendingCount = 0, rejectedCount = 0, convertedReferralSales = 0
   * Resets cycle timer to fresh 7 days active.
   * NEVER restores mock data!
   */
  const resetState = () => {
    prevValidRef.current = 0;
    prevVipSalesRef.current = 0;
    prevCapacityRef.current = 250;

    const now = Date.now();
    const cycleSevenDays = now + 7 * 24 * 60 * 60 * 1000;
    const sixMonths = now + 180 * 24 * 60 * 60 * 1000;

    setDebutante({
      ...mockDebutante,
      validReferrals: 0,
      journeyProgressPercentage: 0,
      convertedReferralSales: 0,
      baseGuestLimit: 250,
      extraGuestsUnlocked: 0,
      currentGuestLimit: 250,
      journeyCycle: {
        journeyStartDate: new Date(now).toISOString(),
        journeyMaximumEndDate: new Date(sixMonths).toISOString(),
        currentCycleStartDate: new Date(now).toISOString(),
        currentCycleEndDate: new Date(cycleSevenDays).toISOString(),
        cycleRenewalTarget: 3,
        cycleRenewalProgress: 0,
        journeyStatus: 'active'
      }
    });
    setMilestones(calculateMilestones(mockMilestones, 0, 0));
    setReferrals([]);
    setBenefits(mockBenefits.map(b => ({ ...b, status: 'locked' as const })));
    setConvertedReferralSalesState(0);
    setVipRewards(calculateVipRewards(mockVipRewards, 0));
    setConquestMilestone(null);
    setConquestVipReward(null);
    setConquestCapacityReward(null);
    setCycleRenewalSuccess(false);
    setJourneySubTab('benefits');
  };

  const validatedReferralsCount = referrals.filter(r => r.status === 'validated').length;
  const pendingReferralsCount = referrals.filter(r => r.status === 'pending').length;
  const sentReferralsCount = validatedReferralsCount + pendingReferralsCount;

  return (
    <AppStateContext.Provider value={{
      activeTab,
      setActiveTab,
      journeySubTab,
      setJourneySubTab,
      currentTheme,
      themes,
      switchTheme,
      debutante,
      milestones,
      referrals,
      guests,
      appointments,
      benefits,
      vipRewards,
      convertedReferralSales,
      pendingReferralsCount,
      validatedReferralsCount,
      sentReferralsCount,
      conquestMilestone,
      conquestVipReward,
      conquestCapacityReward,
      cycleRenewalSuccess,
      closeConquestModal: () => setConquestMilestone(null),
      closeConquestVipModal: () => setConquestVipReward(null),
      closeConquestCapacityModal: () => setConquestCapacityReward(null),
      closeCycleRenewalSuccessModal: () => setCycleRenewalSuccess(false),
      isReferralModalOpen,
      setIsReferralModalOpen,
      isSelfRegisterModalOpen,
      setIsSelfRegisterModalOpen,
      selectedInviteGuest,
      setSelectedInviteGuest,
      addReferral,
      validateReferral,
      rejectReferral,
      setVipSalesCount,
      indicateGuestAsReferral,
      addGuest,
      updateGuest,
      deleteGuest,
      removeGuest,
      restoreGuest,
      confirmGuestByDebutante,
      selfRegisterGuest,
      updateGuestStatus,
      confirmGuestRsvp,
      declineGuestRsvp,
      updateInviteSettings,
      updateDebutanteAvatar,
      claimBenefit,
      claimMilestoneReward,
      unreadNotificationsCount,
      markNotificationsAsRead,
      resetState,
      isMobileFrame,
      toggleMobileFrame: () => setIsMobileFrame(prev => !prev)
    }}>
      {children}
    </AppStateContext.Provider>
  );
};

export const useAppState = () => {
  const context = useContext(AppStateContext);
  if (!context) {
    throw new Error('useAppState must be used within an AppStateProvider');
  }
  return context;
};
