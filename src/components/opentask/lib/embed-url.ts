/**
 * Incorporações (Drive, YouTube, Figma...): converte o link colado no endereço de "preview/embed"
 * do provedor. Lista fechada de domínios: o que não estiver aqui nunca vira iframe.
 * Não exige Google Drive vinculado: o /preview do Drive funciona para arquivos compartilhados por link
 * (ou para quem já está logado no Google com acesso ao arquivo).
 */

export type EmbedKind = "youtube" | "vimeo" | "loom" | "drive" | "drive-folder" | "docs" | "sheets" | "slides" | "forms" | "figma" | "miro" | "giphy";

export type EmbedInfo = {
  kind: EmbedKind;
  /** nome do provedor para a interface */
  provider: string;
  /** endereço do iframe */
  src: string;
  /** link original (abrir fora) */
  url: string;
  /** vídeo: comentários com tempo */
  isVideo: boolean;
  /** o player deixa o F5 ler/mudar o tempo (YouTube e Vimeo) */
  canTime: boolean;
  /** altura inicial sugerida (px) quando não é vídeo 16:9 */
  height: number;
  /** id do arquivo no Drive (para trazer cópia ao F5) */
  driveId?: string;
  /** id do vídeo no YouTube (miniatura) */
  youtubeId?: string;
};

const PROVIDER: Record<EmbedKind, string> = {
  youtube: "YouTube",
  vimeo: "Vimeo",
  loom: "Loom",
  drive: "Google Drive",
  "drive-folder": "Pasta do Google Drive",
  docs: "Google Docs",
  sheets: "Google Sheets",
  slides: "Apresentações Google",
  forms: "Google Forms",
  figma: "Figma",
  miro: "Miro",
  giphy: "GIPHY",
};

/** Domínios aceitos como `src` de iframe. */
const ALLOWED_SRC_HOSTS = new Set([
  "www.youtube.com",
  "www.youtube-nocookie.com",
  "player.vimeo.com",
  "www.loom.com",
  "drive.google.com",
  "docs.google.com",
  "www.figma.com",
  "embed.figma.com",
  "miro.com",
  "giphy.com",
]);

const ID = /^[A-Za-z0-9_-]{6,}$/;

function parse(raw: string): URL | null {
  const v = (raw ?? "").trim();
  if (!v) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    return u.protocol === "https:" || u.protocol === "http:" ? u : null;
  } catch {
    return null;
  }
}

function info(kind: EmbedKind, src: string, url: string, extra: Partial<EmbedInfo> = {}): EmbedInfo {
  const isVideo = kind === "youtube" || kind === "vimeo" || kind === "loom";
  return {
    kind,
    provider: PROVIDER[kind],
    src,
    url,
    isVideo,
    canTime: kind === "youtube" || kind === "vimeo",
    height: kind === "figma" || kind === "miro" ? 480 : kind === "giphy" ? 320 : kind === "drive" ? 480 : 560,
    ...extra,
  };
}

/** Segundos de um parâmetro `t`/`start` do YouTube ("90", "1m30s", "1h2m3s"). */
function seconds(t: string | null): number {
  if (!t) return 0;
  if (/^\d+$/.test(t)) return Number(t);
  const m = t.match(/(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0;
}

/** Converte um link colado na incorporação do provedor, ou `null` se não for um provedor aceito. */
export function toEmbed(raw: string): EmbedInfo | null {
  const u = parse(raw);
  if (!u) return null;
  const host = u.hostname.replace(/^www\.|^m\./, "").toLowerCase();
  const parts = u.pathname.split("/").filter(Boolean);
  const url = u.toString();

  // YouTube
  if (host === "youtube.com" || host === "youtube-nocookie.com" || host === "youtu.be" || host === "music.youtube.com") {
    let id: string | null = null;
    if (host === "youtu.be") id = parts[0] ?? null;
    else if (parts[0] === "watch") id = u.searchParams.get("v");
    else if (["embed", "shorts", "live", "v"].includes(parts[0] ?? "")) id = parts[1] ?? null;
    if (!id || !ID.test(id)) return null;
    const start = seconds(u.searchParams.get("t") ?? u.searchParams.get("start"));
    return info("youtube", `https://www.youtube.com/embed/${id}?enablejsapi=1&rel=0&modestbranding=1${start ? `&start=${start}` : ""}`, url, { youtubeId: id });
  }

  // Vimeo
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const nums = parts.filter((p) => /^\d+$/.test(p));
    const id = nums[0];
    if (!id) return null;
    const idx = parts.indexOf(id);
    const hash = u.searchParams.get("h") ?? (parts[idx + 1] && /^[a-f0-9]{6,}$/i.test(parts[idx + 1]) ? parts[idx + 1] : null);
    return info("vimeo", `https://player.vimeo.com/video/${id}?api=1${hash ? `&h=${hash}` : ""}`, url);
  }

  // Loom
  if (host === "loom.com") {
    const id = parts[0] === "share" || parts[0] === "embed" ? parts[1] : null;
    if (!id || !ID.test(id)) return null;
    return info("loom", `https://www.loom.com/embed/${id}`, url);
  }

  // Google Drive (arquivo ou pasta)
  if (host === "drive.google.com") {
    if (parts[0] === "drive" && parts.includes("folders")) {
      const id = parts[parts.indexOf("folders") + 1];
      if (!id || !ID.test(id)) return null;
      return info("drive-folder", `https://drive.google.com/embeddedfolderview?id=${id}#grid`, url);
    }
    const id = parts[0] === "file" && parts[1] === "d" ? parts[2] : u.searchParams.get("id");
    if (!id || !ID.test(id)) return null;
    return info("drive", `https://drive.google.com/file/d/${id}/preview`, url, { driveId: id });
  }

  // Google Docs / Sheets / Slides / Forms
  if (host === "docs.google.com") {
    const type = parts[0];
    if (type === "forms") {
      const i = parts.indexOf("d");
      if (i < 0) return null;
      const rest = parts.slice(i + 1).filter((p) => !["viewform", "edit", "formResponse"].includes(p)).join("/");
      if (!rest) return null;
      return info("forms", `https://docs.google.com/forms/d/${rest}/viewform?embedded=true`, url);
    }
    const kind: EmbedKind | null = type === "document" ? "docs" : type === "spreadsheets" ? "sheets" : type === "presentation" ? "slides" : null;
    if (!kind || parts[1] !== "d") return null;
    const id = parts[2];
    if (!id || !ID.test(id)) return null;
    return info(kind, `https://docs.google.com/${type}/d/${id}/preview`, url, { driveId: id });
  }

  // Figma
  if (host === "figma.com") {
    if (!["file", "design", "proto", "board", "slides"].includes(parts[0] ?? "")) return null;
    return info("figma", `https://www.figma.com/embed?embed_host=f5system&url=${encodeURIComponent(url)}`, url);
  }

  // Miro
  if (host === "miro.com") {
    const i = parts.indexOf("board");
    const id = i >= 0 ? parts[i + 1] : null;
    if (!id) return null;
    return info("miro", `https://miro.com/app/live-embed/${encodeURIComponent(id)}/`, url);
  }

  // GIPHY
  if (host === "giphy.com" || host === "media.giphy.com") {
    const slug = parts[0] === "gifs" || parts[0] === "embed" ? parts[1] : parts[0] === "media" ? parts[1] : null;
    const id = slug?.split("-").pop();
    if (!id || !ID.test(id)) return null;
    return info("giphy", `https://giphy.com/embed/${id}`, url);
  }

  return null;
}

/** `src` salvo no HTML só é aceito se for https de um domínio da lista. */
export function isAllowedEmbedSrc(src: string | null | undefined): boolean {
  if (!src) return false;
  try {
    const u = new URL(src);
    return u.protocol === "https:" && ALLOWED_SRC_HOSTS.has(u.hostname);
  } catch {
    return false;
  }
}

/** Miniatura pública (só YouTube tem uma sem login). */
export function embedThumb(e: EmbedInfo): string | null {
  return e.youtubeId ? `https://i.ytimg.com/vi/${e.youtubeId}/mqdefault.jpg` : null;
}
