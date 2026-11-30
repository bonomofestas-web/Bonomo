// Auxiliares de arquivos/mídia (sem dependências de servidor).
import type { Attachment } from "./task-detail";
import { localUrlOf } from "./local-media";

export const isImage = (mime: string | null | undefined) => !!mime && mime.startsWith("image/");
export const isVideo = (mime: string | null | undefined) => !!mime && mime.startsWith("video/");
export const isPdf = (mime: string | null | undefined) => mime === "application/pdf";
export const isViewable = (a: Pick<Attachment, "kind" | "mime">) => a.kind === "file" && (isImage(a.mime) || isVideo(a.mime) || isPdf(a.mime));

/** URL que entrega o arquivo (Supabase ou Drive) com suporte a Range. F5: imagem enviada nesta sessão usa a cópia local. */
export const fileUrl = (attachmentId: string, download = false) =>
  (!download && localUrlOf(attachmentId)) || `/api/files/${attachmentId}${download ? "?download=1" : ""}`;

export function formatBytes(n: number | null | undefined): string {
  if (!n) return "";
  const units = ["B", "KB", "MB", "GB"];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

/** 83.4 → "1:23" ; 3725 → "1:02:05" */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/** Nome seguro para usar no caminho do arquivo (só ASCII simples). */
export function safeFileName(name: string): string {
  const dot = name.lastIndexOf(".");
  const base = (dot > 0 ? name.slice(0, dot) : name).normalize("NFD").replace(/[̀-ͯ]/g, "");
  const ext = dot > 0 ? name.slice(dot + 1).replace(/[^A-Za-z0-9]/g, "").slice(0, 10) : "";
  const clean = base.replace(/[^A-Za-z0-9._-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 80) || "arquivo";
  return ext ? `${clean}.${ext.toLowerCase()}` : clean;
}
