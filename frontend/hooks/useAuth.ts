"use client";

import { useCallback, useEffect, useState } from "react";
import { startOAuth } from "../lib/start-oauth";
import { getSupabaseClient, isAuthConfigured, type AuthUser } from "../lib/supabase-client";

const CONVERSATION_KEYS = ["reso-conversation-chat", "reso-conversation-agent"];

interface UseAuthResult {
  user: AuthUser | null;
  session: string | null;
  loading: boolean;
  configured: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithGithub: () => Promise<void>;
  signOut: () => Promise<void>;
}

export function useAuth(): UseAuthResult {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [session, setSession] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const configured = isAuthConfigured();

  useEffect(() => {
    let client;
    try {
      client = getSupabaseClient();
    } catch {
      setLoading(false);
      return;
    }
    if (!client) {
      setLoading(false);
      return;
    }

    const { data } = client.auth.onAuthStateChange((event, current) => {
      const account = current?.user;
      setUser(account ? { id: account.id, email: account.email ?? null, user_metadata: account.user_metadata } : null);
      setSession(current?.access_token ?? null);
      setLoading(false);
      try { localStorage.removeItem("reso-supabase-user-v1"); } catch {}
      if (event === "SIGNED_OUT") {
        for (const key of CONVERSATION_KEYS) {
          try { localStorage.removeItem(key); } catch {}
        }
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const signInWithGoogle = useCallback(() => startOAuth("google"), []);
  const signInWithGithub = useCallback(() => startOAuth("github"), []);
  const signOut = useCallback(async () => {
    const client = getSupabaseClient();
    if (client) {
      const { error } = await client.auth.signOut({ scope: "local" });
      if (error) throw new Error("Could not sign out. Try again.");
    }
  }, []);

  return { user, session, loading, configured, signInWithGoogle, signInWithGithub, signOut };
}

export default useAuth;
