import { NextRequest, NextResponse } from "next/server";
import { regenerateBriefSection } from "@/lib/ai/service";
import { checkRateLimit, MAX_SOURCE_TEXT_CHARS } from "@/lib/api/guard";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const limited = checkRateLimit(req, "briefs:regenerate", 25, 60_000);
  if (limited) return limited;

  try {
    const body = await req.json();
    const { section, sourceText, currentBriefContext, createdDate } = body ?? {};

    if (!section || typeof sourceText !== "string" || !sourceText.trim()) {
      return NextResponse.json(
        { error: "Section and sourceText are required." },
        { status: 400 }
      );
    }

    if (sourceText.length > MAX_SOURCE_TEXT_CHARS) {
      return NextResponse.json(
        { error: "Source text exceeds maximum allowed length." },
        { status: 413 }
      );
    }

    const result = await regenerateBriefSection(
      section,
      sourceText,
      typeof currentBriefContext === "string" ? currentBriefContext.slice(0, 60_000) : "",
      typeof createdDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(createdDate) ? createdDate : undefined
    );
    if (!result.ok) {
      return NextResponse.json({ success: false, error: result.error }, { status: result.status });
    }
    return NextResponse.json({ success: true, section, data: result.data });
  } catch (error: unknown) {
    console.error("Error in /api/briefs/regenerate:", error);
    const message = error instanceof Error ? error.message : "Failed to regenerate section.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
