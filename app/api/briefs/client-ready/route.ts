import { NextRequest, NextResponse } from "next/server";
import { generateClientReadyDocument } from "@/lib/ai/service";
import { checkRateLimit } from "@/lib/api/guard";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const limited = checkRateLimit(req, "briefs:client-ready", 25, 60_000);
  if (limited) return limited;

  try {
    const body = await req.json();
    const { brief } = body ?? {};

    if (!brief || typeof brief !== "object" || typeof brief.title !== "string") {
      return NextResponse.json({ error: "Brief data is required." }, { status: 400 });
    }

    const clientReadyMarkdown = await generateClientReadyDocument(brief);
    return NextResponse.json({ success: true, markdown: clientReadyMarkdown });
  } catch (error: unknown) {
    console.error("Error in /api/briefs/client-ready:", error);
    const message =
      error instanceof Error ? error.message : "Failed to generate client-ready overview.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
