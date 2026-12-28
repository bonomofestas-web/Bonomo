// Cadastro de um novo negócio, uma pergunta por vez, na área de conteúdo. Vale para qualquer tipo de negócio.
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import { askUpgrade } from '../../../utils/upgrade';
import { maskPhoneInput } from '../../../utils/phoneFormatter';
import { VENUE_CALENDAR_PALETTE } from '../../../utils/venueColors';
import { ImageUploadField } from '../ImageUploadField';

/**
 * Enquanto há cadastro em andamento, um clique fora desta área (menu, abas, topo) pergunta antes.
 * Confirmado, o cadastro é cancelado e o clique segue para onde a pessoa queria ir.
 */
const useLeaveGuard = (root: React.RefObject<HTMLDivElement | null>, dirty: boolean, leave: () => void) => {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  const bypass = useRef(false);
  useEffect(() => {
    if (!dirty) return;
    const click = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (bypass.current || !el.isConnected || root.current?.contains(el) || el.closest('[role="dialog"], [role="listbox"], [data-sonner-toaster]')) return;
      e.preventDefault();
      e.stopPropagation();
      setTarget(el.closest<HTMLElement>('button, a, [role="button"], [role="tab"]') || el);
    };
    const unload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    document.addEventListener('click', click, true);
    window.addEventListener('beforeunload', unload);
    return () => { document.removeEventListener('click', click, true); window.removeEventListener('beforeunload', unload); };
  }, [dirty, root]);
  const confirm = () => {
    const el = target;
    bypass.current = true;
    setTarget(null);
    el?.click();
    leave();
  };
  return { asking: Boolean(target), confirm, stay: () => setTarget(null), ask: () => setTarget(root.current) };
};

const input: React.CSSProperties = { width: '100%', boxSizing: 'border-box', background: 'transparent', border: 'none', borderBottom: '2px solid var(--adm-border)', outline: 'none', color: 'var(--adm-text-title)', fontSize: '1.35rem', fontWeight: 700, padding: '10px 0', fontFamily: 'inherit' };
const primary: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 8, border: 'none', borderRadius: 10, background: 'var(--adm-accent)', color: '#fff', fontWeight: 800, fontSize: '0.9rem', padding: '12px 22px', cursor: 'pointer', fontFamily: 'inherit' };
const ghost: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 6, border: 'none', background: 'none', color: 'var(--adm-text-muted)', fontWeight: 800, fontSize: '0.84rem', cursor: 'pointer', padding: 0, fontFamily: 'inherit' };
const small: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 2, fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-muted)' };

export const NewBusinessWizard: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { addVenue, venues, entitlements, currentUser } = useAdminState();
  const [step, setStep] = useState(0);
  const [data, setData] = useState({ name: '', tagline: '', description: '', color: '', logo: '', cover: '', address: '', whatsapp: '', phone: '', email: '' });
  const [uploading, setUploading] = useState(false);
  const set = (patch: Partial<typeof data>) => setData(d => ({ ...d, ...patch }));
  const root = useRef<HTMLDivElement>(null);
  const dirty = Object.values(data).some(Boolean) || step > 0;
  const guard = useLeaveGuard(root, dirty, onClose);

  // sem vaga de negócio no plano, nem começa
  useEffect(() => {
    const limit = entitlements?.limits?.venues;
    if (typeof limit === 'number' && (venues || []).length > 0 && (venues || []).length >= limit && !currentUser?.isDev) { askUpgrade('venues'); onClose(); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const steps: Array<{ title: string; hint: string; body: React.ReactNode; answered: boolean }> = [
    { title: 'Qual é o nome do negócio?', hint: 'Como os seus clientes conhecem.', answered: Boolean(data.name.trim()),
      body: <input autoFocus style={input} value={data.name} maxLength={80} placeholder="Nome do negócio" onChange={e => set({ name: e.target.value })} /> },
    { title: 'O que ele faz?', hint: 'Uma frase curta e, se quiser, uma descrição. Aparecem na apresentação do negócio.', answered: Boolean(data.tagline || data.description),
      body: <>
        <input autoFocus style={input} value={data.tagline} maxLength={120} placeholder="Frase de apresentação" onChange={e => set({ tagline: e.target.value })} />
        <textarea style={{ ...input, fontSize: '0.95rem', fontWeight: 500, resize: 'vertical' }} rows={3} value={data.description} placeholder="O que o negócio faz e para quem" onChange={e => set({ description: e.target.value })} />
      </> },
    { title: 'Qual é a cor dele?', hint: 'Funis, conversas, tarefas e agenda deste negócio aparecem com ela.', answered: Boolean(data.color),
      body: (
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          {VENUE_CALENDAR_PALETTE.map(c => (
            <button key={c} type="button" aria-label={`Cor ${c}`} aria-pressed={data.color === c} onClick={() => set({ color: c })} style={{ width: 44, height: 44, borderRadius: '50%', background: c, cursor: 'pointer', border: data.color === c ? '4px solid var(--adm-text-title)' : '4px solid transparent', display: 'grid', placeItems: 'center', color: '#fff' }}>{data.color === c && <Check size={18} />}</button>
          ))}
          <input type="color" aria-label="Outra cor" value={data.color || VENUE_CALENDAR_PALETTE[0]} onChange={e => set({ color: e.target.value })} style={{ width: 46, height: 46, border: 'none', background: 'none', padding: 0, cursor: 'pointer' }} />
        </div>
      ) },
    { title: 'Tem logo e foto?', hint: 'A logo com fundo transparente fica melhor. A foto vira a capa do negócio.', answered: Boolean(data.logo || data.cover),
      body: (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
          <ImageUploadField value={data.logo} onChange={logo => set({ logo })} onUploadingChange={setUploading} label="Logo" aspectRatio="1:1" folder="venues" />
          <ImageUploadField value={data.cover} onChange={cover => set({ cover })} onUploadingChange={setUploading} label="Foto de capa" aspectRatio="16:9" folder="venues" />
        </div>
      ) },
    { title: 'Onde ele fica?', hint: 'O mapa é montado a partir do endereço.', answered: Boolean(data.address),
      body: <input autoFocus style={input} value={data.address} placeholder="Rua, número, bairro e cidade" onChange={e => set({ address: e.target.value })} /> },
    { title: 'Como falam com ele?', hint: 'Os contatos comerciais deste negócio.', answered: Boolean(data.whatsapp || data.phone || data.email),
      body: <>
        <label style={small}>WhatsApp<input autoFocus type="tel" style={input} value={data.whatsapp} placeholder="(21) 99999-9999" onChange={e => set({ whatsapp: maskPhoneInput(e.target.value) })} /></label>
        <label style={small}>Telefone<input type="tel" style={input} value={data.phone} placeholder="(21) 3456-7890" onChange={e => set({ phone: maskPhoneInput(e.target.value) })} /></label>
        <label style={small}>E-mail<input type="email" style={input} value={data.email} placeholder="contato@empresa.com.br" onChange={e => set({ email: e.target.value })} /></label>
      </> },
  ];
  const current = steps[step];
  const last = step === steps.length - 1;
  const canGo = !uploading && (step > 0 || Boolean(data.name.trim()));

  const create = () => {
    const address = data.address.trim();
    const place = encodeURIComponent(`${data.name.trim()} ${address}`);
    addVenue({
      name: data.name.trim(), tagline: data.tagline.trim(), description: data.description.trim(), address,
      phone: data.phone || undefined, whatsappNumber: data.whatsapp || undefined, email: data.email.trim() || undefined,
      googleMapsLink: address ? `https://maps.google.com/?q=${place}` : '', wazeLink: address ? `https://waze.com/ul?q=${place}` : '',
      googleMapsEmbedUrl: address ? `https://maps.google.com/maps?q=${encodeURIComponent(address)}&t=&z=15&ie=UTF8&iwloc=&output=embed` : '',
      yearsInBusiness: 0, eventsCompleted: 0, guestsDelighted: 0, experienceText: '',
      logoUrl: data.logo || undefined, bannerImageUrl: data.cover, ballroomImageUrl: data.cover, calendarColor: data.color || undefined,
      defaultDressCode: 'Traje Passeio Completo / Gala', primaryColor: data.color || '#D4AF37', secondaryColor: '#E8B4B8', accentColor: '#F59E0B', glowColor: 'rgba(212, 175, 55, 0.4)', fontFamily: "'Plus Jakarta Sans', sans-serif",
    });
    onClose();
  };
  const next = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canGo) return;
    if (last) create(); else setStep(step + 1);
  };

  return (
    <div ref={root} style={{ flex: 1, width: '100%', maxWidth: 720, margin: '0 auto', boxSizing: 'border-box', padding: '32px 24px 60px', display: 'flex', flexDirection: 'column', gap: 28 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <div role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={step + 1} style={{ flex: 1, height: 6, borderRadius: 99, background: 'var(--adm-border)', overflow: 'hidden' }}>
          <div style={{ width: `${((step + 1) / steps.length) * 100}%`, height: '100%', background: 'var(--adm-accent)', transition: 'width 0.25s ease' }} />
        </div>
        <span style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-muted)' }}>{step + 1} de {steps.length}</span>
        <button type="button" aria-label="Cancelar cadastro" style={ghost} onClick={() => (dirty ? guard.ask() : onClose())}><X size={18} /></button>
      </div>

      <form key={step} onSubmit={next} style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 18, animation: 'fadeIn 0.25s ease-out' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.7rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{current.title}</h2>
          <p style={{ margin: '6px 0 0', fontSize: '0.9rem', color: 'var(--adm-text-muted)' }}>{current.hint}</p>
        </div>
        {current.body}
        <div style={{ display: 'flex', alignItems: 'center', gap: 18, marginTop: 8, flexWrap: 'wrap' }}>
          <button type="submit" disabled={!canGo} style={{ ...primary, opacity: canGo ? 1 : 0.5 }}>
            {uploading ? 'Enviando imagem...' : last ? 'Criar negócio' : step > 0 && !current.answered ? 'Pular' : 'Continuar'} <ArrowRight size={16} />
          </button>
          {step > 0 && <button type="button" style={ghost} onClick={() => setStep(step - 1)}><ArrowLeft size={15} /> Voltar</button>}
        </div>
      </form>

      {guard.asking && createPortal(
        <div style={{ position: 'fixed', inset: 0, zIndex: 100001, background: 'rgba(2,6,23,0.6)', display: 'grid', placeItems: 'center', padding: 16 }}>
          <div role="dialog" aria-modal="true" aria-label="Sair do cadastro" style={{ width: '100%', maxWidth: 420, background: 'var(--adm-bg-card)', border: '1px solid var(--adm-border)', borderRadius: 16, padding: 22, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <strong style={{ fontSize: '1.05rem', color: 'var(--adm-text-title)' }}>Sair desta tela?</strong>
            <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--adm-text-muted)' }}>O cadastro do novo negócio será cancelado e o que você preencheu não será salvo.</p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 14, alignItems: 'center' }}>
              <button type="button" style={ghost} onClick={guard.stay}>Continuar cadastrando</button>
              <button type="button" style={{ ...primary, background: '#DC2626', padding: '10px 16px', fontSize: '0.82rem' }} onClick={guard.confirm}>Sim, sair</button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
};
