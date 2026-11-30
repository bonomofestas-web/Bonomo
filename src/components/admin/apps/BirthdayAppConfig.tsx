// Aplicativos > App da Aniversariante: vídeo de indicação (Stories 9:16) de cada unidade.
// O app fica ativo em todas as unidades; ativar/desativar por unidade fica para uma etapa futura.
import React, { useState } from 'react';
import { Building2, Video } from 'lucide-react';
import { useAdminState } from '../../../context/AdminStateContext';
import { VideoUploadField } from '../VideoUploadField';
import { appCard, AppNotice, sectionLabel, type Notice } from './appUi';

export const BirthdayAppConfig: React.FC = () => {
  const { venues, updateVenue } = useAdminState();
  const [notice, setNotice] = useState<Notice | null>(null);

  const saveVideo = async (venueId: string, venueName: string, url: string, fileName?: string) => {
    await updateVenue(venueId, { welcomeVideoUrl: url || undefined, ...(fileName !== undefined ? { welcomeVideoName: fileName } : {}) });
    setNotice({ tone: 'ok', text: url ? `Vídeo de ${venueName} salvo.` : `Vídeo de ${venueName} removido.` });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {notice && <AppNotice notice={notice} onClose={() => setNotice(null)} />}
      <section style={appCard}>
        <p style={sectionLabel}>Vídeo de indicação por unidade</p>
        <p style={{ fontSize: '0.8rem', color: 'var(--adm-text-muted)', margin: '0 0 16px' }}>
          O vídeo aparece no app da debutante da unidade, no formato Stories (9:16). O app está ativo em todas as unidades.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 14 }}>
          {venues.map(v => (
            <div key={v.id} style={{ border: '1px solid var(--adm-border)', borderRadius: 14, padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Building2 size={15} style={{ color: 'var(--adm-text-muted)' }} />
                <span style={{ flex: 1, fontSize: '0.88rem', fontWeight: 700, color: 'var(--adm-text-title)' }}>{v.name}</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: '0.7rem', fontWeight: 700, color: v.welcomeVideoUrl ? 'var(--adm-green, #10B981)' : 'var(--adm-text-muted)' }}>
                  <Video size={12} /> {v.welcomeVideoUrl ? 'Com vídeo' : 'Sem vídeo'}
                </span>
              </div>
              <VideoUploadField
                value={v.welcomeVideoUrl || ''}
                fileName={v.welcomeVideoName}
                onChange={(url, fileName) => void saveVideo(v.id, v.name, url, fileName)}
                label="Vídeo de indicação (Stories 9:16)"
                customKey={`video_indicacao_${v.id}.mp4`}
              />
            </div>
          ))}
          {venues.length === 0 && <p style={{ fontSize: '0.85rem', color: 'var(--adm-text-muted)' }}>Nenhuma unidade cadastrada.</p>}
        </div>
      </section>
    </div>
  );
};
