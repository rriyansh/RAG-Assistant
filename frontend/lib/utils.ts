import { Capacitor } from "@capacitor/core";

export function cn(...inputs: Array<string | undefined | null | false>): string {
  return inputs.filter(Boolean).join(" ");
}

export const CODES_ICON_SVG_PATH = "/dino.svg";

export const CODES_ICON_FALLBACK_DATA_URL =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" fill="none"><rect x="3" y="3" width="114" height="114" rx="25" stroke="#f4f3f8" stroke-opacity="0.22" stroke-width="2"/><path d="M44 42L26 60L44 78" stroke="#f4f3f8" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><path d="M76 42L94 60L76 78" stroke="#f4f3f8" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><path d="M66 34L54 86" stroke="#e6e4f0" stroke-width="5.5" stroke-linecap="round"/></svg>`
  );

export const DEFAULT_RAG_ASSISTANT_LOGO = CODES_ICON_SVG_PATH;
export const LEGACY_ASSISTANT_LOGO =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" fill="none"><rect x="3" y="3" width="114" height="114" rx="25" stroke="#f4f3f8" stroke-opacity="0.22" stroke-width="2"/><path d="M60 18C42 18 28 32 28 50C28 63 36 74 47 79L42 98L60 88L78 98L73 79C84 74 92 63 92 50C92 32 78 18 60 18Z" fill="#f4f3f8"/><path d="M46 48L55 54L46 60V48Z" fill="#0c0c0e"/><path d="M74 48L65 54L74 60V48Z" fill="#0c0c0e"/><path d="M52 68H68L60 75L52 68Z" fill="#0c0c0e"/></svg>`
  );

function portraitBadge(mark: string, background: string, foreground: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72">
    <rect width="72" height="72" rx="20" fill="${background}"/>
    <circle cx="36" cy="36" r="26" fill="${foreground}" opacity=".09"/>
    <text x="36" y="47" text-anchor="middle" font-family="system-ui,sans-serif" font-size="34" font-weight="650" fill="${foreground}">${mark}</text>
  </svg>`;
  return "data:image/svg+xml," + encodeURIComponent(svg);
}

export const INBUILT_USER_PFPS: Array<{
  id: string;
  label: string;
  gender: "boy" | "girl";
  url: string;
}> = [
  {
    id: "pfp-leo",
    label: "Leo",
    gender: "boy",
    url: portraitBadge("L", "#302644", "#e2d3ff"),
  },
  {
    id: "pfp-max",
    label: "Max",
    gender: "boy",
    url: portraitBadge("M", "#28414a", "#d6f7ff"),
  },
  {
    id: "pfp-kai",
    label: "Kai",
    gender: "boy",
    url: portraitBadge("K", "#3d304b", "#e4d6ff"),
  },
  {
    id: "pfp-maya",
    label: "Maya",
    gender: "girl",
    url: portraitBadge("M", "#46334d", "#fae2ff"),
  },
  {
    id: "pfp-zoe",
    label: "Zoe",
    gender: "girl",
    url: portraitBadge("Z", "#4a303e", "#ffe1ec"),
  },
  {
    id: "pfp-aria",
    label: "Aria",
    gender: "girl",
    url: portraitBadge("A", "#304637", "#e1f9e8"),
  },
];

export const INBUILT_ASSISTANT_LOGOS: Array<{
  id: string;
  label: string;
  url: string;
}> = [
  {
    id: "dino",
    label: "Dino",
    url: CODES_ICON_SVG_PATH,
  },
  {
    id: "reso- emblem",
    label: "Reso Core",
    url: CODES_ICON_SVG_PATH,
  },
  {
    id: "dragon-crest",
    label: "Dragon Emblem",
    url: portraitBadge("D", "#613042", "#ffe2eb"),
  },
  {
    id: "neural-core",
    label: "Neural Core",
    url: portraitBadge("N", "#36345b", "#dedfff"),
  },
  {
    id: "eclipse-ai",
    label: "Eclipse",
    url: portraitBadge("E", "#28273a", "#eee5ff"),
  },
  {
    id: "spark-vertex",
    label: "Vertex",
    url: portraitBadge("V", "#4c3b27", "#ffedcf"),
  },
  { id: "pip", label: "Pip", url: portraitBadge("P", "#37433a", "#e2fae9") },
];

export function resolveBuiltInPortrait(url?: string): string | undefined {
  const legacyId = url?.match(/^\/portraits\/([a-z0-9-]+)\.webp$/)?.[1];
  if (!legacyId) return url;
  return [...INBUILT_USER_PFPS, ...INBUILT_ASSISTANT_LOGOS].find((item) => item.id === legacyId)?.url ?? url;
}

export function detectProviderFromKeyString(rawKey: string): string | null {
  const key = rawKey.trim();
  if (!key) return null;
  if (key.startsWith("nvapi-")) return "nvidia";
  if (key.startsWith("xai-")) return "grok";
  if (key.startsWith("gsk_")) return "groq";
  if (key.startsWith("AIza")) return "gemini";
  if (key.startsWith("sk-or-")) return "openrouter";
  if (key.startsWith("sk-ant-")) return "anthropic";
  if (key.startsWith("sk-ds-") || key.startsWith("ds-")) return "deepseek";
  if (key.startsWith("sk-qwen-") || key.startsWith("qwen-")) return "qwen";
  if (key.startsWith("sk-proj-") || key.startsWith("sk-svcacct-")) return "openai";
  if (key.startsWith("http://localhost:11434") || key.toLowerCase() === "ollama") return "ollama";
  return null;
}

function buildSimplePdfBytes(title: string, textContent: string): Uint8Array {
  const cleanLines = textContent
    .replace(/\r\n/g, "\n")
    .split("\n")
    .slice(0, 48)
    .map((line) =>
      line
        .replace(/\\/g, "\\\\")
        .replace(/\(/g, "\\(")
        .replace(/\)/g, "\\)")
        .slice(0, 90)
    );

  const streamRows: string[] = [
    "BT",
    "/F1 14 Tf",
    "50 770 Td",
    `(${title.replace(/[()\\]/g, "")}) Tj`,
    "/F1 10 Tf",
    "0 -22 Td",
  ];
  for (const line of cleanLines) {
    streamRows.push(`(${line}) Tj`);
    streamRows.push("0 -14 Td");
  }
  streamRows.push("ET");
  const streamData = streamRows.join("\n");

  const objects: string[] = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
    `4 0 obj\n<< /Length ${streamData.length} >>\nstream\n${streamData}\nendstream\nendobj\n`,
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

  const encoder = new TextEncoder();
  return encoder.encode(pdf);
}

export async function triggerBlobDownload(filename: string, blob: Blob): Promise<void> {
  const safeFilename = filename.split(/[\\/]/).pop()?.replace(/[\u0000-\u001f]/g, "") || "download";
  const webDownload = () => {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = safeFilename;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  };

  if (!Capacitor.isNativePlatform()) {
    webDownload();
    return;
  }
  try {
    const { Filesystem, Directory } = await import("@capacitor/filesystem");
    const { Share } = await import("@capacitor/share");
    const buffer = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let offset = 0; offset < buffer.length; offset += 0x8000) {
      binary += String.fromCharCode(...buffer.subarray(offset, offset + 0x8000));
    }
    const saved = await Filesystem.writeFile({
      path: safeFilename,
      data: btoa(binary),
      directory: Directory.Cache,
      recursive: true,
    });
    await Share.share({ title: safeFilename, files: [saved.uri], dialogTitle: "Save or share file" });
  } catch {
    webDownload();
  }
}

export function triggerFileDownload(
  filename: string,
  content: string,
  format?: "raw" | "pdf" | "doc"
): void {
  let blob: Blob;
  let finalName = filename.split(/[\\/]/).pop()?.replace(/[\u0000-\u001f]/g, "") || "download";

  if (format === "pdf" || filename.endsWith(".pdf")) {
    const bytes = buildSimplePdfBytes(filename, content);
    blob = new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
    if (!finalName.endsWith(".pdf")) finalName += ".pdf";
  } else if (
    format === "doc" ||
    filename.endsWith(".doc") ||
    filename.endsWith(".docx")
  ) {
    const escaped = content
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\n/g, "<br/>");
    const htmlDoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${filename}</title></head><body style="font-family:Open Sans,Arial,sans-serif;font-size:11pt;line-height:1.5;">${escaped}</body></html>`;
    blob = new Blob([htmlDoc], { type: "application/msword;charset=utf-8" });
    if (!finalName.endsWith(".doc"))
      finalName = finalName.replace(/\.[^.]+$/, "") + ".doc";
  } else {
    blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  }

  void triggerBlobDownload(finalName, blob);
}
