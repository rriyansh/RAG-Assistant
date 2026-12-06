"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { askQuestion, askQuestionStream } from "../lib/api";
import { ChatMessageItem, PendingConsent, UserProfile } from "../lib/types";

const REQUEST_TIMEOUT_MS = 120_000;

function messageId(role: ChatMessageItem["role"]): string {
  return `${role}-${crypto.randomUUID?.() || Array.from(crypto.getRandomValues(new Uint32Array(3))).join("-")}`;
}

function timestamp(): string {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function useChat(
  assistantName: string = "Assistant",
  mode: "chat" | "agent" = "chat",
  _profile?: UserProfile,
  _hydrated = true
) {
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activity, setActivity] = useState<string[]>([]);
  const active = useRef<AbortController | null>(null);

  useEffect(() => () => active.current?.abort(), []);

  const sendMessage = useCallback(
    async (
      question: string,
      consent: string[] = [],
      replaceMessageId?: string,
      _connectorId?: string,
      _webSearch = true
    ) => {
      const trimmed = question.trim();
      if (!trimmed || active.current) return;
      const controller = new AbortController();
      active.current = controller;
      let timedOut = false;
      const timeout = window.setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, REQUEST_TIMEOUT_MS);
      const id = replaceMessageId || messageId("assistant");
      let content = "";
      let streaming = false;

      setError(null);
      setIsLoading(true);
      setActivity(["Preparing context", "Generating response"]);

      if (!replaceMessageId) {
        setMessages((prev) => [...prev, {
          id: messageId("user"), role: "user", content: trimmed, timestamp: timestamp(),
        }]);
      }

      try {
        if (mode === "chat" && !consent.length) {
          // Chat is streamed. Agent uses the tool-aware endpoint below so pending
          // consent cannot disappear into the text-only stream response.
          let completed = false;
          streaming = true;
          await askQuestionStream(trimmed, assistantName, consent, (event) => {
            if (event.type === "error") throw new Error(String(event.message || "Streaming failed"));
            const priorContent = content;
            if (event.type === "token") content += String(event.content || "");
            if (event.type === "done") completed = true;
            if (!content && !completed) return;
            const sources = Array.isArray(event.citations) ? event.citations as ChatMessageItem["sources"] : undefined;
            if (priorContent === content && !sources && !completed) return;
            setMessages((prev) => {
              const existing = prev.find((message) => message.id === id);
              const next: ChatMessageItem = {
                id, role: "assistant", content, sources: sources ?? existing?.sources,
                timestamp: timestamp(), originalQuestion: trimmed,
              };
              return existing ? prev.map((message) => message.id === id ? next : message) : [...prev, next];
            });
          }, controller.signal, mode);
          if (!completed || !content.trim()) throw new Error("The response ended unexpectedly. Try sending the message again.");
        } else {
          const response = await askQuestion(trimmed, assistantName, consent, mode, controller.signal);
          const toolCalls = response.tool_calls || [];
          const pendingNames = new Set(response.pending_consent || []);
          const pending: PendingConsent[] = toolCalls.filter((call) => call.status === "pending" && pendingNames.has(call.name))
            .map((call) => ({ name: call.name, args: call.args, approval: call.approval || undefined }));
          for (const name of pendingNames) {
            if (!pending.some((item) => item.name === name)) pending.push({ name, args: {} });
          }
          const next: ChatMessageItem = {
            id, role: "assistant", content: response.answer, timestamp: timestamp(),
            sources: response.sources || [], sourceType: response.source_type || "hybrid",
            toolCalls, pendingConsent: pending, originalQuestion: trimmed, approvedConsent: consent,
          };
          setMessages((prev) => replaceMessageId
            ? prev.map((message) => message.id === id ? next : message)
            : [...prev, next]);
        }
      } catch (err) {
        if (timedOut) setError("The backend took too long to respond. Try again or check the backend connection in Settings.");
        else if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Failed to get a response.");
        // Keep partial output on an interrupted stream but never retain an empty
        // pending bubble. A failed agent approval must not silently re-run.
        if (streaming && !content.trim() && !replaceMessageId) {
          setMessages((prev) => prev.filter((message) => message.id !== id));
        }
      } finally {
        window.clearTimeout(timeout);
        if (active.current === controller) {
          active.current = null;
          setIsLoading(false);
          setActivity([]);
        }
      }
    },
    [assistantName, mode]
  );

  const approveToolConsent = useCallback(async (messageId: string, toolName: string) => {
    const target = messages.find((message) => message.id === messageId);
    if (!target?.originalQuestion || !target.pendingConsent?.some((item) => item.approval === toolName)) return;
    await sendMessage(target.originalQuestion, [...new Set([...(target.approvedConsent || []), toolName])], messageId);
  }, [messages, sendMessage]);

  const denyToolConsent = useCallback((messageId: string, toolName: string) => {
    setMessages((prev) => prev.map((message) => message.id === messageId ? {
      ...message,
      content: `Tool execution of \`${message.pendingConsent?.find((item) => (item.approval || item.name) === toolName)?.name || "the selected tool"}\` was denied by the user.`,
      pendingConsent: (message.pendingConsent || []).filter((item) => (item.approval || item.name) !== toolName),
      toolCalls: (message.toolCalls || []).map((call) => (call.approval || call.name) === toolName && call.status === "pending"
        ? { ...call, status: "error", result_summary: "Denied by user." }
        : call),
    } : message));
  }, []);

  const clearMessages = useCallback(() => {
    if (active.current) return; // There may be an approved Agent tool in flight.
    setMessages([]);
    setError(null);
  }, []);

  const regenerate = useCallback(() => {
    const target = [...messages].reverse().find((message) => message.role === "assistant" && message.originalQuestion);
    // Previous consent is not carried into a new run; it may choose different actions.
    if (target?.originalQuestion) void sendMessage(target.originalQuestion, [], target.id);
  }, [messages, sendMessage]);

  const cancelResponse = useCallback(() => active.current?.abort(), []);
  return {
    messages, activity, isLoading, error, sendMessage, approveToolConsent, denyToolConsent,
    clearMessages, regenerate, setMessages, cancelResponse,
  };
}

export default useChat;
