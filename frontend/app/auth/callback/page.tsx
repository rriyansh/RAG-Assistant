"use client";

import { useEffect, useState } from "react";
import { createAuthCompleter } from "@/lib/auth-callback";
import { getSupabaseClient } from "@/lib/supabase-client";

const completeSignIn = createAuthCompleter(
  () => window.location.search,
  // Drop the entire query and fragment before making requests or showing any UI.
  () => window.history.replaceState(window.history.state, "", window.location.pathname),
  async (code) => {
    const client = getSupabaseClient();
    if (!client) return false;
    const { data, error } = await client.auth.exchangeCodeForSession(code);
    return !error && Boolean(data.session);
  },
);

type Result = Awaited<ReturnType<typeof completeSignIn>>;

export default function AuthCallback() {
  const [result, setResult] = useState<Result>();
  useEffect(() => {
    let active = true;
    void completeSignIn().then((next) => {
      if (!active) return;
      if (next.status === "ok") window.location.replace(next.destination);
      else setResult(next);
    });
    return () => { active = false; };
  }, []);

  return <main className="mx-auto max-w-md px-6 py-20">
    <h1 className="text-xl font-semibold">Reso sign-in</h1>
    {result ? <>
      <p role="alert" className="my-4">Couldn’t complete sign-in. Start again in this browser.</p>
      <a className="underline" href={result.destination}>Return to {result.destination === "/" ? "Reso" : "Company Workspace"}</a>
    </> : <p className="my-4" role="status">Completing sign-in…</p>}
  </main>;
}
