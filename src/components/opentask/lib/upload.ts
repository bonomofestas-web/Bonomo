import { mapAttachment, type Attachment } from "./task-detail";
import { driveApi } from "../shims/drive-api";

export type UploadResult = { ok: true; attachment: Attachment } | { ok: false; error: string };

/**
 * Envia um arquivo para a tarefa: Google Drive quando a unidade tem conta vinculada; senão, armazenamento do F5.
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
  const mime = file.type || "application/octet-stream";
  if (provider !== "google-drive") return uploadToF5Storage({ file, mime, workspaceId, taskId, onProgress });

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

/** PUT direto do navegador para a URL assinada (R2 ou Supabase Storage), com progresso. */
function putFile(url: string, file: File, mime: string, onProgress?: (f: number) => void): Promise<boolean> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", mime);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
    xhr.onerror = () => resolve(false);
    xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
    xhr.send(file);
  });
}

type LocalSession = { provider?: "r2" | "supabase"; uploadUrl?: string; key?: string; error?: string };

/**
 * Unidade sem Drive: R2 é o principal; se o R2 estiver cheio (teto no servidor), sem credencial ou o envio falhar,
 * o servidor entrega uma URL do Supabase Storage (reserva). O anexo grava qual dos dois guardou o arquivo.
 */
async function uploadToF5Storage(opts: { file: File; mime: string; workspaceId: string; taskId: string; onProgress?: (f: number) => void }): Promise<UploadResult> {
  const { file, mime, workspaceId, taskId, onProgress } = opts;
  const base = { ws: workspaceId, task: taskId, name: file.name, mime, size: file.size };
  let session = (await driveApi<LocalSession>("local-upload-session", { body: base })).data;
  if (!session.uploadUrl || !session.key || !session.provider) return { ok: false, error: session.error ?? "Não foi possível enviar o arquivo." };

  let sent = await putFile(session.uploadUrl, file, mime, onProgress);
  if (!sent && session.provider === "r2") {
    session = (await driveApi<LocalSession>("local-upload-session", { body: { ...base, fallback: "1" } })).data;
    if (!session.uploadUrl || !session.key || !session.provider) return { ok: false, error: session.error ?? "Não foi possível enviar o arquivo." };
    sent = await putFile(session.uploadUrl, file, mime, onProgress);
  }
  if (!sent) return { ok: false, error: "Falha ao enviar o arquivo. Tente de novo." };
  onProgress?.(1);

  const done = await driveApi<{ attachment?: Record<string, unknown>; error?: string }>("local-complete", {
    body: { ...base, provider: session.provider, key: session.key },
  });
  if (!done.data.attachment) return { ok: false, error: done.data.error ?? "O arquivo foi enviado, mas não foi possível registrá-lo." };
  return { ok: true, attachment: mapAttachment(done.data.attachment) };
}

/** Traz uma cópia de um arquivo do Google Drive (compartilhado por link) para o armazenamento F5 da tarefa. */
export async function importDriveLink(opts: { workspaceId: string; taskId: string; driveId: string; url: string }): Promise<UploadResult> {
  const r = await driveApi<{ attachment?: Record<string, unknown>; error?: string }>("import-drive-link", {
    body: { ws: opts.workspaceId, task: opts.taskId, driveId: opts.driveId, url: opts.url },
  });
  if (!r.data.attachment) return { ok: false, error: r.data.error ?? "Não foi possível trazer o arquivo." };
  return { ok: true, attachment: mapAttachment(r.data.attachment) };
}
