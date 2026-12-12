"use client";

import { getSupabaseClient } from "@/lib/supabase-client";

const API_ORIGIN = process.env.NEXT_PUBLIC_COMPANY_API_URL?.trim();
const PREFIX = "/v1/companies";

function companyOrigin(): string | null {
  if (!API_ORIGIN) return null;
  try {
    const origin = new URL(API_ORIGIN);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname);
    if (origin.protocol !== "https:" && !(loopback && origin.protocol === "http:")) return null;
    if (origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) return null;
    return origin.origin;
  } catch {
    return null;
  }
}

export const companyApiConfigured = () => Boolean(companyOrigin());

export class CompanyApiError extends Error {
  constructor(message: string, readonly status: number, readonly endpointRejected = false) {
    super(message);
    this.name = "CompanyApiError";
  }
}

/** Company access tokens must never go through the configurable personal API or a redirect. */
async function authorizedCompanyRequest<T>(path: string, init: RequestInit, accept: string, decode: (response: Response) => Promise<T>): Promise<T> {
  const origin = companyOrigin();
  if (!origin) throw new CompanyApiError("The company API is not configured.", 0);
  const client = getSupabaseClient();
  const result = await client?.auth.getSession();
  const accessToken = result?.data.session?.access_token;
  if (!accessToken) throw new CompanyApiError("Sign in again to open this workspace.", 401);

  const target = new URL(PREFIX + path, origin);
  if (target.origin !== origin || (target.pathname !== PREFIX && !target.pathname.startsWith(PREFIX + "/"))) {
    throw new CompanyApiError("Invalid company API route.", 0);
  }
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${accessToken}`);
  headers.set("Accept", accept);
  if (typeof init.body === "string") headers.set("Content-Type", "application/json");

  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (init.signal?.aborted) cancel();
  init.signal?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(cancel, 45_000);
  try {
    const response = await fetch(target, {
      ...init,
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      headers,
      signal: controller.signal,
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      const detail = typeof body?.message === "string" ? body.message
        : typeof body?.detail === "string" ? body.detail : null;
      const safeDetail = response.status < 500 ? detail : null;
      throw new CompanyApiError(safeDetail || "The company service could not complete this request.", response.status, true);
    }
    return await decode(response);
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener("abort", cancel);
  }
}


export function companyRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  return authorizedCompanyRequest(path, init, "application/json", async (response) =>
    (response.status === 204 ? undefined : await response.json()) as T);
}

export interface CompanyCitation {
  document_id: string;
  title: string;
  chunk: number | string;
  page?: number | null;
  snippet?: string | null;
  citation?: number | null;
  source_url?: string | null;
}

export interface CompanyAnswer { answer: string; sources: CompanyCitation[] }
export type CompanyAnswerStage = "retrieving" | "generating";

export async function companyAnswerStream(
  company: string, question: string, signal: AbortSignal, onStage: (stage: CompanyAnswerStage) => void,
): Promise<CompanyAnswer> {
  const path = `/${encodeURIComponent(company)}/ask`;
  const init = { method: "POST", body: JSON.stringify({ question }), signal };
  try {
    return await authorizedCompanyRequest(path + "/stream", init, "text/event-stream", async (response) => {
      if (!response.body || !response.headers.get("content-type")?.includes("text/event-stream")) {
        throw new CompanyApiError("The workspace did not return a progress stream.", 502);
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let size = 0;
      try {
        while (true) {
          const { value, done } = await reader.read();
          signal.throwIfAborted();
          buffer += decoder.decode(value, { stream: !done });
          size += value?.byteLength ?? 0;
          if (size > 384_000) throw new CompanyApiError("The workspace response was too large.", 502);
          const events = buffer.split(/\r?\n\r?\n/);
          buffer = events.pop() ?? "";
          for (const event of events) {
            const fields = event.split(/\r?\n/);
            const kind = fields.find(line => line.startsWith("event:"))?.slice(6).trim();
            const raw = fields.filter(line => line.startsWith("data:")).map(line => line.slice(5).trimStart()).join("\n");
            if (!raw || !kind) continue;
            let body;
            try { body = JSON.parse(raw); }
            catch { throw new CompanyApiError("The workspace returned invalid progress data.", 502); }
            if (kind === "status" && (body?.stage === "retrieving" || body?.stage === "generating")) onStage(body.stage);
            if (kind === "error") {
              const status = typeof body?.status === "number" ? body.status : 502;
              throw new CompanyApiError(status < 500 && typeof body?.message === "string"
                ? body.message : "The workspace could not complete the answer. Try again.", status);
            }
            if (kind === "done" && typeof body?.answer === "string" && Array.isArray(body.sources)) return body as CompanyAnswer;
          }
          if (done) throw new CompanyApiError("The answer stream ended before a result was received. Try again.", 502);
        }
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
    });
  } catch (error) {
    // An older, independently deployed API may not yet offer streaming. Only an
    // HTTP endpoint rejection may retry; never replay a started generation.
    if (error instanceof CompanyApiError && error.endpointRejected && (error.status === 404 || error.status === 405) && !signal.aborted) {
      return companyRequest<CompanyAnswer>(path, init);
    }
    throw error;
  }
}
