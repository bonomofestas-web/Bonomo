// Estimativas de tempo: "1h30", "90", "2h", "45m", "1,5h" → minutos.

export function parseDuration(input: string): { ok: true; minutes: number | null } | { ok: false } {
  const s = input.trim().toLowerCase().replace(",", ".");
  if (!s) return { ok: true, minutes: null };

  // só número = minutos
  if (/^\d+$/.test(s)) return { ok: true, minutes: Number(s) };

  // horas decimais: 1.5h
  const dec = s.match(/^(\d+(?:\.\d+)?)\s*h$/);
  if (dec) return { ok: true, minutes: Math.round(Number(dec[1]) * 60) };

  // 1h30, 1h 30m, 1h30min, 45m
  const m = s.match(/^(?:(\d+)\s*h(?:oras?)?)?\s*(?:(\d+)\s*(?:m|min|mins|minutos?)?)?$/);
  if (m && (m[1] || m[2])) return { ok: true, minutes: Number(m[1] ?? 0) * 60 + Number(m[2] ?? 0) };

  return { ok: false };
}

export function formatDuration(minutes: number | null | undefined): string {
  if (!minutes) return "";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h}h` : "", m ? `${m}min` : ""].filter(Boolean).join(" ");
}
