"use client";

import React, { createContext, useContext, useEffect, useState, useMemo, useCallback } from "react";
import { createClient } from "@/lib/supabase/client";
import { getSupabaseConfig } from "@/lib/supabase/config";
import type { User, Session, SupabaseClient, AuthError } from "@supabase/supabase-js";

export type AuthModalMode = "signin" | "signup" | "forgot" | "update_password";

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  isConfigured: boolean;
  supabase: SupabaseClient | null;
  authModalOpen: boolean;
  authModalMode: AuthModalMode;
  openAuthModal: (mode?: AuthModalMode) => void;
  closeAuthModal: () => void;
  setAuthModalMode: (mode: AuthModalMode) => void;
  signInWithEmail: (email: string, password: string) => Promise<{ error: AuthError | Error | null }>;
  signUpWithEmail: (
    email: string,
    password: string,
    fullName?: string
  ) => Promise<{ error: AuthError | Error | null; user?: User | null }>;
  signInWithGoogle: (nextPath?: string) => Promise<{ error: AuthError | Error | null }>;
  resetPasswordForEmail: (email: string) => Promise<{ error: AuthError | Error | null }>;
  updatePassword: (newPassword: string) => Promise<{ error: AuthError | Error | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { isConfigured } = useMemo(() => getSupabaseConfig(), []);
  const supabase = useMemo<SupabaseClient | null>(() => {
    if (!isConfigured) return null;
    try {
      return createClient();
    } catch {
      return null;
    }
  }, [isConfigured]);

  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(supabase));

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>("signin");

  const openAuthModal = useCallback((mode: AuthModalMode = "signin") => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
  }, []);

  useEffect(() => {
    if (!supabase) {
      return;
    }

    let mounted = true;

    const timeoutId = setTimeout(() => {
      if (mounted) {
        setLoading(false);
      }
    }, 3500);

    supabase.auth
      .getSession()
      .then(({ data: { session: currentSession } }) => {
        if (mounted) {
          setSession(currentSession);
          setUser(currentSession?.user ?? null);
          setLoading(false);
        }
      })
      .catch((err) => {
        console.error("Session retrieval error:", err);
        if (mounted) setLoading(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      setLoading(false);
      if (event === "PASSWORD_RECOVERY") {
        setAuthModalMode("update_password");
        setAuthModalOpen(true);
      }
    });

    return () => {
      mounted = false;
      clearTimeout(timeoutId);
      subscription.unsubscribe();
    };
  }, [supabase]);

  const signInWithEmail = useCallback(
    async (email: string, password: string) => {
      if (!supabase) return { error: new Error("Authentication service is not configured.") };
      try {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        return { error };
      } catch (err: unknown) {
        return { error: err instanceof Error ? err : new Error("Sign-in failed.") };
      }
    },
    [supabase]
  );

  const signUpWithEmail = useCallback(
    async (email: string, password: string, fullName?: string) => {
      if (!supabase) return { error: new Error("Authentication service is not configured."), user: null };
      try {
        const origin = typeof window !== "undefined" ? window.location.origin : "";
        const emailRedirectTo = origin
          ? `${origin}/auth/callback?next=${encodeURIComponent("/?view=dashboard")}`
          : undefined;
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo,
            data: {
              full_name: fullName?.trim() || "",
            },
          },
        });
        return { error, user: data?.user };
      } catch (err: unknown) {
        return { error: err instanceof Error ? err : new Error("Sign-up failed."), user: null };
      }
    },
    [supabase]
  );

  const signInWithGoogle = useCallback(
    async (nextPath = "/?view=dashboard") => {
      if (!supabase) return { error: new Error("Authentication service is not configured.") };
      try {
        const origin = typeof window !== "undefined" ? window.location.origin : "";
        const safeNext = nextPath.startsWith("/") && !nextPath.startsWith("//") ? nextPath : "/?view=dashboard";
        const redirectTo = `${origin}/auth/callback?next=${encodeURIComponent(safeNext)}`;
        const { data, error } = await supabase.auth.signInWithOAuth({
          provider: "google",
          options: {
            redirectTo,
            queryParams: {
              access_type: "offline",
              prompt: "select_account",
            },
          },
        });

        if (error) {
          return { error };
        }

        if (data?.url && typeof window !== "undefined") {
          window.location.assign(data.url);
        }

        return { error: null };
      } catch (err: unknown) {
        return { error: err instanceof Error ? err : new Error("Google sign-in failed.") };
      }
    },
    [supabase]
  );

  const resetPasswordForEmail = useCallback(
    async (email: string) => {
      if (!supabase) return { error: new Error("Authentication service is not configured.") };
      try {
        const origin = typeof window !== "undefined" ? window.location.origin : "";
        const redirectTo = `${origin}/auth/callback?next=${encodeURIComponent("/?view=dashboard&recovery=true")}`;
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo,
        });
        return { error };
      } catch (err: unknown) {
        return { error: err instanceof Error ? err : new Error("Could not send password reset email.") };
      }
    },
    [supabase]
  );

  const updatePassword = useCallback(
    async (newPassword: string) => {
      if (!supabase) return { error: new Error("Authentication service is not configured.") };
      try {
        const { error } = await supabase.auth.updateUser({ password: newPassword });
        return { error };
      } catch (err: unknown) {
        return { error: err instanceof Error ? err : new Error("Could not update password.") };
      }
    },
    [supabase]
  );

  const signOut = useCallback(async () => {
    try {
      await supabase?.auth.signOut();
    } catch (err) {
      console.error("Sign out error:", err);
    } finally {
      setUser(null);
      setSession(null);
    }
  }, [supabase]);

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        loading,
        isConfigured: Boolean(supabase),
        supabase,
        authModalOpen,
        authModalMode,
        openAuthModal,
        closeAuthModal,
        setAuthModalMode,
        signInWithEmail,
        signUpWithEmail,
        signInWithGoogle,
        resetPasswordForEmail,
        updatePassword,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}

export function getUserDisplayName(user: User | null): string {
  if (!user) return "there";
  const meta = user.user_metadata;
  if (meta?.full_name) return meta.full_name.split(" ")[0];
  if (meta?.name) return meta.name.split(" ")[0];
  if (user.email) return user.email.split("@")[0];
  return "there";
}

export function getUserAvatarUrl(user: User | null): string | null {
  if (!user) return null;
  return user.user_metadata?.avatar_url || user.user_metadata?.picture || null;
}
