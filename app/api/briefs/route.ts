import { NextRequest, NextResponse } from "next/server";
import { generateBrief } from "@/lib/ai/service";
import { getTodayDateInfo } from "@/lib/ai/prompts";
import {
  checkRateLimit,
  MAX_SOURCE_TEXT_CHARS,
  validateAttachments,
} from "@/lib/api/guard";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const limited = checkRateLimit(req, "briefs:create", 15, 60_000);
  if (limited) return limited;

  try {
    const body = await req.json();
    const { text, projectNameHint, files, createdDate, weekday } = body ?? {};

    const cleanText = typeof text === "string" ? text.trim() : "";
    if (cleanText.length > MAX_SOURCE_TEXT_CHARS) {
      return NextResponse.json(
        {
          error: `Client input is too long (${cleanText.length.toLocaleString()} characters). Keep messages under ${MAX_SOURCE_TEXT_CHARS.toLocaleString()} characters.`,
        },
        { status: 413 }
      );
    }

    const attachmentCheck = validateAttachments(files);
    if (!attachmentCheck.ok) {
      return attachmentCheck.response;
    }

    const hasText = cleanText.length > 0;
    const hasFiles = attachmentCheck.files.length > 0;

    if (!hasText && !hasFiles) {
      return NextResponse.json(
        { error: "Please provide a client message or upload at least one document/image." },
        { status: 400 }
      );
    }

    const today = getTodayDateInfo();
    const hasValidDate =
      typeof createdDate === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(createdDate) &&
      !isNaN(new Date(`${createdDate}T00:00:00Z`).getTime());

    const { brief, validation } = await generateBrief({
      text: cleanText,
      projectNameHint:
        typeof projectNameHint === "string" ? projectNameHint.trim().slice(0, 140) : undefined,
      createdDateStr: hasValidDate ? createdDate : today.dateStr,
      weekdayStr: hasValidDate && typeof weekday === "string" ? weekday : today.weekdayStr,
      files: attachmentCheck.files,
    });

    return NextResponse.json({ brief, validation });
  } catch (error: unknown) {
    console.error("Error in /api/briefs:", error);
    const message =
      error instanceof Error ? error.message : "Failed to analyze client communication.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
