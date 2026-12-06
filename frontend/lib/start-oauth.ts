"use client";

import { authCallbackUrl, type AuthDestination } from "./auth-callback";
import { getSupabaseClient } from "./supabase-client";

let signingIn = false;

if (typeof window !== "undefined") {
  window.addEventListener("pageshow", (event) => {
    if (event.persisted && signingIn) window.location.reload();
  });
}

export async function startOAuth(
  provider: "google" | "github",
  destination: AuthDestination = "home",
): Promise<void> {
  if (signingIn) return;
  signingIn = true;
  try {
    const client = getSupabaseClient();
    if (!client) throw new Error("Sign-in is not configured.");
    const redirectTo = authCallbackUrl(window.location.origin, destination);
    const { data, error } = await client.auth.signInWithOAuth({
      provider,
      options: { redirectTo, skipBrowserRedirect: true },
    });
    if (error || !data.url) throw new Error("Sign-in is unavailable.");
    const redirect = new URL(data.url);
    const configured = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!);
    if (
      redirect.origin !== configured.origin || redirect.username || redirect.password ||
      redirect.pathname !== "/auth/v1/authorize"
    ) {
      throw new Error("Unexpected sign-in destination.");
    }
    window.location.assign(redirect.href);
  } catch (error) {
    signingIn = false;
    throw error;
  }
}
