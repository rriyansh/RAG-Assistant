"use client";

import Link from "next/link";
import { Boxes, Building2, MessageCircle, Settings2, Sparkles, SquarePen } from "lucide-react";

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
          <span className="workspace-brand-mark" aria-hidden="true"><Sparkles size={17} strokeWidth={1.85} /></span>
          <span><strong>Reso Agent</strong><small>Workspace</small></span>
        </div>
        <div className="workspace-modes" role="group" aria-label="Conversation mode">
          <button type="button" aria-pressed={mode === "chat"} onClick={() => onModeChange("chat")} disabled={busy}>
            <MessageCircle size={15} aria-hidden="true" />{labels.chat}
          </button>
          <button type="button" aria-pressed={mode === "agent"} onClick={() => onModeChange("agent")} disabled={busy}>
            <Sparkles size={15} aria-hidden="true" />{labels.agent}
          </button>
        </div>
        <div className="workspace-header-actions">
          <Link href="/company" className="workspace-company-link" aria-label="Company workspace" title="Company workspace">
            <Building2 size={17} aria-hidden="true" /><span>Company workspace</span><span className="workspace-company-short" aria-hidden="true">Company</span>
          </Link>
          <Link href="/studio" className="workspace-studio-link" aria-label="Assistant Studio" title="Assistant Studio">
            <Boxes size={18} aria-hidden="true" /><span>Studio</span>
          </Link>
          {canClear && (
            <button type="button" onClick={onClear} title="Clear this conversation" aria-label="Clear this conversation" disabled={busy}>
              <SquarePen size={18} aria-hidden="true" />
            </button>
          )}
          <button type="button" onClick={onOpenSettings} title={labels.settings} aria-label={labels.settings}>
            <Settings2 size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}
