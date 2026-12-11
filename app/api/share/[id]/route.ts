import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { fetchSharedBriefById } from "@/lib/supabase/briefs";

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const cleanId = typeof id === "string" ? id.trim() : "";

    if (!cleanId || cleanId.length > 120 || !/^[a-zA-Z0-9_-]+$/.test(cleanId)) {
      return NextResponse.json({ error: "Invalid brief ID." }, { status: 400 });
    }

    const { isConfigured } = getSupabaseConfig();
    if (!isConfigured) {
      return NextResponse.json(
        { error: "Cloud sharing is not configured on this server." },
        { status: 503 }
      );
    }

    const supabase = await createClient();
    const brief = await fetchSharedBriefById(supabase, cleanId);

    if (!brief) {
      return NextResponse.json(
        { error: "Shared brief not found or sharing has been disabled." },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { brief },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      }
    );
  } catch (error) {
    console.error("Error in GET /api/share/[id]:", error);
    return NextResponse.json(
      { error: "Failed to load shared brief." },
      { status: 500 }
    );
  }
}
