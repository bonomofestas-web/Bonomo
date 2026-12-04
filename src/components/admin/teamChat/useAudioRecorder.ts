import { useEffect, useRef, useState } from 'react';

/** Gravação curta pelo microfone. `stop(true)` descarta. */
export function useAudioRecorder(onAudio: (file: File) => void, onError: (msg: string) => void) {
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const discard = useRef(false);
  const done = useRef(onAudio);
  done.current = onAudio;

  const stop = (cancel = false) => { discard.current = cancel; if (recorder.current?.state === 'recording') recorder.current.stop(); };
  useEffect(() => () => stop(true), []); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { onError('Este navegador não grava áudio'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find(t => MediaRecorder.isTypeSupported(t)) || '';
      const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      discard.current = false;
      rec.ondataavailable = e => { if (e.data.size > 0) chunks.push(e.data); };
      rec.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        setRecording(false);
        if (discard.current || !chunks.length) return;
        const type = (rec.mimeType || 'audio/webm').split(';')[0];
        done.current(new File(chunks, `audio_${Date.now()}.${type.split('/')[1]}`, { type }));
      };
      recorder.current = rec;
      rec.start();
      setRecording(true);
    } catch { onError('Não foi possível usar o microfone'); }
  };

  return { recording, start, stop };
}
