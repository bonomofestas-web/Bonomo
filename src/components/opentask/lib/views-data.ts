import { createClient } from "../shims/supabase-server";
import { mapView, VIEW_COLUMNS, type SavedView, type ViewRow } from "./views";

/** Visões salvas da lista (a RLS já esconde as privadas de outras pessoas). */
export async function getListViews(listId: string): Promise<SavedView[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("ot_list_views").select(VIEW_COLUMNS).eq("list_id", listId).order("position");
  return ((data ?? []) as unknown as ViewRow[]).map(mapView);
}
