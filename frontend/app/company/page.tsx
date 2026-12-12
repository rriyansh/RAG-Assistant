"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import type { Session } from "@supabase/supabase-js";
import { ArrowLeft, ArrowUp, BookOpen, Building2, Check, ChevronRight, FileText, KeyRound, Layers3, Loader2, Plus, ShieldCheck, Square, Terminal, Trash2, Upload, UserRound, UsersRound } from "lucide-react";
import { companyApiConfigured, companyAnswerStream, companyRequest, type CompanyAnswer } from "@/lib/company-api";
import { getSupabaseClient, isAuthConfigured } from "@/lib/supabase-client";
import "./company.css";

interface Company { id: string; name: string; role: string }
interface Doc { id: string; title?: string; filename?: string; name?: string }
interface Member { subject: string; role: string }

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const key = (value: string) => encodeURIComponent(value);
const errorText = (error: unknown) => error instanceof Error ? error.message : "Something went wrong. Try again.";
const json = (method: string, data: unknown) => ({ method, body: JSON.stringify(data) });

function AccountForm() {
  const [create, setCreate] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const client = getSupabaseClient();
    if (!client || busy) return;
    setBusy(true);
    setNotice("");
    setFailed(false);
    try {
      if (create) {
        const { data, error } = await client.auth.signUp({
          email: email.trim(), password,
          options: { emailRedirectTo: new URL("/company/", window.location.origin).href },
        });
        if (error) throw error;
        if (!data.session) setNotice("Check your inbox to confirm your email, then sign in.");
      } else {
        const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      }
      setPassword("");
    } catch {
      setFailed(true);
      setNotice(create ? "Could not create an account. Check your email and password, or try signing in."
        : "Could not sign in. Check your password and whether you confirmed your email.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="co-panel co-auth" aria-labelledby="co-auth-title">
      <KeyRound size={23} aria-hidden />
      <h2 id="co-auth-title">{create ? "Create an account" : "Sign in"}</h2>
      <p>Use your email to open your company workspace.</p>
      <form onSubmit={submit}>
        <label>Email<input type="email" autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} required /></label>
        <label>Password<input type="password" autoComplete={create ? "new-password" : "current-password"}
          minLength={create ? 12 : undefined} value={password} onChange={e => setPassword(e.target.value)} required /></label>
        {create && <small>Use at least 12 characters.</small>}
        <button className="co-primary" disabled={busy}>{busy ? "Please wait…" : create ? "Create account" : "Sign in"}</button>
      </form>
      <button type="button" className="co-text" disabled={busy} onClick={() => {
        setCreate(value => !value); setPassword(""); setNotice("");
      }}>{create ? "Already have an account? Sign in" : "New here? Create an account"}</button>
      {notice && <p role={failed ? "alert" : "status"}>{notice}</p>}
    </section>
  );
}

function GroundedAnswer({ answer }: { answer: CompanyAnswer }) {
  const citationGroup = useId();
  const sources = answer.sources;
  const citationNumber = (index: number) => {
    const explicit = sources[index]?.citation;
    return typeof explicit === "number" && Number.isInteger(explicit) && explicit > 0 ? explicit : index + 1;
  };
  function sourceLink(value: unknown) {
    if (typeof value !== "string") return undefined;
    try {
      const parsed = new URL(value);
      return parsed.protocol === "https:" && !parsed.username && !parsed.password ? parsed.href : undefined;
    } catch { return undefined; }
  }
  return <article className="co-answer" aria-labelledby={citationGroup + "-heading"}>
    <div className="co-answer-title">
      <span className="co-tile"><Check size={17} aria-hidden /></span>
      <div><h4 id={citationGroup + "-heading"}>Answer</h4><small>{sources.length ? "Review the cited passages" : "No supporting passages returned"}</small></div>
    </div>
    <p className="co-answer-copy">{answer.answer.split(/(\[\d{1,3}\])/).map((part, index) => {
      const match = /^\[(\d{1,3})\]$/.exec(part);
      const sourceIndex = match ? Number(match[1]) : 0;
      return sourceIndex > 0 && sources.some((_, j) => citationNumber(j) === sourceIndex)
        ? <a key={index} className="co-cite" href={`#${citationGroup}-${sourceIndex}`} aria-label={`View source ${sourceIndex}`}>{part}</a>
        : part;
    })}</p>
    {sources.length > 0 && <section aria-label="Retrieved source passages" className="co-citations">
      <h4>Retrieved sources <span>{sources.length}</span></h4>
      <ol>{sources.map((source, index) => {
        const reference = sourceLink(source.source_url);
        return <li key={`${source.document_id}-${source.chunk}-${index}`} id={`${citationGroup}-${citationNumber(index)}`} tabIndex={-1}>
          <span className="co-source-number" aria-hidden>{citationNumber(index)}</span>
          <div>
            <span className="co-source-title">{source.title}</span>
            <small>{typeof source.page === "number" && source.page > 0 ? `Page ${source.page} · ` : ""}Passage {source.chunk}</small>
            {source.snippet && <details><summary>Read matching excerpt</summary><p>{source.snippet}</p></details>}
            {reference && <a className="co-text" href={reference} target="_blank" rel="noopener noreferrer">Open source URL</a>}
          </div>
        </li>;
      })}</ol>
    </section>}
  </article>;
}

function CompanySpace({ company, me, onRemoved }: { company: Company; me: string; onRemoved: () => void }) {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [accent, setAccent] = useState<string>();
  const [members, setMembers] = useState<Member[]>([]);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<CompanyAnswer>();
  const [asking, setAsking] = useState(false);
  const [sourceTitle, setSourceTitle] = useState("");
  const [sourceText, setSourceText] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [memberID, setMemberID] = useState("");
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const requests = useRef<AbortController | null>(null);
  const pending = useRef(false);
  const questionRequest = useRef<AbortController | null>(null);
  const owner = company.role === "owner";
  const path = `/${key(company.id)}`;

  useEffect(() => {
    const signal = new AbortController();
    requests.current = signal;
    setAccent(undefined);
    void companyRequest<{ accent?: string | null }>(path + "/settings", { signal: signal.signal }).then(profile => {
      if (!signal.signal.aborted && typeof profile.accent === "string" && /^#[a-f0-9]{6}$/i.test(profile.accent)) setAccent(profile.accent);
    }).catch(() => { /* Older company servers do not have this optional profile. */ });
    Promise.all([
      companyRequest<{documents: Doc[]} | Doc[]>(path + "/documents", { signal: signal.signal }),
      owner ? companyRequest<{members: Member[]} | Member[]>(path + "/members", { signal: signal.signal }) : Promise.resolve([] as Member[]),
    ]).then(([documents, people]) => {
      if (signal.signal.aborted) return;
      setDocs(Array.isArray(documents) ? documents : documents.documents);
      setMembers(Array.isArray(people) ? people : people.members);
    }).catch(error => { if (!signal.signal.aborted) { setFailed(true); setNotice(errorText(error)); } })
      .finally(() => { if (!signal.signal.aborted) setLoading(false); });
    return () => signal.abort();
  }, [path, owner]);

  async function act(label: string, fn: (signal: AbortSignal) => Promise<void>) {
    const signal = requests.current?.signal;
    if (!signal || signal.aborted || pending.current) return;
    pending.current = true;
    setBusy(label); setNotice(""); setFailed(false);
    try { await fn(signal); }
    catch (error) { if (!signal.aborted) { setFailed(true); setNotice(errorText(error)); } }
    finally { pending.current = false; if (!signal.aborted) setBusy(null); }
  }
  function docName(doc: Doc) { return doc.title ?? doc.filename ?? doc.name ?? "Document"; }
  async function documents(signal: AbortSignal) {
    const result = await companyRequest<{documents: Doc[]} | Doc[]>(path + "/documents", { signal });
    if (!signal.aborted) setDocs(Array.isArray(result) ? result : result.documents);
  }
  async function people(signal: AbortSignal) {
    const result = await companyRequest<{members: Member[]} | Member[]>(path + "/members", { signal });
    if (!signal.aborted) setMembers(Array.isArray(result) ? result : result.members);
  }

  return (
    <div className="co-workspace">
      <header className="co-workspace-heading">
        <div><span className="co-eyebrow"><Building2 size={15} aria-hidden /> Company workspace</span><h2>{company.name}</h2></div>
        <div className="co-workspace-meta">
          {accent && <span className="co-brand-swatch" style={{ backgroundColor: accent }} title="Workspace accent" aria-hidden />}
          <span className="co-chip">{owner ? "Owner" : "Member"}</span>
          {owner && <Link className="co-secondary" href={{ pathname: "/company/deploy", query: { workspace: company.id } }}>
            <Terminal size={16} aria-hidden /> Deploy / API access
          </Link>}
        </div>
      </header>
      {notice && <p className="co-notice" role={failed ? "alert" : "status"}>{notice}</p>}
      <div className="co-columns">
        <section className="co-panel co-question" aria-labelledby="co-ask">
          <header className="co-panel-title">
            <span className="co-tile"><BookOpen size={21} aria-hidden /></span>
            <div><span className="co-eyebrow">Grounded chat</span><h3 id="co-ask">Ask your assistant</h3></div>
          </header>
          <p>Ask a question about this workspace. Open the cited passages to check the answer.</p>
          <form onSubmit={event => {
            event.preventDefault();
            const prompt = question.trim();
            if (!prompt || loading || !docs.length || pending.current) return;
            void act("Finding relevant sources…", async signal => {
              const controller = new AbortController();
              questionRequest.current = controller;
              const cancelQuestion = () => controller.abort();
              signal.addEventListener("abort", cancelQuestion, { once: true });
              setAsking(true);
              setAnswer(undefined);
              try {
                const result = await companyAnswerStream(company.id, prompt, controller.signal, (stage) =>
                  setBusy(stage === "retrieving" ? "Finding relevant sources…" : "Preparing a grounded answer…"));
                if (!controller.signal.aborted) setAnswer(result);
              } catch (error) {
                if (!controller.signal.aborted) throw error;
                if (!signal.aborted) setNotice("Answer request stopped.");
              } finally {
                signal.removeEventListener("abort", cancelQuestion);
                questionRequest.current = null;
                if (!signal.aborted) setAsking(false);
              }
            });
          }}>
            <label>Your question<textarea rows={4} value={question} maxLength={4000} onChange={event => setQuestion(event.target.value)}
              placeholder="What does our leave policy say?" required /></label>
            <div className="co-inline">
              <button className="co-primary" disabled={!!busy || loading || !docs.length || !question.trim()}>
                Ask assistant <ArrowUp size={18} aria-hidden />
              </button>
              {asking && <button type="button" className="co-secondary" onClick={() => questionRequest.current?.abort()}>
                <Square size={14} aria-hidden /> Stop
              </button>}
            </div>
          </form>
          {!loading && !docs.length && <p className="co-note">{owner ? "Add a source document first." : "Ask the workspace owner to add source documents."}</p>}
          {asking && <p className="co-busy" role="status"><Loader2 size={17} aria-hidden />{busy}</p>}
          {answer && <GroundedAnswer answer={answer} /> }
        </section>
        <div className="co-stack">
          <section className="co-panel" aria-labelledby="co-documents">
            <header className="co-panel-title">
              <span className="co-tile"><Layers3 size={21} aria-hidden /></span>
              <div><span className="co-eyebrow">{loading ? "Loading sources" : `${docs.length} ${docs.length === 1 ? "source" : "sources"}`}</span><h3 id="co-documents">Knowledge library</h3></div>
            </header>
            <p>Only add material your company permits you to process with its configured model provider.</p>
            {owner && <label className="co-upload">
              <Upload size={17} aria-hidden /> Add a document
              <input type="file" accept=".pdf,.docx,.txt,.md,.markdown,.csv,.json" disabled={!!busy || loading}
                onChange={event => {
                  const file = event.currentTarget.files?.item(0);
                  event.currentTarget.value = "";
                  if (!file) return;
                  if (file.size > 2_000_000) { setFailed(true); setNotice("Choose a document under 2 MB."); return; }
                  void act("Adding document…", async signal => {
                    const form = new FormData();
                    form.set("file", file);
                    await companyRequest(path + "/documents", { method: "POST", body: form, signal });
                    await documents(signal);
                    if (!signal.aborted) { setAnswer(undefined); setNotice("Document added to this workspace."); }
                  });
                }} />
            </label>}
            {owner && <details className="co-paste">
              <summary>Paste a text source <ChevronRight size={15} aria-hidden /></summary>
              <form onSubmit={event => {
                event.preventDefault();
                if (!sourceTitle.trim() || !sourceText.trim()) return;
                void act("Indexing text source…", async signal => {
                  await companyRequest(path + "/sources/text", {
                    ...json("POST", {
                      title: sourceTitle.trim(), text: sourceText.trim(),
                      ...(sourceUrl.trim() ? { source_url: sourceUrl.trim() } : {}),
                    }), signal,
                  });
                  await documents(signal);
                  if (!signal.aborted) {
                    setSourceTitle(""); setSourceText(""); setSourceUrl(""); setAnswer(undefined);
                    setNotice("Text source added to this workspace.");
                  }
                });
              }}>
                <label>Source title<input value={sourceTitle} onChange={e => setSourceTitle(e.target.value)} maxLength={160} required /></label>
                <label>Source text<textarea value={sourceText} onChange={e => setSourceText(e.target.value)} rows={5} maxLength={100000} required /></label>
                <label>Reference URL (optional)<input type="url" value={sourceUrl} onChange={e => setSourceUrl(e.target.value)} maxLength={2048} /></label>
                <small>The reference URL is saved as a label. The workspace does not fetch it.</small>
                <button className="co-secondary" disabled={!!busy || loading || !sourceTitle.trim() || !sourceText.trim()}>Add text source</button>
              </form>
            </details>}
            <ul className="co-rows">
              {docs.map(doc => <li key={doc.id}><FileText size={17} aria-hidden /><span>{docName(doc)}</span>
                {owner && <button type="button" className="co-icon" aria-label={`Delete ${docName(doc)}`} disabled={!!busy}
                  onClick={() => {
                    if (!window.confirm(`Remove ${docName(doc)} and its indexed text from this workspace?`)) return;
                    void act("Removing document…", async signal => {
                      await companyRequest(path + "/documents/" + key(doc.id), {method:"DELETE",signal});
                      await documents(signal);
                      if (!signal.aborted) { setAnswer(undefined); setNotice("Document removed."); }
                    });
                  }}><Trash2 size={17} aria-hidden /></button>}
              </li>)}
            </ul>
            {!docs.length && <p className="co-note">{loading ? "Loading documents…" : "No documents yet."}</p>}
          </section>
          {owner && <section className="co-panel" aria-labelledby="co-access">
            <header className="co-panel-title"><span className="co-tile"><UsersRound size={20} aria-hidden /></span><h3 id="co-access">Team access</h3></header>
            <p>Only add accounts your company approves. Members can read document names and ask questions against the documents.</p>
            <form onSubmit={event => {
              event.preventDefault();
              if (!uuid.test(memberID.trim())) { setFailed(true); setNotice("Enter a valid account ID."); return; }
              void act("Adding member…", async signal => {
                await companyRequest(path + "/members", { ...json("POST", {subject: memberID.trim()}), signal });
                await people(signal);
                if (!signal.aborted) { setMemberID(""); setNotice("Workspace access added."); }
              });
            }}>
              <label>Team member’s account ID<input value={memberID} onChange={event => setMemberID(event.target.value)} autoComplete="off" required maxLength={36} /></label>
              <button className="co-secondary" disabled={!!busy || !memberID.trim()}>Add member</button>
            </form>
            <ul className="co-rows">
              {members.map(member => <li key={member.subject}><UserRound size={16} aria-hidden />
                <span>{member.subject === me ? "You" : member.subject}<small>{member.role}</small></span>
                {member.role !== "owner" && <button type="button" className="co-icon" aria-label={`Remove member ${member.subject}`} disabled={!!busy}
                  onClick={() => {
                    if (!window.confirm("Remove this member’s workspace access?")) return;
                    void act("Removing member…", async signal => {
                      await companyRequest(path + "/members/" + key(member.subject), {method:"DELETE",signal});
                      await people(signal);
                      if (!signal.aborted) setNotice("Workspace access removed.");
                    });
                  }}><Trash2 size={16} aria-hidden /></button>}
              </li>)}
            </ul>
          </section>}
        </div>
      </div>
      {owner && <div className="co-danger">
        <button type="button" className="co-text" disabled={!!busy || loading} onClick={() => {
          if (!window.confirm(`Permanently delete ${company.name}, its indexed documents, and all member access?`)) return;
          void act("Deleting workspace…", async signal => {
            await companyRequest(path, { method: "DELETE", signal });
            if (!signal.aborted) onRemoved();
          });
        }}><Trash2 size={16} aria-hidden /> Delete workspace</button>
      </div>}
      {busy && !asking && <p className="co-busy" role="status"><Loader2 size={17} aria-hidden />{busy}</p>}
    </div>
  );
}

function SignedIn({ session, signOut }: { session: Session; signOut: () => Promise<void> }) {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [active, setActive] = useState("");
  const [me, setMe] = useState("");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState("");
  const lifecycle = useRef<AbortController | null>(null);
  useEffect(() => {
    const ctrl = new AbortController();
    lifecycle.current = ctrl;
    Promise.all([
      companyRequest<{companies: Company[]}>("", {signal: ctrl.signal}),
      companyRequest<{subject: string}>("/me", {signal: ctrl.signal}),
    ]).then(([list, identity]) => {
      if (ctrl.signal.aborted) return;
      setCompanies(list.companies); setActive(list.companies[0]?.id ?? ""); setMe(identity.subject);
    }).catch(error => { if (!ctrl.signal.aborted) { setFailed(true); setNotice(errorText(error)); } })
      .finally(() => { if (!ctrl.signal.aborted) setLoading(false); });
    return () => ctrl.abort();
  }, [session.user.id]);
  const company = companies.find(item => item.id === active);
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const signal = lifecycle.current?.signal;
    if (!signal || signal.aborted || !name.trim() || busy) return;
    setBusy(true); setNotice(""); setFailed(false);
    try {
      const created = await companyRequest<Company>("", {...json("POST", {name: name.trim()}), signal});
      if (!signal.aborted) { setCompanies(previous => [...previous, created]); setActive(created.id); setName(""); }
    } catch (error) {
      if (!signal.aborted) { setFailed(true); setNotice(errorText(error)); }
    } finally { if (!signal.aborted) setBusy(false); }
  }
  return (
    <>
      <section className="co-panel co-controls" aria-label="Manage company workspaces">
        <div className="co-identity">
          <span>{session.user.email ?? "Signed in"}</span>
          {me && <button type="button" className="co-text" onClick={async () => {
            try { await navigator.clipboard.writeText(me); setFailed(false); setNotice("Account ID copied."); }
            catch { setFailed(false); setNotice(`Your account ID: ${me}`); }
          }}>Copy account ID</button>}
          <button type="button" className="co-text" onClick={() => void signOut().catch(() => {setFailed(true);setNotice("Could not sign out. Try again.");})}>Sign out</button>
        </div>
        <label>Workspace<select aria-label="Workspace" value={active} onChange={event => setActive(event.target.value)} disabled={loading || !companies.length}>
          {!companies.length && <option value="">{loading ? "Loading…" : "No company workspaces"}</option>}
          {companies.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
        <form className="co-create" onSubmit={create}>
          <label>New company<input value={name} onChange={event => setName(event.target.value)} minLength={2} maxLength={120} placeholder="Company name" required /></label>
          <button className="co-secondary" disabled={busy || loading || !name.trim()}><Plus size={17} aria-hidden />Create</button>
        </form>
      </section>
      {notice && <p className="co-notice" role={failed ? "alert" : "status"}>{notice}</p>}
      {company ? <CompanySpace key={company.id} company={company} me={me} onRemoved={() => {
        const remaining = companies.filter(item => item.id !== company.id);
        setCompanies(remaining); setActive(remaining[0]?.id ?? ""); setFailed(false); setNotice("Workspace deleted.");
      }} />
        : !loading && !failed && <section className="co-panel co-empty"><Building2 size={28} aria-hidden /><h2>Create your first workspace</h2><p>Give it a company name, add its documents, then ask a question.</p></section>}
    </>
  );
}

export default function CompanyPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const configured = isAuthConfigured() && companyApiConfigured();

  useEffect(() => {
    if (!configured) { setLoading(false); return; }
    const client = getSupabaseClient();
    if (!client) { setLoading(false); return; }
    const { data } = client.auth.onAuthStateChange((_event, current) => { setSession(current); setLoading(false); });
    return () => data.subscription.unsubscribe();
  }, [configured]);

  return (
    <main className="co-page">
      <div className="co-wrap">
        <header className="co-mast">
          {process.env.NEXT_PUBLIC_COMPANY_ONLY === "true"
            ? <span>Reso Agent</span>
            : <Link href="/" className="co-text"><ArrowLeft size={17} aria-hidden /> Reso Agent</Link>}
          <span><ShieldCheck size={17} aria-hidden /> Company RAG</span>
        </header>
        <div className="co-intro">
          <span className="co-eyebrow"><span className="co-orb" aria-hidden /> Knowledge workspace</span>
          <h1>Answers from <span>your documents.</span></h1>
          <p>Create a workspace, add the sources your team trusts, and check each answer against its cited passages.</p>
        </div>
        {!configured ? <section className="co-panel co-auth"><h2>Company workspace isn’t set up</h2><p>This deployment needs an approved company API and sign-in provider before it can accept company documents.</p></section>
          : loading ? <p role="status">Checking sign-in…</p>
          : session ? <SignedIn key={session.user.id} session={session} signOut={async () => {
            const result = await getSupabaseClient()?.auth.signOut();
            if (result?.error) throw result.error;
            setSession(null);
          }} /> : <AccountForm />}
      </div>
    </main>
  );
}
