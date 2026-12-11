"use client";

import React, { useState, useRef, useEffect } from "react";
import {
  ProjectBrief,
  formatStandardDate,
} from "@/lib/types";
import { normalizeBrief } from "@/lib/normalize-brief";
import { computeClarityBand } from "@/lib/ai/validation";
import { useToast } from "@/components/ui/toast";
import { exportBriefToPdf } from "@/lib/export-pdf";
import { isSampleBriefId } from "@/lib/storage";
import {
  FileText,
  CheckCircle2,
  Copy,
  Share2,
  Download,
  Edit3,
  Check,
  X,
  Eye,
  ArrowLeft,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Globe,
  Lock,
  ExternalLink,
  Plus,
  Loader2,
  Trash2,
} from "lucide-react";

type RegenSection =
  | "summary"
  | "deliverables"
  | "ambiguities"
  | "questions"
  | "scope"
  | "risks";

interface BriefViewProps {
  brief: ProjectBrief;
  onUpdateBrief: (updated: ProjectBrief) => void;
  onToggleShare?: (brief: ProjectBrief, share: boolean) => Promise<boolean>;
  onBackToDashboard?: () => void;
  onNewBrief?: () => void;
}

/** Safe, dependency-free Markdown renderer for Client-Ready Brief preview. */
function renderInlineBold(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={i} className="font-semibold text-neutral-950 dark:text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

function FormattedMarkdownPreview({ markdown }: { markdown: string }) {
  const lines = markdown.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let listItems: { ordered: boolean; text: string }[] = [];

  const flushList = (keyPrefix: string) => {
    if (listItems.length === 0) return;
    const isOrdered = listItems[0].ordered;
    const ListTag = isOrdered ? "ol" : "ul";
    blocks.push(
      <ListTag
        key={`${keyPrefix}-list-${blocks.length}`}
        className={`space-y-1.5 pl-5 text-sm text-neutral-700 dark:text-neutral-300 ${
          isOrdered ? "list-decimal" : "list-disc"
        }`}
      >
        {listItems.map((item, idx) => (
          <li key={idx} className="leading-relaxed">
            {renderInlineBold(item.text)}
          </li>
        ))}
      </ListTag>
    );
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(`empty-${idx}`);
      return;
    }

    if (line.startsWith("### ")) {
      flushList(`h3-${idx}`);
      blocks.push(
        <h4 key={idx} className="text-sm font-bold text-neutral-900 dark:text-white pt-2">
          {renderInlineBold(line.slice(4))}
        </h4>
      );
      return;
    }

    if (line.startsWith("## ")) {
      flushList(`h2-${idx}`);
      blocks.push(
        <h3
          key={idx}
          className="text-base font-bold text-neutral-950 dark:text-white pt-4 pb-1 border-b border-neutral-100 dark:border-neutral-800"
        >
          {renderInlineBold(line.slice(3))}
        </h3>
      );
      return;
    }

    if (line.startsWith("# ")) {
      flushList(`h1-${idx}`);
      blocks.push(
        <h2 key={idx} className="text-xl font-extrabold text-neutral-950 dark:text-white tracking-tight">
          {renderInlineBold(line.slice(2))}
        </h2>
      );
      return;
    }

    const bulletMatch = line.match(/^[-*]\s+(.*)$/);
    if (bulletMatch) {
      if (listItems.length > 0 && listItems[0].ordered) flushList(`switch-${idx}`);
      listItems.push({ ordered: false, text: bulletMatch[1] });
      return;
    }

    const orderedMatch = line.match(/^\d+\.\s+(.*)$/);
    if (orderedMatch) {
      if (listItems.length > 0 && !listItems[0].ordered) flushList(`switch-${idx}`);
      listItems.push({ ordered: true, text: orderedMatch[1] });
      return;
    }

    flushList(`p-${idx}`);
    blocks.push(
      <p key={idx} className="text-sm text-neutral-700 dark:text-neutral-300 leading-relaxed">
        {renderInlineBold(line)}
      </p>
    );
  });

  flushList("end");
  return <div className="space-y-2.5">{blocks}</div>;
}

/** Highlights a verbatim excerpt inside raw client source text. */
function HighlightedSourceText({ source, excerpt }: { source: string; excerpt: string | null }) {
  if (!source) {
    return (
      <span className="text-neutral-400 italic">
        No raw source communication attached to this brief.
      </span>
    );
  }
  if (!excerpt) return <>{source}</>;

  const idx = source.toLowerCase().indexOf(excerpt.toLowerCase());
  if (idx === -1) return <>{source}</>;

  const before = source.slice(0, idx);
  const match = source.slice(idx, idx + excerpt.length);
  const after = source.slice(idx + excerpt.length);

  return (
    <>
      {before}
      <mark className="bg-amber-200/90 dark:bg-amber-500/35 text-neutral-950 dark:text-amber-100 rounded px-1 py-0.5 font-semibold">
        {match}
      </mark>
      {after}
    </>
  );
}

export function BriefView({
  brief: initialBrief,
  onUpdateBrief,
  onToggleShare,
  onBackToDashboard,
  onNewBrief,
}: BriefViewProps) {
  const { showToast } = useToast();
  const [brief, setBrief] = useState<ProjectBrief>(initialBrief);
  const [isEditingTitle, setIsEditingTitle] = useState<boolean>(false);
  const [titleInput, setTitleInput] = useState<string>(initialBrief.title);
  const [showSourceDrawer, setShowSourceDrawer] = useState<boolean>(false);
  const [activeSourceExcerpt, setActiveSourceExcerpt] = useState<string | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState<boolean>(false);
  const [showClientReadyModal, setShowClientReadyModal] = useState<boolean>(false);
  const [clientReadyText, setClientReadyText] = useState<string>("");
  const [clientReadyTab, setClientReadyTab] = useState<"preview" | "markdown">("preview");
  const [isLoadingClientReady, setIsLoadingClientReady] = useState<boolean>(false);
  const [regeneratingSection, setRegeneratingSection] = useState<RegenSection | null>(null);
  const [showClarityBreakdown, setShowClarityBreakdown] = useState<boolean>(false);

  // Share popover state
  const [shareMenuOpen, setShareMenuOpen] = useState<boolean>(false);
  const [shareBusy, setShareBusy] = useState<boolean>(false);
  const shareMenuRef = useRef<HTMLDivElement>(null);

  // Inline editing: Summary & Questions
  const [isEditingSummary, setIsEditingSummary] = useState<boolean>(false);
  const [goalInput, setGoalInput] = useState<string>("");
  const [summaryInput, setSummaryInput] = useState<string>("");
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [questionTextInput, setQuestionTextInput] = useState<string>("");

  const [prevInitialBrief, setPrevInitialBrief] = useState<ProjectBrief>(initialBrief);
  if (initialBrief !== prevInitialBrief) {
    setPrevInitialBrief(initialBrief);
    setBrief(initialBrief);
    setTitleInput(initialBrief.title);
    if (initialBrief.id !== prevInitialBrief.id) {
      setClientReadyText("");
      setIsEditingTitle(false);
      setIsEditingSummary(false);
      setEditingQuestionId(null);
      setShowClarityBreakdown(false);
      setShareMenuOpen(false);
    }
  }

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      if (shareMenuRef.current && !shareMenuRef.current.contains(e.target as Node)) {
        setShareMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  const handleUpdate = (updated: ProjectBrief) => {
    setBrief(updated);
    onUpdateBrief(updated);
  };

  const handleToggleStatus = () => {
    const isCurrentlyChecked = brief.status === "EVIDENCE CHECKED" || brief.status === "complete";
    const nextStatus = isCurrentlyChecked ? "NEEDS REVIEW" : "EVIDENCE CHECKED";
    handleUpdate({ ...brief, status: nextStatus });
    showToast(
      nextStatus === "EVIDENCE CHECKED"
        ? "Marked brief as Evidence Checked"
        : "Marked brief as Needs Review"
    );
  };

  const fetchClientReady = async (forceRefresh = false) => {
    if (!forceRefresh && clientReadyText) return;
    try {
      setIsLoadingClientReady(true);
      const res = await fetch("/api/briefs/client-ready", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brief }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.markdown) {
        setClientReadyText(data.markdown);
      } else {
        setClientReadyText(data.error || "Could not generate client-ready text.");
      }
    } catch {
      setClientReadyText("Failed to load client-ready document.");
    } finally {
      setIsLoadingClientReady(false);
    }
  };

  const handleOpenClientReady = async () => {
    setShowClientReadyModal(true);
    await fetchClientReady(false);
  };

  const handleDownloadMarkdown = () => {
    if (!clientReadyText) return;
    const blob = new Blob([clientReadyText], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeTitle = (brief.title || "project-brief")
      .replace(/[^a-zA-Z0-9_-]/g, "_")
      .toLowerCase();
    a.href = url;
    a.download = `${safeTitle}-client-brief.md`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Downloaded Client-Ready Markdown");
  };

  const handleRegenerateSection = async (section: RegenSection) => {
    if (!brief.source_text?.trim()) {
      showToast("Original source communication is required to regenerate this section.", "error");
      return;
    }

    try {
      setRegeneratingSection(section);
      showToast(`Regenerating ${section}...`, "info");
      const res = await fetch("/api/briefs/regenerate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          section,
          sourceText: brief.source_text,
          currentBriefContext: JSON.stringify(brief),
          createdDate: brief.created_at?.slice(0, 10),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || `Failed to regenerate ${section}.`, "error");
        return;
      }
      if (data.success && data.data) {
        const updatedBrief: ProjectBrief = { ...brief };
        if (section === "deliverables" && Array.isArray(data.data.deliverables)) {
          updatedBrief.structuredDeliverables = data.data.deliverables;
        } else if (section === "ambiguities" && Array.isArray(data.data.ambiguities)) {
          updatedBrief.structuredAmbiguities = data.data.ambiguities;
        } else if (section === "questions" && Array.isArray(data.data.questions)) {
          updatedBrief.structuredQuestions = data.data.questions;
        } else if (section === "risks" && Array.isArray(data.data.risks)) {
          updatedBrief.structuredRisks = data.data.risks;
        } else if (section === "scope" && Array.isArray(data.data.outOfScope)) {
          updatedBrief.structuredOutOfScope = data.data.outOfScope;
        } else if (section === "summary" && data.data.summary) {
          updatedBrief.executiveSummary = data.data.summary;
        }
        handleUpdate(updatedBrief);
        setClientReadyText("");
        showToast(`${section.charAt(0).toUpperCase() + section.slice(1)} regenerated!`);
      } else {
        showToast("Regeneration returned no changes.", "error");
      }
    } catch {
      showToast(`Failed to regenerate ${section}.`, "error");
    } finally {
      setRegeneratingSection(null);
    }
  };

  const handleSaveTitle = () => {
    if (!titleInput.trim()) return;
    const updated: ProjectBrief = {
      ...brief,
      title: titleInput.trim(),
      project: {
        name: titleInput.trim(),
        summary: brief.project?.summary || brief.executiveSummary?.paragraph || "",
        goal: brief.project?.goal || brief.executiveSummary?.goal || "",
        deadline: brief.project?.deadline || brief.targetDeadline?.displayLine1 || null,
        deadline_confidence: brief.project?.deadline_confidence || "medium",
      },
    };
    handleUpdate(updated);
    setIsEditingTitle(false);
    setClientReadyText("");
    showToast("Project title updated");
  };

  const handleStartEditSummary = () => {
    setGoalInput(brief.executiveSummary?.goal || brief.project?.goal || "");
    setSummaryInput(brief.executiveSummary?.paragraph || brief.project?.summary || "");
    setIsEditingSummary(true);
  };

  const handleSaveSummary = () => {
    const nextGoal = goalInput.trim();
    const nextParagraph = summaryInput.trim();
    if (!nextGoal && !nextParagraph) return;

    const updated: ProjectBrief = {
      ...brief,
      executiveSummary: {
        goal: nextGoal || brief.executiveSummary?.goal || "",
        paragraph: nextParagraph || brief.executiveSummary?.paragraph || "",
        keyFacts: brief.executiveSummary?.keyFacts || [],
      },
      project: {
        ...brief.project,
        goal: nextGoal || brief.project?.goal || "",
        summary: nextParagraph || brief.project?.summary || "",
      },
    };
    handleUpdate(updated);
    setIsEditingSummary(false);
    setClientReadyText("");
    showToast("Executive summary saved");
  };

  const handleSaveQuestionEdit = (questionId: string) => {
    const nextText = questionTextInput.trim();
    if (!nextText) return;
    const nextQuestions = questions.map((q) =>
      q.id === questionId ? { ...q, text: nextText } : q
    );
    handleUpdate({
      ...brief,
      structuredQuestions: nextQuestions,
    });
    setEditingQuestionId(null);
    setClientReadyText("");
    showToast(`Updated ${questionId}`);
  };

  const handleDeleteQuestion = (questionId: string) => {
    const nextQuestions = questions.filter((q) => q.id !== questionId);
    handleUpdate({
      ...brief,
      structuredQuestions: nextQuestions,
    });
    setClientReadyText("");
    showToast(`Removed ${questionId}`);
  };

  const handleCopyText = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    showToast(`Copied ${label} to clipboard`);
  };

  const handleCopyAllQuestions = () => {
    if (questions.length === 0) return;
    const formatted = questions
      .map((q) => `${q.id}: ${q.text}\n   Rationale: ${q.rationale}`)
      .join("\n\n");
    navigator.clipboard.writeText(formatted);
    showToast("Copied all client questions to clipboard");
  };

  const shareUrl =
    typeof window !== "undefined" ? `${window.location.origin}/share/${brief.id}` : `/share/${brief.id}`;
  const isSample = isSampleBriefId(brief.id);

  const handlePublishAndCopyShare = async () => {
    if (isSample) {
      navigator.clipboard.writeText(shareUrl);
      showToast("Sample brief share link copied to clipboard");
      setShareMenuOpen(false);
      return;
    }

    if (!onToggleShare) {
      navigator.clipboard.writeText(shareUrl);
      showToast("Share link copied to clipboard");
      return;
    }

    setShareBusy(true);
    try {
      const ok = await onToggleShare(brief, true);
      if (ok) {
        setBrief((prev) => ({ ...prev, is_shared: true }));
        navigator.clipboard.writeText(shareUrl);
        showToast("Public link published & copied! Anyone with the link can view it.");
      }
    } finally {
      setShareBusy(false);
    }
  };

  const handleDisableShare = async () => {
    if (!onToggleShare || isSample) return;
    setShareBusy(true);
    try {
      const ok = await onToggleShare(brief, false);
      if (ok) {
        setBrief((prev) => ({ ...prev, is_shared: false, shared_at: null }));
        showToast("Public link disabled. Brief is now private.");
        setShareMenuOpen(false);
      }
    } finally {
      setShareBusy(false);
    }
  };

  const handleInspectEvidence = (excerpt: string) => {
    setActiveSourceExcerpt(excerpt);
    setShowSourceDrawer(true);
  };

  const handleExportPdf = async () => {
    try {
      setIsExportingPdf(true);
      showToast("Generating PDF brief...", "info");
      await new Promise((r) => setTimeout(r, 60));
      exportBriefToPdf(brief);
      showToast("PDF downloaded successfully!");
    } catch (err) {
      console.error(err);
      showToast("Failed to generate PDF.", "error");
    } finally {
      setIsExportingPdf(false);
    }
  };

  const createdDateStr = brief.createdDateFormatted || formatStandardDate(brief.created_at);
  const isEvidenceChecked = brief.status === "EVIDENCE CHECKED" || brief.status === "complete";
  const statusLabel = isEvidenceChecked ? "EVIDENCE CHECKED" : "NEEDS REVIEW";

  const targetDeadline = brief.targetDeadline;
  const deadlineLine1 = targetDeadline?.displayLine1 || brief.project?.deadline || "Not specified by client";
  const deadlineLine2 = targetDeadline?.displayLine2 || "Exact milestone date to be confirmed.";

  const clarityScore = brief.clarityData?.overall ?? brief.scores?.overall ?? 50;
  const clarityBand = brief.clarityData?.band || computeClarityBand(clarityScore);
  const clarityDimensions = brief.clarityData?.dimensions ?? [];

  const { deliverables, ambiguities, questions, outOfScope, risks } = normalizeBrief(brief);

  const group1OutOfScope = outOfScope.filter((o) => o.group === "Pending client decision");
  const group2OutOfScope = outOfScope.filter((o) => o.group === "Not mentioned, excluded unless confirmed");

  const deliverableGroups: Array<"Pages" | "Design and Experience" | "Content and Assets" | "Features"> = [
    "Pages",
    "Design and Experience",
    "Content and Assets",
    "Features",
  ];

  const canRegenerate = Boolean(brief.source_text?.trim());

  const renderRegenButton = (section: RegenSection, label: string) => {
    if (!canRegenerate) return null;
    const isBusy = regeneratingSection === section;
    return (
      <button
        type="button"
        onClick={() => handleRegenerateSection(section)}
        disabled={regeneratingSection !== null}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono font-medium border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-300 rounded-lg transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        title={`Regenerate ${label} with AI`}
      >
        <RefreshCw className={`w-3 h-3 ${isBusy ? "animate-spin" : ""}`} />
        <span>{isBusy ? "Regenerating..." : "Regenerate"}</span>
      </button>
    );
  };

  return (
    <div className="w-full min-h-screen bg-[#FBFBFA] dark:bg-[#0D1117] pb-24 text-neutral-900 dark:text-neutral-100 transition-colors">
      {/* Sticky Top Action Bar */}
      <div className="sticky top-14 sm:top-16 z-30 w-full bg-white/95 dark:bg-[#0D1117]/95 backdrop-blur-md border-b border-neutral-200/90 dark:border-neutral-800 py-3 sm:py-3.5 print:hidden">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-wrap min-w-0">
            {onBackToDashboard && (
              <button
                type="button"
                onClick={onBackToDashboard}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer shrink-0"
                title="Back to Dashboard"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Workspace</span>
              </button>
            )}

            {isEditingTitle ? (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={titleInput}
                  onChange={(e) => setTitleInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleSaveTitle();
                    if (e.key === "Escape") setIsEditingTitle(false);
                  }}
                  className="px-2.5 py-1 text-sm font-bold border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-white rounded-lg focus:outline-hidden focus:ring-1 focus:ring-neutral-900 dark:focus:ring-white"
                  autoFocus
                />
                <button
                  onClick={handleSaveTitle}
                  className="p-1.5 bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 rounded-md cursor-pointer"
                  aria-label="Save title"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => setIsEditingTitle(false)}
                  className="p-1.5 text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 cursor-pointer"
                  aria-label="Cancel title edit"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5 min-w-0">
                <h1 className="text-base sm:text-lg font-bold text-neutral-950 dark:text-white tracking-tight truncate">
                  {brief.title}
                </h1>
                <button
                  onClick={() => setIsEditingTitle(true)}
                  className="text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 p-1 cursor-pointer shrink-0"
                  title="Rename Brief"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleToggleStatus}
              title="Click to toggle review status"
              className={`px-2.5 py-0.5 text-[10px] font-mono font-bold rounded-full uppercase tracking-wider cursor-pointer transition-opacity hover:opacity-85 shrink-0 ${
                isEvidenceChecked
                  ? "bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800"
                  : "bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800"
              }`}
            >
              {statusLabel}
            </button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => {
                setActiveSourceExcerpt(null);
                setShowSourceDrawer(true);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300 rounded-lg transition-colors cursor-pointer"
              title="View source message"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>Source</span>
            </button>

            <button
              onClick={handleOpenClientReady}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300 rounded-lg transition-colors cursor-pointer"
              title="Generate Client-Ready Kickoff Overview"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Client Brief</span>
            </button>

            {/* Share Popover */}
            <div className="relative" ref={shareMenuRef}>
              <button
                onClick={() => setShareMenuOpen((o) => !o)}
                className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border rounded-lg transition-colors cursor-pointer ${
                  brief.is_shared
                    ? "border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300"
                    : "border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300"
                }`}
                title="Manage public share link"
              >
                {brief.is_shared ? <Globe className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
                <span>{brief.is_shared ? "Shared" : "Share"}</span>
              </button>

              {shareMenuOpen && (
                <div className="absolute right-0 mt-2 w-72 bg-white dark:bg-[#161B22] rounded-2xl shadow-xl border border-neutral-200 dark:border-neutral-800 p-4 z-50 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold text-neutral-950 dark:text-white flex items-center gap-1.5">
                        {brief.is_shared || isSample ? (
                          <Globe className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Lock className="w-3.5 h-3.5 text-neutral-400" />
                        )}
                        <span>
                          {brief.is_shared || isSample ? "Public Link Active" : "Private Brief"}
                        </span>
                      </h4>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5 leading-snug">
                        {brief.is_shared || isSample
                          ? "Anyone with the link can view this brief (raw client source messages stay hidden)."
                          : "Publish a sanitized client-viewable link that works on any device."}
                      </p>
                    </div>
                  </div>

                  {brief.is_shared || isSample ? (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          readOnly
                          value={shareUrl}
                          className="flex-1 text-[11px] font-mono px-2.5 py-1.5 rounded-lg bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 truncate"
                        />
                        <button
                          onClick={() => handleCopyText(shareUrl, "share link")}
                          className="px-2.5 py-1.5 rounded-lg bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 text-[11px] font-semibold cursor-pointer hover:opacity-90 shrink-0"
                        >
                          Copy
                        </button>
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <a
                          href={`/share/${brief.id}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-neutral-700 dark:text-neutral-300 hover:underline"
                        >
                          <span>Open preview</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                        {!isSample && (
                          <button
                            onClick={handleDisableShare}
                            disabled={shareBusy}
                            className="text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:underline cursor-pointer disabled:opacity-50"
                          >
                            {shareBusy ? "Updating..." : "Disable link"}
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <button
                      onClick={handlePublishAndCopyShare}
                      disabled={shareBusy}
                      className="w-full py-2 px-3 rounded-xl bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 text-xs font-semibold flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
                    >
                      {shareBusy ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Publishing link...</span>
                        </>
                      ) : (
                        <>
                          <Globe className="w-3.5 h-3.5" />
                          <span>Publish & Copy Link</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              )}
            </div>

            <button
              id="print-brief-btn"
              onClick={handleExportPdf}
              disabled={isExportingPdf}
              className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-neutral-900 hover:bg-neutral-800 dark:bg-white dark:hover:bg-neutral-200 text-white dark:text-neutral-900 rounded-lg transition-colors cursor-pointer disabled:opacity-60 shadow-xs"
              title="Download PDF specification"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isExportingPdf ? "Generating..." : "Export PDF"}</span>
            </button>

            {onNewBrief && (
              <button
                type="button"
                onClick={onNewBrief}
                className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-400 hover:text-neutral-950 dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer"
                title="Create another brief"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Document Body */}
      <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-8 space-y-8">
        <div className="bg-white dark:bg-[#121620] rounded-2xl border border-neutral-200/90 dark:border-neutral-800 shadow-sm p-6 sm:p-10 space-y-10">
          {/* HEADER BLOCK */}
          <div className="pb-6 border-b border-neutral-100 dark:border-neutral-800">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4">
              <span className="text-[11px] font-mono font-bold tracking-widest text-neutral-400 dark:text-neutral-500 uppercase">
                BRIEFLY · INTAKE INTELLIGENCE & PROJECT ALIGNMENT
              </span>
              <span className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
                {brief.id.startsWith("brief_") ? brief.id.slice(0, 12) : `brief_${brief.id.slice(0, 6)}`} | {createdDateStr}
              </span>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mt-2">
              <div className="space-y-1">
                <span className="inline-block px-2.5 py-1 rounded bg-neutral-100 dark:bg-neutral-800 text-[11px] font-mono font-bold text-neutral-700 dark:text-neutral-300 uppercase tracking-wider mb-2">
                  PROJECT BRIEF SPECIFICATION
                </span>
                <h1 className="text-2xl sm:text-3xl font-extrabold text-neutral-950 dark:text-white tracking-tight">
                  {brief.title}
                </h1>
                {brief.source_files && brief.source_files.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 pt-2">
                    <span className="text-[10px] font-mono uppercase text-neutral-400 dark:text-neutral-500">
                      Transcribed Files:
                    </span>
                    {brief.source_files.map((f, i) => (
                      <span
                        key={i}
                        className="inline-flex items-center gap-1 text-[11px] font-mono bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 px-2 py-0.5 rounded border border-neutral-200 dark:border-neutral-700"
                      >
                        <FileText className="w-3 h-3 text-neutral-500" />
                        {f.name} ({(f.size / 1024).toFixed(0)} KB)
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="sm:text-right shrink-0">
                <span
                  className={`inline-block px-3 py-1 text-xs font-mono font-bold rounded-lg border uppercase tracking-wider ${
                    isEvidenceChecked
                      ? "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800"
                      : "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800"
                  }`}
                >
                  STATUS: {statusLabel}
                </span>
                <p className="text-[11px] text-neutral-400 dark:text-neutral-500 mt-1 max-w-xs">
                  Quotes checked against the client message. Not yet confirmed with the client.
                </p>
                {brief.generated_by === "fallback" && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-300 mt-1 max-w-xs">
                    {brief.generation_note || "Built by the offline parser because the AI service was unavailable. Review before sharing."}
                  </p>
                )}
              </div>
            </div>

            {/* Three Boxes: TARGET DEADLINE | CLARITY SCORE | CREATED DATE */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-6">
              {/* TARGET DEADLINE */}
              <div className="p-4 rounded-xl bg-neutral-50 dark:bg-[#161B24] border border-neutral-200/80 dark:border-neutral-800">
                <span className="text-[10px] font-mono uppercase font-bold tracking-widest text-neutral-400 dark:text-neutral-500 block mb-1">
                  TARGET DEADLINE
                </span>
                <div className="text-sm font-bold text-neutral-950 dark:text-white leading-snug">
                  {deadlineLine1}
                </div>
                <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                  {deadlineLine2}
                </div>
              </div>

              {/* CLARITY SCORE (clickable to expand 6-dimension breakdown) */}
              <button
                type="button"
                onClick={() => clarityDimensions.length > 0 && setShowClarityBreakdown((s) => !s)}
                className={`text-left p-4 rounded-xl bg-neutral-50 dark:bg-[#161B24] border border-neutral-200/80 dark:border-neutral-800 transition-colors ${
                  clarityDimensions.length > 0
                    ? "hover:border-neutral-400 dark:hover:border-neutral-600 cursor-pointer"
                    : ""
                }`}
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[10px] font-mono uppercase font-bold tracking-widest text-neutral-400 dark:text-neutral-500">
                    CLARITY SCORE
                  </span>
                  {clarityDimensions.length > 0 && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-mono font-semibold text-neutral-500 dark:text-neutral-400">
                      <span>{showClarityBreakdown ? "Hide" : "Breakdown"}</span>
                      {showClarityBreakdown ? (
                        <ChevronUp className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      )}
                    </span>
                  )}
                </div>
                <div className="text-sm font-bold text-neutral-950 dark:text-white flex items-center gap-2">
                  <span>{clarityScore}/100</span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded bg-neutral-200/70 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300">
                    {clarityBand}
                  </span>
                </div>
                <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                  Sum of 6 intake clarity dimensions
                </div>
              </button>

              {/* CREATED DATE */}
              <div className="p-4 rounded-xl bg-neutral-50 dark:bg-[#161B24] border border-neutral-200/80 dark:border-neutral-800">
                <span className="text-[10px] font-mono uppercase font-bold tracking-widest text-neutral-400 dark:text-neutral-500 block mb-1">
                  CREATED DATE
                </span>
                <div className="text-sm font-bold text-neutral-950 dark:text-white">
                  {createdDateStr}
                </div>
                <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                  Initial intake synthesis
                </div>
              </div>
            </div>

            {/* Expandable 6-Dimension Clarity Score Breakdown */}
            {showClarityBreakdown && clarityDimensions.length > 0 && (
              <div className="mt-4 p-4 sm:p-5 rounded-xl bg-neutral-50/80 dark:bg-[#161B24] border border-neutral-200/80 dark:border-neutral-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                    6-Dimension Clarity Rubric Breakdown
                  </span>
                  <span className="text-xs font-mono font-bold text-neutral-800 dark:text-neutral-200">
                    {clarityScore} / 100
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {clarityDimensions.map((dim) => {
                    const pct = dim.max > 0 ? Math.min(100, Math.round((dim.score / dim.max) * 100)) : 0;
                    const barColor =
                      pct >= 75
                        ? "bg-emerald-500"
                        : pct >= 45
                        ? "bg-amber-500"
                        : "bg-rose-500";
                    return (
                      <div
                        key={dim.key}
                        className="p-3 rounded-lg bg-white dark:bg-[#121620] border border-neutral-200/70 dark:border-neutral-800 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-neutral-900 dark:text-white">
                            {dim.label}
                          </span>
                          <span className="font-mono font-bold text-neutral-600 dark:text-neutral-300 shrink-0">
                            {dim.score}/{dim.max}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${barColor}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-snug">
                          {dim.justification}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* 1. EXECUTIVE SUMMARY & CORE GOAL */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-neutral-950 dark:text-white tracking-tight">
                1. Executive Summary & Core Goal
              </h2>
              <div className="flex items-center gap-2">
                {!isEditingSummary && (
                  <button
                    type="button"
                    onClick={handleStartEditSummary}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-mono font-medium border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-600 dark:text-neutral-300 rounded-lg transition-colors cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>Edit</span>
                  </button>
                )}
                {renderRegenButton("summary", "Executive Summary")}
              </div>
            </div>

            <div className="p-4 rounded-xl bg-neutral-50/70 dark:bg-[#161B24] border border-neutral-200/80 dark:border-neutral-800 space-y-3">
              {isEditingSummary ? (
                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-mono uppercase font-bold text-neutral-500 dark:text-neutral-400 block mb-1">
                      Project Goal
                    </label>
                    <textarea
                      rows={2}
                      value={goalInput}
                      onChange={(e) => setGoalInput(e.target.value)}
                      className="w-full text-sm p-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 focus:outline-hidden focus:ring-1 focus:ring-neutral-900 dark:focus:ring-white"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-mono uppercase font-bold text-neutral-500 dark:text-neutral-400 block mb-1">
                      Executive Summary
                    </label>
                    <textarea
                      rows={4}
                      value={summaryInput}
                      onChange={(e) => setSummaryInput(e.target.value)}
                      className="w-full text-xs sm:text-sm p-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 focus:outline-hidden focus:ring-1 focus:ring-neutral-900 dark:focus:ring-white"
                    />
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setIsEditingSummary(false)}
                      className="px-3 py-1.5 text-xs font-medium text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveSummary}
                      className="px-3.5 py-1.5 text-xs font-semibold bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 rounded-lg cursor-pointer hover:opacity-90"
                    >
                      Save changes
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div>
                    <span className="text-xs font-mono uppercase font-bold text-neutral-500 dark:text-neutral-400 block mb-1">
                      Project Goal
                    </span>
                    <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                      {brief.executiveSummary?.goal || brief.project?.goal}
                    </p>
                  </div>

                  <div className="pt-2 border-t border-neutral-200/60 dark:border-neutral-800">
                    <span className="text-xs font-mono uppercase font-bold text-neutral-500 dark:text-neutral-400 block mb-1">
                      Executive Summary
                    </span>
                    <p className="text-xs sm:text-sm text-neutral-700 dark:text-neutral-300 leading-relaxed">
                      {brief.executiveSummary?.paragraph || brief.project?.summary}
                    </p>
                  </div>
                </>
              )}

              {/* Key Facts at a glance */}
              {brief.executiveSummary?.keyFacts && brief.executiveSummary.keyFacts.length > 0 && (
                <div className="pt-3 border-t border-neutral-200/60 dark:border-neutral-800">
                  <span className="text-[10px] font-mono uppercase font-bold text-neutral-400 dark:text-neutral-500 block mb-2">
                    Key Facts at a glance
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {brief.executiveSummary.keyFacts.map((fact, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded-lg bg-white dark:bg-[#121620] border border-neutral-200/70 dark:border-neutral-800"
                      >
                        <span className="text-[10px] font-mono uppercase font-bold text-neutral-400 dark:text-neutral-500 block">
                          {fact.label}
                        </span>
                        <span className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                          {fact.value}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* 2. CONFIRMED DELIVERABLES (IN-SCOPE) */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <h2 className="text-lg font-bold text-neutral-950 dark:text-white tracking-tight">
                  2. Confirmed Deliverables (In-Scope)
                </h2>
                <span className="text-xs font-mono text-neutral-400">
                  {deliverables.length} items
                </span>
              </div>
              {renderRegenButton("deliverables", "Deliverables")}
            </div>

            <div className="space-y-4">
              {deliverableGroups.map((grp) => {
                const itemsInGroup = deliverables.filter((d) => d.group === grp);
                if (itemsInGroup.length === 0) return null;

                return (
                  <div key={grp} className="space-y-2">
                    <span className="text-xs font-mono font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 block">
                      {grp}
                    </span>
                    <div className="grid grid-cols-1 gap-2.5">
                      {itemsInGroup.map((item) => (
                        <div
                          key={item.id}
                          className="p-3.5 rounded-xl border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/40 dark:bg-[#161B24] flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                        >
                          <div className="space-y-1 flex-1">
                            <div className="flex items-center gap-2">
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                              <span className="text-sm font-bold text-neutral-900 dark:text-white">
                                {item.label}
                              </span>
                            </div>
                            <p className="text-xs text-neutral-600 dark:text-neutral-300 pl-6">
                              {item.description}
                            </p>
                            {item.evidence && (
                              <div className="pl-6 pt-1">
                                <button
                                  type="button"
                                  onClick={() => handleInspectEvidence(item.evidence)}
                                  className="text-left text-[11px] font-mono italic text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 border-l-2 border-neutral-300 dark:border-neutral-700 hover:border-amber-500 pl-2 block transition-colors cursor-pointer"
                                  title="Click to highlight this quote in the source message"
                                >
                                  &ldquo;{item.evidence}&rdquo;
                                </button>
                              </div>
                            )}
                          </div>

                          <span
                            className={`text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded self-start shrink-0 ${
                              item.tag === "Confirmed"
                                ? "bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800"
                                : "bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800"
                            }`}
                          >
                            {item.tag}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 3. FLAGGED AMBIGUITIES (REQUIRES ALIGNMENT) */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <h2 className="text-lg font-bold text-neutral-950 dark:text-white tracking-tight">
                  3. Flagged Ambiguities (Requires Alignment)
                </h2>
                <span className="text-xs font-mono text-neutral-400">
                  {ambiguities.length} items
                </span>
              </div>
              {renderRegenButton("ambiguities", "Ambiguities")}
            </div>

            <div className="grid grid-cols-1 gap-3">
              {ambiguities.map((amb) => {
                const isHigh = amb.severity === "HIGH";
                const isMed = amb.severity === "MEDIUM";

                return (
                  <div
                    key={amb.id}
                    className="p-4 rounded-xl border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/40 dark:bg-[#161B24] space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded ${
                            isHigh
                              ? "bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-900"
                              : isMed
                              ? "bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800"
                              : "bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-900 dark:text-slate-300"
                          }`}
                        >
                          {amb.severity}
                        </span>
                        <h3 className="text-sm font-bold text-neutral-950 dark:text-white">
                          {amb.id}: {amb.title}
                        </h3>
                      </div>
                      <span className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
                        Linked Question: {amb.linkedQuestionId}
                      </span>
                    </div>

                    {amb.evidence ? (
                      <button
                        type="button"
                        onClick={() => handleInspectEvidence(amb.evidence!)}
                        className="text-left text-xs font-mono italic text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 border-l-2 border-neutral-300 dark:border-neutral-700 hover:border-amber-500 pl-2 block transition-colors cursor-pointer"
                        title="Click to highlight this quote in the source message"
                      >
                        Evidence: &ldquo;{amb.evidence}&rdquo;
                      </button>
                    ) : (
                      <p className="text-xs font-mono italic text-neutral-400 pl-2">
                        Not mentioned in the message
                      </p>
                    )}

                    <div className="text-xs space-y-1 pt-1">
                      <p className="text-neutral-800 dark:text-neutral-200">
                        <strong>What is unclear:</strong> {amb.whatIsUnclear}
                      </p>
                      <p className="text-neutral-600 dark:text-neutral-400">
                        <strong>Why it matters:</strong> {amb.whyItMatters}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 4. READY-TO-SEND CLIENT QUESTIONS */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-neutral-950 dark:text-white tracking-tight">
                4. Ready-to-Send Client Questions
              </h2>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleCopyAllQuestions}
                  className="text-xs font-medium text-neutral-700 dark:text-neutral-300 hover:text-neutral-950 dark:hover:text-white flex items-center gap-1 cursor-pointer px-2.5 py-1 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy all</span>
                </button>
                {renderRegenButton("questions", "Client Questions")}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3">
              {questions.map((q) => {
                const isEditing = editingQuestionId === q.id;
                return (
                  <div
                    key={q.id}
                    className="p-4 rounded-xl border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/50 dark:bg-[#161B24] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 flex-1">
                      {isEditing ? (
                        <div className="space-y-2">
                          <textarea
                            rows={2}
                            value={questionTextInput}
                            onChange={(e) => setQuestionTextInput(e.target.value)}
                            className="w-full text-xs sm:text-sm p-2 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-white focus:outline-hidden focus:ring-1 focus:ring-neutral-900 dark:focus:ring-white"
                            autoFocus
                          />
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleSaveQuestionEdit(q.id)}
                              className="px-2.5 py-1 text-[11px] font-semibold bg-neutral-900 dark:bg-white text-white dark:text-neutral-950 rounded-md cursor-pointer"
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingQuestionId(null)}
                              className="px-2.5 py-1 text-[11px] text-neutral-500 hover:text-neutral-900 dark:hover:text-white cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-start gap-2">
                            <span className="text-xs font-mono font-bold text-neutral-500 dark:text-neutral-400 shrink-0 mt-0.5">
                              {q.id} ({q.linkedAmbiguityId}):
                            </span>
                            <p className="text-xs sm:text-sm font-semibold text-neutral-950 dark:text-white">
                              &ldquo;{q.text}&rdquo;
                            </p>
                          </div>
                          <p className="text-xs text-neutral-500 dark:text-neutral-400 pl-7">
                            <strong>Rationale:</strong> {q.rationale}
                          </p>
                        </>
                      )}
                    </div>

                    {!isEditing && (
                      <div className="flex items-center gap-1.5 self-start sm:self-center shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingQuestionId(q.id);
                            setQuestionTextInput(q.text);
                          }}
                          className="p-1.5 text-neutral-400 hover:text-neutral-800 dark:hover:text-white rounded-lg hover:bg-white dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                          title="Edit question"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteQuestion(q.id)}
                          className="p-1.5 text-neutral-400 hover:text-rose-600 dark:hover:text-rose-400 rounded-lg hover:bg-white dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                          title="Remove question"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleCopyText(q.text, q.id)}
                          className="px-3 py-1 text-xs font-medium border border-neutral-200 dark:border-neutral-700 hover:bg-white dark:hover:bg-neutral-800 rounded-lg shrink-0 flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          <span>Copy</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* 5. OUT OF SCOPE / PHASE 2 DEFERS */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-neutral-950 dark:text-white tracking-tight">
                5. Out of Scope / Phase 2 Defers
              </h2>
              {renderRegenButton("scope", "Scope Boundaries")}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Group 1: Pending client decision */}
              <div className="p-4 rounded-xl border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/30 dark:bg-amber-950/20 space-y-3">
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300 block">
                  Pending Client Decision (Conditional)
                </span>
                <div className="space-y-2">
                  {group1OutOfScope.map((item) => (
                    <div key={item.id} className="text-xs space-y-0.5">
                      <div className="font-bold text-neutral-900 dark:text-white">
                        • {item.label}
                      </div>
                      <div className="text-neutral-600 dark:text-neutral-400 pl-3">
                        {item.reason}
                      </div>
                    </div>
                  ))}
                  {group1OutOfScope.length === 0 && (
                    <p className="text-xs text-neutral-400">None flagged.</p>
                  )}
                </div>
              </div>

              {/* Group 2: Excluded unless confirmed */}
              <div className="p-4 rounded-xl border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/50 dark:bg-[#161B24] space-y-3">
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 block">
                  Not Mentioned, Excluded Unless Confirmed
                </span>
                <div className="space-y-2">
                  {group2OutOfScope.slice(0, 6).map((item) => (
                    <div key={item.id} className="text-xs space-y-0.5">
                      <div className="font-bold text-neutral-900 dark:text-white">
                        • {item.label}
                      </div>
                      <div className="text-neutral-600 dark:text-neutral-400 pl-3">
                        {item.reason}
                      </div>
                    </div>
                  ))}
                  {group2OutOfScope.length === 0 && (
                    <p className="text-xs text-neutral-400">None flagged.</p>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* 6. PROJECT DELIVERY RISKS & RECOMMENDATIONS */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-neutral-950 dark:text-white tracking-tight">
                6. Project Delivery Risks & Recommendations
              </h2>
              {renderRegenButton("risks", "Delivery Risks")}
            </div>

            <div className="grid grid-cols-1 gap-3">
              {risks.map((risk) => {
                const isHigh = risk.severity === "HIGH";
                const isMed = risk.severity === "MEDIUM";

                return (
                  <div
                    key={risk.id}
                    className="p-4 rounded-xl border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/40 dark:bg-[#161B24] space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[10px] font-mono font-bold uppercase px-2 py-0.5 rounded ${
                            isHigh
                              ? "bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-900"
                              : isMed
                              ? "bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800"
                              : "bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-900 dark:text-slate-300"
                          }`}
                        >
                          {risk.severity}
                        </span>
                        <h3 className="text-sm font-bold text-neutral-950 dark:text-white">
                          {risk.id}: {risk.title}
                        </h3>
                      </div>
                      <span className="text-xs font-mono font-semibold text-neutral-500 dark:text-neutral-400">
                        Owner: {risk.owner}
                      </span>
                    </div>

                    <p className="text-xs text-neutral-700 dark:text-neutral-300">
                      {risk.explanation}
                    </p>

                    <p className="text-xs text-emerald-800 dark:text-emerald-300 pt-1">
                      <strong>Recommended action:</strong> {risk.recommendedAction}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Footer note */}
          <div className="pt-6 border-t border-neutral-100 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-neutral-400 font-mono">
            <span>Briefly Intake Intelligence</span>
            <span>{isEvidenceChecked ? "Quotes verified against client communication" : "Some items need review before sharing"}</span>
          </div>
        </div>
      </div>

      {/* Raw Source Drawer */}
      {showSourceDrawer && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex justify-end"
          onClick={() => setShowSourceDrawer(false)}
        >
          <div
            className="w-full max-w-lg bg-white dark:bg-[#121620] h-full shadow-2xl p-6 overflow-y-auto space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-neutral-200 dark:border-neutral-800">
              <h3 className="text-base font-bold text-neutral-950 dark:text-white">
                Client Source Communication
              </h3>
              <button
                onClick={() => setShowSourceDrawer(false)}
                className="p-1 text-neutral-500 hover:text-neutral-800 dark:hover:text-white cursor-pointer"
                aria-label="Close source drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activeSourceExcerpt && (
              <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs flex items-start justify-between gap-2">
                <div>
                  <span className="font-bold text-amber-900 dark:text-amber-200 block mb-1">
                    Highlighted Verbatim Excerpt:
                  </span>
                  <p className="italic font-mono text-neutral-700 dark:text-neutral-300">
                    &ldquo;{activeSourceExcerpt}&rdquo;
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveSourceExcerpt(null)}
                  className="text-amber-700 dark:text-amber-300 hover:opacity-75 p-0.5 cursor-pointer"
                  aria-label="Clear highlight"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {brief.source_files && brief.source_files.length > 0 && (
              <div className="space-y-1.5 p-3 rounded-xl bg-neutral-100/70 dark:bg-[#161B24] border border-neutral-200/80 dark:border-neutral-800 text-xs">
                <span className="font-mono uppercase font-bold text-[10px] text-neutral-400">
                  Uploaded & Transcribed Attachments ({brief.source_files.length})
                </span>
                <div className="space-y-1">
                  {brief.source_files.map((file, idx) => (
                    <div key={idx} className="flex items-center gap-2 font-mono text-neutral-700 dark:text-neutral-300">
                      <FileText className="w-3.5 h-3.5 text-neutral-500" />
                      <span>{file.name}</span>
                      <span className="text-[10px] text-neutral-400">({(file.size / 1024).toFixed(0)} KB)</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="text-xs font-mono bg-neutral-50 dark:bg-[#181D28] p-4 rounded-xl border border-neutral-200 dark:border-neutral-800 whitespace-pre-wrap leading-relaxed text-neutral-800 dark:text-neutral-200">
              <HighlightedSourceText
                source={brief.source_text}
                excerpt={activeSourceExcerpt}
              />
            </div>
          </div>
        </div>
      )}

      {/* Client-Ready Kickoff Document Modal */}
      {showClientReadyModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setShowClientReadyModal(false)}
        >
          <div
            className="w-full max-w-2xl bg-white dark:bg-[#121620] rounded-2xl shadow-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden flex flex-col max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 p-4 sm:p-5 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#161B24]">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-neutral-700 dark:text-neutral-300" />
                <h3 className="text-sm sm:text-base font-bold text-neutral-950 dark:text-white">
                  Client-Ready Kickoff Brief
                </h3>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <div className="inline-flex p-0.5 rounded-lg bg-neutral-200/70 dark:bg-neutral-800 text-[11px] font-mono">
                  <button
                    type="button"
                    onClick={() => setClientReadyTab("preview")}
                    className={`px-2 py-1 rounded-md cursor-pointer transition-colors ${
                      clientReadyTab === "preview"
                        ? "bg-white dark:bg-[#121620] text-neutral-950 dark:text-white font-semibold shadow-2xs"
                        : "text-neutral-600 dark:text-neutral-400"
                    }`}
                  >
                    Preview
                  </button>
                  <button
                    type="button"
                    onClick={() => setClientReadyTab("markdown")}
                    className={`px-2 py-1 rounded-md cursor-pointer transition-colors ${
                      clientReadyTab === "markdown"
                        ? "bg-white dark:bg-[#121620] text-neutral-950 dark:text-white font-semibold shadow-2xs"
                        : "text-neutral-600 dark:text-neutral-400"
                    }`}
                  >
                    Markdown
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => fetchClientReady(true)}
                  disabled={isLoadingClientReady}
                  className="p-1.5 text-neutral-500 hover:text-neutral-900 dark:hover:text-white rounded-lg border border-neutral-200 dark:border-neutral-700 cursor-pointer disabled:opacity-50"
                  title="Regenerate client-ready brief"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isLoadingClientReady ? "animate-spin" : ""}`} />
                </button>

                <button
                  type="button"
                  onClick={handleDownloadMarkdown}
                  disabled={isLoadingClientReady || !clientReadyText}
                  className="px-2.5 py-1.5 text-xs font-medium border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-200 rounded-lg flex items-center gap-1 transition-colors disabled:opacity-50 cursor-pointer"
                  title="Download .md file"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">.md</span>
                </button>

                <button
                  onClick={() => handleCopyText(clientReadyText, "Client-Ready Document")}
                  disabled={isLoadingClientReady || !clientReadyText}
                  className="px-3 py-1.5 text-xs font-semibold bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 rounded-lg flex items-center gap-1.5 hover:bg-neutral-800 dark:hover:bg-neutral-200 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy</span>
                </button>

                <button
                  onClick={() => setShowClientReadyModal(false)}
                  className="p-1.5 text-neutral-400 hover:text-neutral-700 dark:hover:text-white rounded-lg cursor-pointer"
                  aria-label="Close modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto flex-1">
              {isLoadingClientReady ? (
                <div className="py-12 flex flex-col items-center gap-3 text-center text-neutral-400 font-mono text-xs">
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>Synthesizing client-ready kickoff alignment brief...</span>
                </div>
              ) : clientReadyTab === "preview" ? (
                <FormattedMarkdownPreview markdown={clientReadyText} />
              ) : (
                <pre className="text-xs font-mono leading-relaxed text-neutral-800 dark:text-neutral-200 whitespace-pre-wrap bg-neutral-50 dark:bg-[#161B24] p-4 rounded-xl border border-neutral-200 dark:border-neutral-800">
                  {clientReadyText}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
