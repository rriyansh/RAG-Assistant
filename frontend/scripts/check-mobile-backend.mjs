// Public URLs are compiled into the mobile shell. Do not accept credentials,
// fragments, local-only IP names, or an insecure Android/iOS default.
const value = process.env.NEXT_PUBLIC_BACKEND_URL?.trim();
if (value) {
  let url;
  try { url = new URL(value); } catch { /* handled below */ }
  if (!url || url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
      ["localhost", "127.0.0.1", "0.0.0.0", "[::1]"].includes(url.hostname)) {
    console.error("NEXT_PUBLIC_BACKEND_URL must be an HTTPS URL reachable from the device, without credentials, query, or fragment.");
    process.exitCode = 1;
  }
} else {
  console.log("No backend embedded. Enter a trusted HTTPS address in Settings → Backend Connection.");
}
if (process.env.NEXT_PUBLIC_BACKEND_CONFIG_URL?.trim()) {
  console.error("Do not embed an automatically changing backend discovery URL in a mobile build.");
  process.exitCode = 1;
}
