import { compressImageBlob, extensionForCompressed } from '../utils/mediaCompression';
/**
 * Cloudflare R2 Storage Client (Presigned URL approach)
 * 
 * Flow:
 *   1. Client calls /api/presign → gets a temporary presigned PUT URL
 *   2. Client uploads file DIRECTLY to R2 via XHR PUT (no size limit via Vercel)
 *   3. Returns the permanent public URL
 *
 * ZERO secret keys are exposed to the client-side bundle.
 */

export interface R2UploadProgress {
  percentage: number;
  loadedBytes: number;
  totalBytes: number;
  formattedProgress: string;
}

/** O servidor só aceita envio de quem está logado. */
async function sessionHeader(): Promise<Record<string, string>> {
  const { supabase } = await import('./supabase');
  const { data } = await supabase.auth.getSession();
  return data.session ? { authorization: `Bearer ${data.session.access_token}` } : {};
}

export const cloudflareR2Service = {
  /**
   * Upload a file directly to Cloudflare R2 using a presigned URL.
   * The file goes browser → R2 directly (bypasses Vercel body size limits).
   */
  async uploadFile(
    file: File | Blob,
    folder = 'uploads',
    onProgress?: (progress: R2UploadProgress) => void,
    customKey?: string
  ): Promise<string> {
    // Toda foto sobe mais leve. O que pode ir para o WhatsApp (conversa e documentos do cliente) continua JPEG,
    // porque WebP lá não é foto garantida; a marca da plataforma fica como está, porque também vai em e-mail.
    let body: File | Blob = file;
    let name = (file as File).name || '';
    if (/^image\/(jpe?g|png)$/i.test(file.type) && !folder.includes('platform/brand')) {
      const sendable = Boolean(customKey) || /whatsapp|contrat|contract|proposta|document|agent-chat/i.test(folder);
      const result = await compressImageBlob(file, { outputType: sendable ? 'image/jpeg' : 'image/webp', maxDimension: 2048, quality: 0.84 });
      const ext = extensionForCompressed(result.blob.type);
      if (result.compressed && ext) {
        body = result.blob;
        if (name) name = `${name.replace(/\.[^.]+$/, '')}.${ext}`;
      }
    }
    const contentType = body.type || 'application/octet-stream';
    let fileName = name;
    if (!fileName || fileName === 'upload.bin') {
      const mime = contentType.toLowerCase();
      const extFromMime = 
        mime.includes('ogg') ? 'ogg' :
        mime.includes('webm') ? 'webm' :
        mime.includes('mp4') ? 'mp4' :
        mime.includes('mpeg') || mime.includes('mp3') ? 'mp3' :
        mime.includes('wav') ? 'wav' :
        mime.includes('png') ? 'png' :
        mime.includes('jpeg') || mime.includes('jpg') ? 'jpg' :
        mime.includes('webp') ? 'webp' :
        mime.includes('pdf') ? 'pdf' :
        'bin';
      fileName = `file_${Date.now()}.${extFromMime}`;
    }

    try {
      return await this.uploadToR2(body, fileName, contentType, folder, onProgress, customKey);
    } catch (r2Err) {
      // Reserva: R2 fora do ar ou cheio → Supabase Storage (bucket media-fallback, leitura pública como o R2)
      console.warn('[upload] R2 falhou, usando Supabase Storage:', r2Err);
      const { supabase, isSupabaseConfigured } = await import('./supabase');
      if (!isSupabaseConfigured) throw r2Err;
      const ext = fileName.includes('.') ? fileName.split('.').pop() : 'bin';
      const path = customKey ? `${folder}/${customKey}` : `${folder}/${Date.now()}_${Math.random().toString(36).substring(2, 8)}.${ext}`;
      const { error } = await supabase.storage.from('media-fallback').upload(path, body, { contentType });
      if (error) throw r2Err;
      onProgress?.({ percentage: 100, loadedBytes: body.size, totalBytes: body.size, formattedProgress: '100% (Concluído)' });
      return supabase.storage.from('media-fallback').getPublicUrl(path).data.publicUrl;
    }
  },

  /** Envio direto ao R2 (presign + PUT). Usado por uploadFile, que cai no Supabase Storage se falhar. */
  async uploadToR2(
    file: File | Blob,
    fileName: string,
    contentType: string,
    folder: string,
    onProgress?: (progress: R2UploadProgress) => void,
    customKey?: string
  ): Promise<string> {
    // Step 1: Ask the server for a presigned PUT URL
    const presignRes = await fetch('/api/presign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(await sessionHeader()) },
      body: JSON.stringify({ fileName, contentType, folder, customKey }),
    });

    if (!presignRes.ok) {
      let errMsg = `Erro HTTP ${presignRes.status} ao solicitar URL de upload`;
      try {
        const errJson = await presignRes.json();
        if (errJson?.error) errMsg = errJson.error;
      } catch {}
      throw new Error(errMsg);
    }

    const { presignedUrl, publicUrl } = await presignRes.json();

    if (!presignedUrl || !publicUrl) {
      throw new Error('Servidor não retornou URL de upload válida.');
    }

    // Step 2: Upload the file DIRECTLY to R2 via XHR PUT (with progress tracking)
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', presignedUrl);
      xhr.setRequestHeader('Content-Type', contentType);
      // nome novo a cada envio: o navegador guarda o arquivo em vez de buscar de novo (quem regrava o mesmo nome não)
      if (!customKey) xhr.setRequestHeader('cache-control', 'max-age=31536000');

      if (xhr.upload && onProgress) {
        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            const percentage = Math.min(99, Math.round((event.loaded / event.total) * 100));
            const loadedMB   = (event.loaded / (1024 * 1024)).toFixed(1);
            const totalMB    = (event.total  / (1024 * 1024)).toFixed(1);
            onProgress({
              percentage,
              loadedBytes: event.loaded,
              totalBytes: event.total,
              formattedProgress: `${loadedMB} MB / ${totalMB} MB (${percentage}%)`,
            });
          }
        };
      }

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          onProgress?.({
            percentage: 100,
            loadedBytes: file.size,
            totalBytes: file.size,
            formattedProgress: '100% (Concluído)',
          });
          resolve();
        } else {
          reject(new Error(`Falha ao enviar o arquivo (HTTP ${xhr.status}). Tente novamente.`));
        }
      };

      xhr.onerror = () => {
        reject(new Error('Falha de rede ao enviar o arquivo. Verifique sua conexão e tente novamente.'));
      };

      xhr.ontimeout = () => {
        reject(new Error('Tempo esgotado no upload. O arquivo pode ser muito grande ou a conexão está lenta.'));
      };

      xhr.timeout = 600000; // 10 minutos para arquivos grandes

      xhr.send(file);
    });

    // Step 3: Return the permanent public URL
    return publicUrl;
  },

  /** Remove um objeto do R2 pelo key (via /api/r2-delete). */
  async deleteFile(key: string): Promise<void> {
    // A API exige o JWT do usuário logado
    const { supabase } = await import('./supabase');
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData?.session?.access_token;
    const res = await fetch('/api/r2-delete', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify({ key }),
    });
    if (!res.ok) throw new Error(`Falha ao excluir ${key} do R2 (HTTP ${res.status})`);
  },
};
