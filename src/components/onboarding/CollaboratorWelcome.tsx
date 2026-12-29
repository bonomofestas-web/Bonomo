import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Camera, Check } from 'lucide-react';
import './onboarding.css';

/** Primeiro acesso de quem foi convidado para uma unidade: boas-vindas, foto e visão do que faz ali. */
export const CollaboratorWelcome: React.FC<{ name: string; unitName: string; roleLabel: string; hasPhoto?: boolean; onFinish: (photo?: string) => void }> = ({ name, unitName, roleLabel, hasPhoto, onFinish }) => {
  const [step, setStep] = useState(0);
  const [photo, setPhoto] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  const first = name.trim().split(/\s+/)[0] || '';
  // quem já tem conta chega com a própria foto: o passo da foto não aparece
  const [steps] = useState<Array<'hello' | 'photo' | 'tour'>>(() => (hasPhoto ? ['hello', 'tour'] : ['hello', 'photo', 'tour']));
  const current = steps[step];
  const next = () => (step >= steps.length - 1 ? onFinish(photo) : setStep(s => s + 1));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); next(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="ob">
      <div className="ob-glow" />
      <div className="ob-wiz">
        <div className="ob-top">
          <div className="ob-bar"><i style={{ width: `${((step + 1) / steps.length) * 100}%` }} /></div>
          <div className="ob-head"><img src="/f5_logo.webp" alt="F5 System" /><span>{step + 1} de {steps.length}</span></div>
        </div>
        <div className="ob-stage">
          <div className="ob-q" key={step}>
            {current === 'hello' && (<>
              <h1 className="ob-title">Olá, {first}. Você agora faz parte da <em>{unitName}</em></h1>
              <p className="ob-sub">Você foi convidado para trabalhar neste negócio como <b style={{ color: '#fff' }}>{roleLabel}</b>. Vamos deixar o seu espaço pronto em um minuto.</p>
              <button type="button" className="ob-btn" onClick={next}>Vamos começar <ArrowRight size={18} /></button>
            </>)}
            {current === 'photo' && (<>
              <h2 className="ob-title">Quer colocar uma foto, {first}?</h2>
              <p className="ob-sub">Ela aparece para a equipe nas conversas, tarefas e agendamentos. Você pode pular e trocar depois.</p>
              <div className="ob-photo">
                <div className="ob-avatar">{photo ? <img src={photo} alt="" /> : <Camera size={34} />}</div>
                <button type="button" className="ob-btn ghost" onClick={() => ref.current?.click()}><Camera size={16} /> {photo ? 'Trocar foto' : 'Escolher foto'}</button>
                <input ref={ref} type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; if (f && f.type.startsWith('image/')) setPhoto(URL.createObjectURL(f)); }} />
              </div>
              <div className="ob-ok"><button type="button" className="ob-btn" onClick={next}>{photo ? 'OK' : 'Pular por agora'} <Check size={18} /></button><span className="ob-hint">pressione <kbd>Enter</kbd></span></div>
            </>)}
            {current === 'tour' && (<>
              <h2 className="ob-title">O que você vai encontrar aqui</h2>
              <p className="ob-sub">Um passeio rápido pelas telas que você mais vai usar. Você pode pular quando quiser.</p>
              <div className="ob-opts">
                {[['Seus leads e conversas', 'Os clientes do negócio em um pipeline, com o WhatsApp ao lado.'], ['Sua agenda e tarefas', 'O que fazer hoje e os compromissos com os clientes.'], ['Sua equipe', 'Quem está no negócio e o que cada um está fazendo.']].map(([t, d]) => (
                  <div key={t} className="ob-opt" style={{ cursor: 'default' }}><span className="ob-key"><Check size={14} /></span><span>{t}<small>{d}</small></span></div>
                ))}
              </div>
              <div className="ob-ok"><button type="button" className="ob-btn" onClick={next}>Ver o sistema <ArrowRight size={18} /></button></div>
            </>)}
          </div>
        </div>
      </div>
    </div>
  );
};

export default CollaboratorWelcome;
