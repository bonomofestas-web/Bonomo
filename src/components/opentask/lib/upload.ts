import { mapAttachment, type Attachment } from "./task-detail";
import { driveApi } from "../shims/drive-api";

export type UploadResult = { ok: true; attachment: Attachment } | { ok: false; error: string };

/**
 * Envia um arquivo para a tarefa no Google Drive do workspace.
 * F5: o navegador envia direto para o Google (sessão retomável criada pelo servidor), sem passar pelo
 * Vercel (limite de ~4,5 MB por requisição); depois o servidor confere e registra o anexo.
 */
export async function uploadToTask(opts: {
  file: File;
  workspaceId: string;
  taskId: string;
  provider: "supabase" | "google-drive" | "none";
  onProgress?: (fraction: number) => void;
}): Promise<UploadResult> {
  const { file, workspaceId, taskId, provider, onProgress } = opts;
  if (file.size === 0) return { ok: false, error: `“${file.name}” está vazio.` };
  if (provider !== "google-drive") return { ok: false, error: "Conecte o Google Drive em Aplicativos para anexar arquivos." };

  const mime = file.type || "application/octet-stream";
  const start = await driveApi<{ uploadUrl?: string; error?: string }>("upload-session", {
    body: { ws: workspaceId, task: taskId, name: file.name, mime, size: file.size },
  });
  if (!start.data.uploadUrl) return { ok: false, error: start.data.error ?? "Não foi possível enviar o arquivo." };

  const sent = await new Promise<{ ok: true; fileId: string } | { ok: false; error: string }>((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", start.data.uploadUrl as string);
    xhr.setRequestHeader("content-type", mime);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onerror = () => resolve({ ok: false, error: "Falha de rede ao enviar o arquivo." });
    xhr.onload = () => {
      try {
        const body = JSON.parse(xhr.responseText) as { id?: string };
        if (xhr.status >= 200 && xhr.status < 300 && body.id) resolve({ ok: true, fileId: body.id });
        else resolve({ ok: false, error: "O Google Drive recusou o arquivo." });
      } catch {
        resolve({ ok: false, error: "Resposta inesperada do Google Drive." });
      }
    };
    xhr.send(file);
  });
  if (!sent.ok) return sent;
  onProgress?.(1);

  const done = await driveApi<{ attachment?: Record<string, unknown>; error?: string }>("complete", { body: { ws: workspaceId, task: taskId, fileId: sent.fileId } });
  if (!done.data.attachment) return { ok: false, error: done.data.error ?? "O arquivo foi enviado, mas não foi possível registrá-lo." };
  return { ok: true, attachment: mapAttachment(done.data.attachment) };
}
