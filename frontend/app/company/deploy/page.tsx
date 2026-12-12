"use client";

import { Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, Copy, KeyRound, ShieldCheck, Terminal } from "lucide-react";
import { companyApiConfigured, companyRequest } from "@/lib/company-api";
import { getSupabaseClient } from "@/lib/supabase-client";
import "./deploy.css";

type Workspace = { id: string; name: string; role: string };
type ApiKey = { id: string; name: string; created_at: string; revoked_at?: string | null };
type NewKey = ApiKey & { key: string };
type Preferences = { accent: string | null; tone: "balanced" | "concise" | "professional" | "friendly"; persona: string; instructions: string };
const tones: Preferences["tone"][] = ["balanced", "concise", "professional", "friendly"];
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const shell = (value: string) => "'" + value.replaceAll("'", "'\\''") + "'";

function WorkspaceAccess({ id }: { id: string }) {
  const [workspace, setWorkspace] = useState<Workspace>();
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [preferences, setPreferences] = useState<Preferences>();
  const [label, setLabel] = useState("");
  const [newKey, setNewKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState("");
  const [issue, setIssue] = useState("");
  const sessionEpoch = useRef(0);
  const operation = useRef<AbortController>();
  const prefix = "/" + encodeURIComponent(id);
  const configured = companyApiConfigured();
  const endpoint = configured && UUID.test(id)
    ? new URL(`/v1/companies/${id}/external/ask`, process.env.NEXT_PUBLIC_COMPANY_API_URL).href
    : "";

  useEffect(() => {
    const refresh = new AbortController();
    const epochRef = sessionEpoch;
    async function load() {
      if (!configured || !UUID.test(id)) {
        setIssue(configured ? "Open API access from a workspace you own." : "The company API is not configured on this installation.");
        setLoaded(true);
        return;
      }
      const epoch = sessionEpoch.current;
      try {
        const accessible = await companyRequest<{ companies: Workspace[] }>("", { signal: refresh.signal });
        const selected = accessible.companies.find(item => item.id.toLowerCase() === id.toLowerCase() && item.role === "owner");
        if (!selected) {
          if (epoch === sessionEpoch.current && !refresh.signal.aborted) setIssue("Only the workspace owner can manage API access.");
          return;
        }
        const [existing, preferences] = await Promise.all([
          companyRequest<{ keys: ApiKey[] }>(prefix + "/api-keys", { signal: refresh.signal }),
          companyRequest<Preferences>(prefix + "/settings", { signal: refresh.signal }).catch(() => undefined),
        ]);
        if (epoch !== sessionEpoch.current || refresh.signal.aborted) return;
        setWorkspace(selected);
        setKeys(existing.keys);
        setPreferences(preferences);
      } catch {
        if (epoch === sessionEpoch.current && !refresh.signal.aborted) setIssue("Could not load API access. Check your sign-in and company API configuration.");
      } finally {
        if (!refresh.signal.aborted) setLoaded(true);
      }
    }
    const auth = getSupabaseClient()?.auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      sessionEpoch.current++;
      operation.current?.abort();
      setNewKey("");
      setKeys([]);
      setWorkspace(undefined);
      setPreferences(undefined);
      setBusy(false);
      setLoaded(true);
      setIssue("Return to the company workspace and sign in with an owner account.");
    });
    void load();
    return () => {
      epochRef.current++;
      refresh.abort();
      operation.current?.abort();
      auth?.data.subscription.unsubscribe();
    };
  }, [configured, id, prefix]);

  async function run(action: "create" | "revoke", keyId?: string) {
    if (!workspace || operation.current || (action === "create" && !label.trim())) return;
    const epoch = sessionEpoch.current;
    const ctrl = new AbortController();
    operation.current = ctrl;
    setBusy(true);
    setNotice("");
    setIssue("");
    setNewKey("");
    try {
      if (action === "create") {
        const issued = await companyRequest<NewKey>(prefix + "/api-keys", {
          method: "POST", body: JSON.stringify({ name: label.trim() }), signal: ctrl.signal,
        });
        if (epoch !== sessionEpoch.current || ctrl.signal.aborted) return;
        setNewKey(issued.key);
        setLabel("");
        const { id, name, created_at } = issued;
        setKeys(items => [{ id, name, created_at }, ...items]);
        setNotice("Key created. Copy it now; it cannot be shown again.");
      } else if (keyId) {
        await companyRequest(prefix + "/api-keys/" + encodeURIComponent(keyId), {
          method: "DELETE", signal: ctrl.signal,
        });
        if (epoch !== sessionEpoch.current || ctrl.signal.aborted) return;
        setKeys(items => items.filter(item => item.id !== keyId));
        setNotice("Key revoked. Requests using it will no longer work.");
      }
    } catch {
      if (epoch === sessionEpoch.current && !ctrl.signal.aborted) setIssue("Could not complete the request. Refresh API access before retrying.");
    } finally {
      if (operation.current === ctrl) operation.current = undefined;
      if (epoch === sessionEpoch.current && !ctrl.signal.aborted) setBusy(false);
    }
  }

  async function savePreferences(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace || !preferences || operation.current) return;
    const ctrl = new AbortController();
    const epoch = sessionEpoch.current;
    operation.current = ctrl;
    setBusy(true);
    setIssue("");
    setNotice("");
    try {
      const saved = await companyRequest<Preferences>(prefix + "/settings", {
        method: "PUT", body: JSON.stringify(preferences), signal: ctrl.signal,
      });
      if (epoch !== sessionEpoch.current || ctrl.signal.aborted) return;
      setPreferences(saved);
      setNotice("Workspace preferences saved.");
    } catch {
      if (epoch === sessionEpoch.current && !ctrl.signal.aborted) setIssue("Could not save workspace preferences.");
    } finally {
      if (operation.current === ctrl) operation.current = undefined;
      if (epoch === sessionEpoch.current && !ctrl.signal.aborted) setBusy(false);
    }
  }

  async function copy(value: string, message: string) {
    if (!value) return;
    try { await navigator.clipboard.writeText(value); setNotice(message); }
    catch { setNotice("Clipboard is unavailable. Select the displayed value to copy it."); }
  }

  const example = endpoint ? [
    "curl --fail-with-body --request POST " + shell(endpoint) + " \x5c",
    '  --header "Authorization: Bearer ${RAG_WORKSPACE_API_KEY}" \x5c',
    "  --header 'Content-Type: application/json' \x5c",
    "  --data '{\"question\":\"What does the handbook say about onboarding?\"}'",
  ].join("\n") : "";

  return (
    <main className="company-deploy"><div className="cd-wrap">
      <Link href="/company" className="cd-back"><ArrowLeft size={16} aria-hidden /> Company workspace</Link>
      <header><span className="cd-kicker">Workspace deployment</span><h1>API access</h1>
        <p>{workspace ? `Ask ${workspace.name} from your own server with an isolated, read-only workspace key.`
          : "Connect an existing company workspace to your own server."}</p></header>
      {!loaded && <p role="status">Checking workspace ownership…</p>}
      {issue && <p role="alert" className="cd-message">{issue}</p>}
      {notice && <p role="status" className="cd-message">{notice}</p>}
      {workspace && <div className="cd-ready">
        {preferences && <section aria-labelledby="cd-profile" className="cd-card">
          <h2 id="cd-profile">Workspace preferences</h2>
          <p>Set a display accent and answer style. Keep secrets out of these fields: the configured model receives writing preferences, but grounding, citations, and access rules take priority.</p>
          <form className="cd-profile" onSubmit={savePreferences}>
            <label>Persona<input maxLength={80} value={preferences.persona} onChange={event => setPreferences({...preferences, persona:event.target.value})} placeholder="e.g. Internal support guide" /></label>
            <label>Tone<select value={preferences.tone} onChange={event => {
              const tone = tones.find(value => value === event.target.value);
              if (tone) setPreferences({...preferences,tone});
            }}>{tones.map(tone => <option key={tone} value={tone}>{tone}</option>)}</select></label>
            <label>Brand accent<input type="text" pattern="#[0-9a-fA-F]{6}" maxLength={7} placeholder="#4F60C0"
              value={preferences.accent || ""} onChange={event => setPreferences({...preferences, accent:event.target.value || null})} /></label>
            <label className="cd-wide">Writing instructions<textarea maxLength={1200} rows={3} value={preferences.instructions}
              onChange={event => setPreferences({...preferences, instructions:event.target.value})} placeholder="e.g. Lead with the answer and keep policy details in a short list." /></label>
            <div><button className="cd-button" disabled={busy}>Save preferences</button></div>
          </form>
        </section>}
        <section aria-labelledby="cd-keys" className="cd-card">
          <h2 id="cd-keys"><KeyRound size={19} aria-hidden /> Workspace keys</h2>
          <p>Keys grant access to answers from this workspace only. Store them in a server secret, never in a public widget, URL, or browser bundle.</p>
          <form className="cd-form" onSubmit={(event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void run("create"); }}>
            <label>Key label<input placeholder="e.g. Internal helpdesk" value={label} onChange={e => setLabel(e.target.value)} maxLength={80} required /></label>
            <button className="cd-button cd-primary" disabled={busy || !label.trim()}>Create API key</button>
          </form>
          {newKey && <div className="cd-secret">
            <label>New key (shown once)<input type="text" value={newKey} readOnly autoComplete="off" spellCheck={false} /></label>
            <button className="cd-button" type="button" onClick={() => void copy(newKey, "One-time key copied.")}><Copy size={16} aria-hidden /> Copy key</button>
            <button className="cd-button" type="button" onClick={() => setNewKey("")}>Hide key</button>
          </div>}
          {keys.filter(item => !item.revoked_at).length ? <ul className="cd-keylist">
            {keys.filter(item => !item.revoked_at).map(item => <li key={item.id}><span>{item.name}</span>
              <button className="cd-button" disabled={busy} type="button" onClick={() => {
                if (window.confirm(`Revoke “${item.name}”? Services using it will stop working.`)) void run("revoke", item.id);
              }}>Revoke</button></li>)}
          </ul> : <p>No active keys yet.</p>}
        </section>
        <section aria-labelledby="cd-example" className="cd-card">
          <h2 id="cd-example"><Terminal size={19} aria-hidden /> Test from your server</h2>
          <p>Set <code>RAG_WORKSPACE_API_KEY</code> in your server’s environment, then run this command. It deliberately does not contain your secret.</p>
          <pre><code>{example}</code></pre>
          <button className="cd-button" type="button" onClick={() => void copy(example, "Example copied.")}><Copy size={16} aria-hidden /> Copy command</button>
        </section>
        <p className="cd-foot"><ShieldCheck size={16} aria-hidden /> A public chat UI should call an authenticated, rate-limited backend you control. This page does not publish a widget or a public knowledge base.</p>
      </div>}
    </div></main>
  );
}

function AccessRoute() {
  const id = useSearchParams().get("workspace") || "";
  return <WorkspaceAccess key={id} id={id} />;
}

export default function DeployWorkspacePage() {
  return <Suspense fallback={<main className="company-deploy"><div className="cd-wrap" role="status">Opening API access…</div></main>}><AccessRoute /></Suspense>;
}
