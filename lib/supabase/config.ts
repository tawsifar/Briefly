export function getSupabaseConfig(): { url: string; anonKey: string; isConfigured: boolean } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() || "";
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || "";
  const isConfigured = Boolean(
    url &&
      anonKey &&
      !url.includes("your-project-ref") &&
      !anonKey.includes("your_supabase_anon_key")
  );
  return { url, anonKey, isConfigured };
}
