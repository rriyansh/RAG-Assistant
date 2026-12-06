export type AuthDestination = "home" | "company";

export function authCallbackUrl(origin: string, destination: AuthDestination = "home"): string {
  const url = new URL("/auth/callback/", origin);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) {
    throw new Error("Sign-in needs HTTPS, or a local development address.");
  }
  if (destination === "company") url.searchParams.set("next", "company");
  return url.href;
}

export function readAuthCallback(search: string): { code: string | null; destination: "/" | "/company/" } {
  const params = new URLSearchParams(search);
  const destinations = params.getAll("next");
  const destination = destinations.length === 1 && destinations[0] === "company" ? "/company/" : "/";
  const codes = params.getAll("code");
  const firstCode = codes[0];
  const code = codes.length === 1 && firstCode?.trim() && firstCode.length <= 2048 && !params.has("error") ? firstCode : null;
  return { code, destination };
}

type CallbackResult = { status: "ok" | "error"; destination: "/" | "/company/" };

// The same document may mount its callback more than once (e.g. Strict Mode).
export function createAuthCompleter(
  readSearch: () => string,
  scrubUrl: () => void,
  exchange: (code: string) => Promise<boolean>,
): () => Promise<CallbackResult> {
  let completion: Promise<CallbackResult> | undefined;
  async function finish(): Promise<CallbackResult> {
    const { code, destination } = readAuthCallback(readSearch());
    try {
      scrubUrl();
      if (code && await exchange(code)) return { status: "ok", destination };
    } catch {
      // Never pass provider diagnostics or callback contents to the rendered UI.
    }
    return { status: "error", destination };
  }
  return () => completion ??= finish();
}
