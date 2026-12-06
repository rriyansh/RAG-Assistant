"use client";

import { useEffect, useRef, useState } from "react";
import { Activity, ArrowUpRight, Database, KeyRound, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { apiFetch, getBackendUrl } from "../lib/api-client";
import type { KeyListResponse, LLMConfig } from "../lib/types";

type Mode = "chat" | "agent";
type Check = "ok" | "unavailable" | "not_configured";
type Snapshot = {
  status: "ready" | "not_ready";
  mode: "local" | "company";
  checks: { configuration: Check; storage?: Check; model?: Check };
};
type ModelSnapshot = { configured: boolean; verified: boolean; hosted: boolean; provider: string; model: string };
const checkLabels = { ok: "Available", unavailable: "Unavailable", not_configured: "Not configured" };
const isCheck = (value: unknown): value is Check =>
  value === "ok" || value === "unavailable" || value === "not_configured";

function isSnapshot(input: unknown): input is Snapshot {
  if (!input || typeof input !== "object") return false;
  const row = input as Partial<Snapshot>;
  return (row.status === "ready" || row.status === "not_ready") &&
    (row.mode === "local" || row.mode === "company") && !!row.checks &&
    isCheck(row.checks.configuration) &&
    (row.checks.storage === undefined || isCheck(row.checks.storage)) &&
    (row.checks.model === undefined || isCheck(row.checks.model));
}

function cleanLabel(value: string | undefined): string {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 128) : "";
}

export function OperationsSettings({ onOpenBackend, onOpenKeys }: { onOpenBackend: () => void; onOpenKeys: (mode: Mode) => void }) {
  const [status, setStatus] = useState<Snapshot | null>(null);
  const [models, setModels] = useState<Partial<Record<Mode, ModelSnapshot>>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => () => {
    pending.current?.abort();
    pending.current = null;
  }, []);

  async function inspect() {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true); setMessage(""); setStatus(null); setModels({});
    const timeout = setTimeout(() => controller.abort(), 6500);
    try {
      const base = await getBackendUrl();
      const response = await fetch(`${base}/health/status`, {
        method: "GET", cache: "no-store", credentials: "omit", redirect: "error",
        referrerPolicy: "no-referrer", signal: controller.signal, headers: { Accept: "application/json" },
      });
      if (response.status === 404) throw Error("This backend does not support diagnostics. Update the API to the matching release.");
      const result: unknown = await response.json().catch(() => null);
      if (![200, 503].includes(response.status) || !isSnapshot(result)) throw Error("The backend did not return a diagnostics report.");
      if (pending.current !== controller) return;
      setStatus(result);
      if (result.mode === "company" || result.status !== "ready") return;

      const snapshots = await Promise.allSettled((["chat", "agent"] as const).map(async mode => {
        const options = { headers: { "X-Reso-Mode": mode }, signal: controller.signal };
        const [configResponse, keyResponse] = await Promise.all([
          apiFetch(`/api/config?scope=${mode}`, options), apiFetch(`/api/keys?scope=${mode}`, options),
        ]);
        if (!configResponse.ok || !keyResponse.ok) throw Error("Model settings unavailable.");
        const [config, keyState] = await Promise.all([
          configResponse.json() as Promise<LLMConfig>, keyResponse.json() as Promise<KeyListResponse>,
        ]);
        const provider = config.provider || keyState.active_provider || "";
        const entry = keyState.keys?.[provider];
        // Retain metadata only. Never render a key, its suffix, or a custom endpoint.
        return [mode, {
          configured: Boolean(entry?.configured), verified: entry != null && "verified" in entry && entry.verified === true,
          hosted: config.hosted === true, provider: cleanLabel(provider), model: cleanLabel(config.model),
        }] as const;
      }));
      if (pending.current !== controller) return;
      setModels(Object.fromEntries(snapshots.flatMap(item => item.status === "fulfilled" ? [item.value] : [])));
      if (snapshots.some(item => item.status === "rejected")) setMessage("Backend is reachable, but some model settings could not be loaded.");
    } catch (error) {
      if (pending.current !== controller) return;
      setMessage(controller.signal.aborted ? "Diagnostics timed out. Check Backend Connection and try again." :
        error instanceof TypeError ? "Can't reach the backend. Check its address and whether it is running." :
          error instanceof Error ? error.message : "Could not check the backend.");
    } finally {
      clearTimeout(timeout);
      if (pending.current === controller) { pending.current = null; setBusy(false); }
    }
  }

  return <div className="ops-layout">
    <section className="ops-panel" aria-labelledby="ops-backend">
      <div className="ops-panel-title"><Activity size={20} aria-hidden /><h3 id="ops-backend">Backend readiness</h3></div>
      <p>Check whether the API is reachable and how it is configured. This does not run a model or send any documents.</p>
      <div className="ops-actions">
        <button type="button" className="ops-button ops-primary" onClick={() => void inspect()} disabled={busy}>{busy ? "Checking…" : "Run diagnostics"}</button>
        <button type="button" className="ops-button" onClick={onOpenBackend}>Backend connection</button>
      </div>
      <div aria-live="polite" aria-atomic="true">
        {status && <dl className="ops-report">
          <div><dt>Deployment mode</dt><dd>{status.mode === "company" ? "Company" : "Local / personal"}</dd></div>
          <div><dt>Readiness</dt><dd>{status.status === "ready" ? "Ready" : "Needs attention"}</dd></div>
          <div><dt>Configuration</dt><dd>{checkLabels[status.checks.configuration]}</dd></div>
          {status.checks.storage && <div><dt>Company storage</dt><dd>{checkLabels[status.checks.storage]}</dd></div>}
          {status.checks.model && <div><dt>Company model setup</dt><dd>{status.checks.model === "ok" ? "Configured, not tested" : checkLabels[status.checks.model]}</dd></div>}
        </dl>}
        {message && <p className="ops-notice" role="status">{message}</p>}
      </div>
    </section>
    {status?.mode !== "company" && <section className="ops-panel" aria-labelledby="ops-model">
      <div className="ops-panel-title"><KeyRound size={20} aria-hidden /><h3 id="ops-model">Chat and Agent models</h3></div>
      <p>Modes can have separate settings. Use API Keys to make a real model request and verify a connection.</p>
      <div className="ops-model-grid">{(["chat", "agent"] as const).map(mode => {
        const model = models[mode]; const label = mode === "chat" ? "Chat" : "Agent";
        return <article key={mode} className="ops-mode">
          <h4>{label}</h4>
          {model && <p className="ops-model-id">{[model.provider, model.model].filter(Boolean).join(" / ") || "No model selected"}</p>}
          <p>{model ? model.verified ? "Saved key previously verified" : model.hosted ? "Hosted provider configured" :
            model.configured ? "Saved key not verified" : "No individual key saved" : "Run diagnostics to view model settings."}</p>
          <button type="button" className="ops-button" onClick={() => onOpenKeys(mode)}>Manage {label} keys</button>
        </article>;
      })}</div>
    </section>}
    <section className="ops-panel" aria-labelledby="ops-privacy">
      <div className="ops-panel-title"><ShieldCheck size={20} aria-hidden /><h3 id="ops-privacy">Data boundaries</h3></div>
      <ul className="ops-list">
        <li><Database size={17} aria-hidden /><span>Chat, Agent, and Company send requests to their configured backend or model provider.</span></li>
        <li><ShieldCheck size={17} aria-hidden /><span>Workshop drafts and Device Desk previews stay in the tab. Public research in Workshop sends only the public query you confirm.</span></li>
      </ul>
      <div className="ops-actions"><Link href="/device" className="ops-button">Device Desk <ArrowUpRight size={15} aria-hidden /></Link></div>
    </section>
  </div>;
}
