"use client";

import { Settings, Trash2 } from "lucide-react";

interface HeaderProps {
  onClear: () => void;
  onOpenSettings: () => void;
  canClear: boolean;
}

export function Header({ onClear, onOpenSettings, canClear }: HeaderProps) {
  const buttonStyle = "header-action inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-3 focus-visible:outline";
  return (
    <header className="reso-header mx-auto flex w-full max-w-3xl items-center gap-1 px-3">
      <strong className="mr-auto truncate text-[15px] font-semibold tracking-tight">Reso Agent</strong>
      <button type="button" aria-label="Settings" title="Settings" className={buttonStyle} onClick={onOpenSettings}>
        <Settings size={18} /><span className="header-action-label">Settings</span>
      </button>
      {canClear && (
        <button type="button" aria-label="Clear chat" title="Clear chat" className={buttonStyle} onClick={onClear}>
          <Trash2 size={18} /><span className="sr-only">Clear chat</span>
        </button>
      )}
    </header>
  );
}
