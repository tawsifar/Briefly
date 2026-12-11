"use client";

import React, { useState, useEffect, useSyncExternalStore } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ProjectBrief,
  formatStandardDate,
} from "@/lib/types";
import { normalizeBrief } from "@/lib/normalize-brief";
import { computeClarityBand } from "@/lib/ai/validation";
import { getStoredBriefs, subscribeToBriefs } from "@/lib/storage";
import { SAMPLE_ACME_BRIEF, INITIAL_BRIEFS_LIST } from "@/lib/sample-data";
import { exportBriefToPdf } from "@/lib/export-pdf";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import {
  CheckCircle2,
  Copy,
  Check,
  Download,
  ArrowRight,
  Loader2,
  Globe,
} from "lucide-react";

function getServerBriefs() {
  return INITIAL_BRIEFS_LIST;
}

export default function SharePage() {
  const params = useParams();
  const id = typeof params?.id === "string" ? params.id : "";
  const [copied, setCopied] = useState<boolean>(false);
  const [downloading, setDownloading] = useState<boolean>(false);
  const [cloudBrief, setCloudBrief] = useState<ProjectBrief | null>(null);
  const [loadingCloud, setLoadingCloud] = useState<boolean>(
    Boolean(id && id !== SAMPLE_ACME_BRIEF.id)
  );

  // Local fallback for sample brief or same-browser local previews
  const stored = useSyncExternalStore(subscribeToBriefs, getStoredBriefs, getServerBriefs);
  const localBrief =
    stored.find((b) => b.id === id) ??
    (id === SAMPLE_ACME_BRIEF.id ? SAMPLE_ACME_BRIEF : null);

  useEffect(() => {
    if (!id || id === SAMPLE_ACME_BRIEF.id) {
      return;
    }

    let cancelled = false;
    fetch(`/api/share/${encodeURIComponent(id)}`)
      .then(async (res) => {
        if (!res.ok) return null;
        const data = await res.json();
        return (data?.brief as ProjectBrief) ?? null;
      })
      .then((fetched) => {
        if (!cancelled) {
          setCloudBrief(fetched);
          setLoadingCloud(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadingCloud(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  const brief = cloudBrief ?? localBrief;

  if (loadingCloud && !brief) {
    return (
      <div className="min-h-screen bg-[#FBFBFA] dark:bg-[#0D1117] flex items-center justify-center p-4 transition-colors">
        <div className="flex flex-col items-center gap-3 text-center">
          <Loader2 className="w-6 h-6 animate-spin text-neutral-500 dark:text-neutral-400" />
          <p className="text-xs font-mono text-neutral-500 dark:text-neutral-400">
            Loading shared project brief...
          </p>
        </div>
      </div>
    );
  }

  if (!brief) {
    return (
      <div className="min-h-screen bg-[#FBFBFA] dark:bg-[#0D1117] flex items-center justify-center p-4 transition-colors">
        <div className="max-w-md text-center space-y-4 bg-white dark:bg-[#121620] border border-neutral-200 dark:border-neutral-800 rounded-2xl p-8 shadow-xs">
          <div className="w-10 h-10 rounded-xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center mx-auto">
            <Globe className="w-5 h-5 text-neutral-500 dark:text-neutral-400" />
          </div>
          <h1 className="text-lg font-bold text-neutral-950 dark:text-white">
            Shared brief unavailable
          </h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400 leading-relaxed">
            This link may have expired, been set to private by its owner, or was never published to cloud sharing. Ask the sender to enable public sharing or export a PDF.
          </p>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-neutral-950 dark:bg-white text-white dark:text-neutral-950 hover:opacity-90 transition-opacity"
          >
            <span>Go to Briefly</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>
    );
  }

  const handleCopyLink = () => {
    navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleExportPdf = () => {
    try {
      setDownloading(true);
      exportBriefToPdf(brief);
    } finally {
      setTimeout(() => setDownloading(false), 800);
    }
  };

  const createdDateStr = brief.createdDateFormatted || formatStandardDate(brief.created_at);
  const isEvidenceChecked = brief.status === "EVIDENCE CHECKED" || brief.status === "complete";
  const statusLabel = isEvidenceChecked ? "EVIDENCE CHECKED" : "NEEDS REVIEW";

  const targetDeadline = brief.targetDeadline;
  const deadlineLine1 = targetDeadline?.displayLine1 || brief.project?.deadline || "Not specified by client";
  const deadlineLine2 = targetDeadline?.displayLine2 || "Exact milestone date to be confirmed.";

  const clarityScore = brief.clarityData?.overall ?? brief.scores?.overall ?? 50;
  const clarityBand =
    brief.clarityData?.band || computeClarityBand(clarityScore);

  const { deliverables, ambiguities, questions, outOfScope, risks } = normalizeBrief(brief);

  const group1OutOfScope = outOfScope.filter((o) => o.group === "Pending client decision");
  const group2OutOfScope = outOfScope.filter((o) => o.group === "Not mentioned, excluded unless confirmed");

  const deliverableGroups: Array<"Pages" | "Design and Experience" | "Content and Assets" | "Features"> = [
    "Pages",
    "Design and Experience",
    "Content and Assets",
    "Features",
  ];

  return (
    <div className="min-h-screen bg-[#FBFBFA] dark:bg-[#0D1117] text-neutral-900 dark:text-neutral-100 pb-20 transition-colors">
      {/* Top Banner */}
      <div className="sticky top-0 z-40 w-full bg-white/95 dark:bg-[#0D1117]/95 backdrop-blur-md border-b border-neutral-200/80 dark:border-neutral-800 py-3.5 px-4 sm:px-6 transition-colors">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Link href="/" className="flex items-center gap-2 group">
              <span className="font-serif text-lg sm:text-xl font-bold tracking-tight text-neutral-950 dark:text-white group-hover:opacity-80 transition-opacity">
                Briefly<span className="text-neutral-400 font-sans">.</span>
              </span>
            </Link>
            <span className="text-xs text-neutral-400 dark:text-neutral-500 font-mono hidden sm:inline">
              / Shared Project Brief
            </span>
          </div>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            <button
              onClick={handleCopyLink}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 rounded-lg transition-colors cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{copied ? "Copied!" : "Copy Link"}</span>
            </button>
            <button
              onClick={handleExportPdf}
              disabled={downloading}
              className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-neutral-900 hover:bg-neutral-800 dark:bg-white dark:hover:bg-neutral-200 text-white dark:text-neutral-950 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{downloading ? "Downloading..." : "Export PDF"}</span>
            </button>
            <Link
              href="/?view=create"
              className="hidden md:flex items-center gap-1.5 px-3.5 py-1.5 bg-neutral-100 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-xs font-semibold rounded-lg transition-colors"
            >
              <span>Build with Briefly</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </div>

      {/* Brief Document Container */}
      <main className="max-w-4xl mx-auto px-4 sm:px-6 pt-10 space-y-8">
        <div className="bg-white dark:bg-[#121620] rounded-2xl border border-neutral-200/90 dark:border-neutral-800 p-6 sm:p-10 shadow-2xs space-y-10">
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
              </div>
            </div>

            {/* Three Boxes */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-6">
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

              <div className="p-4 rounded-xl bg-neutral-50 dark:bg-[#161B24] border border-neutral-200/80 dark:border-neutral-800">
                <span className="text-[10px] font-mono uppercase font-bold tracking-widest text-neutral-400 dark:text-neutral-500 block mb-1">
                  CLARITY SCORE
                </span>
                <div className="text-sm font-bold text-neutral-950 dark:text-white flex items-center gap-2">
                  <span>{clarityScore}/100</span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded bg-neutral-200/70 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300">
                    {clarityBand}
                  </span>
                </div>
                <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                  Sum of 6 intake clarity dimensions
                </div>
              </div>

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
          </div>

          {/* 1. EXECUTIVE SUMMARY & CORE GOAL */}
          <section className="space-y-4">
            <h2 className="text-lg font-bold text-neutral-950 dark:text-white tracking-tight">
              1. Executive Summary & Core Goal
            </h2>
            <div className="p-4 rounded-xl bg-neutral-50/70 dark:bg-[#161B24] border border-neutral-200/80 dark:border-neutral-800 space-y-3">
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
            <h2 className="text-lg font-bold text-neutral-950 dark:text-white tracking-tight">
              2. Confirmed Deliverables (In-Scope)
            </h2>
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
                                <span className="text-[11px] font-mono italic text-neutral-500 dark:text-neutral-400 border-l-2 border-neutral-300 dark:border-neutral-700 pl-2 block">
                                  &ldquo;{item.evidence}&rdquo;
                                </span>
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
            <h2 className="text-lg font-bold text-neutral-950 dark:text-white tracking-tight">
              3. Flagged Ambiguities (Requires Alignment)
            </h2>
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
                              : "bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-800"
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
                      <p className="text-xs font-mono italic text-neutral-500 dark:text-neutral-400 border-l-2 border-neutral-300 dark:border-neutral-700 pl-2">
                        Evidence: &ldquo;{amb.evidence}&rdquo;
                      </p>
                    ) : (
                      <p className="text-xs font-mono italic text-neutral-400 dark:text-neutral-500 pl-2">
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
            <h2 className="text-lg font-bold text-neutral-950 dark:text-white tracking-tight">
              4. Ready-to-Send Client Questions
            </h2>
            <div className="grid grid-cols-1 gap-3">
              {questions.map((q) => (
                <div
                  key={q.id}
                  className="p-4 rounded-xl border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/50 dark:bg-[#161B24]"
                >
                  <div className="flex items-start gap-2">
                    <span className="text-xs font-mono font-bold text-neutral-500 dark:text-neutral-400 shrink-0 mt-0.5">
                      {q.id} ({q.linkedAmbiguityId}):
                    </span>
                    <p className="text-xs sm:text-sm font-semibold text-neutral-950 dark:text-white">
                      &ldquo;{q.text}&rdquo;
                    </p>
                  </div>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 pl-7 mt-1">
                    <strong>Rationale:</strong> {q.rationale}
                  </p>
                </div>
              ))}
            </div>
          </section>

          {/* 5. OUT OF SCOPE / PHASE 2 DEFERS */}
          <section className="space-y-4">
            <h2 className="text-lg font-bold text-neutral-950 dark:text-white tracking-tight">
              5. Out of Scope / Phase 2 Defers
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/30 dark:bg-amber-950/20 space-y-3">
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300 block">
                  Pending Client Decision (Conditional)
                </span>
                <div className="space-y-2">
                  {group1OutOfScope.map((item) => (
                    <div key={item.id} className="text-xs space-y-0.5">
                      <div className="font-bold text-neutral-900 dark:text-white">• {item.label}</div>
                      <div className="text-neutral-600 dark:text-neutral-400 pl-3">{item.reason}</div>
                    </div>
                  ))}
                  {group1OutOfScope.length === 0 && (
                    <p className="text-xs text-neutral-400">None flagged.</p>
                  )}
                </div>
              </div>

              <div className="p-4 rounded-xl border border-neutral-200/80 dark:border-neutral-800 bg-neutral-50/50 dark:bg-[#161B24] space-y-3">
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 block">
                  Not Mentioned, Excluded Unless Confirmed
                </span>
                <div className="space-y-2">
                  {group2OutOfScope.slice(0, 6).map((item) => (
                    <div key={item.id} className="text-xs space-y-0.5">
                      <div className="font-bold text-neutral-900 dark:text-white">• {item.label}</div>
                      <div className="text-neutral-600 dark:text-neutral-400 pl-3">{item.reason}</div>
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
            <h2 className="text-lg font-bold text-neutral-950 dark:text-white tracking-tight">
              6. Project Delivery Risks & Recommendations
            </h2>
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
                              : "bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-800"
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

                    <p className="text-xs text-neutral-700 dark:text-neutral-300">{risk.explanation}</p>
                    <p className="text-xs text-emerald-800 dark:text-emerald-300 pt-1">
                      <strong>Recommended action:</strong> {risk.recommendedAction}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Footer note */}
          <div className="pt-6 border-t border-neutral-100 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-neutral-400 dark:text-neutral-500 font-mono">
            <span>Briefly Intake Intelligence</span>
            <span>{isEvidenceChecked ? "Quotes verified against client communication" : "Some items need review before sharing"}</span>
          </div>
        </div>
      </main>
    </div>
  );
}
