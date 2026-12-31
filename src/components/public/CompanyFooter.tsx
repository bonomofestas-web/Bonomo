import React, { useEffect, useState } from 'react';
import { privacyService, type LegalInfo } from '../../services/privacyService';
import { companyLines } from './legalText';

/** Identificação da empresa responsável nos rodapés públicos. Vem da Central de Gestão. */
export const CompanyFooter: React.FC<{ style?: React.CSSProperties; info?: LegalInfo | null; className?: string }> = ({ style, info, className }) => {
  const [loaded, setLoaded] = useState<LegalInfo | null>(null);
  useEffect(() => { if (info === undefined) void privacyService.legalPublic().then(setLoaded); }, [info]);
  const data = info === undefined ? loaded : info;
  if (!data?.name) return null;
  return <div className={className} style={{ fontSize: '0.74rem', lineHeight: 1.7, color: '#7d879c', ...style }}>{companyLines(data).map(l => <div key={l}>{l}</div>)}</div>;
};
