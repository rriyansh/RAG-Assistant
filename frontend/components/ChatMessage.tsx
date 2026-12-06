"use client";

import React, { useMemo, useState } from "react";
import { Check, Copy, ExternalLink, FileCode2, FileText, Globe, RotateCcw } from "lucide-react";
import { ChatMessageItem, UserProfile } from "../lib/types";
import {
  DEFAULT_RAG_ASSISTANT_LOGO,
  triggerFileDownload,
} from "../lib/utils";
import { ToolCalls } from "./ToolCalls";
import { ConsentPrompt } from "./ConsentPrompt";
import { MessageBody } from "./MessageBody";

interface ChatMessageProps {
  message: ChatMessageItem;
  profile?: UserProfile;
  assistantName?: string;
  isLatestAssistant?: boolean;
  onApproveConsent?: (messageId: string, toolName: string) => void;
  onDenyConsent?: (messageId: string, toolName: string) => void;
  isLoading?: boolean;
  onRegenerate?: () => void;
}

const LANG_EXTENSION_MAP: Record<string, string> = {
  python: "py",
  py: "py",
  c: "c",
  cpp: "cpp",
  "c++": "cpp",
  javascript: "js",
  js: "js",
  typescript: "ts",
  ts: "ts",
  tsx: "tsx",
  jsx: "jsx",
  java: "java",
  go: "go",
  rust: "rs",
  html: "html",
  css: "css",
  json: "json",
  sql: "sql",
  bash: "sh",
  sh: "sh",
  markdown: "md",
  md: "md",
};

interface ExtractedCodeFile {
  filename: string;
  language: string;
  code: string;
}

function extractCodeBlocks(content: string): ExtractedCodeFile[] {
  const regex = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;
  const files: ExtractedCodeFile[] = [];
  let match: RegExpExecArray | null;
  let index = 1;

  while ((match = regex.exec(content)) !== null) {
    const rawLang = (match[1] || "txt").toLowerCase().trim();
    const code = (match[2] || "").trim();
    if (!code) continue;
    const ext = LANG_EXTENSION_MAP[rawLang] || "txt";
    const firstLine = code.split("\n")[0] || "";
    const nameMatch = firstLine.match(/(?:\/\/|#|\/\*|--)\s*([a-zA-Z0-9_.-]+\.[a-zA-Z0-9]+)/);
    const filename = nameMatch?.[1] || `script_${index}.${ext}`;
    files.push({
      filename,
      language: rawLang || "text",
      code,
    });
    index++;
  }
  return files;
}

export function ChatMessage({
  message,
  profile,
  assistantName = "RAG Assistant",
  isLatestAssistant = false,
  onApproveConsent,
  onDenyConsent,
  isLoading = false,
  onRegenerate,
}: ChatMessageProps) {
  const isUser = message.role === "user";
  const [copied, setCopied] = useState(false);

  const resolvedAssistantName = profile?.assistantName || assistantName || "RAG Assistant";
  const resolvedUserName = profile?.name?.trim() || "User";
  const assistantLogoSrc = profile?.assistantLogo || DEFAULT_RAG_ASSISTANT_LOGO;
  const userAvatarSrc = profile?.avatarDataUrl || DEFAULT_RAG_ASSISTANT_LOGO;

  const extractedFiles = useMemo(
    () => (!isUser ? extractCodeBlocks(message.content) : []),
    [isUser, message.content]
  );

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  return (
    <div
      className={`reso-message fade-in flex min-w-0 w-full items-start gap-2.5 py-3 sm:gap-3.5 sm:py-4 ${
        isUser ? "justify-end" : "justify-start"
      }`}
    >
      {!isUser && (
        <div className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#e6e4f0]/20 bg-[#141417]">
          <img
            src={assistantLogoSrc}
            alt={resolvedAssistantName}
            className="h-full w-full object-cover"
          />
        </div>
      )}

      <div className={`min-w-0 flex flex-col space-y-2 ${isUser ? "user-message-wrap items-end" : "w-full flex-1 items-start"}`}>
        <div
          className={`chat-message-copy text-[15px] leading-7 ${
            isUser
              ? "user-message-bubble rounded-3xl bg-[#2f2f2f] px-4 py-2.5 text-white sm:px-5"
              : "w-full px-1 py-2 text-[#f4f3f8]"
          }`}
        >
          {isUser ? (
            <div className="whitespace-pre-wrap">{message.content}</div>
          ) : (
            <MessageBody text={message.content} />
          )}
        </div>

        {!isUser && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {isLatestAssistant && onRegenerate && (
              <button
                type="button"
                onClick={onRegenerate}
                disabled={isLoading}
                aria-label="Regenerate response"
                className="message-action disabled:opacity-50"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            )}
            <button type="button" onClick={handleCopyText} aria-label={copied ? "Copied" : "Copy response"} title={copied ? "Copied" : "Copy"} className="message-action">
              {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
            </button>

            {extractedFiles.map((file, idx) => (
              <button
                key={`${file.filename}-${idx}`}
                type="button"
                onClick={() => triggerFileDownload(file.filename, file.code, "raw")}
                className="inline-flex items-center gap-1 rounded-lg border border-[#f4f3f8]/30 bg-[#1c1c21] px-2.5 py-1 text-[11px] font-medium text-[#f4f3f8] transition hover:bg-[#f4f3f8] hover:text-[#0c0c0e]"
              >
                <FileCode2 className="h-3 w-3" />
                Download {file.filename}
              </button>
            ))}
          </div>
        )}

        {!isUser && message.toolCalls && message.toolCalls.length > 0 && (
          <div className="w-full">
            <ToolCalls toolCalls={message.toolCalls} />
          </div>
        )}

        {!isUser &&
          message.pendingConsent &&
          message.pendingConsent.length > 0 &&
          message.pendingConsent.map((pending) => (
            <div key={pending.approval || pending.name} className="w-full">
              <ConsentPrompt
                pending={pending}
                assistantName={resolvedAssistantName}
                disabled={isLoading}
                onApprove={(toolName) =>
                  onApproveConsent && onApproveConsent(message.id, toolName)
                }
                onDeny={(toolName) =>
                  onDenyConsent && onDenyConsent(message.id, toolName)
                }
              />
            </div>
          ))}

        {!isUser && message.sources && message.sources.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {message.sources.map((src, idx) => {
              const link = src.url && /^https?:\/\//i.test(src.url) ? src.url : undefined;
              const isWeb = src.source_type === "web" || Boolean(link);
              const label =
                src.doc_name || src.title || (isWeb ? "Web Reference" : "Document");
              return (
                <div
                  key={`${label}-${idx}`}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#e6e4f0]/15 bg-[#141417] px-2.5 py-1 text-[11px] text-[#e6e4f0]"
                >
                  {isWeb ? (
                    <Globe className="h-3 w-3 text-[#f4f3f8]" />
                  ) : (
                    <FileText className="h-3 w-3 text-[#f4f3f8]" />
                  )}
                  <span className="max-w-[190px] truncate">{label}</span>
                  {(src.page || src.page_number) && !isWeb && (
                    <span className="text-[#e6e4f0]/50">p.{src.page || src.page_number}</span>
                  )}
                  {link && (
                    <a
                      href={link}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open source: ${label}`}
                      className="text-[#f4f3f8] hover:opacity-80"
                    >
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {isUser && (
        <div className="relative flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#e6e4f0]/20 bg-[#141417]">
          <img
            src={userAvatarSrc}
            alt={resolvedUserName}
            className="h-full w-full object-cover"
          />
        </div>
      )}
    </div>
  );
}

export default ChatMessage;
