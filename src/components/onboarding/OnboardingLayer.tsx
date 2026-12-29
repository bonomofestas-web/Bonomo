import React, { useEffect, useState } from 'react';
import { useAdminState } from '../../context/AdminStateContext';
import { demoParam } from '../../demo/demoMode';
import { TOUR_CTX_KEY, isTourCollaborator, readTourContext } from '../../demo/tourSeed';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import OnboardingWizard from './OnboardingWizard';
import CollaboratorWelcome from './CollaboratorWelcome';
import ProductTour from './ProductTour';
import InstallAppStep from './InstallAppStep';
import DeviceChoice from './DeviceChoice';
import { isMobileDevice, isStandalone } from '../../utils/pwa';
import type { TourVariant } from './tourSteps';
import { saveCollaboratorPhoto, saveOwnerAnswers } from './saveOnboarding';
import { toast } from 'sonner';
import { fioreService } from '../../services/fioreService';
import { rememberOnboarding, signalAccountReady } from '../auth/LoginSuccess';
import { setOnboardingActive } from '../../utils/onboardingState';

/** Grava que o primeiro acesso terminou e chama a apresentação do Fiore. Falha aqui nunca trava a entrada. */
const completeFirstAccess = async () => {
  const { error } = await supabase.rpc('f5_tour_done');
  if (!error) void fioreService.onboardingDone().catch(() => undefined);
};

type Phase = 'welcome' | 'fading' | 'tour';
const DONE_KEY = 'f5_tour_finished';
const ROLE_LABEL: Record<string, string> = { sdr: 'SDR', closer: 'Especialista', admin: 'Gerência', crm: 'Comercial', pos_venda: 'Pós-venda', financeiro: 'Financeiro', marketing: 'Marketing' };

/** Fim do passeio: recarrega sem o parâmetro. A sala de treino (memória) some e o sistema volta como é. */
const leaveSandbox = () => {
  try { window.sessionStorage.setItem(DONE_KEY, readTourContext().userId || ''); window.sessionStorage.removeItem(TOUR_CTX_KEY); } catch { /* sem armazenamento */ }
  window.location.assign(window.location.pathname);
};

const Sandbox: React.FC<{ variant: TourVariant; welcome: boolean }> = ({ variant, welcome }) => {
  const { currentUser, isInitialSyncComplete, venues, activeVenueId } = useAdminState();
  const [phase, setPhase] = useState<Phase>(welcome ? 'welcome' : 'tour');
  useEffect(() => { setOnboardingActive(true); return () => setOnboardingActive(false); }, []);
  if (!currentUser?.id || !isInitialSyncComplete) return null;
  const finishWelcome = () => { setPhase('fading'); window.setTimeout(() => setPhase('tour'), 1100); };
  const unit = venues.find(v => v.id === activeVenueId) || venues[0];

  if (phase === 'tour') return <ProductTour variant={variant} onClose={leaveSandbox} />;
  return (
    <div className={`ob-overlay ${phase === 'fading' ? 'fading' : ''}`}>
      {variant === 'owner'
        ? <OnboardingWizard onFinish={finishWelcome} initial={{ name: currentUser.name || '' }} />
        : <CollaboratorWelcome name={currentUser.name || ''} unitName={unit?.name || 'seu negócio'} roleLabel="Colaborador" onFinish={finishWelcome} />}
    </div>
  );
};

/** Conta real, primeiro acesso: boas-vindas (grava o cadastro), passeio na sala de treino e, na volta, anota que já viu. */
const FirstAccess: React.FC = () => {
  const { currentUser, isInitialSyncComplete, dataLoadFailed, venues, funnels, leads, theme, isPlatformAdmin, updateVenue, updateCurrentUserProfile, addVenue } = useAdminState();
  const userId = currentUser?.id;
  const [welcome, setWelcome] = useState(false);
  const [gate, setGate] = useState<'device' | 'waiting' | 'install' | null>(null);
  const [saving, setSaving] = useState(false);
  const owner = currentUser?.role === 'master';

  // Todo espaço de trabalho nasce com um negócio (unidade padrão), com o nome da empresa ou da pessoa; o onboarding só ajusta os dados dele.
  useEffect(() => {
    if (!userId || !isInitialSyncComplete || dataLoadFailed || isPlatformAdmin || !isSupabaseConfigured || !owner || venues.length > 0) return;
    const key = `f5_default_venue_${userId}`;
    try { if (window.sessionStorage.getItem(key)) return; window.sessionStorage.setItem(key, '1'); } catch { /* segue mesmo sem a trava de sessão */ }
    addVenue({
      name: (currentUser?.name || 'Meu negócio').trim(), tagline: '', description: '', address: '', ballroomImageUrl: '', experienceText: '', yearsInBusiness: 0, eventsCompleted: 0, guestsDelighted: 0,
      googleMapsEmbedUrl: '', googleMapsLink: '', wazeLink: '', defaultDressCode: '', primaryColor: '#10a8dc', secondaryColor: '#57bcbb', accentColor: '#F59E0B', glowColor: 'rgba(16, 168, 220, 0.4)', fontFamily: "'Plus Jakarta Sans', sans-serif",
    });
  }, [userId, isInitialSyncComplete, dataLoadFailed, isPlatformAdmin, owner, venues.length]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!userId || !isInitialSyncComplete) return;
    // A tela de "login realizado" só sai quando já se sabe qual tela mostrar (sistema ou boas-vindas): sem piscar
    if (dataLoadFailed || isPlatformAdmin || !isSupabaseConfigured || !/^\/(admin.*)?$/.test(window.location.pathname)) { rememberOnboarding(false); signalAccountReady(); return; }
    let cancelled = false;
    void (async () => {
      let finished = false;
      try { finished = window.sessionStorage.getItem(DONE_KEY) === userId; } catch { /* sem armazenamento */ }
      const { data: pending, error } = await supabase.rpc('f5_tour_pending');
      if (cancelled) return;
      if (error || !pending) { rememberOnboarding(false); signalAccountReady(); return; }
      if (finished) {
        try { window.sessionStorage.removeItem(DONE_KEY); } catch { /* sem armazenamento */ }
        await completeFirstAccess();
        updateCurrentUserProfile({ isFirstAccess: false });
        rememberOnboarding(false);
        signalAccountReady();
        return;
      }
      rememberOnboarding(true);
      // No celular: primeiro a recomendação do computador (QR Code); quem fica no celular instala o app e vê as boas-vindas, sem passeio.
      if (isMobileDevice()) {
        const { data: st } = await supabase.rpc('f5_tour_state');
        if (cancelled) return;
        const pwa = (st as { pwa_install?: string | null } | null)?.pwa_install || null;
        const dev = (st as { tour_device?: string | null } | null)?.tour_device || null;
        // Primeiro a recomendação do computador; só quem escolhe continuar no celular passa a instalar o app
        if (dev === 'computer') { setGate('waiting'); signalAccountReady(); return; }
        if (!dev) { setGate('device'); signalAccountReady(); return; }
        if (!pwa && isStandalone()) { void supabase.rpc('f5_pwa_install_set', { p_value: 'done' }).then(); }
        else if (!pwa) { setGate('install'); signalAccountReady(); return; }
      }
      setWelcome(true);
      signalAccountReady();
    })();
    return () => { cancelled = true; };
  }, [userId, isInitialSyncComplete, dataLoadFailed, isPlatformAdmin]); // eslint-disable-line react-hooks/exhaustive-deps

  const afterInstall = (value: 'done' | 'skipped') => { void supabase.rpc('f5_pwa_install_set', { p_value: value }).then(); setGate(null); setWelcome(true); };
  const pickDevice = (value: 'computer' | 'phone') => {
    void supabase.rpc('f5_tour_device_set', { p_value: value }).then();
    if (value === 'computer') { setGate('waiting'); return; }
    void supabase.rpc('f5_tour_state').then(({ data }) => {
      const pwa = (data as { pwa_install?: string | null } | null)?.pwa_install || null;
      if (!pwa && !isStandalone()) setGate('install'); else { setGate(null); setWelcome(true); }
    });
  };
  useEffect(() => { setOnboardingActive(welcome || !!gate); return () => setOnboardingActive(false); }, [welcome, gate]);
  if (gate && userId) {
    return (
      <div className="ob-overlay">
        {gate === 'install'
          ? <InstallAppStep onDone={() => afterInstall('done')} onSkip={() => afterInstall('skipped')} />
          : <DeviceChoice waiting={gate === 'waiting'} onComputer={() => pickDevice('computer')} onPhone={() => pickDevice('phone')} />}
      </div>
    );
  }
  if (!welcome || !userId) return null;
  const venue = venues[0];

  const goToTour = (name: string, company: string) => {
    // No celular não há passeio (ele é só para o computador): a pessoa entra direto e o tutorial já conta como visto.
    if (isMobileDevice()) {
      void completeFirstAccess();
      updateCurrentUserProfile({ isFirstAccess: false });
      rememberOnboarding(false);
      setWelcome(false); setSaving(false);
      return;
    }
    try {
      window.sessionStorage.setItem(TOUR_CTX_KEY, JSON.stringify({ userId, name, company, role: currentUser?.role, theme }));
    } catch { setWelcome(false); return; } // sem armazenamento não há como voltar do passeio
    window.location.assign(`${window.location.pathname}?demo=tour`);
  };

  const finish = async (save: () => Promise<void>, name: string, company: string) => {
    setSaving(true);
    try { await save(); } catch { toast.error('Não foi possível salvar tudo. Você pode completar depois em Configurações.'); }
    goToTour(name, company);
  };

  return (
    <div className="ob-overlay">
      {saving && <div role="status" style={{ position: 'fixed', inset: 0, zIndex: 5, display: 'grid', placeItems: 'center', background: 'rgba(7,11,19,0.85)', color: '#fff', fontWeight: 800 }}>Salvando o seu cadastro...</div>}
      {owner
        ? <OnboardingWizard
          initial={{ name: currentUser?.name || '', company: venue?.name || '', address: venue?.address || '', email: venue?.email || '', tagline: venue?.tagline || '', description: venue?.description || '' }}
          onFinish={r => void finish(() => saveOwnerAnswers(r, {
            userId, venue, updateVenue,
            emptyFunnel: funnels.find(f => !f.isPostSale && !f.parentFunnelId && (!f.venueId || f.venueId === 'all' || f.venueId === venue?.id) && !leads.some(l => l.funnelId === f.id)),
          }), r.name, r.company)} />
        : <CollaboratorWelcome name={currentUser?.name || ''} unitName={venue?.name || 'seu negócio'} roleLabel={ROLE_LABEL[String(currentUser?.role)] || 'Colaborador'} hasPhoto={Boolean(currentUser?.avatarUrl)}
          onFinish={photo => void finish(() => saveCollaboratorPhoto(userId, photo || ''), currentUser?.name || '', venue?.name || '')} />}
    </div>
  );
};

/** Para rever: ?demo=tour (dono) ou ?demo=tour&papel=colaborador. ?demo=onboarding e ?demo=colaborador mostram também as boas-vindas. */
const OnboardingLayer: React.FC = () => {
  const demo = demoParam();
  if (demo === 'tour') return <Sandbox variant={isTourCollaborator(readTourContext()) ? 'collaborator' : 'owner'} welcome={false} />;
  if (demo === 'onboarding' || demo === 'colaborador') return <Sandbox variant={demo === 'colaborador' ? 'collaborator' : 'owner'} welcome />;
  return demo ? null : <FirstAccess />;
};

export default OnboardingLayer;
