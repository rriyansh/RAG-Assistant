"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowUp, Square, WandSparkles } from "lucide-react";
import { enhancePrompt } from "@/lib/api";

interface ChatComposerProps {
  onSubmit: (question: string) => void;
  onStop?: () => void;
  disabled?: boolean;
  placeholder: string;
  mode: "chat" | "agent";
  draft?: { text: string };
  tools?: ReactNode;
}

export default function ChatComposer({
  onSubmit,
  onStop,
  disabled = false,
  placeholder,
  mode,
  draft,
  tools,
}: ChatComposerProps) {
  const inputId = useId();
  const errorId = useId();
  const input = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState("");
  const [enhancing, setEnhancing] = useState(false);
  const [error, setError] = useState("");
  const revision = useRef(0);
  const current = useRef("");
  const enhancement = useRef<AbortController | null>(null);

  useEffect(() => () => enhancement.current?.abort(), []);

  useEffect(() => {
    if (!draft) return;
    revision.current += 1;
    current.current = draft.text;
    setValue(draft.text);
    input.current?.focus();
  }, [draft]);

  useLayoutEffect(() => {
    const field = input.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${Math.min(field.scrollHeight, 148)}px`;
  }, [value]);

  function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const question = current.current.trim();
    if (disabled || !question) return;
    revision.current += 1;
    current.current = "";
    enhancement.current?.abort();
    setError("");
    setValue("");
    onSubmit(question);
  }

  async function improve() {
    const prompt = current.current.trim();
    if (disabled || enhancement.current || !prompt) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 25_000);
    enhancement.current = controller;
    const requestRevision = revision.current;
    setEnhancing(true);
    setError("");
    try {
      const result = await enhancePrompt(prompt, mode, controller.signal);
      if (!controller.signal.aborted && requestRevision === revision.current) {
        current.current = result;
        setValue(result);
        input.current?.focus();
      }
    } catch {
      if (requestRevision === revision.current && !controller.signal.aborted) {
        setError("Could not improve this prompt. You can still send it as written.");
      }
    } finally {
      window.clearTimeout(timeout);
      if (enhancement.current === controller) {
        enhancement.current = null;
        setEnhancing(false);
      }
    }
  }

  return (
    <form className="workspace-composer" onSubmit={submit} aria-label="Message composer">
      <label className="sr-only" htmlFor={inputId}>Your message</label>
      <textarea
        id={inputId}
        ref={input}
        rows={1}
        value={value}
        placeholder={placeholder}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => {
          revision.current += 1;
          setError("");
          current.current = event.target.value;
          setValue(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (!event.repeat) submit();
          }
        }}
      />
      {error && <p id={errorId} className="workspace-composer-error" role="status">{error}</p>}
      <div className="workspace-composer-tools">
        <div className="workspace-composer-start">{tools}</div>
        <div className="workspace-composer-actions">
          <button type="button" aria-label="Enhance prompt" title="Enhance prompt" onClick={() => void improve()} disabled={disabled || enhancing || !value.trim()} aria-busy={enhancing}>
            <WandSparkles size={18} aria-hidden="true" />
          </button>
          {disabled && onStop ? (
            <button type="button" className="workspace-send" title="Stop response" aria-label="Stop response" onClick={onStop}>
              <Square size={15} fill="currentColor" aria-hidden="true" />
            </button>
          ) : (
            <button type="submit" className="workspace-send" title="Send message" aria-label="Send message" disabled={disabled || !value.trim()}>
              <ArrowUp size={20} strokeWidth={2.35} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </form>
  );
}
