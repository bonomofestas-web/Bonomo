// Central de Gestão: módulos, limites e marca de um plano ou de um cliente.
import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { platformService, type ClientAccess, type SaasPackage } from '../../../services/platformService';
import { cloudflareR2Service } from '../../../lib/cloudflareR2';
import { LIMITS, MODULES } from '../../../utils/entitlements';
import { Switch } from '../../ui';
import { AMBER, RED, card, iconBtn, label, muted, num } from './platformUi';

export type Features = { modules?: Record<string, boolean>; limits?: Record<string, number | null> };

const PACKAGE_OFF: Record<SaasPackage, string[]> = { completo: [], servicos: ['financeiro', 'projetos', 'eventos'] };

const field: React.CSSProperties = {
  width: '100%', padding: '9px 12px', borderRadius: 10, border: '1px solid var(--adm-border)', background: 'var(--adm-bg-input)',
  color: 'var(--adm-text-title)', fontSize: '0.84rem', fontFamily: 'inherit', outline: 'none',
};
const primary: React.CSSProperties = { ...iconBtn, width: 'auto', padding: '0 14px', gap: 6, fontSize: '0.8rem', fontWeight: 700, background: 'var(--adm-accent)', color: '#fff', borderColor: 'var(--adm-accent)' };

/**
 * Interruptores de módulo e campos de limite. `value` é o que este nível define; `base` é o que vem de cima
 * (pacote, no plano; plano, no cliente). Só o que difere da base é gravado.
 */
export const AccessEditor: React.FC<{
  value: Features; base: Features; packageName: SaasPackage; baseName: string; usage?: Record<string, number>; onChange: (v: Features) => void;
}> = ({ value, base, packageName, baseName, usage, onChange }) => {
  const inherited = (id: string) => base.modules?.[id] ?? !PACKAGE_OFF[packageName].includes(id);
  const toggle = (id: string, on: boolean) => {
    const modules = { ...value.modules };
    if (on === inherited(id)) delete modules[id]; else modules[id] = on;
    onChange({ ...value, modules });
  };
  const limit = (id: string, text: string) => {
    const limits = { ...value.limits };
    const digits = text.replace(/\D/g, '');
    if (digits === '') delete limits[id]; else limits[id] = Number(digits);
    onChange({ ...value, limits });
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={label}>Módulos liberados</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 8 }}>
        {MODULES.map(m => {
          const on = value.modules?.[m.id] ?? inherited(m.id);
          const changed = value.modules?.[m.id] !== undefined;
          return (
            <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px', borderRadius: 12, border: `1px solid ${changed ? 'var(--adm-accent)' : 'var(--adm-border)'}`, opacity: on ? 1 : 0.6 }}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: '0.82rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{m.label}</span>
                <span style={{ ...muted, display: 'block', fontSize: '0.68rem' }}>{changed ? `diferente do ${baseName}` : m.hint}</span>
              </span>
              <Switch checked={on} onChange={e => toggle(m.id, e.target.checked)} aria-label={m.label} />
            </div>
          );
        })}
      </div>
      <div style={label}>Limites (em branco segue o {baseName})</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 10 }}>
        {LIMITS.map(l => {
          const own = value.limits?.[l.id];
          const effective = own ?? base.limits?.[l.id] ?? null;
          const used = usage?.[l.id];
          const over = effective != null && used != null && used >= effective;
          return (
            <div key={l.id} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--adm-text-title)' }}>{l.label}</span>
              <input style={field} inputMode="numeric" aria-label={l.label} value={own ?? ''} onChange={e => limit(l.id, e.target.value)}
                placeholder={base.limits?.[l.id] != null ? `${baseName}: ${base.limits[l.id]}` : 'sem limite'} />
              <span style={{ ...muted, fontSize: '0.68rem', color: over ? (used! > effective! ? RED : AMBER) : undefined }}>
                {used != null ? `em uso: ${num(used)}${effective != null ? ` de ${num(effective)}` : ''} · ` : ''}{l.unit}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

/** Bloco "Acesso e marca" do cadastro do cliente. `refresh` muda quando o plano é trocado. */
export const ClientAccessCard: React.FC<{ masterId: string; refresh: string }> = ({ masterId, refresh }) => {
  const [data, setData] = useState<ClientAccess | null>(null);
  const [features, setFeatures] = useState<Features>({});
  const [brand, setBrand] = useState({ name: '', logo: '' });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const d = await platformService.clientAccess(masterId);
    setData(d);
    if (d) {
      setFeatures(d.features || {});
      setBrand({ name: d.brand_name || '', logo: d.brand_logo_url || '' });
    }
  }, [masterId]);
  useEffect(() => { void load(); }, [load, refresh]);

  if (!data) return <div style={{ ...card, ...muted }}>Salve o cadastro do cliente para definir o acesso e a marca.</div>;

  const save = async () => {
    setBusy(true);
    try {
      await platformService.saveClientAccess(masterId, { features, brand_name: brand.name, brand_logo_url: brand.logo });
      await load();
      toast.success('Acesso salvo. Vale na próxima vez que o cliente abrir o sistema.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Não foi possível salvar.');
    } finally {
      setBusy(false);
    }
  };

  const upload = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    try {
      const url = await cloudflareR2Service.uploadFile(file, 'platform/brand');
      setBrand(b => ({ ...b, logo: url }));
    } catch {
      toast.error('Não foi possível enviar a imagem.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{ flex: 1, fontWeight: 800, color: 'var(--adm-text-title)', fontSize: '0.95rem' }}>Acesso e marca</span>
        <button type="button" style={primary} disabled={busy} onClick={() => void save()}>{busy && <Loader2 size={14} className="animate-spin" />} Salvar acesso</button>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'flex-end' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: '1 1 240px' }}>
          <span style={label}>Nome que aparece para o cliente</span>
          <input style={field} value={brand.name} onChange={e => setBrand({ ...brand, name: e.target.value })} placeholder="F5 System" />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={label}>Logo no menu</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {brand.logo && <img src={brand.logo} alt="Logo do cliente" style={{ height: 34, maxWidth: 140, objectFit: 'contain', borderRadius: 8, background: '#0B1220', padding: 4 }} />}
            <label style={{ ...iconBtn, width: 'auto', padding: '0 12px', gap: 6, fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}>
              <Upload size={13} /> Enviar imagem
              <input type="file" accept="image/*" hidden onChange={e => void upload(e.target.files?.[0])} />
            </label>
            {brand.logo && <button type="button" style={{ ...iconBtn, width: 'auto', padding: '0 10px', fontSize: '0.76rem' }} onClick={() => setBrand({ ...brand, logo: '' })}>Tirar</button>}
          </div>
        </div>
      </div>

      <AccessEditor value={features} base={data.plan_features} packageName={data.package || 'completo'} baseName="plano" usage={data.usage} onChange={setFeatures} />
    </div>
  );
};
