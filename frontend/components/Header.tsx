"use client";

import Link from "next/link";
import { Boxes, Building2, Ellipsis, FlaskConical, MessageCircle, MonitorCheck, Settings2, Sparkles, SquarePen } from "lucide-react";

type Mode = "chat" | "agent";

interface HeaderProps {
  onClear: () => void;
  onOpenSettings: () => void;
  canClear: boolean;
  busy: boolean;
  mode: Mode;
  onModeChange: (mode: Mode) => void;
  labels: { chat: string; agent: string; settings: string };
}

export function Header({ onClear, onOpenSettings, canClear, busy, mode, onModeChange, labels }: HeaderProps) {
  return (
    <header className="workspace-header">
      <div className="workspace-header-inner">
        <div className="workspace-brand">
          <span className="workspace-brand-mark" aria-hidden="true"><Sparkles size={17} strokeWidth={1.55} /></span>
          <span><strong>Reso Agent</strong></span>
        </div>
        <div className="workspace-modes" role="group" aria-label="Conversation mode">
          <button type="button" aria-pressed={mode === "chat"} onClick={() => onModeChange("chat")} disabled={busy}>
            <MessageCircle size={15} aria-hidden="true" />{labels.chat}
          </button>
          <button type="button" aria-pressed={mode === "agent"} onClick={() => onModeChange("agent")} disabled={busy}>
            <Sparkles size={15} aria-hidden="true" />{labels.agent}
          </button>
        </div>
        <nav className="workspace-header-actions" aria-label="Workspace">
          <Link href="/workshop" className="workspace-workshop-link">
            <FlaskConical size={17} aria-hidden="true" /><span>Workshop</span>
          </Link>
          {canClear && (
            <button type="button" onClick={onClear} title="Clear this conversation" aria-label="Clear this conversation" disabled={busy}>
              <SquarePen size={17} aria-hidden="true" />
            </button>
          )}
          <details className="workspace-more" onKeyDown={event => {
            if (event.key !== "Escape" || !event.currentTarget.open) return;
            event.currentTarget.open = false;
            event.currentTarget.querySelector("summary")?.focus();
          }} onBlur={event => {
            if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget as Node)) event.currentTarget.open = false;
          }}>
            <summary title="More workspaces" aria-label="More workspaces"><Ellipsis size={19} aria-hidden="true" /></summary>
            <div className="workspace-popover">
              <Link href="/company"><Building2 size={16} aria-hidden="true" /><span>Company workspace</span></Link>
              <Link href="/studio"><Boxes size={16} aria-hidden="true" /><span>Assistant Studio</span></Link>
              <Link href="/device"><MonitorCheck size={16} aria-hidden="true" /><span>Device Desk</span></Link>
            </div>
          </details>
          <button type="button" onClick={onOpenSettings} title={labels.settings} aria-label={labels.settings}>
            <Settings2 size={18} aria-hidden="true" />
          </button>
        </nav>
      </div>
    </header>
  );
}
