import { isDemoAccount } from './demo/demoMode';
import React, { useState, useEffect, useRef } from 'react';
import { AdminStateProvider, useAdminState } from './context/AdminStateContext';
import { CallProvider } from './context/CallContext';
import { CallLayer } from './components/admin/calls/CallUI';
import { AppStateProvider, useAppState } from './context/AppStateContext';
import { Header } from './components/layout/Header';
import { NavigationBar } from './components/layout/NavigationBar';
import { ConquestModal } from './components/journey/ConquestModal';
import { VipConquestModal } from './components/journey/VipConquestModal';
import { CycleRenewalSuccessModal } from './components/journey/CycleRenewalSuccessModal';
import { GuestCapacityModal } from './components/guests/GuestCapacityModal';
import { GlobalMobileKeyboard } from './components/admin/GlobalMobileKeyboard';
import { InactiveDebutanteView } from './components/common/InactiveDebutanteView';
import { PageNotFoundView } from './components/common/PageNotFoundView';
import { debutanteService } from './services/debutanteService';
import type { Venue } from './types/admin';
import { Wifi, Battery, Signal, ChevronLeft, Bell, Crown } from 'lucide-react';
import { Toaster } from 'sonner';

// localStorage key to remember slugs that completed onboarding (cross-session fallback)
const LS_SEEN_VIDEO_KEY = 'bonomo_seen_video_slugs_v1';
const getSeenVideoSlugs = (): Record<string, boolean> => {
  try { return JSON.parse(localStorage.getItem(LS_SEEN_VIDEO_KEY) || '{}'); } catch { return {}; }
};
const markSlugSeenInStorage = (slug: string) => {
  try {
    const current = getSeenVideoSlugs();
    current[slug] = true;
    localStorage.setItem(LS_SEEN_VIDEO_KEY, JSON.stringify(current));
  } catch {}
};

const MainContentSwitcher: React.FC = () => {
  const { activeTab, debutante } = useAppState();
  const isJourneyDisabled = debutante.hasJourneyEnabled === false;

  if (isJourneyDisabled && (activeTab === 'journey' || activeTab === 'referrals' || activeTab === 'benefits')) {
    return <GuestList />;
  }

  switch (activeTab) {
    case 'journey':      return <VerticalJourney />;
    case 'referrals':   return <ReferralList />;
    case 'guests':      return <GuestList />;
    case 'appointments':return <AppointmentTimeline />;
    case 'benefits':    return <BenefitsHub />;
    default:            return isJourneyDisabled ? <GuestList /> : <VerticalJourney />;
  }
};

export const AppContent: React.FC = () => {
  const { isMobileFrame, currentTheme, isReferralModalOpen, setIsReferralModalOpen } = useAppState();

  const [urlParams, setUrlParams] = useState(() => new URLSearchParams(window.location.search));
  const isPublicInviteFromUrl = urlParams.has('convite') || urlParams.has('invite') || urlParams.has('guestId');
  const urlGuestId = urlParams.get('guestId') || undefined;

  if (isPublicInviteFromUrl) {
    return (
      <GuestPublicLandingPage 
        guestId={urlGuestId} 
        onClose={() => {
          window.history.replaceState({}, '', window.location.pathname);
          setUrlParams(new URLSearchParams());
        }} 
      />
    );
  }

  if (isMobileFrame) {
    return (
      <div style={{
        minHeight: '100vh',
        background: 'radial-gradient(ellipse at 30% 0%, rgba(101,30,130,0.18) 0%, #090814 55%)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
      }}>
        <div style={{ paddingTop: '20px', paddingBottom: '20px' }}>
          {/* Mobile Device Frame */}
          <div className="mobile-frame-container">
            {/* iOS status bar */}
            <div style={{
              padding: '12px 24px 6px 24px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              fontSize: '0.75rem',
              fontWeight: 700,
              color: '#FFF',
              background: '#090814',
              fontFamily: 'Poppins, sans-serif',
            }}>
              <span>9:41</span>
              <div style={{
                width: '88px',
                height: '22px',
                background: '#000',
                borderRadius: '14px',
                border: '1px solid rgba(255,255,255,0.07)',
              }} />
              <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                <Signal size={11} />
                <Wifi size={11} />
                <Battery size={13} />
              </div>
            </div>

            {/* Mobile header bar */}
            <div style={{
              padding: '10px 20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              background: '#090814',
              borderBottom: '1px solid rgba(74,54,84,0.3)',
            }}>
              <ChevronLeft size={20} color="#9F91AB" style={{ cursor: 'pointer' }} />
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                  <Crown size={16} color="#E8C98D" />
                  <span style={{
                    fontSize: '0.72rem',
                    fontWeight: 800,
                    letterSpacing: '0.8px',
                    color: '#E8C98D',
                    fontFamily: 'Poppins, sans-serif',
                  }}>
                    {currentTheme.name}
                  </span>
                </div>
              </div>
              <div style={{ position: 'relative' }}>
                <Bell size={18} color="#D1C0DE" />
                <span style={{
                  position: 'absolute',
                  top: '-3px',
                  right: '-3px',
                  width: '12px',
                  height: '12px',
                  borderRadius: '50%',
                  background: '#FF3B70',
                  fontSize: '0.54rem',
                  color: '#FFF',
                  fontWeight: 800,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontFamily: 'Poppins, sans-serif',
                }}>3</span>
              </div>
            </div>

            {/* App body */}
            <div style={{
              height: '720px',
              overflowY: 'auto',
              background: 'linear-gradient(180deg, #0D0A16 0%, #090814 100%)',
              padding: '16px 16px 96px 16px',
              position: 'relative',
            }}>
              <Header />
              <MainContentSwitcher />
            </div>

            {/* Mobile bottom nav */}
            <NavigationBar />
          </div>

          {/* Global Celebration & Feedback Modals */}
          <ConquestModal />
          <VipConquestModal />
          <CycleRenewalSuccessModal />
          <GuestCapacityModal />
          <ReferralFormModal
            isOpen={isReferralModalOpen}
            onClose={() => setIsReferralModalOpen(false)}
          />
        </div>
      </div>
    );
  }

  // Desktop layout
  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
      <div className="app-container" style={{ flex: 1 }}>
        {/* 1. Left sidebar */}
        <NavigationBar />

        {/* 2. Main content */}
        <main className="main-content">
          {/* Hero + section title */}
          <Header />

          {/* Active tab content */}
          <MainContentSwitcher />
        </main>

        {/* Global Celebration & Feedback Modals */}
        <ConquestModal />
        <VipConquestModal />
        <CycleRenewalSuccessModal />
        <GuestCapacityModal />
        <ReferralFormModal
          isOpen={isReferralModalOpen}
          onClose={() => setIsReferralModalOpen(false)}
        />
      </div>
    </div>
  );
};

const parseRouteFromLocation = (): { 
  mode: 'debutante' | 'admin' | 'tracking_link' | 'form' | 'convite' | 'collab_invite' | 'atualizacoes' | 'survey' | 'legal'; 
  slug?: string;
  guestId?: string;
  inviteToken?: string;
} => {
  if (typeof window === 'undefined') return { mode: 'admin', slug: 'maria-eduarda-2027' };

  const urlParams = new URLSearchParams(window.location.search);
  const pathname = window.location.pathname.replace(/^\/+|\/+$/g, '');

  // Termos de uso e política de privacidade
  if (['termos', 'privacidade', 'cookies', 'uso-aceitavel', 'dpa', 'cancelamento', 'ia', 'suporte'].includes(pathname)) return { mode: 'legal', slug: pathname };

  // 0. Página Pública de Atualizações / Deploys (/atualizacoes, /changelog ou ?atualizacoes ou ?changelog)
  if (
    pathname === 'atualizacoes' || 
    pathname.startsWith('atualizacoes/') || 
    pathname === 'changelog' || 
    pathname.startsWith('changelog/') || 
    urlParams.has('atualizacoes') || 
    urlParams.has('changelog')
  ) {
    return { mode: 'atualizacoes', slug: '' };
  }

  // 0. Link de Entrada / Ativação de Colaborador (?collab_invite=TOKEN ou ?invite_collab=TOKEN ou /collab/TOKEN)
  if (urlParams.has('collab_invite') || urlParams.has('invite_collab') || pathname.startsWith('collab/')) {
    const rawToken = urlParams.get('collab_invite') || urlParams.get('invite_collab') || (pathname.startsWith('collab/') ? pathname.replace(/^collab\//, '') : '');
    return {
      mode: 'collab_invite',
      inviteToken: decodeURIComponent(rawToken || '').trim(),
    };
  }

  // 1. Convite Oficial do Convidado (/convite ou ?convite=slug ou ?guestId=id)
  if (urlParams.has('convite') || urlParams.has('invite') || pathname === 'convite' || pathname.startsWith('convite/')) {
    const rawConviteSlug = urlParams.get('convite') || urlParams.get('invite') || (pathname.startsWith('convite/') ? pathname.replace(/^convite\//, '') : '');
    const guestIdParam = urlParams.get('guestId') || undefined;
    const finalSlug = (rawConviteSlug && rawConviteSlug !== 'true' && rawConviteSlug !== '1') 
      ? decodeURIComponent(rawConviteSlug).trim() 
      : (urlParams.get('debutante') || urlParams.get('d') || urlParams.get('slug') || 'maria-eduarda-2027');

    return {
      mode: 'convite',
      slug: finalSlug,
      guestId: guestIdParam,
    };
  }

  // 1. Link Rastreável (/r/:slug ou ?r=slug)
  if (urlParams.has('r')) {
    return { mode: 'tracking_link', slug: decodeURIComponent(urlParams.get('r') || '').trim() };
  }
  if (pathname.startsWith('r/')) {
    const rSlug = pathname.replace(/^r\//, '').trim();
    return { mode: 'tracking_link', slug: decodeURIComponent(rSlug).trim() };
  }

  // 2. Formulário Público (/f/:slug ou ?f=slug)
  if (urlParams.has('f') || urlParams.has('form')) {
    const fSlug = urlParams.get('f') || urlParams.get('form') || '';
    return { mode: 'form', slug: decodeURIComponent(fSlug).trim() };
  }
  if (pathname.startsWith('f/')) {
    const fSlug = pathname.replace(/^f\//, '').trim();
    return { mode: 'form', slug: decodeURIComponent(fSlug).trim() };
  }

  // 2b. Pesquisa publica (/p/:slug, link pessoal com ?t=token)
  if (pathname.startsWith('p/')) {
    const pSlug = pathname.replace(/^p\//, '').replace(/\/+$/, '').trim();
    return { mode: 'survey', slug: decodeURIComponent(pSlug).trim() };
  }

  // 3. Debutante App
  const paramSlug = urlParams.get('debutante') || urlParams.get('d') || urlParams.get('slug');
  if (paramSlug) {
    return { mode: 'debutante', slug: decodeURIComponent(paramSlug).trim() };
  }

  const hash = window.location.hash;
  if (hash && (hash.includes('error=') || hash.includes('error_code=') || hash.includes('error_description='))) {
    try {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch {}
  }
  if (hash.includes('debutante=')) {
    const match = hash.match(/debutante=([^&]+)/);
    if (match && match[1]) {
      return { mode: 'debutante', slug: decodeURIComponent(match[1]).trim() };
    }
  }

  if (urlParams.has('admin') || urlParams.has('portal') || urlParams.has('login')) {
    return { mode: 'admin', slug: '' };
  }

  if (pathname && !pathname.startsWith('admin') && !pathname.startsWith('api') && !pathname.startsWith('assets') && !pathname.includes('.')) {
    return { mode: 'debutante', slug: decodeURIComponent(pathname).trim() };
  }

  return { mode: 'admin', slug: 'maria-eduarda-2027' };
};

import { generateBlackGoldPwaIcon } from './utils/avatarUtils';
import { lazyNamed, lazyOnOpen } from './utils/lazyWithReload';
// App do aniversariante: baixado só por quem o abre
const VerticalJourney = lazyOnOpen(() => import('./components/journey/VerticalJourney'), 'VerticalJourney');
const ReferralList = lazyOnOpen(() => import('./components/referrals/ReferralList'), 'ReferralList');
const GuestList = lazyOnOpen(() => import('./components/guests/GuestList'), 'GuestList');
const AppointmentTimeline = lazyOnOpen(() => import('./components/appointments/AppointmentTimeline'), 'AppointmentTimeline');
const BenefitsHub = lazyOnOpen(() => import('./components/benefits/BenefitsHub'), 'BenefitsHub');
const ReferralFormModal = lazyOnOpen(() => import('./components/referrals/ReferralFormModal'), 'ReferralFormModal');
const WelcomeVideoIntroView = lazyOnOpen(() => import('./components/journey/WelcomeVideoIntroView'), 'WelcomeVideoIntroView');
import { OfflineScreen } from './components/common/OfflineScreen';
import { installLockedNotice } from './lib/lockedNotice';
import { clearOldSystemLeftovers, decideRoot, isSiteHost, publishSession } from './utils/siteHost';
import { siteSlugFromHost } from './components/sites/address';
import { bioSlugFromLocation } from './components/bio/people';
import { SITE_PAGES } from './utils/sitePages';

// Conta em teste vencido: mostra a mensagem amigável quando o banco recusa uma gravação
installLockedNotice();

// Cada tipo de página baixa só o próprio código
const AdminPortal = lazyNamed(() => import('./components/admin/AdminPortal'), 'AdminPortal');
const AdminCollabInviteView = lazyNamed(() => import('./components/admin/AdminCollabInviteView'), 'AdminCollabInviteView');
const PublicTrackingRedirectView = lazyNamed(() => import('./components/public/PublicTrackingRedirectView'), 'PublicTrackingRedirectView');
const PublicFormLandingView = lazyNamed(() => import('./components/public/PublicFormLandingView'), 'PublicFormLandingView');
const PublicSurveyView = lazyNamed(() => import('./components/public/PublicSurveyView'), 'PublicSurveyView');
import type { LegalPage } from './components/public/legalText';
import { isLoginPreview } from './services/brandingService';
const LegalPages = lazyNamed(() => import('./components/public/LegalPages'), 'LegalPages');
const PublicChangelogView = lazyNamed(() => import('./components/public/PublicChangelogView'), 'PublicChangelogView');
const GuestPublicLandingPage = lazyNamed(() => import('./components/guests/GuestPublicLandingPage'), 'GuestPublicLandingPage');


const RootAppRouter: React.FC = () => {
  const { debutantes, venues, getDebutanteBySlug, getVenueById, markWelcomeVideoSeen } = useAdminState();

  // ── ALL useState HOOKS MUST BE DECLARED FIRST — before any conditional return ──
  const [routeInfo, setRouteInfo] = useState(parseRouteFromLocation);
  const [asyncDeb, setAsyncDeb] = useState<any>(null);
  const [isLoadingSlug, setIsLoadingSlug] = useState<boolean>(false);
  const [asyncVenue, setAsyncVenue] = useState<Venue | null>(null);
  const [appPaused, setAppPaused] = useState(false);
  const [sessionUnlockedSlugs, setSessionUnlockedSlugs] = useState<Record<string, boolean>>(
    () => getSeenVideoSlugs() // initialize from localStorage so it persists across page refreshes
  );
  const hasFetchedRef = useRef<string>('');

  // Listen to popstate and hashchange for smooth in-browser navigation
  useEffect(() => {
    const handleLocationChange = () => {
      setRouteInfo(parseRouteFromLocation());
    };
    window.addEventListener('popstate', handleLocationChange);
    window.addEventListener('hashchange', handleLocationChange);
    return () => {
      window.removeEventListener('popstate', handleLocationChange);
      window.removeEventListener('hashchange', handleLocationChange);
    };
  }, []);

  const viewMode = routeInfo.mode;
  const currentDebutanteSlug = routeInfo.slug;

  // Resolve current active debutante account with smart slug matching
  const cleanSlug = currentDebutanteSlug ? decodeURIComponent(currentDebutanteSlug).trim().toLowerCase() : '';
  const baseSlug = cleanSlug.replace(/-[a-z0-9]{4}$/, '');

  const inMemoryDeb = cleanSlug 
    ? (getDebutanteBySlug(cleanSlug) ||
       debutantes.find(d => 
         d.slug.toLowerCase() === cleanSlug || 
         d.id === cleanSlug ||
         (baseSlug && d.slug.toLowerCase().startsWith(baseSlug))
       ))
    : undefined;

  // Fetch from Supabase if not in memory (anonymous / incognito access)
  useEffect(() => {
    if ((viewMode !== 'debutante' && viewMode !== 'convite') || !cleanSlug) return;
    if (hasFetchedRef.current === cleanSlug) return; // avoid duplicate fetches
    hasFetchedRef.current = cleanSlug;
    setIsLoadingSlug(true);
    debutanteService.getBySlug(cleanSlug, () => setAppPaused(true)).then(result => {
      if (result) {
        // A unidade vem junto (vídeo de boas-vindas e marca): sem login não dá para consultá-la à parte
        if (result.venue) setAsyncVenue(result.venue);
        setAsyncDeb(result);
      }
      setIsLoadingSlug(false);
    }).catch(() => {
      setIsLoadingSlug(false);
    });
  }, [viewMode, cleanSlug]);

  const activeDeb = inMemoryDeb || asyncDeb || debutantes[0];
  // activeVenue: tenta memória admin → venue buscado do Supabase → primeiro venue disponível
  // asyncVenue garante que o welcomeVideoUrl chegue corretamente no modo anônimo
  const activeVenue = (activeDeb ? getVenueById(activeDeb.venueId) : undefined)
    ?? asyncVenue
    ?? venues[0];

  // Dynamic Favicon, Apple Touch Icon (Home Screen) and Document Title
  useEffect(() => {
    let link: HTMLLinkElement | null = document.querySelector("link[rel*='icon']");
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }

    let appleLink: HTMLLinkElement | null = document.querySelector("link[rel='apple-touch-icon']");
    if (!appleLink) {
      appleLink = document.createElement('link');
      appleLink.rel = 'apple-touch-icon';
      document.head.appendChild(appleLink);
    }

    let appleTitleMeta: HTMLMetaElement | null = document.querySelector("meta[name='apple-mobile-web-app-title']");
    if (!appleTitleMeta) {
      appleTitleMeta = document.createElement('meta');
      appleTitleMeta.name = 'apple-mobile-web-app-title';
      document.head.appendChild(appleTitleMeta);
    }

    let manifestLink: HTMLLinkElement | null = document.querySelector("link[rel='manifest']");

    const venueIcon = activeVenue?.logoUrl || '/favicon.png';

    if (viewMode === 'atualizacoes') {
      document.title = 'F5 System • Atualizações & Deploys';
      link.href = '/favicon.png';
      link.type = 'image/png';
      appleLink.href = '/favicon.png';
      appleTitleMeta.content = 'F5 System';
    } else if (viewMode === 'admin') {
      document.title = 'F5 System • Painel de Gestão & CRM';
      link.href = '/favicon.png';
      link.type = 'image/png';
      appleLink.href = '/favicon.png';
      appleTitleMeta.content = 'F5 System';
    } else if (viewMode === 'form' || viewMode === 'tracking_link' || viewMode === 'survey' || viewMode === 'legal') {
      // Páginas públicas da F5 (formulário, link rastreável, pesquisa, termos): ícone da F5 e título definido pela própria página
      link.href = '/favicon.png';
      link.type = 'image/png';
      appleLink.href = '/favicon.png';
      appleTitleMeta.content = 'F5 System';
    } else if (viewMode === 'collab_invite') {
      document.title = 'F5 System • Ativação de Acesso da Equipe';
      link.href = '/favicon.png';
      link.type = 'image/png';
      appleLink.href = '/favicon.png';
      appleTitleMeta.content = 'F5 System';
    } else {
      const debTitle = activeDeb ? `${activeDeb.name} • 15 Anos` : 'Minha Festa de 15 Anos';
      const venueName = activeVenue?.name || 'Bonomo Festas';
      document.title = `${debTitle} | ${venueName}`;
      link.href = venueIcon;
      appleTitleMeta.content = venueName;

      generateBlackGoldPwaIcon(venueIcon, venueName).then((blackGoldPwaIconUrl) => {
        if (appleLink) {
          appleLink.href = blackGoldPwaIconUrl;
        }
        try {
          const dynamicManifest = {
            name: venueName,
            short_name: venueName,
            description: `Aplicativo oficial no ${venueName}`,
            start_url: window.location.href,
            display: 'standalone',
            background_color: '#000000',
            theme_color: '#000000',
            icons: [
              { src: blackGoldPwaIconUrl, sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
              { src: blackGoldPwaIconUrl, sizes: '512x512', type: 'image/png', purpose: 'any maskable' }
            ]
          };
          const blob = new Blob([JSON.stringify(dynamicManifest)], { type: 'application/json' });
          const manifestURL = URL.createObjectURL(blob);
          if (!manifestLink) {
            manifestLink = document.createElement('link');
            manifestLink.rel = 'manifest';
            document.head.appendChild(manifestLink);
          }
          manifestLink.href = manifestURL;
        } catch (err) {
          console.warn('Falha ao gerar manifest dinâmico:', err);
        }
      });
    }
  }, [viewMode, activeDeb, activeVenue]);

  const handleOpenDebutanteApp = (slug?: string) => {
    const targetSlug = slug || activeDeb?.slug || 'maria-eduarda-2027';
    setRouteInfo({ mode: 'debutante', slug: targetSlug });
    window.history.pushState({}, '', `/?debutante=${encodeURIComponent(targetSlug)}`);
  };

  const handleStartJourney = () => {
    if (!activeDeb) return;
    const slug = activeDeb.slug;

    // 1. Unlock in current session (immediate UI feedback)
    setSessionUnlockedSlugs(prev => ({ ...prev, [slug]: true }));

    // 2. Persist in localStorage (survives page refresh, works offline/anon)
    markSlugSeenInStorage(slug);

    // 3. Update local state for asyncDeb (if loaded from Supabase)
    setAsyncDeb((prev: any) => prev ? { ...prev, hasSeenWelcomeVideo: true } : prev);

    // 4. Update in-memory admin state
    markWelcomeVideoSeen(slug);

    // 5. Persist to Supabase database (fire-and-forget, no await)
    if (activeDeb.id && !activeDeb.id.startsWith('deb_')) {
      debutanteService.publicSave(activeDeb.id, { hasSeenWelcomeVideo: true }).catch(
        (err) => console.warn('Aviso: não foi possível persistir hasSeenWelcomeVideo no banco:', err)
      );
    }
  };

  // ── Conditional rendering — AFTER all hooks ──

  if (viewMode === 'legal') {
    return <LegalPages page={(currentDebutanteSlug || 'termos') as LegalPage} />;
  }

  if (viewMode === 'atualizacoes') {
    return <PublicChangelogView />;
  }

  if (viewMode === 'tracking_link' && currentDebutanteSlug) {
    return <PublicTrackingRedirectView slug={currentDebutanteSlug} />;
  }

  if (viewMode === 'survey' && currentDebutanteSlug) {
    return <PublicSurveyView slug={currentDebutanteSlug} />;
  }

  if (viewMode === 'form' && currentDebutanteSlug) {
    return <PublicFormLandingView slug={currentDebutanteSlug} />;
  }

  // App do aniversariante desligado (na plataforma ou no plano da conta)
  if ((viewMode === 'debutante' || viewMode === 'convite') && appPaused) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, textAlign: 'center', background: '#040307', color: '#FFF', fontFamily: "'Plus Jakarta Sans', sans-serif" }}>
        <div>
          <div style={{ fontSize: '1.15rem', fontWeight: 800 }}>Este app está pausado no momento</div>
          <div style={{ fontSize: '0.85rem', color: '#A0988A', marginTop: 8 }}>Fale com a casa da sua festa para saber mais.</div>
        </div>
      </div>
    );
  }

  if (viewMode === 'convite') {
    return (
      <AppStateProvider initialAccount={activeDeb} initialVenue={activeVenue} key={activeDeb?.id || 'convite'}>
        <GuestPublicLandingPage 
          guestId={routeInfo.guestId} 
          onClose={() => {
            window.history.replaceState({}, '', window.location.pathname);
            window.location.reload();
          }} 
        />
      </AppStateProvider>
    );
  }

  if (viewMode === 'collab_invite') {
    return (
      <AdminCollabInviteView 
        token={routeInfo.inviteToken} 
        onSuccessLogin={() => {
          window.history.replaceState({}, '', window.location.origin + '/');
          setRouteInfo({ mode: 'admin', slug: '' });
        }} 
      />
    );
  }

  if (viewMode === 'admin') {
    return (
      <CallProvider>
        <AdminPortal onOpenDebutanteApp={handleOpenDebutanteApp} />
        <CallLayer />
      </CallProvider>
    );
  }

  // Show loading spinner while fetching debutante from DB
  if (viewMode === 'debutante' && currentDebutanteSlug && !inMemoryDeb && !asyncDeb && isLoadingSlug) {
    return (
      <div style={{
        height: '100vh',
        width: '100vw',
        background: '#040307',
        color: '#D4AF37',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '16px',
        fontFamily: "'Plus Jakarta Sans', sans-serif",
      }}>
        <Crown size={36} color="#D4AF37" />
        <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#FFF' }}>
          Carregando a experiência VIP de 15 Anos...
        </div>
        <div style={{ fontSize: '0.78rem', color: '#A0988A' }}>
          F5 System
        </div>
      </div>
    );
  }

  // If debutante was requested by slug/URL but does not exist in DB or memory -> Inactive / Invalid link
  if (viewMode === 'debutante' && cleanSlug && !inMemoryDeb && !asyncDeb && !isLoadingSlug) {
    return <PageNotFoundView />;
  }

  // If debutante is inactive or expired
  if (viewMode === 'debutante' && activeDeb && activeDeb.status === 'inactive') {
    return <InactiveDebutanteView venue={activeVenue} reason={activeDeb.partyDaysLeft === 0 ? 'expired' : 'inactive'} />;
  }

  // Check if first-access video/PWA onboarding is required
  // Priority: DB flag > localStorage > session
  const isUnlockedInCurrentSession = Boolean(activeDeb?.slug && sessionUnlockedSlugs[activeDeb.slug]);
  const shouldShowOnboarding = activeDeb && !activeDeb.hasSeenWelcomeVideo && !isUnlockedInCurrentSession;

  if (shouldShowOnboarding) {
    return (
      <WelcomeVideoIntroView
        debutante={activeDeb}
        venue={activeVenue}
        onStartJourney={handleStartJourney}
      />
    );
  }

  return (
    <AppStateProvider initialAccount={activeDeb} initialVenue={activeVenue} key={activeDeb?.id || 'default'}>
      <AppContent />
    </AppStateProvider>
  );
};

// Unico Toaster do app (antes havia outro dentro do AdminPortal e toda notificacao saia duplicada).
// Le o tema do portal para combinar com o restante da interface.
const AppToaster: React.FC = () => {
  const { theme } = useAdminState();
  return <Toaster position="top-right" richColors closeButton theme={theme === 'light' ? 'light' : 'dark'} />;
};

// Modo TV por link externo: fora do portal (sem login, sem estado do admin, sem acesso ao banco)
const TvPublicPage = React.lazy(() => import('./components/admin/tv/TvPublicPage'));

// Página de apresentação (/conheca): pública, sem login, sem estado do admin e sem acesso ao banco
const LandingPage = React.lazy(() => import('./components/landing/LandingPage'));
// Link da bio dos sócios (bio.sistemaf5.com.br/nome ou /bio/nome): público, sem estado do admin
const BioPage = React.lazy(() => import('./components/bio/BioPage'));
const PublicSiteView = React.lazy(() => import('./components/sites/PublicSiteView').then(m => ({ default: m.PublicSiteView })));

// Primeiro acesso sobre o sistema real (?demo=onboarding ou ?demo=colaborador): camada por cima do portal logado, sem gravar nada
const OnboardingLayer = React.lazy(() => import('./components/onboarding/OnboardingLayer'));
const DemoSimulator = React.lazy(() => import('./demo/DemoSimulator'));

// Link de convite para testar (/primeiro-acesso): guarda a marca para a tela de login abrir no primeiro acesso e deixa a URL limpa
if (typeof window !== 'undefined' && !isSiteHost(window.location.host) && /^\/primeiro-acesso\/?$/.test(window.location.pathname)) {
  try { sessionStorage.setItem('f5_first_access_link', String(Date.now())); } catch { /* sem armazenamento: abre o login normal */ }
  window.history.replaceState(null, '', '/');
}

const LoginPreview = React.lazy(() => import('./components/admin/AdminLoginView').then(m => ({ default: m.AdminLoginView })));
const QrApprovePage = React.lazy(() => import('./components/auth/QrApprovePage'));
const ChangePasswordPage = React.lazy(() => import('./components/auth/ChangePasswordPage'));

export default function App() {
  useEffect(() => publishSession(), []);
  const root = decideRoot(window.location, window.matchMedia('(display-mode: standalone)').matches || (window.navigator as { standalone?: boolean }).standalone === true);
  if (root.action === 'app') {
    window.location.replace(root.url);
    return null;
  }
  if (root.action === 'site') {
    clearOldSystemLeftovers();
    return <React.Suspense fallback={null}><LandingPage /></React.Suspense>;
  }
  // Prévia da tela de login do workspace: só para olhar, sem clicar nem enviar nada
  if (isLoginPreview()) {
    return (
      <AdminStateProvider>
        <div inert><React.Suspense fallback={null}><LoginPreview /></React.Suspense></div>
        <div style={{ position: 'fixed', top: 12, left: '50%', transform: 'translateX(-50%)', zIndex: 9999, background: '#0B1526', color: '#fff', borderRadius: 999, padding: '6px 14px', fontSize: '0.76rem', fontWeight: 800, pointerEvents: 'none' }}>Prévia da tela de login</div>
      </AdminStateProvider>
    );
  }
  if (/^\/qr\/?$/.test(window.location.pathname)) {
    return <React.Suspense fallback={null}><QrApprovePage /></React.Suspense>;
  }
  // Senha em tela própria, fora do sistema. No endereço da empresa, sai com a marca dela.
  if (/^\/alterar-senha\/?$/.test(window.location.pathname)) {
    return <React.Suspense fallback={null}><ChangePasswordPage /></React.Suspense>;
  }
  if (/^\/esqueci-senha\/?$/.test(window.location.pathname)) {
    return <AdminStateProvider><AppToaster /><React.Suspense fallback={null}><LoginPreview /></React.Suspense></AdminStateProvider>;
  }
  const bioSlug = bioSlugFromLocation(window.location.host, window.location.pathname);
  if (bioSlug) {
    return <React.Suspense fallback={null}><BioPage slug={bioSlug} /></React.Suspense>;
  }
  // Páginas do site: a lista fica em utils/sitePages (a Gestão mostra a mesma)
  const sitePath = window.location.pathname.replace(/\/+$/, '');
  const SitePage = SITE_PAGES.find(p => p.path === sitePath)?.component;
  if (SitePage) {
    return <React.Suspense fallback={null}><SitePage /></React.Suspense>;
  }
  // Página publicada de um cliente (/s/empresa ou /s/empresa/caminho): fora do portal, sem estado do admin
  const site = window.location.pathname.match(/^\/s\/([a-z0-9-]+)(?:\/([a-z0-9-]+))?\/?$/i);
  if (site) {
    return <React.Suspense fallback={null}><PublicSiteView slug={site[1].toLowerCase()} path={(site[2] || '').toLowerCase()} /></React.Suspense>;
  }
  // Site do cliente em nome.sistemaf5.com.br (o formulário e o link rastreável seguem pelo app)
  const clientSite = siteSlugFromHost(window.location.host);
  if (clientSite && !/^\/(f|r)\//.test(window.location.pathname)) {
    return <React.Suspense fallback={null}><PublicSiteView slug={clientSite} path={window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase()} /></React.Suspense>;
  }
  const tvToken = window.location.pathname.match(/^\/tv\/([a-f0-9]+)\/?$/)?.[1];
  if (tvToken) {
    return <React.Suspense fallback={null}><TvPublicPage token={tvToken} /></React.Suspense>;
  }
  return (
    <AdminStateProvider>
      <OfflineScreen />
      <AppToaster />
      <React.Suspense fallback={null}>
        <RootAppRouter />
      </React.Suspense>
      <React.Suspense fallback={null}><OnboardingLayer /></React.Suspense>
      {isDemoAccount && <React.Suspense fallback={null}><DemoSimulator /></React.Suspense>}
      <GlobalMobileKeyboard />
    </AdminStateProvider>
  );
}
