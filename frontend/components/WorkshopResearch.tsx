"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUpRight, Globe2, Plus, Search } from "lucide-react";
import { getBackendUrl } from "@/lib/api-client";

interface Result { title: string; url: string; snippet: string }
const designGuides = [
  { title: "Apple Design Resources", url: "https://developer.apple.com/design/resources/" },
  { title: "Material Design foundations", url: "https://m3.material.io/foundations" },
  { title: "Webflow Made in Webflow", url: "https://webflow.com/made-in-webflow" },
];

function safeLink(raw: string): boolean {
  try { const url = new URL(raw); return url.protocol === "https:" && !url.username && !url.password; }
  catch { return false; }
}

export default function WorkshopResearch({ onAddSource }: { onAddSource?: (source: { title: string; url: string }) => void }) {
  const [query, setQuery] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = query.trim();
    if (text.length < 2 || !confirmed || pending.current) return;
    const request = new AbortController();
    pending.current = request;
    const timer = setTimeout(() => request.abort(), 16000);
    setBusy(true); setResults([]); setStatus("");
    try {
      const api = await getBackendUrl();
      const response = await fetch(`${api}/workshop/research`, {
        method: "POST", headers: {"Content-Type": "application/json", Accept: "application/json"},
        credentials: "omit", body: JSON.stringify({query: text}),
        signal: request.signal, redirect: "error", cache: "no-store", referrerPolicy: "no-referrer",
      });
      const data = await response.json();
      if (!response.ok) throw Error(response.status === 404 ? "Public search isn't available on this backend." :
        typeof data.message === "string" ? data.message : "Public search is unavailable. Try again.");
      const items: Result[] = Array.isArray(data.results) ? data.results.filter((item: Result) =>
        typeof item?.title === "string" && typeof item.url === "string" &&
        typeof item.snippet === "string" && safeLink(item.url)).slice(0, 6) : [];
      setResults(items);
      if (!items.length) setStatus("No public results. Try a different query or open a design reference below.");
    } catch (error) {
      setStatus(request.signal.aborted ? "The public search timed out. Try again." :
        error instanceof TypeError ? "Can't reach the research backend. Check Backend Connection." :
          error instanceof Error ? error.message : "Public search is unavailable.");
    } finally {
      clearTimeout(timer);
      pending.current = null;
      setBusy(false);
      setConfirmed(false);
    }
  }

  return <section className="mt-5 rounded-2xl border border-current/15 p-4" aria-labelledby="workshop-public-research">
    <h2 id="workshop-public-research" className="flex items-center gap-2 text-base font-semibold"><Globe2 size={17} aria-hidden /> Public research</h2>
    <p className="mt-1 text-sm opacity-75">Only the query below goes to a search provider. Your draft and files stay in this tab.</p>
    <form onSubmit={search} className="mt-3 grid gap-2">
      <label className="grid gap-1 text-sm">Public search query
        <input value={query} maxLength={180} onChange={event => {setQuery(event.target.value);setConfirmed(false);}} placeholder="e.g. editorial portfolio design patterns"
          className="min-h-11 w-full rounded-xl border border-current/25 bg-transparent px-3 text-base placeholder:opacity-60" />
      </label>
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
        Send only this public query</label>
      <button className="inline-flex min-h-11 w-fit items-center gap-2 rounded-full border border-current/30 px-4 text-sm disabled:opacity-50" disabled={busy || !confirmed || query.trim().length < 2}><Search size={16} aria-hidden />{busy ? "Searching…" : "Search the web"}</button>
    </form>
    {status && <p role="status" className="mt-2 text-sm">{status}</p>}
    {results.length > 0 && <ul className="mt-3 grid gap-2" aria-label="Public search results">{results.map(result => <li className="rounded-xl border border-current/15 px-3 py-2" key={result.url}>
      <a href={result.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-semibold underline">{result.title}<ArrowUpRight size={14} aria-hidden /></a>
      <p className="text-sm opacity-75">{result.snippet}</p>
      {onAddSource && <button type="button" className="inline-flex min-h-11 items-center gap-1 text-sm underline" aria-label={`Add source ${result.title}`} onClick={() => onAddSource(result)}><Plus size={14} aria-hidden />Add to project sources</button>}
    </li>)}</ul>}
    <h3 className="mt-4 text-sm font-medium">Design references</h3>
    <ul className="flex flex-wrap gap-x-3 text-sm">{designGuides.map(item => <li key={item.url}>
      <a href={item.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1 underline">{item.title}<ArrowUpRight size={13} aria-hidden /></a>
    </li>)}</ul>
  </section>;
}
