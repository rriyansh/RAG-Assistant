"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import type { Session } from "@supabase/supabase-js";
import { ArrowLeft, ArrowUp, BookOpen, Building2, FileText, KeyRound, Loader2, Plus, ShieldCheck, Trash2, Upload, UserRound, UsersRound } from "lucide-react";
import { companyApiConfigured, companyRequest } from "@/lib/company-api";
import { getSupabaseClient, isAuthConfigured } from "@/lib/supabase-client";
import { authCallbackUrl } from "@/lib/auth-callback";
import { startOAuth } from "@/lib/start-oauth";
import "./company.css";

interface Company { id: string; name: string; role: string }
interface Doc { id: string; title?: string; filename?: string; name?: string }
interface Member { subject: string; role: string }
interface Answer { answer: string; sources: { document_id: string; title: string; chunk: number | string }[] }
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
  const locked = useRef(false);

  async function google() {
    if (locked.current) return;
    locked.current = true;
    setBusy(true); setFailed(false); setNotice("");
    try {
      await startOAuth("google", "company");
    } catch {
      locked.current = false;
      setBusy(false); setFailed(true);
      setNotice("Google sign-in is unavailable. Check that Google is enabled or sign in with email.");
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const client = getSupabaseClient();
    if (!client || locked.current) return;
    locked.current = true;
    setBusy(true);
    setNotice("");
    setFailed(false);
    try {
      if (create) {
        const { data, error } = await client.auth.signUp({
          email: email.trim(), password,
          options: { emailRedirectTo: authCallbackUrl(window.location.origin, "company") },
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
      locked.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="co-panel co-auth" aria-labelledby="co-auth-title">
      <KeyRound size={23} aria-hidden />
      <h2 id="co-auth-title">{create ? "Create an account" : "Sign in"}</h2>
      <p>Sign in to open your company workspace.</p>
      <button type="button" className="co-secondary co-oauth" disabled={busy} onClick={() => void google()}>Continue with Google</button>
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

function CompanySpace({ company, me, onRemoved }: { company: Company; me: string; onRemoved: () => void }) {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<Answer>();
  const [memberID, setMemberID] = useState("");
  const [notice, setNotice] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const requests = useRef<AbortController | null>(null);
  const mutation = useRef(false);
  const owner = company.role === "owner";
  const path = `/${key(company.id)}`;

  useEffect(() => {
    const signal = new AbortController();
    requests.current = signal;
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
    if (!signal || signal.aborted || mutation.current) return;
    mutation.current = true;
    setBusy(label); setNotice(""); setFailed(false);
    try { await fn(signal); }
    catch (error) { if (!signal.aborted) { setFailed(true); setNotice(errorText(error)); } }
    finally { mutation.current = false; if (!signal.aborted) setBusy(null); }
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
        <span className="co-chip">{owner ? "Owner" : "Member"}</span>
      </header>
      {notice && <p className="co-notice" role={failed ? "alert" : "status"}>{notice}</p>}
      <div className="co-columns">
        <section className="co-panel co-question" aria-labelledby="co-ask">
          <BookOpen size={23} aria-hidden />
          <h3 id="co-ask">Ask your assistant</h3>
          <p>Answers use the documents in this workspace. Check the sources for important decisions.</p>
          <form onSubmit={event => {
            event.preventDefault();
            if (!question.trim() || loading || !docs.length) return;
            setAnswer(undefined);
            void act("Finding an answer…", async signal => {
              const result = await companyRequest<Answer>(path + "/ask", { ...json("POST", { question: question.trim() }), signal });
              if (!signal.aborted) setAnswer(result);
            });
          }}>
            <label>Your question<textarea rows={4} value={question} maxLength={4000} onChange={event => setQuestion(event.target.value)}
              placeholder="What does our leave policy say?" required /></label>
            <button className="co-primary" disabled={!!busy || loading || !docs.length || !question.trim()}>
              Ask assistant <ArrowUp size={18} aria-hidden />
            </button>
          </form>
          {!loading && !docs.length && <p className="co-note">{owner ? "Add a source document first." : "Ask the workspace owner to add source documents."}</p>}
          {answer && <article className="co-answer" aria-live="polite">
            <h4>Answer</h4><p>{answer.answer}</p>
            {answer.sources.length > 0 && <><h4>Sources</h4><ol>{answer.sources.map((source, index) => (
              <li key={`${source.document_id}-${source.chunk}-${index}`}><FileText size={15} aria-hidden /><span>{index + 1}. {source.title}</span></li>
            ))}</ol></>}
          </article>}
        </section>
        <div className="co-stack">
          <section className="co-panel" aria-labelledby="co-documents">
            <h3 id="co-documents">Source documents</h3>
            <p>Only upload documents your company permits you to process with its configured model provider.</p>
            {owner && <label className="co-upload">
              <Upload size={17} aria-hidden /> Add a document
              <input type="file" accept=".pdf,.txt,.md,.csv" disabled={!!busy || loading}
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
            <UsersRound size={21} aria-hidden /><h3 id="co-access">Team access</h3>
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
      {busy && <p className="co-busy" role="status"><Loader2 size={17} aria-hidden />{busy}</p>}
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
  const creating = useRef(false);
  const signingOut = useRef(false);
  const [signingOutBusy, setSigningOutBusy] = useState(false);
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
    if (!signal || signal.aborted || !name.trim() || creating.current) return;
    creating.current = true;
    setBusy(true); setNotice(""); setFailed(false);
    try {
      const created = await companyRequest<Company>("", {...json("POST", {name: name.trim()}), signal});
      if (!signal.aborted) { setCompanies(previous => [...previous, created]); setActive(created.id); setName(""); }
    } catch (error) {
      if (!signal.aborted) { setFailed(true); setNotice(errorText(error)); }
    } finally { creating.current = false; if (!signal.aborted) setBusy(false); }
  }
  async function leave() {
    if (signingOut.current) return;
    signingOut.current = true;
    setSigningOutBusy(true);
    try { await signOut(); }
    catch { setFailed(true); setNotice("Could not sign out. Try again."); }
    finally { signingOut.current = false; setSigningOutBusy(false); }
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
          <button type="button" className="co-text" disabled={signingOutBusy} onClick={() => void leave()}>Sign out</button>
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
        <div className="co-intro"><h1>Build a company assistant.</h1><p>Give your team one place to ask questions about its own documents.</p></div>
        {!configured ? <section className="co-panel co-auth"><h2>Company workspace isn’t set up</h2><p>This deployment needs an approved company API and sign-in provider before it can accept company documents.</p></section>
          : loading ? <p role="status">Checking sign-in…</p>
          : session ? <SignedIn key={session.user.id} session={session} signOut={async () => {
            const result = await getSupabaseClient()?.auth.signOut({ scope: "local" });
            if (result?.error) throw result.error;
            setSession(null);
          }} /> : <AccountForm />}
      </div>
    </main>
  );
}
