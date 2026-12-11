function cleanGroqKey(raw?: string): string | null {
  const val = raw?.trim();
  if (!val) return null;
  if (val.startsWith("PASTE_YOUR_") || val.startsWith("your_")) {
    return null;
  }
  return val;
}

export function getGroqApiKey(): string | null {
  return cleanGroqKey(process.env.GROQ_API_KEY);
}

export function hasConfiguredGroqKey(): boolean {
  return Boolean(getGroqApiKey());
}

export function getGroqModelName(): string {
  return process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-120b";
}

function stripJsonWrapper(raw: string): string {
  let cleaned = raw.trim();
  // Remove <think>...</think> reasoning blocks if a model emits them
  cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  // Remove markdown code fences if present
  const fenceMatch = cleaned.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }
  return cleaned;
}

export interface GroqChatOptions {
  systemPrompt: string;
  userPrompt: string;
  jsonMode?: boolean;
  temperature?: number;
  timeoutMs?: number;
  model?: string;
}

export async function generateWithGroq(options: GroqChatOptions): Promise<string> {
  const apiKey = getGroqApiKey();
  if (!apiKey) {
    throw new Error("GROQ_API_KEY is not configured.");
  }

  const primaryModel = options.model || getGroqModelName();
  const cascade = Array.from(
    new Set([primaryModel, "openai/gpt-oss-20b", "qwen/qwen3.8-27b"].filter(Boolean))
  );
  const timeoutMs = options.timeoutMs ?? 18_000;

  let lastError: unknown;

  for (let i = 0; i < cascade.length; i++) {
    const model = cascade[i];
    try {
      const body: Record<string, unknown> = {
        model,
        temperature: options.temperature ?? 0.15,
        max_completion_tokens: 6144,
        messages: [
          { role: "system", content: options.systemPrompt },
          { role: "user", content: options.userPrompt },
        ],
      };

      if (model.startsWith("openai/gpt-oss")) {
        body.reasoning_effort = "low";
      }

      if (options.jsonMode) {
        body.response_format = { type: "json_object" };
      }

      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        throw new Error(`Groq HTTP ${res.status} (${model}): ${errText.slice(0, 220)}`);
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data?.choices?.[0]?.message?.content;
      if (!content || !content.trim()) {
        throw new Error(`Empty response from Groq model ${model}.`);
      }

      return options.jsonMode ? stripJsonWrapper(content) : content.trim();
    } catch (error) {
      lastError = error;
      const reason = error instanceof Error ? error.message.slice(0, 160) : String(error);
      if (i < cascade.length - 1) {
        console.warn(`Groq model (${model}) failed (${reason}); trying ${cascade[i + 1]}.`);
      }
    }
  }

  throw lastError;
}

export const GROQ_BRIEF_JSON_CONTRACT = `Return ONLY a single valid JSON object matching this exact structure and enum values:
{
  "facts": [{"id":"F1","category":"goal|page|feature|design|content|asset|timeline|technical|budget|contact|other","statement":"string","evidence":"verbatim <=25 words","status":"EXPLICIT|CONDITIONAL|IMPLIED"}],
  "projectTitle": "3 to 7 words",
  "targetDeadline": {"clientWording":"string or null","milestoneType":"soft_launch|full_launch|approximate_target|firm_deadline|flexible_window|unspecified","resolvedStart":"YYYY-MM-DD or null","resolvedEnd":"YYYY-MM-DD or null","isFirm":true|false|null,"displayLine1":"string","displayLine2":"string"},
  "clarity": {"dimensions":[{"key":"goal_and_context","label":"Goal and business context","score":0,"max":15,"justification":"string"},{"key":"scope_and_deliverables","label":"Scope and deliverables","score":0,"max":20,"justification":"string"},{"key":"timeline_and_deadline","label":"Timeline and deadline","score":0,"max":15,"justification":"string"},{"key":"content_and_assets","label":"Content and asset readiness","score":0,"max":15,"justification":"string"},{"key":"design_direction","label":"Design direction","score":0,"max":15,"justification":"string"},{"key":"technical_and_integration","label":"Technical and integration definition","score":0,"max":20,"justification":"string"}]},
  "summary": {"goal":"string","paragraph":"string","keyFacts":[{"label":"string","value":"string"}]},
  "deliverables": [{"id":"D1","factId":"F1","group":"Pages|Design and Experience|Content and Assets|Features","label":"string","description":"string","evidence":"verbatim quote","tag":"Confirmed|Needs scoping"}],
  "ambiguities": [{"id":"A1","title":"string","severity":"HIGH|MEDIUM|LOW","kind":"UNCLEAR|MISSING|CONFLICT","evidence":"verbatim quote or null","whatIsUnclear":"string","whyItMatters":"string","linkedQuestionId":"Q1","isStandardKickoffItem":false}],
  "questions": [{"id":"Q1","text":"<=30 words","rationale":"string","linkedAmbiguityId":"A1","priority":1}],
  "outOfScope": [{"id":"O1","group":"Pending client decision|Not mentioned, excluded unless confirmed","label":"string","reason":"string","evidence":"verbatim quote or null"}],
  "risks": [{"id":"R1","title":"string","severity":"HIGH|MEDIUM|LOW","explanation":"string","recommendedAction":"string","owner":"Agency|Client|Both"}]
}`;
