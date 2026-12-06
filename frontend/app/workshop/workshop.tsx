"use client";

import Link from "next/link";
import WorkshopResearch from "@/components/WorkshopResearch";
import { useRef, useState, type ChangeEvent, type CSSProperties } from "react";
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, BookOpen, Code2, Download, FileText,
  LayoutTemplate, LockKeyhole, Monitor, Pencil, Plus, RotateCcw, Smartphone,
  Upload, X,
} from "lucide-react";
import { exportHTML, fonts, freshProject, parseProject, projectGuide, type Project, type Reference, type Template } from "@/lib/workshop-model";

const choices: { id: Template; label: string }[] = [
  { id: "portfolio", label: "Portfolio" },
  { id: "agent", label: "Company assistant" },
  { id: "blank", label: "Blank canvas" },
];
const steps = ["Sketch", "Design", "Source files", "Code & guide"] as const;
type Step = typeof steps[number];
type Device = "desktop" | "mobile";

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function Artboard({ project, sketch, device }: { project: Project; sketch: boolean; device: Device }) {
  const style = { "--preview-accent": project.accent, fontFamily: sketch ? undefined : fonts[project.font] } as CSSProperties;
  return (
    <div className="ws-board" data-device={device} data-sketch={sketch}>
      <div className="ws-board-dots" aria-hidden><i /><i /><i /></div>
      <div className="ws-preview" data-mode={project.surface} data-layout={project.layout} style={style}>
        <div className="ws-preview-hero">
          <div>
            <span className="ws-preview-eyebrow">{project.eyebrow}</span>
            <h2>{project.title || "Untitled project"}</h2>
            <p>{project.description}</p>
            {project.action.trim() && project.sections.length > 0 &&
              <span className="ws-preview-action">{project.action}</span>}
          </div>
          {project.layout === "split" && <div className="ws-preview-shape" aria-hidden><span /><span /></div>}
        </div>
        <div className="ws-preview-cards">
          {project.sections.map((section, index) => <article key={section.id}>
            <span aria-hidden>{String(index + 1).padStart(2, "0")}</span>
            <h3>{section.title || "Untitled section"}</h3><p>{section.body}</p>
          </article>)}
        </div>
      </div>
    </div>
  );
}

export function Workshop() {
  const [project, setProject] = useState(() => freshProject("portfolio"));
  const [step, setStep] = useState<Step>("Sketch");
  const [device, setDevice] = useState<Device>("desktop");
  const [references, setReferences] = useState<Reference[]>([]);
  const [notes, setNotes] = useState("");
  const [status, setStatus] = useState("");
  const [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const nextId = useRef(0);
  const edit = <K extends keyof Project,>(name: K, value: Project[K]) => {
    setDirty(true);
    setProject(previous => ({ ...previous, [name]: value }));
  };
  function replace(next: Project) {
    setProject(next);
    setReferences([]);
    setNotes("");
    setSelected(null);
    setStep("Sketch");
    setDirty(false);
  }
  const go = (target: Step) => { setStep(target); setStatus(""); };
  const section = project.sections.find(s => s.id === selected);
  function move(index: number, direction: number) {
    const target = index + direction;
    if (target < 0 || target >= project.sections.length) return;
    const sections = [...project.sections];
    const [item] = sections.splice(index, 1);
    if (item) sections.splice(target, 0, item);
    edit("sections", sections);
  }
  async function importProject(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 64_000) { setStatus("Choose a Workshop JSON file smaller than 64 KB."); return; }
    try {
      const next = parseProject(JSON.parse(await file.text()));
      if ((dirty || references.length > 0 || notes.trim()) && !window.confirm("Replace the current draft and clear its local notes and references?")) return;
      replace(next);
      setStatus("Project opened on this device.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Could not open this project.");
    }
  }
  async function addReferences(e: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (!picked.length) return;
    const files = picked.filter(file => /\.(txt|md|csv|json)$/i.test(file.name) && file.size <= 150_000)
      .slice(0, Math.max(0, 8 - references.length));
    if (!files.length) { setStatus("Choose TXT, Markdown, CSV, or JSON files under 150 KB. You can keep up to eight."); return; }
    try {
      const additions = await Promise.all(files.map(async file => ({
        id: `reference-${++nextId.current}`, name: file.name, excerpt: (await file.text()).slice(0, 6000),
      })));
      setReferences(previous => [...previous, ...additions].slice(0, 8));
      setStatus(`Opened ${additions.length} local reference${additions.length === 1 ? "" : "s"}. Nothing was uploaded.`);
    } catch {
      setStatus("Could not open one of these files.");
    }
  }
  function save(kind: "html" | "json" | "guide") {
    if (kind === "html") download("workshop-preview.html", exportHTML(project), "text/html;charset=utf-8");
    if (kind === "json") download("workshop-project.json", JSON.stringify({ version: 1, project }, null, 2), "application/json");
    if (kind === "guide") download("workshop-guide.md", projectGuide(project), "text/markdown;charset=utf-8");
    setStatus("Exported to your device. Source files were not included.");
  }
  async function copy() {
    try { await navigator.clipboard.writeText(exportHTML(project)); setStatus("HTML copied."); }
    catch { setStatus("Clipboard unavailable. Use Download HTML instead."); }
  }

  return (
    <main className="ws-shell">
      <header className="ws-mast">
        <div className="ws-mast-inner">
          <Link href="/" className="ws-return"><ArrowLeft size={16} aria-hidden /> Reso</Link>
          <span className="ws-mast-divider" aria-hidden />
          <span className="ws-brand"><Pencil size={16} aria-hidden /> Workshop</span>
          <span className="ws-local"><LockKeyhole size={13} aria-hidden /> This tab only</span>
        </div>
      </header>
      <div className="ws-main">
        <header className="ws-heading">
          <div><p className="ws-kicker">PRIVATE WORKSHOP</p><h1>From sketch to prototype.</h1>
            <p>Start with a pencil sketch, refine it, and take the code with you. Drafts and source files stay in this tab unless you export them.</p>
          </div>
          <div className="ws-heading-actions">
            <button className="ws-secondary" onClick={() => fileInput.current?.click()}><Upload size={16} aria-hidden /> Open project</button>
            <input ref={fileInput} type="file" accept=".json,application/json" onChange={importProject} hidden />
            <button className="ws-primary" onClick={() => save("json")}><Download size={16} aria-hidden /> Export project</button>
          </div>
        </header>
        <section className="ws-picker" aria-label="Starting points">
          <span><LayoutTemplate size={17} aria-hidden /> Starting point</span>
          <div>
            {choices.map(({ id, label }) => <button key={id} type="button" aria-pressed={project.template === id} onClick={() => {
              if (project.template === id || ((dirty || references.length > 0 || notes.trim()) && !window.confirm("Replace the current draft and clear its local notes and references?"))) return;
              replace(freshProject(id));
              setStatus("");
            }}>{label}</button>)}
          </div>
        </section>
        <nav className="ws-steps" aria-label="Workshop steps">
          {steps.map((name, index) => <button key={name} type="button" aria-current={step === name ? "step" : undefined}
            onClick={() => go(name)}><span aria-hidden>{String(index + 1).padStart(2, "0")}</span>{name}</button>)}
        </nav>

        {(step === "Sketch" || step === "Design") && <section className="ws-stage" aria-label={step === "Sketch" ? "Pencil sketch" : "Design editor"}>
          <div className="ws-canvas">
            <div className="ws-canvas-header">
              <div><p className="ws-kicker">{step === "Sketch" ? "01 / STRUCTURE" : "02 / LIVE PREVIEW"}</p>
                <h2>{step === "Sketch" ? "Pencil sketch" : "Design canvas"}</h2></div>
              <div className="ws-device" aria-label="Preview size">
                <button type="button" aria-pressed={device === "desktop"} aria-label="Desktop preview" onClick={() => setDevice("desktop")}><Monitor size={18} /></button>
                <button type="button" aria-pressed={device === "mobile"} aria-label="Mobile preview" onClick={() => setDevice("mobile")}><Smartphone size={18} /></button>
              </div>
            </div>
            <Artboard project={project} sketch={step === "Sketch"} device={device} />
          </div>
          {step === "Sketch"
            ? <aside className="ws-inspector ws-guide">
                <Pencil size={25} aria-hidden /><h2>Start with structure</h2>
                <p>Check the hierarchy before setting a theme. The sketch uses the same sections as the editable design.</p>
                <ol><li>Put the main idea first.</li><li>Give every section one clear purpose.</li><li>Check how the layout stacks on mobile.</li></ol>
                <button className="ws-primary" onClick={() => go("Design")}>Edit design <ArrowRight size={16} aria-hidden /></button>
              </aside>
            : <aside className="ws-inspector" aria-label="Design properties">
                <h2>Properties</h2>
                <label>Headline<input value={project.title} maxLength={110} onChange={e => edit("title", e.target.value)} /></label>
                <label>Eyebrow<input value={project.eyebrow} maxLength={90} onChange={e => edit("eyebrow", e.target.value)} /></label>
                <label>Description<textarea value={project.description} maxLength={550} rows={3} onChange={e => edit("description", e.target.value)} /></label>
                <label>Action label<input value={project.action} maxLength={55} onChange={e => edit("action", e.target.value)} /></label>
                <div className="ws-fields">
                  <label>Typeface<select aria-label="Typeface" value={project.font} onChange={e => edit("font", e.target.value as Project["font"])}>
                    <option value="sans">Modern sans</option><option value="serif">Classic serif</option><option value="mono">Monospaced</option>
                  </select></label>
                  <label>Layout<select aria-label="Layout" value={project.layout} onChange={e => edit("layout", e.target.value as Project["layout"])}>
                    <option value="split">Split hero</option><option value="center">Centered</option>
                  </select></label>
                  <label>Theme<select aria-label="Theme" value={project.surface} onChange={e => edit("surface", e.target.value as Project["surface"])}>
                    <option value="dark">Dark</option><option value="light">Light</option>
                  </select></label>
                  <label>Accent<input type="color" value={project.accent} onChange={e => edit("accent", e.target.value)} /></label>
                </div>
                <div className="ws-section-heading"><h3>Sections</h3><button className="ws-secondary" disabled={project.sections.length >= 8} onClick={() => {
                  const id = `section-${++nextId.current}`;
                  edit("sections", [...project.sections, { id, title: "New section", body: "" }]); setSelected(id);
                }}><Plus size={15} aria-hidden /> Add</button></div>
                <ul className="ws-layers">
                  {project.sections.map((item, i) => <li key={item.id} data-selected={selected === item.id}>
                    <button className="ws-layer-name" type="button" aria-pressed={selected === item.id}
                      onClick={() => setSelected(item.id)}>{item.title || "Untitled section"}</button>
                    <button aria-label={`Move ${item.title || "section"} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={15} /></button>
                    <button aria-label={`Move ${item.title || "section"} down`} disabled={i === project.sections.length - 1} onClick={() => move(i, 1)}><ArrowDown size={15} /></button>
                  </li>)}
                </ul>
                {section && <div className="ws-selected">
                  <label>Section title<input value={section.title} maxLength={80} onChange={e => edit("sections", project.sections.map(s => s.id === section.id ? { ...s, title: e.target.value } : s))} /></label>
                  <label>Section text<textarea rows={3} maxLength={450} value={section.body} onChange={e => edit("sections", project.sections.map(s => s.id === section.id ? { ...s, body: e.target.value } : s))} /></label>
                  <button className="ws-text" onClick={() => { edit("sections", project.sections.filter(s => s.id !== section.id)); setSelected(null); }}>Remove section</button>
                </div>}
              </aside>}
        </section>}

        {step === "Source files" && <div className="ws-source-grid">
          <section className="ws-inspector ws-sources">
            <BookOpen size={23} aria-hidden /><h2>Reference files</h2>
            <p>Open text references in this tab. They aren’t sent to a provider, read by an AI, or included in exports. The viewer shows up to 6,000 characters per file.</p>
            <label>Private notes<textarea rows={4} maxLength={8000} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Capture requirements or decisions. These notes are not exported." /></label>
            <label className="ws-file"><Plus size={16} aria-hidden /> Add local files
              <input type="file" accept=".txt,.md,.csv,.json" multiple onChange={addReferences} />
            </label>
            {!references.length && <p>No reference files yet.</p>}
            {references.map(file => <div className="ws-reference" key={file.id}>
              <details><summary><FileText size={16} aria-hidden /> {file.name}</summary>{file.url ? <a className="ws-reference-link" href={file.url} target="_blank" rel="noreferrer noopener">{file.url}</a> : <pre>{file.excerpt}</pre>}</details>
              <button type="button" aria-label={`Remove ${file.name}`} onClick={() => setReferences(current => current.filter(item => item.id !== file.id))}><X size={17} /></button>
            </div>)}
          </section>
          <WorkshopResearch onAddSource={source => {
            let parsed: URL;
            try { parsed = new URL(source.url); } catch { return; }
            if (parsed.protocol !== "https:" || parsed.username || parsed.password) return;
            if (references.length >= 8) { setStatus("Remove a source before adding another. The limit is eight."); return; }
            if (references.some(item => item.url === parsed.href)) { setStatus("This source is already in your list."); return; }
            const id = `reference-${++nextId.current}`;
            setReferences(previous => [...previous, { id, name: source.title.slice(0, 160), excerpt: "", url: parsed.href }].slice(0, 8));
            setStatus("Research link added to this tab only.");
          }} />
        </div>}

        {step === "Code & guide" && <section className="ws-source-grid" aria-label="Code and publishing guide">
          <section className="ws-inspector">
            <Code2 size={23} aria-hidden /><h2>Portable HTML</h2>
            <p>A standalone prototype with no external scripts, fonts, or network calls. Company-assistant templates are design briefs, not deployed assistants.</p>
            <div className="ws-export-actions">
              <button className="ws-primary" onClick={() => save("html")}><Download size={16} aria-hidden /> Download HTML</button>
              <button className="ws-secondary" onClick={copy}>Copy HTML</button>
            </div>
            <pre className="ws-code"><code>{exportHTML(project)}</code></pre>
          </section>
          <section className="ws-inspector">
            <BookOpen size={23} aria-hidden /><h2>Project guide</h2><p>Keep your brief, design choices, and publishing checks with the code.</p>
            <button className="ws-secondary" onClick={() => save("guide")}><Download size={16} aria-hidden /> Download guide</button>
            <pre className="ws-code ws-guide-text">{projectGuide(project)}</pre>
          </section>
        </section>}

        <footer className="ws-footer">
          <p role="status">{status || "Closing or refreshing this page discards your draft."}</p>
          <button className="ws-text" onClick={() => {
            if (!window.confirm("Clear the current draft and local reference files?")) return;
            replace(freshProject(project.template)); setStatus("Draft, notes, and local references cleared.");
          }}><RotateCcw size={15} aria-hidden /> Reset workshop</button>
        </footer>
      </div>
    </main>
  );
}
