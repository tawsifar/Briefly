import { NextRequest, NextResponse } from "next/server";

interface Bucket {
  timestamps: number[];
}

const buckets = new Map<string, Bucket>();

export const MAX_SOURCE_TEXT_CHARS = 40_000;
export const MAX_ATTACHMENT_COUNT = 5;
export const MAX_TOTAL_ATTACHMENT_BYTES = 4 * 1024 * 1024; // 4 MB decoded budget

const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
  "text/plain",
  "text/markdown",
]);

export function getClientKey(req: NextRequest, scope: string): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = req.headers.get("x-real-ip")?.trim();
  const ip = forwarded || realIp || "local";
  return `${scope}:${ip}`;
}

export function checkRateLimit(
  req: NextRequest,
  scope: string,
  maxRequests: number,
  windowMs: number
): NextResponse | null {
  const key = getClientKey(req, scope);
  const now = Date.now();
  const cutoff = now - windowMs;

  const bucket = buckets.get(key) ?? { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

  if (bucket.timestamps.length >= maxRequests) {
    const oldest = bucket.timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    buckets.set(key, bucket);
    return NextResponse.json(
      {
        error: `Too many requests. Please wait ${retryAfterSec} seconds before trying again.`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(retryAfterSec) },
      }
    );
  }

  bucket.timestamps.push(now);
  buckets.set(key, bucket);

  // Prevent unbounded growth in long-lived instances
  if (buckets.size > 1000) {
    for (const [k, b] of buckets.entries()) {
      if (b.timestamps.every((t) => t <= cutoff)) {
        buckets.delete(k);
      }
    }
  }

  return null;
}

export interface IncomingAttachment {
  name?: unknown;
  size?: unknown;
  mimeType?: unknown;
  dataBase64?: unknown;
}

export function validateAttachments(
  files: unknown
): { ok: true; files: Array<{ name: string; size: number; mimeType: string; dataBase64?: string }> } | { ok: false; response: NextResponse } {
  if (files === undefined || files === null) {
    return { ok: true, files: [] };
  }
  if (!Array.isArray(files)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Invalid attachments format." }, { status: 400 }),
    };
  }
  if (files.length > MAX_ATTACHMENT_COUNT) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: `You can upload at most ${MAX_ATTACHMENT_COUNT} attachments per brief.` },
        { status: 400 }
      ),
    };
  }

  let totalBytes = 0;
  const sanitized: Array<{ name: string; size: number; mimeType: string; dataBase64?: string }> = [];

  for (const raw of files as IncomingAttachment[]) {
    const name = typeof raw?.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, 180) : "attachment";
    const mimeType = typeof raw?.mimeType === "string" ? raw.mimeType.toLowerCase().trim() : "";
    const dataBase64 = typeof raw?.dataBase64 === "string" ? raw.dataBase64 : undefined;

    if (mimeType && !ALLOWED_MIME_TYPES.has(mimeType) && !mimeType.startsWith("text/")) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: `Unsupported file type (${mimeType}) for "${name}". Upload PDF, PNG, JPG, WEBP, TXT, or MD.` },
          { status: 400 }
        ),
      };
    }

    const estimatedBytes = dataBase64
      ? Math.ceil((dataBase64.length * 3) / 4)
      : typeof raw?.size === "number" && Number.isFinite(raw.size)
      ? Math.max(0, raw.size)
      : 0;

    totalBytes += estimatedBytes;
    if (totalBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Total attachment size exceeds the 4 MB limit. Compress images or upload fewer files." },
          { status: 413 }
        ),
      };
    }

    sanitized.push({
      name,
      size: estimatedBytes,
      mimeType: mimeType || "application/octet-stream",
      dataBase64,
    });
  }

  return { ok: true, files: sanitized };
}
