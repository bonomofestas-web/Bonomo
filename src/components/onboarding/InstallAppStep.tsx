import React, { useState } from 'react';
import { Check, Download, Smartphone } from 'lucide-react';
import { browserOf, canPromptInstall, platformOf, promptInstall } from '../../utils/pwa';

/** Missão "coloque o F5 na tela inicial": passo a passo do aparelho; a pessoa marca que instalou ou deixa para depois. */
export const InstallAppStep: React.FC<{ onDone: () => void; onSkip: () => void }> = ({ onDone, onSkip }) => {
  const platform = platformOf();
  const [busy, setBusy] = useState(false);
  const install = async () => { setBusy(true); const ok = await promptInstall(); setBusy(false); if (ok) onDone(); };
  const browser = browserOf();
  const name = { safari: 'Safari', chrome: 'Chrome', samsung: 'Samsung Internet', firefox: 'Firefox', edge: 'Edge', inapp: 'este aplicativo', other: 'seu navegador' }[browser];
  let steps: string[];
  if (browser === 'inapp') steps = ['Este link foi aberto dentro de outro aplicativo, que não permite instalar.', platform === 'ios' ? 'Toque nos três pontinhos (ou no ícone de bússola) e escolha "Abrir no Safari".' : 'Toque nos três pontinhos e escolha "Abrir no navegador" ou "Abrir no Chrome".', 'Depois, siga o passo a passo de instalação que vai aparecer aqui.'];
  else if (platform === 'ios' && browser === 'safari') steps = ['Toque nos três pontinhos (...) que ficam no canto da barra inferior, ao lado do endereço do site. O último pontinho é menor.', 'No menu que abrir, toque em "Compartilhar".', 'Escolha "Adicionar à Tela de Início" e toque em "Adicionar".'];
  else if (platform === 'ios') steps = [browser === 'chrome' ? 'No Chrome, toque no ícone de compartilhar (quadrado com seta para cima) na barra de endereço, ou nos três pontinhos (...).' : `No ${name}, toque no ícone de compartilhar ou nos três pontinhos (...) da barra do navegador.`, 'Escolha "Adicionar à Tela de Início".', 'Toque em "Adicionar". Se não achar a opção, abra este link no Safari.'];
  else if (browser === 'samsung') steps = ['Toque no menu (três linhas) na barra inferior.', 'Escolha "Adicionar página a" e depois "Tela inicial".', 'Confirme. O ícone do F5 aparece na sua tela.'];
  else if (browser === 'firefox') steps = ['Toque nos três pontinhos (⋮) do Firefox.', 'Escolha "Instalar" ou "Adicionar à tela inicial".', 'Confirme. O ícone do F5 aparece na sua tela.'];
  else steps = [`No ${name}, toque nos três pontinhos (⋮) no canto da tela.`, 'Escolha "Instalar app" ou "Adicionar à tela inicial".', 'Confirme. O ícone do F5 aparece na sua tela.'];
  return (
    <div className="ob-wiz" style={{ maxWidth: 520, margin: '0 auto', padding: 'max(24px, env(safe-area-inset-top)) 20px max(24px, env(safe-area-inset-bottom))', minHeight: '100svh', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 16 }}>
      <div className="ob-num"><Smartphone size={18} /> Primeira missão</div>
      <h1 className="ob-title" style={{ fontSize: '1.7rem', margin: 0 }}>Coloque o F5 na tela inicial do seu celular</h1>
      <p className="ob-sub" style={{ margin: 0, fontSize: '.98rem' }}>Assim ele abre como um aplicativo de verdade, em tela cheia. Ao abrir o app instalado, você vai precisar entrar de novo, e o tutorial recomeça.</p>
      {platform === 'android' && canPromptInstall() && (
        <button type="button" className="ob-btn" disabled={busy} onClick={() => void install()}><Download size={16} /> Instalar agora</button>
      )}
      <ol style={{ margin: 0, paddingLeft: 20, color: 'var(--text, #cbd5e1)', lineHeight: 1.6, fontSize: '.95rem', display: 'flex', flexDirection: 'column', gap: 6 }}>
        {steps.map((t, i) => <li key={i}>{t}</li>)}
      </ol>
      <button type="button" className="ob-btn" style={{ minHeight: 54, fontSize: '1.05rem', width: '100%' }} onClick={onDone}><Check size={18} /> Já instalei</button>
      <button type="button" onClick={onSkip} style={{ alignSelf: 'center', background: 'none', border: 'none', color: 'rgba(255,255,255,.3)', fontSize: '.74rem', textDecoration: 'underline', cursor: 'pointer', padding: 12, minHeight: 44, fontFamily: 'inherit' }}>Fazer depois</button>
    </div>
  );
};
export default InstallAppStep;
