"use client";

import React, { useState, useEffect, useCallback, useRef, useSyncExternalStore } from "react";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { LandingView } from "@/components/landing/landing-view";
import { DashboardView } from "@/components/dashboard/dashboard-view";
import { CreateBriefCanvas } from "@/components/brief/create-brief-canvas";
import { BriefView } from "@/components/brief/brief-view";
import { ToastProvider, useToast } from "@/components/ui/toast";
import { ProjectBrief } from "@/lib/types";
import {
  getStoredBriefs,
  getUserLocalBriefs,
  clearUserLocalBriefs,
  subscribeToBriefs,
  setActiveBriefId,
  saveBrief,
  deleteBrief,
  isSampleBriefId,
} from "@/lib/storage";
import { SAMPLE_ACME_BRIEF, INITIAL_BRIEFS_LIST } from "@/lib/sample-data";
import { useAuth } from "@/lib/auth-context";
import {
  fetchUserBriefs,
  saveBriefToDb,
  deleteBriefFromDb,
  migrateLocalBriefsToDb,
  setBriefSharedInDb,
} from "@/lib/supabase/briefs";

export type AppView = "landing" | "dashboard" | "create" | "brief";

const VALID_VIEWS = new Set<AppView>(["landing", "dashboard", "create", "brief"]);

function getServerBriefs() {
  return INITIAL_BRIEFS_LIST;
}

function parseUrlRoute(): { view: AppView | null; briefId: string | null } {
  if (typeof window === "undefined") return { view: null, briefId: null };
  const params = new URLSearchParams(window.location.search);
  const rawView = params.get("view") as AppView | null;
  const view = rawView && VALID_VIEWS.has(rawView) ? rawView : null;
  const briefId = params.get("id");
  return { view, briefId };
}

function buildUrlForRoute(view: AppView, briefId?: string | null): string {
  if (view === "landing") return "/?view=landing";
  if (view === "dashboard") return "/?view=dashboard";
  if (view === "create") return "/?view=create";
  if (view === "brief" && briefId) {
    return `/?view=brief&id=${encodeURIComponent(briefId)}`;
  }
  return "/?view=brief";
}

function MainApp() {
  const { user, loading: authLoading, supabase, openAuthModal } = useAuth();
  const { showToast } = useToast();

  const [currentView, setCurrentView] = useState<AppView>(() => {
    const parsed = parseUrlRoute();
    return parsed.view ?? "landing";
  });
  const [explicitLanding, setExplicitLanding] = useState<boolean>(() => {
    return parseUrlRoute().view === "landing";
  });

  const localBriefs = useSyncExternalStore(subscribeToBriefs, getStoredBriefs, getServerBriefs);

  // Supabase cloud briefs state for authenticated users
  const [cloudBriefs, setCloudBriefs] = useState<ProjectBrief[]>([]);
  const [syncedUserId, setSyncedUserId] = useState<string | null>(null);
  const [syncFailed, setSyncFailed] = useState<boolean>(false);
  const [activeBriefIdState, setActiveBriefIdState] = useState<string>(() => {
    return parseUrlRoute().briefId || SAMPLE_ACME_BRIEF.id;
  });

  const migratedForUserRef = useRef<string | null>(null);
  const prevUserIdRef = useRef<string | null>(null);

  const navigateTo = useCallback(
    (view: AppView, briefId?: string, replace = false) => {
      setCurrentView(view);
      setExplicitLanding(view === "landing");
      if (briefId) {
        setActiveBriefIdState(briefId);
        setActiveBriefId(briefId);
      }
      if (typeof window !== "undefined") {
        const nextUrl = buildUrlForRoute(view, briefId ?? activeBriefIdState);
        if (replace) {
          window.history.replaceState({ view, briefId }, "", nextUrl);
        } else {
          window.history.pushState({ view, briefId }, "", nextUrl);
        }
      }
    },
    [activeBriefIdState]
  );

  // Handle browser Back/Forward navigation
  useEffect(() => {
    const onPopState = () => {
      const { view, briefId } = parseUrlRoute();
      setCurrentView(view ?? (user ? "dashboard" : "landing"));
      setExplicitLanding(view === "landing");
      if (briefId) {
        setActiveBriefIdState(briefId);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [user]);

  // Surface OAuth callback errors and password recovery deep-links once on load
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const authError = params.get("auth_error");
    const isRecovery = params.get("recovery") === "true";

    if (authError) {
      showToast(authError, "error");
      params.delete("auth_error");
      const cleanSearch = params.toString();
      window.history.replaceState({}, "", cleanSearch ? `/?${cleanSearch}` : "/");
    }

    if (isRecovery) {
      openAuthModal("update_password");
      params.delete("recovery");
      const cleanSearch = params.toString();
      window.history.replaceState({}, "", cleanSearch ? `/?${cleanSearch}` : "/?view=dashboard");
    }
  }, [showToast, openAuthModal]);

  // Route signed-in users landing on bare "/" directly to their dashboard
  useEffect(() => {
    if (authLoading) return;
    if (user && !explicitLanding && parseUrlRoute().view === null) {
      const id = window.setTimeout(() => {
        navigateTo("dashboard", undefined, true);
      }, 0);
      return () => window.clearTimeout(id);
    }
  }, [authLoading, user, explicitLanding, navigateTo]);

  // Clear local user-authored cache when signing out so private briefs never leak on shared browsers
  useEffect(() => {
    const currentId = user?.id ?? null;
    if (prevUserIdRef.current && !currentId) {
      clearUserLocalBriefs();
    }
    prevUserIdRef.current = currentId;
  }, [user?.id]);

  // Fetch & migrate briefs whenever an authenticated user session is ready
  const runCloudSync = useCallback(
    async (userId: string) => {
      if (!supabase) return;
      try {
        if (migratedForUserRef.current !== userId) {
          const userLocalBriefs = getUserLocalBriefs();
          if (userLocalBriefs.length > 0) {
            const migratedCount = await migrateLocalBriefsToDb(supabase, userLocalBriefs, userId);
            if (migratedCount > 0) {
              clearUserLocalBriefs();
              showToast(
                `Synced ${migratedCount} local ${migratedCount === 1 ? "brief" : "briefs"} to your cloud workspace.`,
                "info"
              );
            }
          }
          migratedForUserRef.current = userId;
        }

        const remote = await fetchUserBriefs(supabase);
        setCloudBriefs(remote);
        setSyncFailed(false);
        setSyncedUserId(userId);

        if (remote.length > 0 && !parseUrlRoute().briefId) {
          setActiveBriefIdState((prev) =>
            remote.some((b) => b.id === prev) ? prev : remote[0].id
          );
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Unknown error";
        console.error("Error syncing user briefs from Supabase:", err);
        setSyncFailed(true);
        setSyncedUserId(userId);
        showToast(message, "error");
      }
    },
    [supabase, showToast]
  );

  useEffect(() => {
    if (authLoading || !user?.id || !supabase) return;
    let active = true;
    const timer = window.setTimeout(() => {
      if (active) {
        void runCloudSync(user.id);
      }
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [user?.id, authLoading, supabase, runCloudSync]);

  const loadingCloudBriefs = Boolean(
    user && supabase && syncedUserId !== user.id && !syncFailed
  );

  const effectiveBriefs: ProjectBrief[] = user ? cloudBriefs : localBriefs;

  const activeBrief =
    effectiveBriefs.find((b) => b.id === activeBriefIdState) ||
    (activeBriefIdState === SAMPLE_ACME_BRIEF.id ? SAMPLE_ACME_BRIEF : null) ||
    effectiveBriefs[0] ||
    SAMPLE_ACME_BRIEF;

  const handleSelectBrief = (b: ProjectBrief) => {
    navigateTo("brief", b.id);
  };

  const handleBriefGenerated = async (newBrief: ProjectBrief) => {
    if (user && supabase) {
      // Optimistically display in cloud list and persist directly to Supabase (keep guest localStorage clean)
      setCloudBriefs((prev) => [newBrief, ...prev.filter((b) => b.id !== newBrief.id)]);
      navigateTo("brief", newBrief.id);
      try {
        const saved = await saveBriefToDb(supabase, newBrief, user.id);
        setCloudBriefs((prev) => [saved, ...prev.filter((b) => b.id !== saved.id)]);
      } catch (err: unknown) {
        console.error("Failed to save brief to Supabase:", err);
        // Keep a local fallback copy so the user never loses their work
        saveBrief(newBrief);
        showToast(
          "Saved locally, but cloud sync failed. Check your connection and retry.",
          "error"
        );
      }
    } else {
      saveBrief(newBrief);
      navigateTo("brief", newBrief.id);
    }
  };

  const handleUpdateActiveBrief = async (updated: ProjectBrief) => {
    setActiveBriefIdState(updated.id);

    if (user && supabase && !isSampleBriefId(updated.id)) {
      setCloudBriefs((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
      try {
        const saved = await saveBriefToDb(supabase, updated, user.id);
        setCloudBriefs((prev) => prev.map((b) => (b.id === saved.id ? saved : b)));
      } catch (err: unknown) {
        console.error("Failed to update brief in Supabase:", err);
        showToast("Could not sync changes to cloud. Please try again.", "error");
      }
    } else {
      saveBrief(updated);
    }
  };

  const handleToggleShare = async (brief: ProjectBrief, share: boolean): Promise<boolean> => {
    if (isSampleBriefId(brief.id)) {
      return true;
    }
    if (!user || !supabase) {
      showToast("Sign in to generate a shareable link that works on any device.", "info");
      openAuthModal("signin");
      return false;
    }
    try {
      const saved = await setBriefSharedInDb(supabase, brief, user.id, share);
      setCloudBriefs((prev) => [saved, ...prev.filter((b) => b.id !== saved.id)]);
      return true;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Could not update share settings.";
      showToast(message, "error");
      return false;
    }
  };

  const handleDeleteBrief = async (briefId: string) => {
    if (user && supabase) {
      await deleteBriefFromDb(supabase, briefId);
      setCloudBriefs((prev) => prev.filter((b) => b.id !== briefId));
    } else {
      deleteBrief(briefId);
    }

    if (activeBriefIdState === briefId) {
      const remaining = effectiveBriefs.filter((b) => b.id !== briefId);
      const nextId = remaining[0]?.id || SAMPLE_ACME_BRIEF.id;
      setActiveBriefIdState(nextId);
      setActiveBriefId(nextId);
    }
  };

  const handleViewSampleBrief = () => {
    const acme =
      effectiveBriefs.find((b) => b.id === SAMPLE_ACME_BRIEF.id) ||
      SAMPLE_ACME_BRIEF;
    navigateTo("brief", acme.id);
  };

  const handleRefreshBriefs = () => {
    if (user?.id) {
      setSyncedUserId(null);
      void runCloudSync(user.id);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FBFBFA] dark:bg-[#0D1117] text-neutral-900 dark:text-neutral-100 selection:bg-neutral-900 selection:text-white dark:selection:bg-white dark:selection:text-neutral-900 transition-colors">
      <Navbar
        currentView={currentView}
        onNavigate={(v) => navigateTo(v)}
        activeBriefId={activeBrief.id}
      />

      <main className="flex-1 w-full">
        {currentView === "landing" && (
          <LandingView
            onCreateBrief={() => navigateTo("create")}
            onViewSampleBrief={handleViewSampleBrief}
          />
        )}

        {currentView === "dashboard" && (
          <DashboardView
            briefs={effectiveBriefs}
            onSelectBrief={handleSelectBrief}
            onCreateBrief={() => navigateTo("create")}
            onRefreshBriefs={handleRefreshBriefs}
            onDeleteBrief={handleDeleteBrief}
            loading={loadingCloudBriefs}
          />
        )}

        {currentView === "create" && (
          <CreateBriefCanvas
            onBriefGenerated={handleBriefGenerated}
            onCancel={() => navigateTo("dashboard")}
          />
        )}

        {currentView === "brief" && (
          <BriefView
            brief={activeBrief}
            onUpdateBrief={handleUpdateActiveBrief}
            onToggleShare={handleToggleShare}
            onBackToDashboard={() => navigateTo("dashboard")}
            onNewBrief={() => navigateTo("create")}
          />
        )}
      </main>

      <Footer />
    </div>
  );
}

export default function Page() {
  return (
    <ToastProvider>
      <MainApp />
    </ToastProvider>
  );
}
