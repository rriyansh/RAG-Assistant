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
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "CompanyApiError";
  }
}

/** Company access tokens must never go through the configurable personal API or a redirect. */
export async function companyRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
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
  headers.set("Accept", "application/json");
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
      throw new CompanyApiError(safeDetail || "The company service could not complete this request.", response.status);
    }
    return (response.status === 204 ? undefined : await response.json()) as T;
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener("abort", cancel);
  }
}
