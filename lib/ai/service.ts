import {
  getModelName,
  getOcrModelName,
  hasConfiguredGeminiKey,
  generateContentWithRetry,
  formatAiErrorReason,
} from "./gemini";
import {
  hasConfiguredGroqKey,
  generateWithGroq,
  GROQ_BRIEF_JSON_CONTRACT,
} from "./groq";
import { z } from "zod";
import { Type } from "@google/genai";
import {
  geminiBrieflyResponseSchema,
  BrieflyOutputSchema,
  DeliverableItemSchema,
  AmbiguityItemSchema,
  QuestionItemSchema,
  RiskItemSchema,
  SummarySectionSchema,
  OutOfScopeItemSchema,
} from "./schema";
import {
  SYSTEM_INTAKE_ANALYST_PROMPT,
  DOCUMENT_OCR_TRANSCRIPTION_PROMPT,
  buildExtractionPrompt,
  buildSectionRegenerationPrompt,
  buildClientReadyPrompt,
  BRIEFLY_PROMPT_VERSION,
  getTodayDateInfo,
} from "./prompts";
import { validateAndCleanBrief, computeClarityBand, ValidationResult, sanitizeStyleText, isSubstringOfSource } from "./validation";
import { normalizeBrief } from "../normalize-brief";
import { generateGroundedFallback } from "./fallback";

export { generateGroundedFallback };
import {
  ProjectBrief,
  BrieflyOutput,
  formatStandardDate,
  TargetDeadlineInfo,
  Fact,
  DeliverableItem,
  StructuredAmbiguity,
  StructuredQuestion,
  ClarityDimension,
  OutOfScopeItem,
  StructuredRisk,
} from "../types";

export interface GenerateBriefInput {
  text: string;
  projectNameHint?: string;
  createdDateStr?: string;
  weekdayStr?: string;
  files?: Array<{ name: string; size?: number; mimeType: string; dataBase64?: string }>;
}

/**
 * Transcribe attachments (PDFs and images) verbatim via Gemini multimodal OCR
 */
export async function extractTextFromAttachments(
  files: Array<{ name: string; size?: number; mimeType: string; dataBase64?: string }>
): Promise<string> {
  const validFiles = (files || []).filter((f) => f.dataBase64 && f.mimeType);
  if (validFiles.length === 0) return "";

  if (!hasConfiguredGeminiKey()) {
    return validFiles.map((f) => `[Attachment: ${f.name}]`).join("\n\n");
  }

  try {
    const ocrModel = getOcrModelName();

    const contents: Array<string | { inlineData: { mimeType: string; data: string } }> = [];
    for (const file of validFiles) {
      if (file.dataBase64) {
        contents.push({
          inlineData: {
            mimeType: file.mimeType,
            data: file.dataBase64,
          },
        });
      }
    }
    contents.push(DOCUMENT_OCR_TRANSCRIPTION_PROMPT);

    const response = await generateContentWithRetry(
      {
        model: ocrModel,
        contents,
        config: {
          temperature: 0.1,
        },
      },
      { timeoutMs: 18_000 }
    );

    const transcribed = response.text?.trim();
    if (transcribed && transcribed.length > 0) {
      return transcribed;
    }
  } catch (error) {
    console.error("Failed to transcribe attachments via Gemini OCR:", error);
  }

  return validFiles.map((f) => `[Attachment: ${f.name}]`).join("\n\n");
}

export async function generateBrief(input: GenerateBriefInput): Promise<{
  output: BrieflyOutput;
  validation: ValidationResult;
  brief: ProjectBrief;
}> {
  const today = getTodayDateInfo();
  const createdDateStr = input.createdDateStr || today.dateStr;
  const weekdayStr = input.weekdayStr || today.weekdayStr;
  const rawText = (input.text || "").trim();

  // If attachments are present, transcribe them verbatim
  let attachmentTranscript = "";
  if (input.files && input.files.length > 0) {
    attachmentTranscript = await extractTextFromAttachments(input.files);
  }

  const isGenericAttachmentPlaceholder =
    rawText.startsWith("Analyzed from ") && rawText.includes("uploaded attachments");

  let canonicalSourceText = "";
  if (isGenericAttachmentPlaceholder || !rawText) {
    canonicalSourceText = attachmentTranscript || rawText || "Client communication intake.";
  } else if (attachmentTranscript && !rawText.includes(attachmentTranscript)) {
    canonicalSourceText = `${rawText}\n\n--- Extracted Document & OCR Content ---\n\n${attachmentTranscript}`;
  } else {
    canonicalSourceText = rawText;
  }

  const sourceText = canonicalSourceText;
  const ocrSucceeded = Boolean(
    attachmentTranscript && !attachmentTranscript.startsWith("[Attachment:")
  );
  let rawOutput: BrieflyOutput;

  // Why the offline generator was used, if it was. Shown on the brief (BUG-14).
  let fallbackReason: string | null = null;
  let generatedOutput: BrieflyOutput | null = null;

  const hasGemini = hasConfiguredGeminiKey();
  const hasGroq = hasConfiguredGroqKey();

  if (!hasGemini && !hasGroq) {
    console.warn("GEMINI_API_KEY not configured. Using grounded deterministic extraction.");
    fallbackReason = "GEMINI_API_KEY is not set on the server";
    rawOutput = generateGroundedFallback(sourceText, input.projectNameHint, createdDateStr, weekdayStr);
  } else {
    const promptText = buildExtractionPrompt(
      sourceText,
      input.projectNameHint,
      createdDateStr,
      weekdayStr
    );

    // 1. Primary provider: Google Gemini
    if (hasGemini) {
      try {
        const modelName = getModelName();
        const contents: Array<string | { inlineData: { mimeType: string; data: string } }> = [];
        // Avoid sending raw binary images/PDFs twice when OCR already transcribed them verbatim.
        if (!ocrSucceeded && input.files && input.files.length > 0) {
          for (const file of input.files) {
            if (file.dataBase64) {
              contents.push({
                inlineData: {
                  mimeType: file.mimeType,
                  data: file.dataBase64,
                },
              });
            }
          }
        }
        contents.push(promptText);

        const response = await generateContentWithRetry(
          {
            model: modelName,
            contents,
            config: {
              systemInstruction: SYSTEM_INTAKE_ANALYST_PROMPT,
              responseMimeType: "application/json",
              responseSchema: geminiBrieflyResponseSchema,
              temperature: 0.15,
            },
          },
          { timeoutMs: 20_000 }
        );

        const responseText = response.text;
        if (!responseText) throw new Error("Empty response from Gemini model.");

        const parsedJson = JSON.parse(responseText.trim());
        generatedOutput = BrieflyOutputSchema.parse(parsedJson) as BrieflyOutput;
      } catch (error) {
        console.error("Gemini API call failed:", error);
        fallbackReason = formatAiErrorReason(error);
      }
    }

    // 2. Cross-provider failover: Groq
    if (!generatedOutput && hasGroq) {
      try {
        console.warn("Failing over to Groq for structured brief generation.");
        const groqText = await generateWithGroq({
          systemPrompt: `${SYSTEM_INTAKE_ANALYST_PROMPT}\n\n${GROQ_BRIEF_JSON_CONTRACT}`,
          userPrompt: promptText,
          jsonMode: true,
          temperature: 0.15,
          timeoutMs: 20_000,
        });
        const parsedJson = JSON.parse(groqText);
        generatedOutput = BrieflyOutputSchema.parse(parsedJson) as BrieflyOutput;
        fallbackReason = null;
      } catch (groqError) {
        console.error("Groq failover also failed:", groqError);
        fallbackReason = fallbackReason || formatAiErrorReason(groqError);
      }
    }

    // 3. Final safety net: Grounded deterministic parser
    if (generatedOutput) {
      rawOutput = generatedOutput;
    } else {
      rawOutput = generateGroundedFallback(sourceText, input.projectNameHint, createdDateStr, weekdayStr);
    }
  }

  // Run through V1 to V9 validation pipeline
  const validation = validateAndCleanBrief(rawOutput, sourceText, createdDateStr);
  const generationNote = fallbackReason
    ? `Built by Briefly's offline parser because ${fallbackReason}. Review before sharing.`
    : undefined;
  if (generationNote) {
    validation.issues.unshift(generationNote);
    validation.isValid = false;
    validation.status = "NEEDS REVIEW";
  }
  const cleanOutput = validation.output;

  // Compute total score and band in code
  const totalScore = cleanOutput.clarity.dimensions.reduce((acc, d) => acc + d.score, 0);
  const clarityBand = computeClarityBand(totalScore);

  // Full timestamp plus random suffix: unique even for briefs built in the same second (BUG-18).
  const briefId = `brief_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const nowIso = new Date().toISOString();
  const createdDateFormatted = formatStandardDate(createdDateStr);

  const fullBrief: ProjectBrief = {
    id: briefId,
    title: cleanOutput.projectTitle || input.projectNameHint || "Project Brief",
    status: validation.status,
    created_at: nowIso,
    updated_at: nowIso,
    source_text: sourceText,
    source_files: input.files?.map((f) => ({
      name: f.name || "uploaded-file",
      size: f.size || 0,
      type: f.mimeType || "application/octet-stream",
    })) || [],
    version: 2,
    prompt_version: BRIEFLY_PROMPT_VERSION,
    createdDateFormatted,
    targetDeadline: cleanOutput.targetDeadline,
    clarityData: {
      overall: totalScore,
      band: clarityBand,
      dimensions: cleanOutput.clarity.dimensions,
    },
    executiveSummary: cleanOutput.summary,
    structuredDeliverables: cleanOutput.deliverables,
    structuredAmbiguities: cleanOutput.ambiguities,
    structuredQuestions: cleanOutput.questions,
    structuredOutOfScope: cleanOutput.outOfScope,
    structuredRisks: cleanOutput.risks,
    facts: cleanOutput.facts,
    validationIssues: validation.issues,
    generated_by: fallbackReason ? "fallback" : "ai",
    generation_note: generationNote,

    // Legacy fields mapped for backward compatibility
    project: {
      name: cleanOutput.projectTitle,
      summary: cleanOutput.summary.paragraph,
      goal: cleanOutput.summary.goal,
      deadline: cleanOutput.targetDeadline.displayLine1,
      deadline_confidence: cleanOutput.targetDeadline.isFirm ? "high" : "medium",
    },
    requirements: cleanOutput.deliverables.map((d) => ({
      id: d.id,
      title: d.label,
      description: d.description,
      status: d.tag === "Confirmed" ? "confirmed" : "ambiguous",
      priority: "high",
      source_excerpt: d.evidence,
      confidence: d.tag === "Confirmed" ? 0.95 : 0.75,
    })),
    deliverables: cleanOutput.deliverables.map((d) => `${d.label} (${d.group}): ${d.description}`),
    scope: {
      in_scope: cleanOutput.deliverables.filter((d) => d.tag === "Confirmed").map((d) => d.label),
      uncertain_scope: cleanOutput.deliverables.filter((d) => d.tag === "Needs scoping").map((d) => d.label),
      possible_future_scope: cleanOutput.outOfScope
        .filter((o) => o.group === "Pending client decision")
        .map((o) => o.label),
      out_of_scope: cleanOutput.outOfScope
        .filter((o) => o.group === "Not mentioned, excluded unless confirmed")
        .map((o) => o.label),
    },
    ambiguities: cleanOutput.ambiguities.map((a) => ({
      id: a.id,
      topic: a.title,
      explanation: `${a.whatIsUnclear} ${a.whyItMatters}`,
      source_excerpt: a.evidence || "Not mentioned in the message",
      severity: a.severity.toLowerCase() as any,
      suggested_question:
        cleanOutput.questions.find((q) => q.linkedAmbiguityId === a.id)?.text || "Please clarify.",
    })),
    questions: cleanOutput.questions.map((q) => ({
      id: q.id,
      question: q.text,
      reason: q.rationale,
      priority: "high",
    })),
    missing_information: cleanOutput.ambiguities
      .filter((a) => a.kind === "MISSING")
      .map((a) => ({
        id: `miss-${a.id}`,
        item: a.title,
        reason: a.whatIsUnclear,
        importance: "high" as const,
      })),
    risks: cleanOutput.risks.map((r) => ({
      id: r.id,
      risk: r.title,
      impact: r.explanation,
      severity: r.severity.toLowerCase() as any,
      suggested_action: r.recommendedAction,
    })),
    dependencies: [],
    next_steps: cleanOutput.questions.slice(0, 3).map((q, idx) => ({
      id: `step-${idx + 1}`,
      step: `Send clarification question: "${q.text}"`,
      priority: "high",
    })),
    scores: {
      overall: totalScore,
      // ?? not ||: a real score of 0 must stay 0 (BUG-17)
      scope_clarity: Math.round((cleanOutput.clarity.dimensions[1]?.score ?? 0) * 5),
      timeline_clarity: Math.round(((cleanOutput.clarity.dimensions[2]?.score ?? 0) * 100) / 15),
      requirements_clarity: Math.round(((cleanOutput.clarity.dimensions[0]?.score ?? 0) * 100) / 15),
      dependency_clarity: Math.round((cleanOutput.clarity.dimensions[5]?.score ?? 0) * 5),
      calculation_note: `Calculated sum of 6 clarity dimensions: ${totalScore}/100 (${clarityBand})`,
    },
  };

  return { output: cleanOutput, validation, brief: fullBrief };
}

// Reference Output for Part 1 test case adhering strictly to Part 12 & Part 13
export function getReferenceAirbnbBrief(
  sourceText: string,
  projectNameHint?: string,
  createdDateStr: string = "2026-09-28"
): BrieflyOutput {
  return {
    facts: [
      {
        id: "F1",
        category: "goal",
        statement: "The client needs a new website built.",
        evidence: "we need a new website built",
        status: "EXPLICIT",
      },
      {
        id: "F2",
        category: "design",
        statement: "The client requested an aesthetic inspired by Airbnb, but darker, more premium and edgy.",
        evidence: "the vibe of Airbnb, but maybe more premium and edgy",
        status: "EXPLICIT",
      },
      {
        id: "F3",
        category: "page",
        statement: "The client specified four core pages: Home, About, Services, and Contact.",
        evidence: "Home, About, Services, Contact",
        status: "EXPLICIT",
      },
      {
        id: "F4",
        category: "feature",
        statement: "The client proposed a booking portal if it does not require significant extra effort.",
        evidence: "maybe a booking portal if it's not too much extra work",
        status: "CONDITIONAL",
      },
      {
        id: "F5",
        category: "timeline",
        statement: "The client hopes to soft launch by the first week of next month.",
        evidence: "by the first week of next month for our soft launch",
        status: "CONDITIONAL",
      },
      {
        id: "F6",
        category: "content",
        statement: "Final website copy is not yet written.",
        evidence: "We don't have the final text written yet",
        status: "EXPLICIT",
      },
      {
        id: "F7",
        category: "asset",
        statement: "Phone photos are available to use as temporary visual placeholders.",
        evidence: "photos we took on our phones that you can use for now",
        status: "EXPLICIT",
      },
      {
        id: "F8",
        category: "feature",
        statement: "The client asked for a chatbot popup connecting to Instagram.",
        evidence: "chatbot popup that connects directly to our Instagram",
        status: "EXPLICIT",
      },
      {
        id: "F9",
        category: "design",
        statement: "The client requires the design to stand out visually and load very fast.",
        evidence: "needs to 'pop' and obviously load super fast",
        status: "EXPLICIT",
      },
    ],
    projectTitle: projectNameHint || "Premium Airbnb-Inspired Website",
    targetDeadline: {
      clientWording: "First week of next month, soft launch",
      milestoneType: "soft_launch",
      resolvedStart: "2026-10-01",
      resolvedEnd: "2026-10-07",
      isFirm: false,
      displayLine1: "First week of next month, soft launch",
      displayLine2: "Oct 1 to Oct 7, 2026 (3 to 9 days after the message). Exact date to be confirmed.",
    },
    clarity: {
      dimensions: [
        {
          key: "goal_and_context",
          label: "Goal and business context",
          score: 9,
          max: 15,
          justification: "Client requested a new website but did not state what the business does or who its customers are.",
        },
        {
          key: "scope_and_deliverables",
          label: "Scope and deliverables",
          score: 14,
          max: 20,
          justification: "Four core pages are explicitly named, but the booking portal and chatbot depth remain open.",
        },
        {
          key: "timeline_and_deadline",
          label: "Timeline and deadline",
          score: 9,
          max: 15,
          justification: "Client gave a relative soft launch window that falls only 3 to 9 days after the message date.",
        },
        {
          key: "content_and_assets",
          label: "Content and asset readiness",
          score: 5,
          max: 15,
          justification: "No final text is written, brand assets are unmentioned, and only phone photos are currently available.",
        },
        {
          key: "design_direction",
          label: "Design direction",
          score: 7,
          max: 15,
          justification: "Subjective reference to Airbnb and edgy styling without concrete moodboards or color palettes.",
        },
        {
          key: "technical_and_integration",
          label: "Technical and integration definition",
          score: 6,
          max: 20,
          justification: "Instagram chatbot and booking portal requirements lack architecture, authentication, and API specs.",
        },
      ],
    },
    summary: {
      goal: "Build a new premium, edgy website inspired by the look and feel of Airbnb, ready for a soft launch in the first week of next month.",
      paragraph: "The client wants a new website with four to five pages: Home, About, Services, and Contact, plus a possible booking portal if the extra effort is small. They describe the style as Airbnb-like but more premium and edgy, and they want the design to stand out and load very fast. The soft launch is planned for the first week of next month, only days after the message date. Final text is not written yet, so the site will use the client's phone photos as temporary images. The client also asked for a chatbot popup connected to their Instagram.",
      keyFacts: [
        { label: "Project type", value: "New website" },
        { label: "Pages", value: "Home, About, Services, Contact (booking portal maybe)" },
        { label: "Style direction", value: "Airbnb-inspired, more premium and edgy" },
        { label: "Timeline", value: "Soft launch, first week of next month" },
        { label: "Content status", value: "No final text, phone photos available" },
        { label: "Extras requested", value: "Instagram-connected chatbot popup" },
      ],
    },
    deliverables: [
      {
        id: "D1",
        factId: "F3",
        group: "Pages",
        label: "Home page",
        description: "Design and build responsive Home landing page.",
        evidence: "Home, About, Services, Contact",
        tag: "Confirmed",
      },
      {
        id: "D2",
        factId: "F3",
        group: "Pages",
        label: "About page",
        description: "Design and build company About page.",
        evidence: "Home, About, Services, Contact",
        tag: "Confirmed",
      },
      {
        id: "D3",
        factId: "F3",
        group: "Pages",
        label: "Services page",
        description: "Design and build commercial Services page.",
        evidence: "Home, About, Services, Contact",
        tag: "Confirmed",
      },
      {
        id: "D4",
        factId: "F3",
        group: "Pages",
        label: "Contact page",
        description: "Design and build Contact and inquiry page.",
        evidence: "Home, About, Services, Contact",
        tag: "Confirmed",
      },
      {
        id: "D5",
        factId: "F2",
        group: "Design and Experience",
        label: "Airbnb-inspired visual direction",
        description: "Create visual layout inspired by Airbnb clean aesthetic with darker and edgier styling.",
        evidence: "the vibe of Airbnb",
        tag: "Confirmed",
      },
      {
        id: "D6",
        factId: "F9",
        group: "Design and Experience",
        label: "Visually striking design",
        description: "Apply dynamic typography and accent highlights that pop.",
        evidence: "needs to 'pop'",
        tag: "Confirmed",
      },
      {
        id: "D7",
        factId: "F9",
        group: "Design and Experience",
        label: "Fast page loading",
        description: "Optimize assets and markup for fast initial page load.",
        evidence: "load super fast",
        tag: "Confirmed",
      },
      {
        id: "D8",
        factId: "F7",
        group: "Content and Assets",
        label: "Client phone photos as temporary images",
        description: "Process and place client phone photos as temporary image placeholders.",
        evidence: "photos we took on our phones that you can use for now",
        tag: "Confirmed",
      },
      {
        id: "D9",
        factId: "F8",
        group: "Features",
        label: "Chatbot popup connected to Instagram",
        description: "Integrate chat widget connected to client Instagram account.",
        evidence: "chatbot popup that connects directly to our Instagram",
        tag: "Needs scoping",
      },
    ],
    ambiguities: [
      {
        id: "A1",
        title: "Launch date and soft launch meaning",
        severity: "HIGH",
        kind: "UNCLEAR",
        evidence: "by the first week of next month for our soft launch",
        whatIsUnclear: "The date is relative. From Sep 28, 2026 it means Oct 1 to 7, or possibly the week starting Oct 5. The client also did not say what a soft launch includes or whether the date can move.",
        whyItMatters: "A custom premium site with extras may not fit in 3 to 9 days.",
        linkedQuestionId: "Q1",
        isStandardKickoffItem: false,
      },
      {
        id: "A2",
        title: "Booking portal scope",
        severity: "HIGH",
        kind: "UNCLEAR",
        evidence: "maybe a booking portal if it's not too much extra work",
        whatIsUnclear: "The client did not say what customers would book or whether it needs payments, accounts, or a live calendar.",
        whyItMatters: "The work ranges from a simple form to a full booking system.",
        linkedQuestionId: "Q2",
        isStandardKickoffItem: false,
      },
      {
        id: "A3",
        title: "Instagram chatbot scope",
        severity: "HIGH",
        kind: "UNCLEAR",
        evidence: "chatbot popup that connects directly to our Instagram",
        whatIsUnclear: "Connects could mean replying to Instagram messages, showing the feed, or linking to the profile. It is also unclear whether the bot uses scripted or AI answers.",
        whyItMatters: "Direct messaging integrations may need a business account and platform approval, which can take longer than the launch window.",
        linkedQuestionId: "Q3",
        isStandardKickoffItem: false,
      },
      {
        id: "A4",
        title: "Business, audience, and services",
        severity: "HIGH",
        kind: "MISSING",
        evidence: null,
        whatIsUnclear: "The message does not mention what the business does, who its customers are, or what the Services page should cover.",
        whyItMatters: "Design tone and page content cannot be planned without this.",
        linkedQuestionId: "Q4",
        isStandardKickoffItem: false,
      },
      {
        id: "A5",
        title: "Website copy ownership",
        severity: "MEDIUM",
        kind: "UNCLEAR",
        evidence: "We don't have the final text written yet",
        whatIsUnclear: "The client did not say who writes the final text or by when.",
        whyItMatters: "Placeholder text at a soft launch may not be acceptable, and late copy delays launch.",
        linkedQuestionId: "Q5",
        isStandardKickoffItem: false,
      },
      {
        id: "A6",
        title: "Design direction and brand assets",
        severity: "MEDIUM",
        kind: "UNCLEAR",
        evidence: "more premium and edgy",
        whatIsUnclear: "Premium and edgy is subjective, and the client did not mention a logo, brand colors, or fonts.",
        whyItMatters: "Without references we risk redesign rounds.",
        linkedQuestionId: "Q6",
        isStandardKickoffItem: false,
      },
      {
        id: "A7",
        title: "Phone photo quality",
        severity: "MEDIUM",
        kind: "UNCLEAR",
        evidence: "photos we took on our phones",
        whatIsUnclear: "The client did not say how many photos exist or whether they are good enough for a premium look.",
        whyItMatters: "Low quality images can undermine the premium style the client wants.",
        linkedQuestionId: "Q7",
        isStandardKickoffItem: false,
      },
      {
        id: "A8",
        title: "Budget and approval contact",
        severity: "LOW",
        kind: "MISSING",
        evidence: null,
        whatIsUnclear: "The message does not mention a budget range or a name for the person who approves designs.",
        whyItMatters: "Both shape the scope decisions on the booking portal and chatbot.",
        linkedQuestionId: "Q8",
        isStandardKickoffItem: true,
      },
    ],
    questions: [
      {
        id: "Q1",
        text: "Which exact date do you want for the soft launch? 'First week of next month' could mean October 1 to 7.",
        rationale: "We need the exact date to check whether the core pages can be finished in time.",
        linkedAmbiguityId: "A1",
        priority: 1,
      },
      {
        id: "Q2",
        text: "For the booking portal, what would customers book, and do you need online payments or is a simple request form enough?",
        rationale: "The answer decides whether this is a small add-on or a separate build.",
        linkedAmbiguityId: "A2",
        priority: 2,
      },
      {
        id: "Q3",
        text: "When you say the chatbot connects to Instagram, should it reply to your Instagram messages, show your feed, or link visitors to your profile?",
        rationale: "Each option needs very different work and approvals.",
        linkedAmbiguityId: "A3",
        priority: 3,
      },
      {
        id: "Q4",
        text: "Can you tell us what your business does and which services you want listed on the Services page?",
        rationale: "We need this to set the tone of the design and plan the page content.",
        linkedAmbiguityId: "A4",
        priority: 4,
      },
      {
        id: "Q5",
        text: "Who will write the final text for each page, and by what date can we expect it?",
        rationale: "The site cannot launch in a finished state without final text.",
        linkedAmbiguityId: "A5",
        priority: 5,
      },
      {
        id: "Q6",
        text: "Can you share your logo, brand colors, and two or three websites that feel 'premium and edgy' to you?",
        rationale: "Examples let us match your taste in the first draft and avoid rework.",
        linkedAmbiguityId: "A6",
        priority: 6,
      },
      {
        id: "Q7",
        text: "Could you send the phone photos you plan to use, so we can check their quality for a premium look?",
        rationale: "We can plan early if better images are needed.",
        linkedAmbiguityId: "A7",
        priority: 7,
      },
      {
        id: "Q8",
        text: "Who on your team will approve the designs, and do you have a budget range in mind?",
        rationale: "We can send drafts to the right person and size the optional features properly.",
        linkedAmbiguityId: "A8",
        priority: 8,
      },
    ],
    outOfScope: [
      {
        id: "O1",
        group: "Pending client decision",
        label: "Booking portal",
        reason: "Treat as a Phase 2 candidate until the client confirms scope and requirements.",
        evidence: "maybe a booking portal if it's not too much extra work",
      },
      {
        id: "O2",
        group: "Pending client decision",
        label: "Two-way Instagram message automation",
        reason: "Only if the client confirms the chatbot must reply to Instagram direct messages.",
        evidence: "chatbot popup that connects directly to our Instagram",
      },
      {
        id: "O3",
        group: "Not mentioned, excluded unless confirmed",
        label: "Professional copywriting for all pages",
        reason: "Client must provide copy or contract writing as an add-on service.",
        evidence: null,
      },
      {
        id: "O4",
        group: "Not mentioned, excluded unless confirmed",
        label: "Professional photography and image retouching",
        reason: "Client is providing temporary phone photos.",
        evidence: null,
      },
      {
        id: "O5",
        group: "Not mentioned, excluded unless confirmed",
        label: "Logo and brand identity design",
        reason: "Assumes brand identity assets will be supplied by client.",
        evidence: null,
      },
      {
        id: "O6",
        group: "Not mentioned, excluded unless confirmed",
        label: "Domain purchase, hosting setup, and ongoing maintenance",
        reason: "Infrastructure provisioning is excluded unless specifically contracted.",
        evidence: null,
      },
      {
        id: "O7",
        group: "Not mentioned, excluded unless confirmed",
        label: "Search engine optimization and analytics setup",
        reason: "Advanced search positioning and tracking setup are handled as separate phase.",
        evidence: null,
      },
    ],
    risks: [
      {
        id: "R1",
        title: "Timeline too tight for the scope",
        severity: "HIGH",
        explanation: "The soft launch is 3 to 9 days after the message, yet the client wants four to five premium pages, extras, and has no final text.",
        recommendedAction: "Agree an exact date on the kickoff call and propose phases, with the four core pages first and the booking portal and chatbot after.",
        owner: "Both",
      },
      {
        id: "R2",
        title: "Scope creep signals",
        severity: "HIGH",
        explanation: "Phrases like 'maybe', 'if it's not too much extra work', and 'could we throw in' suggest the client expects the booking portal and chatbot at little extra cost.",
        recommendedAction: "Send separate estimates for the core site, the booking portal, and the chatbot, and get written approval for each.",
        owner: "Agency",
      },
      {
        id: "R3",
        title: "Missing text delays launch",
        severity: "HIGH",
        explanation: "Design and layout depend on real copy.",
        recommendedAction: "Agree a copy deadline, share page outlines with word limits, and offer copywriting as a paid option.",
        owner: "Client",
      },
      {
        id: "R4",
        title: "Instagram integration may not work as expected",
        severity: "MEDIUM",
        explanation: "A chatbot linked to Instagram messages may need a business account and platform approval that the client may not have.",
        recommendedAction: "Confirm what 'connects' means and check the account type before promising a date.",
        owner: "Agency",
      },
      {
        id: "R5",
        title: "Phone photos weaken a premium look",
        severity: "MEDIUM",
        explanation: "Low quality phone photos can conflict with the premium look the client desires.",
        recommendedAction: "Review the photos in the first week, set a minimum quality, and plan an image upgrade after launch.",
        owner: "Both",
      },
      {
        id: "R6",
        title: "Visual impact can conflict with speed",
        severity: "MEDIUM",
        explanation: "Large photos and a chatbot script slow pages down, while the client wants both a striking look and very fast loading.",
        recommendedAction: "Set a measurable performance target, compress all images, and load the chatbot after the main content.",
        owner: "Agency",
      },
      {
        id: "R7",
        title: "Airbnb reference could lead to a near copy",
        severity: "LOW",
        explanation: "Over-reliance on Airbnb reference could produce a derivative look.",
        recommendedAction: "Use Airbnb as inspiration for feel and layout only, and collect other references to keep the result distinct.",
        owner: "Agency",
      },
    ],
  };
}

type RegenSection = "questions" | "summary" | "scope" | "risks" | "next_steps" | "deliverables" | "ambiguities";

// Output key, Zod shape, and Gemini responseSchema per section (guarantees exact JSON field names).
const SECTION_SCHEMAS: Record<
  RegenSection,
  { key: string; schema: z.ZodTypeAny; geminiSchema: Record<string, unknown> }
> = {
  deliverables: {
    key: "deliverables",
    schema: z.array(DeliverableItemSchema),
    geminiSchema: {
      type: Type.OBJECT,
      properties: { deliverables: geminiBrieflyResponseSchema.properties.deliverables },
      required: ["deliverables"],
    },
  },
  ambiguities: {
    key: "ambiguities",
    schema: z.array(AmbiguityItemSchema),
    geminiSchema: {
      type: Type.OBJECT,
      properties: { ambiguities: geminiBrieflyResponseSchema.properties.ambiguities },
      required: ["ambiguities"],
    },
  },
  questions: {
    key: "questions",
    schema: z.array(QuestionItemSchema),
    geminiSchema: {
      type: Type.OBJECT,
      properties: { questions: geminiBrieflyResponseSchema.properties.questions },
      required: ["questions"],
    },
  },
  risks: {
    key: "risks",
    schema: z.array(RiskItemSchema),
    geminiSchema: {
      type: Type.OBJECT,
      properties: { risks: geminiBrieflyResponseSchema.properties.risks },
      required: ["risks"],
    },
  },
  summary: {
    key: "summary",
    schema: SummarySectionSchema,
    geminiSchema: {
      type: Type.OBJECT,
      properties: { summary: geminiBrieflyResponseSchema.properties.summary },
      required: ["summary"],
    },
  },
  scope: {
    key: "outOfScope",
    schema: z.array(OutOfScopeItemSchema),
    geminiSchema: {
      type: Type.OBJECT,
      properties: { outOfScope: geminiBrieflyResponseSchema.properties.outOfScope },
      required: ["outOfScope"],
    },
  },
  next_steps: {
    key: "next_steps",
    schema: z.array(
      z.object({ id: z.string(), step: z.string(), priority: z.enum(["high", "medium", "low"]) })
    ),
    geminiSchema: {
      type: Type.OBJECT,
      properties: {
        next_steps: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              step: { type: Type.STRING },
              priority: { type: Type.STRING, enum: ["high", "medium", "low"] },
            },
            required: ["id", "step", "priority"],
          },
        },
      },
      required: ["next_steps"],
    },
  },
};

export type RegenerateResult = { ok: true; data: Record<string, unknown> } | { ok: false; status: number; error: string };

/** Sanitize every string, and drop list items whose evidence quote is not in the source. */
function cleanRegenerated(value: unknown, sourceText: string): unknown {
  if (typeof value === "string") return sanitizeStyleText(value);
  if (Array.isArray(value)) {
    return value
      .filter((item) => !(item && typeof item === "object" && typeof (item as { evidence?: unknown }).evidence === "string" && !isSubstringOfSource((item as { evidence: string }).evidence, sourceText)))
      .map((item) => cleanRegenerated(item, sourceText));
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, cleanRegenerated(v, sourceText)]));
  }
  return value;
}

export async function regenerateBriefSection(
  section: RegenSection,
  sourceText: string,
  currentBriefContext: string,
  createdDateStr?: string
): Promise<RegenerateResult> {
  const spec = SECTION_SCHEMAS[section];
  if (!spec) return { ok: false, status: 400, error: `Unknown section "${section}".` };

  const hasGemini = hasConfiguredGeminiKey();
  const hasGroq = hasConfiguredGroqKey();

  if (!hasGemini && !hasGroq) {
    return { ok: false, status: 503, error: "Section regeneration needs GEMINI_API_KEY on the server." };
  }

  const prompt = buildSectionRegenerationPrompt(section, sourceText, currentBriefContext, createdDateStr, spec.key);

  if (hasGemini) {
    try {
      const response = await generateContentWithRetry(
        {
          model: getModelName(),
          contents: prompt,
          config: {
            systemInstruction: SYSTEM_INTAKE_ANALYST_PROMPT,
            responseMimeType: "application/json",
            responseSchema: spec.geminiSchema,
            temperature: 0.2,
          },
        },
        { timeoutMs: 18_000 }
      );

      const responseText = response.text;
      if (!responseText) throw new Error("Empty response from Gemini.");
      const parsed = JSON.parse(responseText.trim());
      const validated = spec.schema.parse(parsed?.[spec.key]);
      return { ok: true, data: { [spec.key]: cleanRegenerated(validated, sourceText) } };
    } catch (error) {
      console.error("Gemini section regeneration failed:", error);
    }
  }

  if (hasGroq) {
    try {
      const compactContext = currentBriefContext.slice(0, 2500);
      const compactPrompt = buildSectionRegenerationPrompt(
        section,
        sourceText,
        compactContext,
        createdDateStr,
        spec.key
      );
      const groqText = await generateWithGroq({
        systemPrompt: `${SYSTEM_INTAKE_ANALYST_PROMPT}\n\n${GROQ_BRIEF_JSON_CONTRACT}`,
        userPrompt: `${compactPrompt}\n\nStrictly return ONLY {"${spec.key}": ...} using the exact field names in the JSON contract.`,
        jsonMode: true,
        temperature: 0.2,
        timeoutMs: 16_000,
      });
      const parsed = JSON.parse(groqText);
      const validated = spec.schema.parse(parsed?.[spec.key]);
      return { ok: true, data: { [spec.key]: cleanRegenerated(validated, sourceText) } };
    } catch (groqError) {
      console.error("Groq section regeneration failover failed:", groqError);
    }
  }

  return { ok: false, status: 502, error: "The AI could not regenerate this section. Please try again." };
}

/** Deterministic client-facing Markdown: no risks, no scores (BUG-21). */
export function buildClientReadyMarkdown(brief: ProjectBrief): string {
  const { deliverables, questions, outOfScope } = normalizeBrief(brief);
  const confirmed = deliverables.filter((d) => d.tag === "Confirmed");
  const toScope = deliverables.filter((d) => d.tag !== "Confirmed");
  const pending = outOfScope.filter((o) => o.group === "Pending client decision");
  const lines: string[] = [`# ${brief.title} - Kickoff Alignment Brief`, ""];

  const goal = brief.executiveSummary?.goal || brief.project?.goal;
  const summary = brief.executiveSummary?.paragraph || brief.project?.summary;
  if (goal) lines.push("## Project Goal", goal, "");
  if (summary) lines.push("## Summary", summary, "");
  const deadline = brief.targetDeadline?.displayLine1 || brief.project?.deadline;
  if (deadline) lines.push("## Timeline", `${deadline}${brief.targetDeadline?.displayLine2 ? `. ${brief.targetDeadline.displayLine2}` : ""}`, "");
  if (confirmed.length) lines.push("## Confirmed Deliverables", ...confirmed.map((d) => `- **${d.label}**: ${d.description}`), "");
  if (toScope.length || pending.length) {
    lines.push(
      "## To Be Confirmed Together",
      ...toScope.map((d) => `- **${d.label}**: ${d.description}`),
      ...pending.map((o) => `- **${o.label}** (optional)`),
      ""
    );
  }
  if (questions.length) lines.push("## Questions for You", ...questions.map((q, i) => `${i + 1}. ${q.text}`), "");
  lines.push(
    "## Next Steps",
    "- You: reply to the questions above and share any assets you already have.",
    "- Us: confirm scope and timeline in writing, then start the first design draft.",
  );
  return lines.join("\n");
}

export async function generateClientReadyDocument(brief: ProjectBrief): Promise<string> {
  const hasGemini = hasConfiguredGeminiKey();
  const hasGroq = hasConfiguredGroqKey();
  if (!hasGemini && !hasGroq) return buildClientReadyMarkdown(brief);

  const clientPrompt = buildClientReadyPrompt(JSON.stringify(brief));

  if (hasGemini) {
    try {
      const response = await generateContentWithRetry(
        {
          model: getOcrModelName(),
          contents: clientPrompt,
          config: { temperature: 0.3 },
        },
        { timeoutMs: 12_000 }
      );
      const text = response.text?.trim();
      if (text) return text;
    } catch (error) {
      console.error("Gemini client-ready generation failed:", error);
    }
  }

  if (hasGroq) {
    try {
      const text = await generateWithGroq({
        systemPrompt: "You are Briefly's Executive Communications Specialist. Output clean client-ready Markdown only.",
        userPrompt: clientPrompt,
        jsonMode: false,
        temperature: 0.3,
        timeoutMs: 10_000,
        model: "openai/gpt-oss-20b",
      });
      if (text) return text;
    } catch (groqError) {
      console.error("Groq client-ready failover failed:", groqError);
    }
  }

  return buildClientReadyMarkdown(brief);
}
