"use client";

import React from "react";
import { SignatureHeroVisualization } from "./signature-hero-visualization";
import { ChaosToClaritySection } from "./chaos-to-clarity-section";
import { AnnotatedText } from "@/components/ui/annotated-text";
import { KineticTextReveal } from "@/components/ui/kinetic-text-reveal";
import { TextMorph } from "@/components/ui/text-morph";
import { HoverTransition } from "@/components/ui/hover-transition";
import {
  ArrowRight,
  AlertCircle,
  Layers,
  ShieldAlert,
  Check,
  HelpCircle,
} from "lucide-react";

interface LandingViewProps {
  onCreateBrief: () => void;
  onViewSampleBrief: () => void;
}

const INTAKE_SOURCES = [
  "EMAIL THREADS",
  "SLACK MESSAGES",
  "MEETING NOTES",
  "SCREENSHOTS",
  "CLIENT PDFS",
];

export function LandingView({ onCreateBrief, onViewSampleBrief }: LandingViewProps) {
  const scrollToTransformation = () => {
    const el = document.getElementById("transformation-section");
    if (el) el.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div className="w-full min-h-screen bg-[#FBFBFA] dark:bg-[#0D1117] text-neutral-900 dark:text-neutral-100 transition-colors">
      {/* HERO SECTION */}
      <section className="relative pt-10 pb-16 sm:pt-16 sm:pb-24 overflow-hidden border-b border-neutral-200/80 dark:border-neutral-800">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          {/* Subtle Componentry TextMorph Intake Pill */}
          <div className="flex justify-center mb-6">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white dark:bg-[#13161F] border border-neutral-200/90 dark:border-neutral-800 shadow-2xs text-[11px] font-mono tracking-wider text-neutral-500 dark:text-neutral-400">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
              <TextMorph
                words={INTAKE_SOURCES}
                interval={2400}
                morphDuration={560}
                className="font-bold text-neutral-900 dark:text-neutral-100 text-[11px] font-mono"
              />
              <span className="text-neutral-400">→</span>
              <span>STRUCTURED BRIEFS</span>
            </div>
          </div>

          {/* Large Editorial Headline */}
          <h1 className="text-2xl sm:text-3xl md:text-4xl lg:text-5xl font-extrabold tracking-tight text-neutral-950 dark:text-white leading-tight uppercase font-sans text-center max-w-4xl mx-auto">
            <span className="block sm:whitespace-nowrap">
              <KineticTextReveal
                text="TURN MESSY CLIENT REQUESTS"
                splitBy="words"
                direction="up"
                distance={16}
                stagger={0.055}
                blur
                className="justify-center"
              />
            </span>
            <span className="block text-neutral-500 dark:text-neutral-400 mt-1">
              INTO{" "}
              <AnnotatedText
                variant="doubleUnderline"
                color="text-emerald-600/80 dark:text-emerald-400/80"
                delay={0.45}
                duration={0.7}
                className="text-neutral-950 dark:text-white"
              >
                CLEAR PROJECT BRIEFS.
              </AnnotatedText>
            </span>
          </h1>

          {/* Editorial Subheading */}
          <p className="mt-6 sm:mt-7 text-base sm:text-lg text-neutral-600 dark:text-neutral-300 max-w-2xl mx-auto text-center leading-relaxed font-normal">
            Paste the conversation. Briefly extracts scope, deadlines, ambiguities, risks, client questions, and next steps in seconds.
          </p>

          {/* CTAs */}
          <div className="mt-8 sm:mt-10 flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4 flex-wrap">
            <button
              id="hero-create-brief-cta"
              onClick={onCreateBrief}
              className="px-8 py-3.5 bg-neutral-950 hover:bg-neutral-800 dark:bg-white dark:hover:bg-neutral-200 text-white dark:text-neutral-950 font-semibold rounded-xl text-sm sm:text-base shadow-sm hover:shadow transition-all duration-150 flex items-center justify-center gap-2 group cursor-pointer w-full sm:w-auto text-center"
            >
              <span>Create a brief →</span>
            </button>

            <button
              id="hero-see-how-it-works-cta"
              onClick={scrollToTransformation}
              className="px-7 py-3.5 bg-white hover:bg-neutral-50 dark:bg-neutral-900 dark:hover:bg-neutral-800 text-neutral-800 dark:text-neutral-200 font-semibold rounded-xl text-sm sm:text-base border border-neutral-200 dark:border-neutral-700 shadow-2xs transition-colors flex items-center justify-center gap-2 cursor-pointer w-full sm:w-auto text-center"
            >
              <span>See how it works</span>
            </button>

            <button
              id="hero-sample-brief-cta"
              onClick={onViewSampleBrief}
              className="px-6 py-3.5 text-neutral-600 dark:text-neutral-300 hover:text-neutral-950 dark:hover:text-white font-medium text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer w-full sm:w-auto text-center"
            >
              <span>View ACME Sample Brief →</span>
            </button>
          </div>

          {/* SIGNATURE BRIEFLY VISUALIZATION */}
          <SignatureHeroVisualization onViewSampleBrief={onViewSampleBrief} />
        </div>
      </section>

      {/* TRANSFORMATION SECTION: FROM CHAOS TO CLARITY */}
      <ChaosToClaritySection onTryBrief={onViewSampleBrief} />

      {/* PRODUCT / ARCHITECTURE CAPABILITIES */}
      <section
        id="product-section"
        className="py-20 sm:py-28 max-w-6xl mx-auto px-4 sm:px-6 transition-colors"
      >
        <div className="text-center max-w-3xl mx-auto mb-16">
          <span className="text-xs font-mono uppercase font-bold tracking-widest text-neutral-400 dark:text-neutral-500 block mb-2">
            Clear Project Boundaries
          </span>
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-neutral-950 dark:text-white leading-snug">
            Built for teams where{" "}
            <AnnotatedText
              variant="wavy"
              color="text-amber-500/90 dark:text-amber-400/80"
              delay={0.15}
            >
              vague client requests
            </AnnotatedText>{" "}
            cause{" "}
            <AnnotatedText
              variant="highlight"
              color="text-rose-200/80 dark:text-rose-500/25"
              delay={0.45}
            >
              costly revisions.
            </AnnotatedText>
          </h2>
          <p className="mt-5 text-neutral-600 dark:text-neutral-300 text-base sm:text-lg">
            Briefly separates confirmed deliverables from subjective language, defines clear scope boundaries, and drafts polite client questions in seconds.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8">
          {/* Card 1: HoverTransition Wipe revealing real Ambiguity Guard output */}
          <div
            role="button"
            tabIndex={0}
            onClick={onViewSampleBrief}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onViewSampleBrief();
              }
            }}
            className="rounded-2xl border border-neutral-200/90 dark:border-neutral-800/90 shadow-sm hover:shadow-[0_22px_45px_-12px_rgba(0,0,0,0.18)] dark:hover:shadow-[0_25px_55px_-12px_rgba(0,0,0,0.85)] transition-shadow duration-300 overflow-hidden cursor-pointer min-h-[320px]"
          >
            <HoverTransition
              effect="wipe"
              direction="bottom"
              duration={0.55}
              label="Ambiguity Guard — hover to preview extracted ambiguity"
              className="h-full min-h-[320px] w-full rounded-none border-0 bg-white dark:bg-[#13161F]"
              defaultComponent={
                <div className="h-full min-h-[320px] w-full bg-white dark:bg-[#13161F] p-8 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-6">
                      <div className="w-12 h-12 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center border border-amber-200/60 dark:border-amber-800/80 shadow-2xs">
                        <AlertCircle className="w-5 h-5" />
                      </div>
                      <span className="text-[10px] font-mono font-bold tracking-widest uppercase px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200/60 dark:border-amber-900/50">
                        Ambiguity Guard
                      </span>
                    </div>
                    <h3 className="text-xl font-extrabold tracking-tight text-neutral-950 dark:text-white mb-3">
                      Catch Vague Expectations Early
                    </h3>
                    <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed font-normal">
                      Detects open-ended phrases like <span className="font-mono px-1.5 py-0.5 rounded bg-amber-500/10 dark:bg-amber-400/10 text-amber-900 dark:text-amber-200 text-xs font-semibold border border-amber-500/20">&ldquo;like Apple&rdquo;</span> or <span className="font-mono px-1.5 py-0.5 rounded bg-amber-500/10 dark:bg-amber-400/10 text-amber-900 dark:text-amber-200 text-xs font-semibold border border-amber-500/20">&ldquo;mid-October&rdquo;</span> and automatically structures clarifying questions before scope creep happens.
                    </p>
                  </div>
                  <div className="mt-8 pt-4 border-t border-neutral-100 dark:border-neutral-800/80 flex items-center justify-between text-xs w-full">
                    <span className="font-mono font-bold uppercase tracking-wider text-neutral-400 dark:text-neutral-500 text-[11px]">
                      01 / CLARITY ENGINE
                    </span>
                    <span className="font-semibold text-neutral-900 dark:text-white flex items-center gap-1">
                      <span>See in Sample</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              }
              hoverComponent={
                <div className="h-full min-h-[320px] w-full bg-[#11141C] dark:bg-[#171C28] p-7 flex flex-col justify-between text-white">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono font-bold uppercase tracking-widest px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">
                        HIGH SEVERITY · A1
                      </span>
                      <span className="text-[10px] font-mono text-neutral-400">LIVE PREVIEW</span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-white/5 border border-white/10 space-y-2">
                      <p className="text-[11px] font-mono italic text-amber-200/90 border-l-2 border-amber-400 pl-2">
                        &ldquo;kind of like Apple but maybe darker&rdquo;
                      </p>
                      <p className="text-xs text-neutral-300 leading-relaxed">
                        <strong className="text-white">Unclear:</strong> Subjective design benchmark with no agreed palette or reference links.
                      </p>
                    </div>
                    <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-200 flex items-start gap-2">
                      <HelpCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                      <span>Linked Q3 drafted automatically for client kickoff.</span>
                    </div>
                  </div>
                  <div className="pt-4 border-t border-white/10 flex items-center justify-between text-xs">
                    <span className="font-mono text-[11px] text-neutral-400">01 / CLARITY ENGINE</span>
                    <span className="font-semibold text-amber-300 flex items-center gap-1">
                      <span>Open ACME Brief</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              }
            />
          </div>

          {/* Card 2: HoverTransition Wipe revealing Scope Matrix output */}
          <div
            role="button"
            tabIndex={0}
            onClick={onViewSampleBrief}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onViewSampleBrief();
              }
            }}
            className="rounded-2xl border border-neutral-200/90 dark:border-neutral-800/90 shadow-sm hover:shadow-[0_22px_45px_-12px_rgba(0,0,0,0.18)] dark:hover:shadow-[0_25px_55px_-12px_rgba(0,0,0,0.85)] transition-shadow duration-300 overflow-hidden cursor-pointer min-h-[320px]"
          >
            <HoverTransition
              effect="wipe"
              direction="bottom"
              duration={0.55}
              label="Scope Perimeter — hover to preview scope separation"
              className="h-full min-h-[320px] w-full rounded-none border-0 bg-white dark:bg-[#13161F]"
              defaultComponent={
                <div className="h-full min-h-[320px] w-full bg-white dark:bg-[#13161F] p-8 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-6">
                      <div className="w-12 h-12 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 flex items-center justify-center border border-blue-200/60 dark:border-blue-800/80 shadow-2xs">
                        <Layers className="w-5 h-5" />
                      </div>
                      <span className="text-[10px] font-mono font-bold tracking-widest uppercase px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 border border-blue-200/60 dark:border-blue-900/50">
                        Scope Perimeter
                      </span>
                    </div>
                    <h3 className="text-xl font-extrabold tracking-tight text-neutral-950 dark:text-white mb-3">
                      Enforce Scope Boundaries
                    </h3>
                    <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed font-normal">
                      Organizes unstructured requests into <span className="font-semibold text-neutral-900 dark:text-white">Confirmed Scope</span>, items requiring clarification, and <span className="font-mono px-1.5 py-0.5 rounded bg-blue-500/10 dark:bg-blue-400/10 text-blue-900 dark:text-blue-200 text-xs font-semibold border border-blue-500/20">Phase 2 Defers</span> so both sides agree on exact contract boundaries.
                    </p>
                  </div>
                  <div className="mt-8 pt-4 border-t border-neutral-100 dark:border-neutral-800/80 flex items-center justify-between text-xs w-full">
                    <span className="font-mono font-bold uppercase tracking-wider text-neutral-400 dark:text-neutral-500 text-[11px]">
                      02 / SCOPE CONTROL
                    </span>
                    <span className="font-semibold text-neutral-900 dark:text-white flex items-center gap-1">
                      <span>Inspect Matrix</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              }
              hoverComponent={
                <div className="h-full min-h-[320px] w-full bg-[#11141C] dark:bg-[#171C28] p-7 flex flex-col justify-between text-white">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono font-bold uppercase tracking-widest px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 border border-blue-500/30">
                        SCOPE CLASSIFICATION
                      </span>
                      <span className="text-[10px] font-mono text-neutral-400">4 TIERS</span>
                    </div>
                    <div className="space-y-2 text-xs">
                      <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-between">
                        <span className="flex items-center gap-2 text-emerald-200 font-medium">
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                          Core 4 Marketing Pages
                        </span>
                        <span className="text-[9px] font-mono uppercase text-emerald-300">Confirmed</span>
                      </div>
                      <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25 flex items-center justify-between">
                        <span className="text-amber-200 font-medium">WhatsApp Chat Widget</span>
                        <span className="text-[9px] font-mono uppercase text-amber-300">Pending</span>
                      </div>
                      <div className="p-2.5 rounded-lg bg-white/5 border border-white/10 flex items-center justify-between">
                        <span className="text-neutral-300 font-medium">E-Commerce Payments</span>
                        <span className="text-[9px] font-mono uppercase text-neutral-400">Excluded</span>
                      </div>
                    </div>
                  </div>
                  <div className="pt-4 border-t border-white/10 flex items-center justify-between text-xs">
                    <span className="font-mono text-[11px] text-neutral-400">02 / SCOPE CONTROL</span>
                    <span className="font-semibold text-blue-300 flex items-center gap-1">
                      <span>Inspect Full Matrix</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              }
            />
          </div>

          {/* Card 3: HoverTransition Wipe revealing Client Inquiry output */}
          <div
            role="button"
            tabIndex={0}
            onClick={onCreateBrief}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onCreateBrief();
              }
            }}
            className="rounded-2xl border border-neutral-200/90 dark:border-neutral-800/90 shadow-sm hover:shadow-[0_22px_45px_-12px_rgba(0,0,0,0.18)] dark:hover:shadow-[0_25px_55px_-12px_rgba(0,0,0,0.85)] transition-shadow duration-300 overflow-hidden cursor-pointer min-h-[320px]"
          >
            <HoverTransition
              effect="wipe"
              direction="bottom"
              duration={0.55}
              label="Client Alignment — hover to preview ready-to-send inquiry"
              className="h-full min-h-[320px] w-full rounded-none border-0 bg-white dark:bg-[#13161F]"
              defaultComponent={
                <div className="h-full min-h-[320px] w-full bg-white dark:bg-[#13161F] p-8 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center justify-between mb-6">
                      <div className="w-12 h-12 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center border border-emerald-200/60 dark:border-emerald-800/80 shadow-2xs">
                        <ShieldAlert className="w-5 h-5" />
                      </div>
                      <span className="text-[10px] font-mono font-bold tracking-widest uppercase px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-900/50">
                        Client Alignment
                      </span>
                    </div>
                    <h3 className="text-xl font-extrabold tracking-tight text-neutral-950 dark:text-white mb-3">
                      Ready-to-Send Inquiries
                    </h3>
                    <p className="text-xs sm:text-sm text-neutral-600 dark:text-neutral-300 leading-relaxed font-normal">
                      Generates <span className="font-semibold text-neutral-900 dark:text-white">polite, professional inquiries</span> crafted to copy-paste straight into Slack or email, resolving open assumptions without friction or delay.
                    </p>
                  </div>
                  <div className="mt-8 pt-4 border-t border-neutral-100 dark:border-neutral-800/80 flex items-center justify-between text-xs w-full">
                    <span className="font-mono font-bold uppercase tracking-wider text-neutral-400 dark:text-neutral-500 text-[11px]">
                      03 / CLIENT COMM
                    </span>
                    <span className="font-semibold text-neutral-900 dark:text-white flex items-center gap-1">
                      <span>Try on Your Message</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              }
              hoverComponent={
                <div className="h-full min-h-[320px] w-full bg-[#11141C] dark:bg-[#171C28] p-7 flex flex-col justify-between text-white">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono font-bold uppercase tracking-widest px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                        CLIENT QUESTION · Q1
                      </span>
                      <span className="text-[10px] font-mono text-neutral-400">COPY-READY</span>
                    </div>
                    <div className="p-4 rounded-xl bg-white/5 border border-white/10 space-y-2">
                      <p className="text-xs sm:text-sm font-medium text-white leading-relaxed">
                        &ldquo;Should the customer area include account login, or a simple resource &amp; FAQ page for launch?&rdquo;
                      </p>
                      <p className="text-[11px] text-neutral-400">
                        Rationale: Defines whether backend auth is needed in Phase 1.
                      </p>
                    </div>
                  </div>
                  <div className="pt-4 border-t border-white/10 flex items-center justify-between text-xs">
                    <span className="font-mono text-[11px] text-neutral-400">03 / CLIENT COMM</span>
                    <span className="font-semibold text-emerald-300 flex items-center gap-1">
                      <span>Create Your Brief</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              }
            />
          </div>
        </div>
      </section>
    </div>
  );
}
