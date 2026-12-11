import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProjectBrief } from "@/lib/types";
import { isSampleBriefId } from "@/lib/storage";

function safeIsoDate(d?: unknown): string {
  if (!d) return new Date().toISOString();
  try {
    const parsed = new Date(d as string | number | Date);
    return isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
  } catch {
    return new Date().toISOString();
  }
}

/**
 * Strips raw internal client communication & private uploaded file metadata before publishing a public share snapshot.
 */
export function sanitizeBriefForSharing(brief: ProjectBrief): ProjectBrief {
  return {
    ...brief,
    source_text: "",
    source_files: [],
    is_shared: true,
  };
}

/**
 * Fetch all briefs for the authenticated user, ordered by most recently updated.
 */
export async function fetchUserBriefs(
  supabase: SupabaseClient
): Promise<ProjectBrief[]> {
  const { data, error } = await supabase
    .from("briefs")
    .select("*")
    .order("updated_at", { ascending: false });

  if (error) {
    console.error("Error fetching briefs from Supabase:", error.message);
    throw new Error(`Could not load your cloud briefs: ${error.message}`);
  }

  return (data || []).map(rowToBrief);
}

/**
 * Save (upsert) a brief to the database for the authenticated user.
 * Keeps the public shared_briefs snapshot synchronized when is_shared is true.
 */
export async function saveBriefToDb(
  supabase: SupabaseClient,
  brief: ProjectBrief,
  userId: string
): Promise<ProjectBrief> {
  const now = new Date().toISOString();

  const { data, error } = await supabase
    .from("briefs")
    .upsert(
      {
        id: brief.id,
        user_id: userId,
        title: brief.title || "Untitled Brief",
        status: brief.status || "NEEDS REVIEW",
        source_text: brief.source_text || "",
        brief_data: brief,
        is_shared: Boolean(brief.is_shared),
        shared_at: brief.is_shared ? brief.shared_at || now : null,
        updated_at: now,
      },
      { onConflict: "id,user_id" }
    )
    .select()
    .single();

  if (error) {
    console.error("Error saving brief to Supabase:", error.message);
    throw new Error(`Failed to save brief to database: ${error.message}`);
  }

  const saved = rowToBrief(data);

  if (saved.is_shared) {
    const publicSnapshot = sanitizeBriefForSharing(saved);
    const { error: shareErr } = await supabase.from("shared_briefs").upsert(
      {
        id: saved.id,
        user_id: userId,
        title: saved.title,
        status: saved.status,
        brief_data: publicSnapshot,
        updated_at: now,
      },
      { onConflict: "id" }
    );
    if (shareErr) {
      console.warn("Could not refresh shared brief snapshot:", shareErr.message);
    }
  }

  return saved;
}

/**
 * Publish or unpublish a brief for cross-device public sharing at /share/[id].
 */
export async function setBriefSharedInDb(
  supabase: SupabaseClient,
  brief: ProjectBrief,
  userId: string,
  shared: boolean
): Promise<ProjectBrief> {
  const now = new Date().toISOString();
  const nextBrief: ProjectBrief = {
    ...brief,
    is_shared: shared,
    shared_at: shared ? brief.shared_at || now : null,
    updated_at: now,
  };

  const saved = await saveBriefToDb(supabase, nextBrief, userId);

  if (shared) {
    const publicSnapshot = sanitizeBriefForSharing(saved);
    const { error } = await supabase.from("shared_briefs").upsert(
      {
        id: saved.id,
        user_id: userId,
        title: saved.title,
        status: saved.status,
        brief_data: publicSnapshot,
        updated_at: now,
      },
      { onConflict: "id" }
    );
    if (error) {
      throw new Error(`Failed to publish share link: ${error.message}`);
    }
  } else {
    const { error } = await supabase
      .from("shared_briefs")
      .delete()
      .eq("id", saved.id);
    if (error) {
      throw new Error(`Failed to disable share link: ${error.message}`);
    }
  }

  return saved;
}

/**
 * Fetch a publicly shared brief snapshot by ID (works for anonymous visitors).
 */
export async function fetchSharedBriefById(
  supabase: SupabaseClient,
  briefId: string
): Promise<ProjectBrief | null> {
  const { data, error } = await supabase
    .from("shared_briefs")
    .select("id, title, status, brief_data, created_at, updated_at")
    .eq("id", briefId)
    .single();

  if (error) {
    if (error.code === "PGRST116") return null;
    console.error("Error fetching shared brief:", error.message);
    return null;
  }

  const row = data as Pick<BriefRow, "id" | "title" | "status" | "brief_data" | "created_at" | "updated_at">;
  return {
    ...row.brief_data,
    id: row.id,
    title: row.title,
    status: row.brief_data.status || (row.status as ProjectBrief["status"]),
    source_text: "",
    source_files: [],
    is_shared: true,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * Delete a brief from the database and revoke any public share snapshot.
 */
export async function deleteBriefFromDb(
  supabase: SupabaseClient,
  briefId: string
): Promise<void> {
  await supabase.from("shared_briefs").delete().eq("id", briefId);

  const { error } = await supabase.from("briefs").delete().eq("id", briefId);

  if (error) {
    console.error("Error deleting brief from Supabase:", error.message);
    throw new Error(`Failed to delete brief: ${error.message}`);
  }
}

/**
 * Fetch a single private brief by ID (owner only via RLS).
 */
export async function getBriefByIdFromDb(
  supabase: SupabaseClient,
  briefId: string
): Promise<ProjectBrief | null> {
  const { data, error } = await supabase
    .from("briefs")
    .select("*")
    .eq("id", briefId)
    .single();

  if (error) {
    if (error.code === "PGRST116") return null;
    console.error("Error fetching brief from Supabase:", error.message);
    return null;
  }

  return rowToBrief(data);
}

/**
 * Migrate user-authored localStorage briefs into the user's Supabase account.
 * Explicitly skips built-in demo sample briefs so new accounts stay clean.
 */
export async function migrateLocalBriefsToDb(
  supabase: SupabaseClient,
  localBriefs: ProjectBrief[],
  userId: string
): Promise<number> {
  if (!localBriefs || !localBriefs.length) return 0;

  const validBriefs = localBriefs.filter(
    (b) => b && b.id && b.title && !isSampleBriefId(b.id)
  );
  if (!validBriefs.length) return 0;

  const rows = validBriefs.map((brief) => ({
    id: brief.id,
    user_id: userId,
    title: brief.title,
    status: brief.status || "NEEDS REVIEW",
    source_text: brief.source_text || "",
    brief_data: brief,
    is_shared: false,
    created_at: safeIsoDate(brief.created_at),
    updated_at: safeIsoDate(brief.updated_at),
  }));

  try {
    const { error } = await supabase
      .from("briefs")
      .upsert(rows, { onConflict: "id,user_id" });

    if (error) {
      console.warn("Notice during local briefs migration:", error.message);
      return 0;
    }

    return rows.length;
  } catch (err) {
    console.warn("Exception migrating local briefs:", err);
    return 0;
  }
}

// ---- Helpers ----

interface BriefRow {
  id: string;
  user_id: string;
  title: string;
  status: string;
  source_text: string;
  brief_data: ProjectBrief;
  is_shared?: boolean;
  shared_at?: string | null;
  created_at: string;
  updated_at: string;
}

function rowToBrief(row: BriefRow): ProjectBrief {
  return {
    ...row.brief_data,
    id: row.id,
    title: row.title,
    status: row.brief_data.status || (row.status as ProjectBrief["status"]),
    is_shared: Boolean(row.is_shared ?? row.brief_data.is_shared),
    shared_at: row.shared_at ?? row.brief_data.shared_at ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}
