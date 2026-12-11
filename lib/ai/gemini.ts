import { GoogleGenAI } from "@google/genai";

const clientCache = new Map<string, GoogleGenAI>();

function cleanApiKey(raw?: string): string | null {
  const val = raw?.trim();
  if (!val) return null;
  if (
    val === "MY_GEMINI_API_KEY" ||
    val.startsWith("your_") ||
    val.startsWith("PASTE_YOUR_") ||
    val.startsWith("gsk_") ||
    val.startsWith("xai-")
  ) {
    return null;
  }
  return val;
}

export function getPrimaryApiKey(): string | null {
  return cleanApiKey(process.env.GEMINI_API_KEY);
}

export function getFallbackApiKey(): string | null {
  return cleanApiKey(process.env.GEMINI_FALLBACK_API_KEY);
}

export function hasConfiguredGeminiKey(): boolean {
  return Boolean(getPrimaryApiKey() || getFallbackApiKey());
}

export function getGeminiClient(explicitApiKey?: string): GoogleGenAI {
  const apiKey = explicitApiKey || getPrimaryApiKey() || getFallbackApiKey();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured in environment variables.");
  }

  let client = clientCache.get(apiKey);
  if (!client) {
    client = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
    clientCache.set(apiKey, client);
  }
  return client;
}

export function getModelName(): string {
  return process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash";
}

export function getOcrModelName(): string {
  return process.env.GEMINI_OCR_MODEL?.trim() || "gemini-3.5-flash-lite";
}

export function getFallbackModelName(): string {
  return process.env.GEMINI_FALLBACK_MODEL?.trim() || "gemini-3.5-flash-lite";
}

function isRetryableOrFallbackError(error: unknown): boolean {
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    msg.includes("503") ||
    msg.includes("429") ||
    msg.includes("404") ||
    msg.includes("unavailable") ||
    msg.includes("high demand") ||
    msg.includes("overloaded") ||
    msg.includes("resource_exhausted") ||
    msg.includes("rate limit") ||
    msg.includes("timed out") ||
    msg.includes("timeout") ||
    msg.includes("aborted") ||
    msg.includes("econnreset") ||
    msg.includes("fetch failed")
  );
}

export async function generateContentWithRetry(
  params: Omit<Parameters<GoogleGenAI["models"]["generateContent"]>[0], "model"> & {
    model?: string;
  },
  options: { timeoutMs?: number } = {}
) {
  const primaryKey = getPrimaryApiKey();
  const fallbackKey = getFallbackApiKey();
  const activeKey = primaryKey || fallbackKey;
  if (!activeKey) {
    throw new Error("GEMINI_API_KEY is not configured in environment variables.");
  }

  const primaryModel = params.model || getModelName();
  const fallbackModel = getFallbackModelName();
  const timeoutMs = options.timeoutMs ?? 18_000;

  // Build ordered unique cascade: primary -> fallback -> ultra-fast lite model
  const modelCascade = Array.from(
    new Set([primaryModel, fallbackModel, "gemini-3.1-flash-lite"].filter(Boolean))
  );

  const invoke = async (apiKey: string, model: string, ms: number) => {
    const ai = getGeminiClient(apiKey);
    return ai.models.generateContent({
      ...params,
      model,
      config: {
        ...params.config,
        abortSignal: AbortSignal.timeout(ms),
      },
    });
  };

  let lastError: unknown;

  // 1. Cascade quickly across models on primary key (no wasted double-timeout on the same slow model)
  for (let i = 0; i < modelCascade.length; i++) {
    const model = modelCascade[i];
    const perModelTimeout = i === 0 ? timeoutMs : Math.min(timeoutMs, 15_000);
    try {
      return await invoke(activeKey, model, perModelTimeout);
    } catch (error) {
      lastError = error;
      if (!isRetryableOrFallbackError(error)) {
        break;
      }
      if (i < modelCascade.length - 1) {
        console.warn(
          `Gemini model (${model}) unavailable/timed out; cascading to ${modelCascade[i + 1]}.`
        );
      }
    }
  }

  // 2. Secondary Google Cloud API key failover (when GEMINI_FALLBACK_API_KEY is configured)
  if (primaryKey && fallbackKey && fallbackKey !== primaryKey) {
    const failoverModel = fallbackModel || "gemini-3.1-flash-lite";
    try {
      console.warn(
        `Primary Gemini API key failed; failing over to GEMINI_FALLBACK_API_KEY with ${failoverModel}.`
      );
      return await invoke(fallbackKey, failoverModel, 15_000);
    } catch (fallbackKeyError) {
      lastError = fallbackKeyError;
    }
  }

  throw lastError;
}

/**
 * Turns raw SDK / HTTP error payloads into concise, human-readable text suitable for UI display.
 */
export function formatAiErrorReason(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  const lower = raw.toLowerCase();

  if (lower.includes("503") || lower.includes("unavailable") || lower.includes("high demand") || lower.includes("overloaded")) {
    return "the AI model was temporarily busy due to high demand";
  }
  if (lower.includes("429") || lower.includes("resource_exhausted") || lower.includes("quota") || lower.includes("rate limit")) {
    return "the AI request quota was temporarily reached";
  }
  if (lower.includes("api_key") || lower.includes("api key") || lower.includes("401") || lower.includes("403") || lower.includes("permission")) {
    return "the server AI credentials could not be verified";
  }
  if (lower.includes("timeout") || lower.includes("timed out") || lower.includes("aborted") || lower.includes("fetch failed")) {
    return "the AI service timed out";
  }
  if (lower.includes("json") || lower.includes("zod") || lower.includes("parse")) {
    return "the AI response did not match the strict brief schema";
  }
  return "the AI service was temporarily unavailable";
}
