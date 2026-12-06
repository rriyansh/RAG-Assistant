"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ArrowLeft, Github } from "lucide-react";
import { testProviderKey, saveProviderKey, updateConfig } from "../lib/api";
import type { UserProfile } from "../lib/types";
import { DEFAULT_RAG_ASSISTANT_LOGO } from "../lib/utils";
import { useAuth } from "../hooks/useAuth";
import style from "./OnboardingModal.module.css";

interface Props {
  isOpen: boolean;
  profile: UserProfile;
  onUpdateProfile: (patch: Partial<UserProfile>) => void;
  onComplete: () => void;
}

const PROVIDERS = { nvidia:"NVIDIA", openai:"OpenAI", grok:"xAI", groq:"Groq", gemini:"Gemini", deepseek:"DeepSeek", qwen:"Qwen", openrouter:"OpenRouter", mistral:"Mistral" };

function GoogleLogo() {
  return <svg viewBox="0 0 48 48" aria-hidden="true" width="18" height="18">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.2 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"/>
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.24 5.48-4.76 7.18l7.73 6C44.42 38.03 46.98 31.88 46.98 24.55Z"/>
    <path fill="#FBBC05" d="M10.53 28.59C10.05 27.14 9.76 25.6 9.76 24s.28-3.14.77-4.59l-7.98-6.19a24.02 24.02 0 0 0 0 21.56l7.98-6.19Z"/>
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6c-2.15 1.45-4.92 2.3-8.18 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z"/>
  </svg>;
}

export function OnboardingModal({ isOpen, profile, onUpdateProfile, onComplete }: Props) {
  const [page, setPage] = useState(0);
  const [key, setKey] = useState("");
  const [provider, setProvider] = useState<keyof typeof PROVIDERS>("nvidia");
  const [busy, setBusy] = useState<"google" | "github" | "key" | null>(null);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const sheet = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const { user, loading, configured, signInWithGoogle, signInWithGithub } = useAuth();

  useEffect(() => {
    if (!isOpen) return;
    const previous = document.activeElement;
    return () => {
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) heading.current?.focus();
  }, [isOpen, page]);

  function step(next: number) {
    if (pending.current) return;
    setError("");
    setPage(next);
  }

  function trapFocus(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab") return;
    const elements = sheet.current?.querySelectorAll<HTMLElement>("a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled)");
    const first = elements?.[0];
    const last = elements?.[elements.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && (document.activeElement === first || document.activeElement === heading.current)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  async function signIn(which: "google" | "github") {
    if (pending.current) return;
    pending.current = true;
    setBusy(which);
    setError("");
    try {
      await (which === "google" ? signInWithGoogle() : signInWithGithub());
    } catch {
      setError(`Couldn’t start ${which === "google" ? "Google" : "GitHub"} sign-in. Try again or continue without an account.`);
      pending.current = false;
      setBusy(null);
    }
  }

  function complete() {
    if (pending.current) return;
    pending.current = true;
    setKey("");
    onComplete();
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!key.trim() || pending.current) return;
    pending.current = true;
    setBusy("key");
    setError("");
    const scope = profile.defaultMode ?? "chat";
    const payload = { provider, api_key: key.trim() };
    try {
      const result = await testProviderKey({ ...payload, scope });
      if (!result.valid || !result.model) throw new Error();
      await saveProviderKey({ ...payload, model: result.model }, scope);
      await updateConfig({ provider, model: result.model, base_url: "", hosted: false }, scope);
    } catch {
      setError("Couldn’t verify or save this key. Check the provider and key, then try again.");
      pending.current = false;
      setBusy(null);
      return;
    }
    setKey("");
    onComplete();
  }

  if (!isOpen) return null;
  return <div className={style.overlay} role="dialog" aria-modal="true" aria-labelledby="onboarding-title" onKeyDown={trapFocus}>
    <div className={style.sheet} ref={sheet}>
      <aside className={style.brand}>
        <img src={DEFAULT_RAG_ASSISTANT_LOGO} alt="" width="72" height="72" />
        <strong>Reso Agent</strong>
        <span>Workspace setup</span>
        <ol aria-label="Setup progress">
          {["Get started", "Preferences", "Provider"].map((name, index) =>
            <li key={name} aria-current={page === index ? "step" : undefined}><span>{index + 1}</span>{name}</li>)}
        </ol>
      </aside>
      <section className={style.panel}>
        {page > 0 && <button className={style.back} disabled={Boolean(busy)} type="button" onClick={() => step(page - 1)}><ArrowLeft size={16} aria-hidden="true" /> Back</button>}
        <small className={style.step}>Step {page + 1} of 3</small>
        <h1 id="onboarding-title" ref={heading} tabIndex={-1}>{["Start your workspace", "Make it yours", "Connect a model"][page]}</h1>
        {page === 0 && <>
          <p>Start locally or sign in to access account features. Signing in does not sync your local Workshop files.</p>
          {user ? <>
            <p className={style.account}>Signed in{user.email ? <> as <strong>{user.email}</strong></> : null}.</p>
            <button className={style.primary} type="button" onClick={() => step(1)}>Continue</button>
          </> : <>
            {configured && <div className={style.social} aria-busy={Boolean(busy)}>
              <button disabled={loading || Boolean(busy)} type="button" onClick={() => void signIn("google")}><GoogleLogo /> {busy === "google" ? "Opening Google…" : "Sign in with Google"}</button>
              <button disabled={loading || Boolean(busy)} type="button" onClick={() => void signIn("github")}><Github size={18} aria-hidden="true" /> {busy === "github" ? "Opening GitHub…" : "Sign in with GitHub"}</button>
            </div>}
            <button className={style.primary} disabled={Boolean(busy)} type="button" onClick={() => step(1)}>Continue without an account</button>
          </>}
          <a className={style.link} href="/privacy/" target="_blank" rel="noopener noreferrer">Privacy policy</a>
        </>}
        {page === 1 && <form onSubmit={e => {
          e.preventDefault();
          if (!profile.name.trim() || !profile.assistantName.trim()) return;
          onUpdateProfile({ name: profile.name.trim(), assistantName: profile.assistantName.trim() });
          step(2);
        }}>
          <p>These preferences stay in this browser. You can change them later in Settings.</p>
          <label>Your name<input required maxLength={60} autoComplete="given-name" value={profile.name} onChange={e => onUpdateProfile({name:e.target.value})} /></label>
          <label>Assistant name<input required maxLength={60} autoComplete="off" value={profile.assistantName} onChange={e => onUpdateProfile({assistantName:e.target.value})} /></label>
          <div className={style.columns}>
            <label>Theme<select value={profile.theme ?? "system"} onChange={e => onUpdateProfile({theme: e.target.value as UserProfile["theme"]})}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
            <label>Start in<select value={profile.defaultMode ?? "chat"} onChange={e => onUpdateProfile({defaultMode: e.target.value as UserProfile["defaultMode"]})}><option value="chat">Chat</option><option value="agent">Agent</option></select></label>
          </div>
          <button className={style.primary} disabled={!profile.name.trim() || !profile.assistantName.trim()}>Continue</button>
        </form>}
        {page === 2 && <form onSubmit={save} aria-busy={busy === "key"}>
          <p>Add an API key to enable model responses, or connect a provider later from Settings.</p>
          <fieldset disabled={Boolean(busy)}>
            <label>Provider<select value={provider} onChange={e => setProvider(e.target.value as keyof typeof PROVIDERS)}>
              {Object.entries(PROVIDERS).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
            </select></label>
            <label>API key<input type="password" required maxLength={2048} autoComplete="off" spellCheck={false} value={key} onChange={e => setKey(e.target.value)} /></label>
            <button className={style.primary} disabled={!key.trim()}>{busy === "key" ? "Verifying…" : "Verify and finish"}</button>
            <button type="button" className={style.link} onClick={complete}>Set up a provider later</button>
          </fieldset>
        </form>}
        {error && <p className={style.error} role="alert">{error}</p>}
      </section>
    </div>
  </div>;
}
