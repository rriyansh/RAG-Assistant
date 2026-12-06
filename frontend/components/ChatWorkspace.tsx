"use client";

import React, { useState } from "react";
import { localeDirection, ui } from "../lib/locales";
import { Header } from "../components/Header";
import { ChatMessage } from "../components/ChatMessage";
import ChatComposer from "../components/ChatComposer";
import { SettingsModal, type SettingsTab } from "../components/SettingsModal";
import { OnboardingModal } from "../components/OnboardingModal";
import { useChat } from "../hooks/useChat";
import { DEFAULT_RAG_ASSISTANT_LOGO } from "../lib/utils";
import { FONT_OPTIONS } from "../lib/fonts";
import { useProfile } from "../hooks/useProfile";
import { ArrowDown, Link2, Plug, X } from "lucide-react";
import { ThinkingIndicator } from "./ThinkingIndicator";

export default function ChatWorkspace({initialSettings = false, initialSettingsSection}: {initialSettings?: boolean; initialSettingsSection?: SettingsTab}) {
  const shell = React.useRef<HTMLDivElement>(null);
  const returnFocus = React.useRef<HTMLElement | null>(null);
  const scrollArea = React.useRef<HTMLElement>(null);
  const stickToEnd = React.useRef(true);
  const [awayFromEnd, setAwayFromEnd] = useState(false);
  const [mode, setMode] = useState<"chat" | "agent">("chat");
  const [startInConnectors, openConnectors] = useState(false);
  const [attachment, attach] = useState<{id:string; name:string}>();
  const [connectorDraft, setConnectorDraft] = useState<{text: string}>();
  const profileState = useProfile();
  const {
    profile,
    assistantName,
    isOnboarded,
    hydrated,
    update: updateProfile,
    completeOnboarding,
    reopenOnboarding,
  } = profileState;

  const labels = ui(profile.locale);
  React.useEffect(() => {
    const viewport = window.visualViewport;
    const syncViewport = () => {
      document.documentElement.style.setProperty("--app-viewport-height", `${viewport?.height ?? window.innerHeight}px`);
    };
    syncViewport();
    window.addEventListener("resize", syncViewport);
    viewport?.addEventListener("resize", syncViewport);
    viewport?.addEventListener("scroll", syncViewport);
    return () => {
      window.removeEventListener("resize", syncViewport);
      viewport?.removeEventListener("resize", syncViewport);
      viewport?.removeEventListener("scroll", syncViewport);
      document.documentElement.style.removeProperty("--app-viewport-height");
    };
  }, []);
  React.useEffect(() => { if (hydrated) setMode(profile.defaultMode ?? "chat"); }, [hydrated, profile.defaultMode]);
  React.useEffect(() => {
    document.documentElement.lang = profile.locale ?? "en";
    document.documentElement.dir = localeDirection(profile.locale ?? "en");
  }, [profile.locale]);
  const chat = useChat(assistantName, "chat", profile, hydrated);
  const agent = useChat(assistantName, "agent", profile, hydrated);
  const {
    messages,
    isLoading,
    sendMessage,
    approveToolConsent,
    denyToolConsent,
    clearMessages, regenerate, cancelResponse, error,
  } = mode === "chat" ? chat : agent;

  const [settingsOpen, setSettingsOpen] = useState(initialSettings);
  React.useEffect(() => {
    const restorePage = () => setSettingsOpen(/^\/settings(?:\/|$)/.test(location.pathname));
    window.addEventListener("popstate", restorePage);
    return () => window.removeEventListener("popstate", restorePage);
  }, []);
  const [connectorNotice, setConnectorNotice] = useState("");
  React.useEffect(() => {
    const url = new URL(window.location.href);
    if (/^\/settings(?:\/|$)/.test(url.pathname)) setSettingsOpen(true);
    const result = url.searchParams.get("connector");
    if (!result?.startsWith("github-")) return;
    setConnectorNotice(result === "github-connected" ? "GitHub connected." :
      result === "github-unavailable" ? "GitHub sign-in is not configured for this deployment. You can still connect using a token." :
      "GitHub authorization could not finish. Try connecting again.");
    openConnectors(true);
    setSettingsOpen(true);
    url.searchParams.delete("connector");
    window.history.replaceState(window.history.state, "", url);
  }, []);


  React.useEffect(() => {
    if (!hydrated) return;
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme = !profile.theme || profile.theme === "system"
        ? (scheme.matches ? "dark" : "light") : profile.theme;
    };
    apply();
    scheme.addEventListener("change", apply);
    return () => scheme.removeEventListener("change", apply);
  }, [hydrated, profile.theme]);

  const handleSend = (text: string) => {
    const query = text.trim();
    if (!query) return;
    if (profile.haptics) navigator.vibrate?.(20);
    stickToEnd.current = true;
    setAwayFromEnd(false);
    void sendMessage(query, [], undefined, mode === "agent" ? attachment?.id : undefined, true);
  };

  const showOnboarding = hydrated && !isOnboarded;
  React.useEffect(() => {
    const surface = shell.current;
    if (!surface) return;
    if (!showOnboarding && !settingsOpen) {
      surface.inert = false;
      if (returnFocus.current?.isConnected) returnFocus.current.focus({ preventScroll: true });
      returnFocus.current = null;
      return;
    }
    if (!surface.inert && document.activeElement instanceof HTMLElement && surface.contains(document.activeElement)) {
      returnFocus.current = document.activeElement;
    }
    surface.inert = true;
    const frame = window.requestAnimationFrame(() => {
      const dialog = document.querySelector<HTMLElement>(settingsOpen ? ".settings-dialog" : ".reso-intro");
      if (!dialog || dialog.contains(document.activeElement)) return;
      dialog.setAttribute("tabindex", "-1");
      dialog.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [showOnboarding, settingsOpen]);
  const activeFontFamily =
    FONT_OPTIONS.find(option => option.id === profile.font)?.family ?? "'DM Sans', sans-serif";
  React.useEffect(() => {
    if (hydrated) document.documentElement.dataset.font = profile.font;
  }, [hydrated, profile.font]);
  let lastAssistantIndex = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === "assistant") {
      lastAssistantIndex = i;
      break;
    }
  }
  React.useEffect(() => {
    stickToEnd.current = true;
    setAwayFromEnd(false);
  }, [mode]);
  React.useEffect(() => {
    if (stickToEnd.current && scrollArea.current) {
      scrollArea.current.scrollTop = scrollArea.current.scrollHeight;
    }
  }, [messages, isLoading]);

  const openSettings = (connectors = profile.actionButton === "connectors") => {
    openConnectors(connectors);
    setSettingsOpen(true);
  };
  const goToEnd = () => {
    if (scrollArea.current) scrollArea.current.scrollTop = scrollArea.current.scrollHeight;
    stickToEnd.current = true;
    setAwayFromEnd(false);
  };

  return (
    <div style={{ fontFamily: activeFontFamily }} className="reso-workspace workspace-redesign">
      <div ref={shell} className={`workspace-shell${showOnboarding ? " workspace-shell-obscured" : ""}`} aria-hidden={showOnboarding || settingsOpen ? true : undefined}>
        <Header
          canClear={messages.length > 0}
          busy={isLoading}
          mode={mode}
          onModeChange={setMode}
          labels={labels}
          onOpenSettings={() => openSettings()}
          onClear={() => {
            if (window.confirm("Clear this conversation?")) clearMessages();
          }}
        />

        <main className="workspace-current" ref={scrollArea} aria-label={`${mode === "chat" ? labels.chat : labels.agent} conversation`}
          onScroll={(event) => {
            const area = event.currentTarget;
            const nearEnd = area.scrollHeight - area.scrollTop - area.clientHeight < 100;
            stickToEnd.current = nearEnd;
            setAwayFromEnd(!nearEnd);
          }}>
          {messages.length === 0 ? (
            <section className="workspace-welcome">
              <span className="workspace-welcome-mark" aria-hidden="true">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={profile.assistantLogo || DEFAULT_RAG_ASSISTANT_LOGO} width={68} height={68} alt="" />
              </span>
              <h1>{labels.welcome}</h1>
              <p>{labels.help}</p>
            </section>
          ) : (
            <div className="workspace-thread">
              <h1 className="sr-only">{mode === "chat" ? labels.chat : labels.agent} conversation</h1>
              {messages[0]?.timestamp && <p className="workspace-thread-time">{messages[0].timestamp}</p>}
              {messages.map((msg, index) => (
                <ChatMessage
                  key={msg.id}
                  message={msg}
                  profile={profile}
                  assistantName={assistantName}
                  isLatestAssistant={index === lastAssistantIndex}
                  isLoading={isLoading}
                  onRegenerate={regenerate}
                  onApproveConsent={approveToolConsent}
                  onDenyConsent={denyToolConsent}
                />
              ))}
              {isLoading && <div className="workspace-thinking"><ThinkingIndicator /></div>}
            </div>
          )}
        </main>

        <div className="reso-composer-bar workspace-bottom">
          <div className="workspace-bottom-inner">
            {awayFromEnd && messages.length > 0 && <button type="button" className="workspace-jump" onClick={goToEnd}><ArrowDown size={14} aria-hidden="true" />Latest</button>}
            {error && <p role="alert" className="workspace-alert">{error}</p>}
            {mode === "agent" && attachment && (
              <button type="button" className="workspace-attachment" disabled={isLoading} onClick={() => attach(undefined)} aria-label={`Remove ${attachment.name}`}>
                <Link2 size={15} aria-hidden="true" /><span>{attachment.name}</span><X size={14} aria-hidden="true" />
              </button>
            )}
            <ChatComposer
              key={mode}
              mode={mode}
              placeholder={mode === "agent" ? "Ask Reso to work on something…" : "Message Reso Agent…"}
              draft={mode === "agent" ? connectorDraft : undefined}
              onSubmit={handleSend}
              onStop={mode === "chat" ? cancelResponse : undefined}
              disabled={isLoading}
              tools={
                (mode === "agent" || profile.workspaceShortcut) ? (
                  <button type="button" className="workspace-connect" disabled={isLoading} onClick={() => openSettings(mode === "agent" || profile.actionButton === "connectors")}
                    title={mode === "agent" ? "Connectors" : "Workspace shortcut"} aria-label={mode === "agent" ? "Connectors" : "Workspace shortcut"}>
                    <Plug size={17} aria-hidden="true" />
                  </button>
                ) : undefined
              }
            />
          </div>
        </div>
      </div>

      {showOnboarding && !settingsOpen && <OnboardingModal
        isOpen={showOnboarding}
        profile={profile}
        onUpdateProfile={updateProfile}
        onComplete={completeOnboarding}
      />}

      <SettingsModal
          initialSection={initialSettingsSection}
          conversationMode={mode}
          startInConnectors={startInConnectors}
          connectorNotice={connectorNotice}
          onUseConnector={(text, conn) => { attach(conn); setMode("agent"); setConnectorDraft({text}); setSettingsOpen(false); }}
          onOpenOnboarding={() => { setSettingsOpen(false); reopenOnboarding(); }}
          profileState={profileState}
          isOpen={settingsOpen}
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
        />
    </div>
  );
}
