// F5: deixa explícito em qual UNIDADE a pessoa está trabalhando (logo + nome).
import { Building2 } from "lucide-react";
import { useEffect, useState } from "react";
import { supabase } from "../../../lib/supabase";

type Unit = { name: string; logoUrl: string | null };
const cache = new Map<string, Unit>();

async function loadUnit(spaceId: string): Promise<Unit | null> {
  const { data: space } = await supabase.from("ot_spaces").select("venue_id").eq("id", spaceId).maybeSingle();
  if (!space?.venue_id) return null;
  const { data: venue } = await supabase.from("venues").select("name, logo_url").eq("id", space.venue_id).maybeSingle();
  if (!venue) return null;
  const unit = { name: String(venue.name), logoUrl: (venue.logo_url as string | null) || null };
  cache.set(spaceId, unit);
  return unit;
}

export function UnitBadge({ spaceId }: { spaceId: string }) {
  const [loaded, setLoaded] = useState<{ spaceId: string; unit: Unit | null } | null>(null);
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    let alive = true;
    setBroken(false);
    if (!cache.has(spaceId)) void loadUnit(spaceId).then((unit) => alive && setLoaded({ spaceId, unit }));
    return () => {
      alive = false;
    };
  }, [spaceId]);
  const unit = cache.get(spaceId) ?? (loaded?.spaceId === spaceId ? loaded.unit : null);
  if (!unit) return null;
  return (
    <span className="inline-flex max-w-60 shrink-0 items-center gap-2 rounded-xl border border-line bg-surface-2 py-1 pr-3 pl-1" title={`Unidade: ${unit.name}`} data-testid="unit-badge">
      <span className="grid size-7 shrink-0 place-items-center overflow-hidden rounded-lg bg-surface text-ink-3">
        {unit.logoUrl && !broken ? <img src={unit.logoUrl} alt="" className="size-full object-contain" onError={() => setBroken(true)} /> : <Building2 size={15} />}
      </span>
      <span className="min-w-0 leading-tight">
        <span className="block text-[9.5px] font-semibold tracking-wide text-ink-3 uppercase">Unidade</span>
        <span className="block truncate text-xs font-extrabold text-ink">{unit.name}</span>
      </span>
    </span>
  );
}
