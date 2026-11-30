// F5: imagem aparece na hora. A imagem é comprimida no navegador, exibida a partir de uma URL local (blob:)
// e enviada ao Google Drive em segundo plano. Envios de comentário ficam numa fila no IndexedDB e são
// retomados se a aba fechar no meio. Vídeos e documentos seguem o fluxo normal.
import { uploadToTask } from "./upload";
import type { Attachment } from "./task-detail";

/* ───────────── URLs locais (memória da sessão) ───────────── */
const localUrls = new Map<string, string>();

/** URL local de um anexo (id real ou provisório), se a imagem foi enviada nesta sessão. */
export const localUrlOf = (attachmentId: string): string | null => localUrls.get(attachmentId) ?? null;

export function rememberLocal(attachmentId: string, blob: Blob): string {
  const existing = localUrls.get(attachmentId);
  if (existing) return existing;
  const url = URL.createObjectURL(blob);
  localUrls.set(attachmentId, url);
  return url;
}

/** O id real passa a usar a mesma URL local do provisório (sem recarregar a imagem). */
export function aliasLocal(fromId: string, toId: string) {
  const url = localUrls.get(fromId);
  if (url) localUrls.set(toId, url);
}

export const isFastImage = (file: File | Blob) => file.type.startsWith("image/") && !/gif|svg/.test(file.type);

/* ───────────── Compressão ───────────── */
const MAX_SIDE = 2048;

/** Reduz a imagem para no máximo 2048 px no maior lado, em WebP (ou JPEG). Mantém o original se não ganhar tamanho. */
export async function compressImage(file: File): Promise<File> {
  if (!isFastImage(file) || typeof createImageBitmap !== "function") return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale);
    const h = Math.round(bmp.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    const toBlob = (type: string) => new Promise<Blob | null>((res) => canvas.toBlob(res, type, 0.85));
    let blob = await toBlob("image/webp");
    let ext = "webp";
    if (!blob || blob.type !== "image/webp") {
      blob = await toBlob("image/jpeg");
      ext = "jpg";
    }
    if (!blob || (blob.size >= file.size && scale === 1)) return file;
    const base = (file.name || "imagem").replace(/\.[^.]+$/, "") || "imagem";
    return new File([blob], `${base}.${ext}`, { type: blob.type });
  } catch {
    return file;
  }
}

/* ───────────── Fila persistente (IndexedDB) ───────────── */
type Pending = { id: string; ws: string; taskId: string; commentId: string | null; name: string; type: string; blob: Blob; tries: number };

const DB = "ot-media";
const STORE = "pending";

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    const t = db.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => resolve(null);
  });
}

const putPending = (p: Pending) => tx("readwrite", (s) => s.put(p));
const deletePending = (id: string) => tx("readwrite", (s) => s.delete(id));
const allPending = async () => ((await tx<Pending[]>("readonly", (s) => s.getAll() as IDBRequest<Pending[]>)) ?? []) as Pending[];

/* ───────────── Envio em segundo plano ───────────── */
type Done = (r: { ok: true; attachment: Attachment } | { ok: false; error: string }) => void;
type Linker = (ws: string, commentId: string, attachmentIds: string[]) => Promise<unknown>;

const MAX_PARALLEL = 3;
let running = 0;
const queue: Array<() => Promise<void>> = [];
const inFlight = new Set<string>();

function pump() {
  while (running < MAX_PARALLEL && queue.length) {
    const job = queue.shift()!;
    running++;
    void job().finally(() => {
      running--;
      pump();
    });
  }
}

function runPending(p: Pending, link: Linker | null, done?: Done) {
  if (inFlight.has(p.id)) return;
  inFlight.add(p.id);
  queue.push(async () => {
    const file = new File([p.blob], p.name, { type: p.type });
    const r = await uploadToTask({ file, workspaceId: p.ws, taskId: p.taskId, provider: "google-drive" });
    if (r.ok) {
      aliasLocal(p.id, r.attachment.id);
      if (p.commentId && link) await link(p.ws, p.commentId, [r.attachment.id]);
      await deletePending(p.id);
      done?.({ ok: true, attachment: { ...r.attachment, commentId: p.commentId } });
    } else {
      // tentativas: até 3 (a fila é retomada ao abrir o módulo de novo)
      if (p.tries + 1 >= 3) await deletePending(p.id);
      else await putPending({ ...p, tries: p.tries + 1 });
      done?.(r);
    }
    inFlight.delete(p.id);
  });
  pump();
}

/**
 * Enfileira uma imagem: comprime, devolve na hora um id provisório com URL local e envia em segundo plano.
 * `onDone` recebe o anexo real (ou o erro).
 */
export async function enqueueImage(opts: {
  file: File;
  workspaceId: string;
  taskId: string;
  commentId?: string | null;
  link?: Linker;
  onDone?: Done;
}): Promise<{ localId: string; localUrl: string; file: File }> {
  const file = await compressImage(opts.file);
  const localId = `local-${crypto.randomUUID()}`;
  const localUrl = rememberLocal(localId, file);
  const p: Pending = { id: localId, ws: opts.workspaceId, taskId: opts.taskId, commentId: opts.commentId ?? null, name: file.name, type: file.type, blob: file, tries: 0 };
  await putPending(p);
  runPending(p, opts.link ?? null, opts.onDone);
  return { localId, localUrl, file };
}

/** Retoma envios interrompidos (aba fechada no meio). Chamado ao abrir o módulo. */
export async function resumePendingUploads(link: Linker) {
  for (const p of await allPending()) runPending(p, link);
}

/** Anexo provisório (exibido na hora enquanto o envio real acontece). */
export function pendingAttachment(localId: string, taskId: string, file: File, commentId: string | null): Attachment {
  return {
    id: localId,
    taskId,
    kind: "file",
    provider: "google-drive",
    name: file.name,
    url: null,
    storagePath: null,
    externalId: null,
    mime: file.type,
    size: file.size,
    thumbUrl: null,
    createdBy: null,
    createdAt: new Date().toISOString(),
    commentId,
  };
}

export const isPendingId = (id: string) => id.startsWith("local-");
