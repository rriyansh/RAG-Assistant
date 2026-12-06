"use client";

import Link from "next/link";
import { ArrowLeft, Clipboard, FileText, FolderOpen, Laptop, LockKeyhole, ShieldCheck, Upload, X } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { chooseBrowserFiles, chooseBrowserFolder, readBrowserText, type DeskEntry, type DeskFolder } from "@/lib/device-desk";

type History = { id: number; label: string };
type Preview = { path: string; text: string };
type FolderPickerWindow = Window & {
  showDirectoryPicker?: (options: { mode: "read" }) => Promise<DeskFolder>;
};

export default function DeviceDesk() {
  const filesInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement | null>(null);
  const generation = useRef(0);
  const historySequence = useRef(0);
  const [entries, setEntries] = useState<DeskEntry[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [history, setHistory] = useState<History[]>([]);
  const [status, setStatus] = useState("Nothing selected.");
  const [error, setError] = useState("");
  const [preparing, setPreparing] = useState(false);
  const [reading, setReading] = useState(false);
  const [copying, setCopying] = useState(false);
  const active = entries.find(entry => entry.path === selected);

  useEffect(() => () => { generation.current++; }, []);

  function record(label: string) {
    const item = { id: ++historySequence.current, label };
    setHistory(previous => [item, ...previous].slice(0, 8));
  }

  function replace(result: { entries: DeskEntry[]; skipped: number; limited: boolean }) {
    setEntries(result.entries);
    setSelected(null);
    setPreview(null);
    setError("");
    const skipped = result.skipped ? ` ${result.skipped} unsupported or sensitive entries skipped.` : "";
    const limited = result.limited ? " Folder scan stopped at its safety limit." : "";
    const amount = result.entries.length;
    setStatus(amount ? `${amount} text file${amount === 1 ? "" : "s"} available to review.${skipped}${limited}`
      : `No eligible text files selected.${skipped}${limited}`);
    record(amount ? `Selected ${amount} eligible file${amount === 1 ? "" : "s"}.` : "Selection contained no eligible files.");
  }

  function disconnect() {
    generation.current++;
    setEntries([]);
    setSelected(null);
    setPreview(null);
    setHistory([]);
    setPreparing(false);
    setReading(false);
    setCopying(false);
    setError("");
    setStatus("Disconnected. Files and previews cleared from this tab.");
    if (filesInput.current) filesInput.current.value = "";
    if (folderInput.current) folderInput.current.value = "";
  }

  function onFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = event.currentTarget.files;
    if (files?.length) {
      generation.current++;
      setPreparing(false);
      setReading(false);
      setCopying(false);
      replace(chooseBrowserFiles(files));
    }
    event.currentTarget.value = "";
  }

  async function pickFolder() {
    const picker = (window as FolderPickerWindow).showDirectoryPicker;
    if (!picker) {
      folderInput.current?.click();
      return;
    }
    const run = ++generation.current;
    setStatus("Choose a folder in the browser picker.");
    setError("");
    setCopying(false);
    setReading(false);
    setPreparing(true);
    try {
      const folder = await picker.call(window, { mode: "read" });
      if (generation.current !== run) return;
      const result = await chooseBrowserFolder(folder, () => generation.current !== run);
      if (generation.current === run) replace(result);
    } catch (cause) {
      if (generation.current !== run) return;
      if (cause instanceof DOMException && cause.name === "AbortError") setStatus("Folder selection canceled.");
      else setError("Could not open that folder. Try Choose files instead.");
    } finally {
      if (generation.current === run) setPreparing(false);
    }
  }

  function select(entry: DeskEntry) {
    generation.current++;
    setSelected(entry.path);
    setPreview(null);
    setReading(false);
    setCopying(false);
    setError("");
    setStatus("File selected. Approve the preview to read its text.");
  }

  async function approvePreview() {
    if (!active || reading || preparing) return;
    const run = ++generation.current;
    setReading(true);
    setError("");
    try {
      const text = await readBrowserText(active);
      if (generation.current !== run) return;
      setPreview({ path: active.path, text });
      setStatus("Preview opened locally.");
      record("Approved and opened a local text preview.");
    } catch (cause) {
      if (generation.current === run) {
        setError(cause instanceof Error ? cause.message : "Could not read this file.");
      }
    } finally {
      if (generation.current === run) setReading(false);
    }
  }

  async function copyPreview() {
    if (!preview || copying) return;
    const run = generation.current;
    setCopying(true);
    setError("");
    try {
      await navigator.clipboard.writeText(preview.text);
      if (generation.current !== run) return;
      setStatus("Copied to your device clipboard.");
      record("Copied a preview to the device clipboard.");
    } catch {
      if (generation.current === run) setError("Clipboard access was blocked. Select and copy the text manually.");
    } finally {
      if (generation.current === run) setCopying(false);
    }
  }

  return <div className="desk-shell">
    <header className="desk-mast">
      <div className="desk-container desk-mast-inner">
        <Link href="/" className="desk-back"><ArrowLeft size={17} aria-hidden /> Reso</Link>
        <span className="desk-brand"><Laptop size={17} aria-hidden /> Device Desk</span>
        <span className="desk-badge"><LockKeyhole size={14} aria-hidden /> This tab only</span>
      </div>
    </header>
    <main className="desk-container desk-main">
      <section aria-labelledby="desk-title" className="desk-intro">
        <p className="desk-kicker">LOCAL DEVICE ACCESS</p>
        <h1 id="desk-title">Keep files in your hands.</h1>
        <p>Choose a folder or a few files, then approve each text preview. No uploads, shell commands, or background access.</p>
        <div className="desk-actions">
          <button type="button" className="desk-primary" onClick={() => void pickFolder()} disabled={preparing}><FolderOpen size={18} aria-hidden /> {preparing ? "Opening folder…" : "Choose folder"}</button>
          <button type="button" className="desk-secondary" onClick={() => filesInput.current?.click()} disabled={preparing}><Upload size={17} aria-hidden /> Choose files</button>
          <button type="button" className="desk-secondary" onClick={disconnect} disabled={!preparing && !entries.length && !history.length}><X size={17} aria-hidden /> Disconnect</button>
          <input ref={filesInput} aria-label="Select local files" type="file" multiple onChange={onFiles} hidden />
          <input ref={element => { folderInput.current = element; element?.setAttribute("webkitdirectory", ""); }}
            aria-label="Select a local folder" type="file" multiple onChange={onFiles} hidden />
        </div>
        <p className="desk-status" role="status" aria-live="polite">{status}</p>
        {error && <p className="desk-error" role="alert">{error}</p>}
      </section>

      <div className="desk-grid">
        <section className="desk-card" aria-labelledby="desk-files">
          <h2 id="desk-files"><FolderOpen size={18} aria-hidden /> Local files</h2>
          <p className="desk-copy">Up to 80 eligible text files. Hidden files and common credential names are skipped. Open only files you intended to review.</p>
          {entries.length ? <ul className="desk-list">{entries.map(entry => <li key={entry.path}>
            <button type="button" aria-pressed={entry.path === selected} onClick={() => select(entry)} disabled={preparing}>
              <FileText size={17} aria-hidden /><span>{entry.path}</span>
              {entry.size !== undefined && <small>{Math.max(1, Math.ceil(entry.size / 1024))} KB</small>}
            </button>
          </li>)}</ul> : <p className="desk-empty">No files available to review.</p>}
        </section>

        <section className="desk-card" aria-labelledby="desk-preview">
          <h2 id="desk-preview"><FileText size={18} aria-hidden /> Read-only preview</h2>
          {!active && <p className="desk-empty">Select a file to review its name before reading it.</p>}
          {active && <p className="desk-file">{active.path}</p>}
          {active && !preview && <button type="button" className="desk-primary" disabled={reading || preparing} onClick={() => void approvePreview()}>
            {reading ? "Reading locally…" : "Approve preview"}
          </button>}
          {preview && <>
            <button type="button" className="desk-secondary" disabled={copying || preparing} onClick={() => void copyPreview()}>
              <Clipboard size={17} aria-hidden /> {copying ? "Copying…" : "Copy text"}
            </button>
            <pre className="desk-preview" tabIndex={0}>{preview.text || "This file is empty."}</pre>
          </>}
          <p className="desk-copy">UTF-8 only, up to 128 KB per file. The preview does not execute scripts or render HTML.</p>
        </section>
      </div>

      <section className="desk-card desk-history" aria-labelledby="desk-history">
        <h2 id="desk-history"><ShieldCheck size={18} aria-hidden /> Session activity</h2>
        <p className="desk-copy">This activity stays in the tab and clears when you disconnect.</p>
        {history.length ? <ol>{history.map(event => <li key={event.id}>{event.label}</li>)}</ol>
          : <p className="desk-empty">No activity in this session.</p>}
        <p className="desk-copy">Disconnect clears Reso’s references; browser-managed permissions can be revoked in site settings. Clipboard copies stay on your device until you replace them.</p>
      </section>
    </main>
  </div>;
}
