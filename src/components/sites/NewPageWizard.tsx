// Criar página em etapas: negócio, endereço e estilo (com a prévia do site de verdade).
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Check, Loader2, Monitor, Smartphone, X } from 'lucide-react';
import { toast } from 'sonner';
import { landingService, slugify, type LandingPage } from '../../services/landingService';
import { SITE_DOMAIN, siteAddress } from './address';
import { SlugStatus, useSlugStatus } from './SlugStatus';
import { templatesFor, type Brand } from './blocks';
import { SmartVenueLogo } from '../common/SmartVenueLogo';
import { Thumb } from './Thumb';
import type { PageContent } from './model';

export interface WizardVenue { id: string; name: string; logoUrl?: string; logoBackground?: string; brand: Brand }
interface Props {
  masterId: string; venues: WizardVenue[]; initialVenueId: string | null; events: boolean; pages: LandingPage[]; sites: Record<string, string>; limit: number | null;
  onClose: () => void; onCreated: (page: LandingPage, content: PageContent, slug: string) => void;
}

const STEPS = ['Negócio', 'Endereço', 'Estilo'];
const choice = (on: boolean): React.CSSProperties => ({ border: `2px solid ${on ? 'var(--adm-accent)' : 'var(--adm-border)'}`, background: on ? 'var(--adm-accent-bg)' : 'var(--adm-bg-card)', borderRadius: 14, cursor: 'pointer', fontFamily: 'inherit', color: 'var(--adm-text-title)' });

export const VenueLogo: React.FC<{ venue: WizardVenue; size: number }> = ({ venue, size }) => (venue.logoUrl
  ? <SmartVenueLogo src={venue.logoUrl} alt={venue.name} background={venue.logoBackground as 'auto' | 'dark' | 'light' | undefined} size={size} borderRadius={size / 4} />
  : <span style={{ width: size, height: size, borderRadius: size / 4, display: 'grid', placeItems: 'center', background: 'var(--adm-accent)', color: '#fff', fontWeight: 800, fontSize: size / 2.4, flexShrink: 0 }}>{venue.name.slice(0, 1).toUpperCase()}</span>);

export const NewPageWizard: React.FC<Props> = ({ masterId, venues, initialVenueId, events, pages, sites, limit, onClose, onCreated }) => {
  const count = (id: string) => pages.filter(p => p.venueId === id).length;
  const full = (id: string) => limit !== null && count(id) >= limit;
  // quem já escolheu o negócio na tela anterior começa no endereço (dá para voltar)
  const [step, setStep] = useState(() => (initialVenueId && !full(initialVenueId) ? 1 : 0));
  const [venueId, setVenueId] = useState(() => (initialVenueId && !full(initialVenueId) ? initialVenueId : venues.find(v => !full(v.id))?.id || ''));
  const [slug, setSlug] = useState('');
  const [path, setPath] = useState('');
  const [name, setName] = useState('');
  const [templateId, setTemplateId] = useState(() => templatesFor(events)[0].id);
  const [color, setColor] = useState('');
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [busy, setBusy] = useState(false);
  const [height, setHeight] = useState(window.innerHeight);

  const venue = venues.find(v => v.id === venueId);
  const hasHome = pages.some(p => p.venueId === venueId && p.path === '');
  const saved = sites[venueId] || '';
  const cleanSlug = slug.replace(/-+$/, '');
  const cleanPath = path.replace(/-+$/, '');
  const status = useSlugStatus(cleanSlug !== saved ? cleanSlug : '', venueId);
  const slugOk = cleanSlug.length >= 3 && (cleanSlug === saved || status === 'free');
  const pathTaken = pages.some(p => p.venueId === venueId && p.path === cleanPath);
  const templates = useMemo(() => templatesFor(events), [events]);
  const template = templates.find(t => t.id === templateId) || templates[0];
  const primary = color && template.colors.includes(color) ? color : template.colors[0];

  // os estilos são montados com os dados do negócio escolhido
  const previews = useMemo(() => (venue ? templates.map(t => ({ t, content: t.make(t.colors[0], venue.brand) })) : []), [venueId]);
  const current = useMemo(() => (venue ? template.make(primary, venue.brand) : null), [venueId, templateId, primary]);

  useEffect(() => {
    const onResize = () => setHeight(window.innerHeight);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  // ao escolher o negócio, o endereço já vem preenchido com uma opção livre
  useEffect(() => {
    if (!venueId) return;
    setName(venues.find(v => v.id === venueId)?.name || '');
    setPath(pages.some(p => p.venueId === venueId && p.path === '') ? 'promocao' : '');
    setSlug(sites[venueId] || '');
    if (!sites[venueId]) void landingService.suggestSlug(venueId).then(setSlug).catch(() => toast.error('Não foi possível sugerir um endereço.'));
  }, [venueId]);

  const create = async () => {
    if (!venue || !current) return;
    setBusy(true);
    try {
      const address = cleanSlug === saved ? saved : await landingService.setSiteSlug(venueId, cleanSlug);
      const content: PageContent = { ...current, settings: { ...current.settings, title: name.trim().slice(0, 70) } };
      const page = await landingService.create(masterId, venueId, name.trim(), cleanPath, content);
      onCreated(page, content, address);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível criar a página.');
      setBusy(false);
    }
  };

  const ready = [Boolean(venueId), slugOk && !pathTaken && (!hasHome || !!cleanPath), Boolean(name.trim())][step];
  const title = ['De qual negócio é a página?', 'Qual vai ser o endereço?', 'Escolha o estilo'][step];

  return createPortal(
    <div className="f5b" role="dialog" aria-modal="true" aria-label="Nova página" style={{ zIndex: 4500 }}>
      <div className="f5b-top">
        <strong style={{ color: 'var(--adm-text-title)' }}>Nova página</strong>
        <div className="f5b-row" style={{ margin: '0 auto', gap: 14 }}>
          {STEPS.map((label, i) => (
            <span key={label} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 800, color: i === step ? 'var(--adm-text-title)' : 'var(--adm-text-muted)' }}>
              <span style={{ width: 22, height: 22, borderRadius: '50%', display: 'grid', placeItems: 'center', fontSize: '0.7rem', background: i <= step ? 'var(--adm-accent)' : 'var(--adm-border)', color: '#fff' }}>{i < step ? <Check size={12} /> : i + 1}</span>
              {label}
            </span>
          ))}
        </div>
        <button type="button" className="f5b-btn" aria-label="Fechar" onClick={onClose}><X size={15} /></button>
      </div>

      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 20 }}>
        <div style={{ maxWidth: step === 2 ? 1400 : 760, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 18 }}>
          <h2 style={{ margin: 0, textAlign: step === 2 ? 'left' : 'center', fontSize: '1.3rem', color: 'var(--adm-text-title)' }}>{title}</h2>

          {step === 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 12 }}>
              {venues.map(v => (
                <button key={v.id} type="button" disabled={full(v.id)} aria-pressed={venueId === v.id} onClick={() => setVenueId(v.id)} style={{ ...choice(venueId === v.id), padding: 18, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, opacity: full(v.id) ? 0.45 : 1 }}>
                  <VenueLogo venue={v} size={72} />
                  <strong>{v.name}</strong>
                  <span style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)' }}>{full(v.id) ? 'Limite de páginas atingido' : count(v.id) ? `${count(v.id)} página(s)` : 'Ainda sem página'}</span>
                </button>
              ))}
            </div>
          )}

          {step === 1 && venue && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16, alignItems: 'center' }}>
              <div style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, background: 'var(--adm-bg-input)', border: '2px solid var(--adm-border)', borderRadius: 14, padding: '6px 16px', fontSize: '1.05rem' }}>
                <input aria-label="Nome no endereço" value={slug} maxLength={40} autoFocus onChange={e => setSlug(slugify(e.target.value))} placeholder="suaempresa"
                  style={{ flex: 1, minWidth: 0, textAlign: 'right', background: 'transparent', border: 'none', outline: 'none', color: 'var(--adm-text-title)', fontFamily: 'inherit', fontSize: '1.15rem', fontWeight: 800, padding: '10px 0' }} />
                <span style={{ color: 'var(--adm-text-muted)', whiteSpace: 'nowrap' }}>.{SITE_DOMAIN}</span>
              </div>
              <div style={{ minHeight: 20, fontWeight: 700 }}>
                {cleanSlug && cleanSlug === saved ? <span style={{ color: 'var(--adm-text-muted)' }}>Endereço atual deste negócio</span> : <SlugStatus status={status} />}
              </div>
              {saved && cleanSlug !== saved && <span style={{ color: '#F59E0B', fontWeight: 700 }}>Ao trocar o endereço, os links já divulgados deixam de funcionar.</span>}
              {hasHome && (
                <label className="f5b-field" style={{ width: '100%' }}>
                  Este negócio já tem a página inicial. Qual o caminho desta nova página?
                  <input className="f5b-input" value={path} maxLength={40} onChange={e => setPath(slugify(e.target.value))} />
                  {pathTaken && <span style={{ color: '#EF4444' }}>Já existe uma página neste caminho.</span>}
                </label>
              )}
              {cleanSlug && <div style={{ padding: '10px 16px', borderRadius: 10, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)' }}>Sua página ficará em <strong style={{ color: 'var(--adm-text-title)' }}>{siteAddress(cleanSlug, cleanPath)}</strong></div>}
            </div>
          )}

          {step === 2 && venue && current && (
            <div style={{ display: 'flex', gap: 18, alignItems: 'flex-start', flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 260px', maxWidth: 320, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, maxHeight: Math.max(360, height - 250), overflowY: 'auto', alignContent: 'start' }}>
                {previews.map(({ t, content }) => (
                  <button key={t.id} type="button" aria-pressed={templateId === t.id} onClick={() => { setTemplateId(t.id); setColor(''); }} style={{ ...choice(templateId === t.id), padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                    {content.nodes.length ? <Thumb content={content} height={130} /> : <div style={{ height: 130, display: 'grid', placeItems: 'center', color: 'var(--adm-text-muted)' }}>Vazia</div>}
                    <strong style={{ padding: '8px 6px', width: '100%' }}>{t.label}</strong>
                  </button>
                ))}
              </div>
              <div style={{ flex: '3 1 560px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="f5b-row" style={{ gap: 12 }}>
                  <div style={{ flex: 1, minWidth: 180 }}>
                    <strong style={{ color: 'var(--adm-text-title)', fontSize: '1rem' }}>{template.label}</strong>
                    <div style={{ color: 'var(--adm-text-muted)' }}>{template.hint}</div>
                  </div>
                  {template.colors.length > 1 && template.colors.map(c => <button key={c} type="button" aria-label={`Cor ${c}`} aria-pressed={primary === c} onClick={() => setColor(c)} style={{ width: 28, height: 28, borderRadius: '50%', background: c, border: primary === c ? '3px solid var(--adm-text-title)' : '2px solid var(--adm-border)', cursor: 'pointer' }} />)}
                  <button type="button" className="f5b-btn" aria-label="Computador" aria-pressed={device === 'desktop'} onClick={() => setDevice('desktop')}><Monitor size={15} /></button>
                  <button type="button" className="f5b-btn" aria-label="Celular" aria-pressed={device === 'mobile'} onClick={() => setDevice('mobile')}><Smartphone size={15} /></button>
                </div>
                <div style={{ width: '100%', maxWidth: device === 'mobile' ? 390 : undefined, margin: '0 auto', borderRadius: 14, overflow: 'hidden', border: '1px solid var(--adm-border)', boxShadow: '0 20px 50px rgba(2,6,23,0.35)' }}>
                  {current.nodes.length ? <Thumb content={current} device={device} height={Math.max(360, height - 340)} scroll /> : <div style={{ height: Math.max(360, height - 340), display: 'grid', placeItems: 'center', background: '#fff', color: '#64748B' }}>Página em branco</div>}
                </div>
                <label className="f5b-field">Nome da página (só você vê)<input className="f5b-input" value={name} maxLength={80} onChange={e => setName(e.target.value)} /></label>
                {!venue.brand.formSlug && <span style={{ color: '#F59E0B', fontWeight: 700 }}>Este negócio ainda não tem formulário em Origens. A página nasce com o lugar dele reservado.</span>}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="f5b-top" style={{ borderTop: '1px solid var(--adm-border)', borderBottom: 'none', justifyContent: 'space-between' }}>
        <button type="button" className="f5b-btn" onClick={() => (step ? setStep(step - 1) : onClose())}><ArrowLeft size={14} /> {step ? 'Voltar' : 'Cancelar'}</button>
        {step < 2
          ? <button type="button" className="f5b-btn is-primary" disabled={!ready} onClick={() => setStep(step + 1)}>Próximo <ArrowRight size={14} /></button>
          : <button type="button" className="f5b-btn is-primary" disabled={!ready || busy} onClick={() => void create()}>{busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Usar este estilo e editar</button>}
      </div>
    </div>,
    document.body,
  );
};
