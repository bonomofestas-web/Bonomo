import React, { useState } from 'react';
import { X, Copy, Check, Code, ExternalLink, Lightbulb, Bot, Link as LinkIcon } from 'lucide-react';
import type { Source } from '../../types/sources';
import { buildEmbedHtml, buildAgentSpec } from '../../utils/formSource';

type CopyKind = 'url' | 'iframe' | 'html' | 'agent';

const Hint: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)', lineHeight: '1.45', display: 'flex', alignItems: 'flex-start', gap: '6px' }}>
    <Lightbulb size={14} color="var(--adm-accent)" style={{ flexShrink: 0, marginTop: '2px' }} />
    <span>{children}</span>
  </div>
);

interface AdminSourceEmbedModalProps {
  isOpen: boolean;
  onClose: () => void;
  source: Source | null;
}

export const AdminSourceEmbedModal: React.FC<AdminSourceEmbedModalProps> = ({
  isOpen,
  onClose,
  source,
}) => {
  const [copiedType, setCopiedType] = useState<CopyKind | null>(null);
  const isConv = (source?.configuration as any)?.mode === 'conversation';
  const [tab, setTab] = useState<'html' | 'agent' | 'link'>('link');

  if (!isOpen || !source) return null;

  const baseUrl = typeof window !== 'undefined' ? window.location.origin : 'https://sistemaf5.com.br';
  const isForm = source.type !== 'tracking_link';
  const publicUrl = !isForm
    ? `${baseUrl}/r/${source.slug || source.id}`
    : `${baseUrl}/f/${source.slug || source.id}`;

  const iframeCode = `<iframe src="${publicUrl}" width="100%" height="720" frameborder="0" style="border:none;border-radius:16px" allow="clipboard-write"></iframe>`;
  const htmlCode = isForm ? buildEmbedHtml(source, baseUrl) : '';
  const agentCode = isForm ? buildAgentSpec(source, baseUrl) : '';

  const copyToClipboard = (text: string, type: CopyKind) => {
    navigator.clipboard.writeText(text);
    setCopiedType(type);
    setTimeout(() => setCopiedType(null), 2000);
  };

  const codeBlock = (value: string, kind: CopyKind, label: string, rows: number) => (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
        <label style={{ fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{label}</label>
        <button
          type="button"
          onClick={() => copyToClipboard(value, kind)}
          style={{ background: 'transparent', border: 'none', color: 'var(--adm-accent)', fontSize: '0.74rem', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
        >
          {copiedType === kind ? <Check size={13} /> : <Copy size={13} />}
          <span>{copiedType === kind ? 'Copiado!' : 'Copiar'}</span>
        </button>
      </div>
      <textarea
        readOnly
        value={value}
        rows={rows}
        className="adm-input"
        style={{ width: '100%', boxSizing: 'border-box', borderRadius: '10px', fontSize: '0.72rem', fontFamily: 'monospace', background: 'var(--adm-bg-input)', padding: '10px', resize: 'vertical' }}
      />
    </div>
  );

  return (
    <div className="adm-modal-overlay" style={{
      position: 'fixed',
      inset: 0,
      background: 'rgba(0, 0, 0, 0.75)',
      backdropFilter: 'blur(6px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 9999,
      padding: '20px',
    }}>
      <div className="adm-modal-content" style={{
        background: 'var(--adm-bg-card)',
        border: '1px solid var(--adm-border)',
        borderRadius: '24px',
        width: '100%',
        maxWidth: '720px',
        maxHeight: '90vh',
        boxShadow: '0 24px 60px rgba(0, 0, 0, 0.4)',
        display: 'flex',
        flexDirection: 'column',
        fontFamily: "'Plus Jakarta Sans', sans-serif",
      }}>
        
        {/* Header */}
        <div style={{
          padding: '20px 24px',
          borderBottom: '1px solid var(--adm-border)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{
              width: '38px',
              height: '38px',
              borderRadius: '12px',
              background: 'var(--adm-accent-bg)',
              color: 'var(--adm-accent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
              <Code size={20} />
            </div>
            <div>
              <h2 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--adm-text-title)', margin: 0 }}>
                {isForm ? 'Colocar o formulário no ar' : 'Link público'}
              </h2>
              <div style={{ fontSize: '0.74rem', color: 'var(--adm-text-muted)', marginTop: '2px' }}>
                Origem: <strong>{source.name}</strong>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--adm-text-muted)',
              cursor: 'pointer',
              padding: '6px',
            }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Content Body */}
        <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: '16px', overflowY: 'auto' }}>
          {isForm && (
            <div style={{ display: 'flex', gap: '6px', padding: '4px', borderRadius: '12px', background: 'var(--adm-bg-input)', border: '1px solid var(--adm-border)' }}>
              {([['link', 'Link do formulário', LinkIcon], ['html', 'Incorporar no site', Code], ['agent', 'Prompt para IA', Bot]] as const).map(([key, lbl, Icon]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  style={{
                    flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', height: '36px', borderRadius: '9px', border: 'none', cursor: 'pointer',
                    fontSize: '0.76rem', fontWeight: 800,
                    background: tab === key ? 'var(--adm-bg-card)' : 'transparent',
                    color: tab === key ? 'var(--adm-accent)' : 'var(--adm-text-muted)',
                    boxShadow: tab === key ? 'var(--adm-shadow)' : 'none',
                  }}
                >
                  <Icon size={14} />
                  <span>{lbl}</span>
                </button>
              ))}
            </div>
          )}

          {isForm && isConv && tab === 'html' && (
            <>
              {codeBlock(iframeCode, 'html', 'Código para colar no site (iframe)', 4)}
              <Hint>
                Cole num bloco de HTML do site (WordPress, Elementor, Wix, site próprio). O Typeform aparece já pronto, em duas etapas, e o lead cai direto no CRM. Mudou perguntas aqui? O site atualiza sozinho, sem copiar de novo.
              </Hint>
            </>
          )}

          {isForm && !isConv && tab === 'html' && (
            <>
              {codeBlock(htmlCode, 'html', 'HTML + CSS do formulário', 12)}
              <Hint>
                Cole num bloco de HTML personalizado (WordPress, Elementor, Wix, site próprio). O formulário fica com a fonte do site,
                envia direto para o CRM, guarda a URL da página e segue a regra de "depois do envio". Mudou campos aqui? Copie de novo.
              </Hint>
            </>
          )}

          {isForm && tab === 'agent' && (
            <>
              {codeBlock(agentCode, 'agent', 'Instruções para o agente de IA', 14)}
              <Hint>
                Entregue este texto ao agente de IA que monta o site. Ele cria o formulário com o visual que você quiser e usa
                exatamente as chaves, o endereço de envio, a captura da URL e o redirecionamento definidos aqui.
              </Hint>
            </>
          )}

          {(!isForm || tab === 'link') && (
            <>
              <div>
                <label style={{ display: 'block', fontSize: '0.76rem', fontWeight: 800, color: 'var(--adm-text-title)', marginBottom: '6px' }}>
                  Link público
                </label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="text"
                    readOnly
                    value={publicUrl}
                    className="adm-input"
                    style={{ flex: 1, height: '40px', borderRadius: '10px', fontSize: '0.8rem', background: 'var(--adm-bg-input)' }}
                  />
                  <button
                    type="button"
                    onClick={() => copyToClipboard(publicUrl, 'url')}
                    className="adm-btn-primary"
                    style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '0 14px', borderRadius: '10px', fontSize: '0.78rem', fontWeight: 800 }}
                  >
                    {copiedType === 'url' ? <Check size={15} /> : <Copy size={15} />}
                    <span>{copiedType === 'url' ? 'Copiado!' : 'Copiar'}</span>
                  </button>
                  <a
                    href={publicUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="adm-btn-secondary"
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '40px', borderRadius: '10px', color: 'var(--adm-text-title)' }}
                  >
                    <ExternalLink size={16} />
                  </a>
                </div>
              </div>
              {isForm && codeBlock(iframeCode, 'iframe', 'Iframe (página pronta do F5 dentro do site)', 3)}
              {isForm && (
                <Hint>Use o link em bio, anúncios e campanhas. Acrescente UTMs no link (ex.: ?utm_source=instagram) para saber de onde veio cada lead.</Hint>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div style={{ padding: '16px 24px', borderTop: '1px solid var(--adm-border)', display: 'flex', justifyContent: 'flex-end' }}>
          <button
            type="button"
            onClick={onClose}
            className="adm-btn-primary"
            style={{ padding: '8px 20px', borderRadius: '10px', fontSize: '0.8rem', fontWeight: 650 }}
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};
