/** Browser-only policy; paths are display names, never sent to a server or used to open files. */
export const MAX_PREVIEW_BYTES = 128 * 1024;
export const MAX_DEVICE_FILES = 80;
export const MAX_DEVICE_ENTRIES = 360;
const MAX_DIRECTORY_DEPTH = 4;

const previewExtensions = new Set([
  "txt", "md", "markdown", "csv", "tsv", "json", "jsonl", "yaml", "yml", "toml",
  "js", "jsx", "ts", "tsx", "css", "html", "py", "rs", "go", "java", "sql",
  "sh", "xml", "svg", "ini",
]);
const sensitive = /(^|[._ -])(?:credentials?|secrets?|tokens?|passwords?|keychains?|auth[- ]?tokens?|api[- _]?keys?|service[- _]?accounts?|private[- _]?keys?|keystores?|id[_-](?:rsa|dsa|ed25519|ecdsa)|authorized[_-]keys|known[_-]hosts|env(?:ironment)?|shadow)([._ -]|$)/i;
const omittedDirectories = new Set(["node_modules", "vendor", "dist", "build", "coverage", "__pycache__"]);

export interface DeskEntry {
  path: string;
  size?: number;
  open: () => Promise<File>;
}

export interface DeskFolder {
  kind: "directory";
  name: string;
  values(): AsyncIterableIterator<DeskFolder | DeskFileHandle>;
}

interface DeskFileHandle {
  kind: "file";
  name: string;
  getFile(): Promise<File>;
}

function allowedSegment(name: string): boolean {
  return !!name && name.length <= 180 && !name.startsWith(".") &&
    !/[/\\:\x00-\x1f\x7f]/.test(name) && !sensitive.test(name);
}

export function allowedPreviewPath(path: string): boolean {
  if (path.length > 520) return false;
  const parts = path.split("/");
  const fileName = parts.pop() || "";
  const extension = fileName.split(".").pop()?.toLowerCase() || "";
  return parts.length <= MAX_DIRECTORY_DEPTH + 1 && parts.every(name =>
    allowedSegment(name) && !omittedDirectories.has(name.toLowerCase())
  ) && allowedSegment(fileName) && fileName.includes(".") && previewExtensions.has(extension);
}

export function chooseBrowserFiles(files: FileList) {
  const entries: DeskEntry[] = [];
  let skipped = 0;
  const seen = new Set<string>();
  for (let i = 0; i < files.length && i < MAX_DEVICE_ENTRIES && entries.length < MAX_DEVICE_FILES; i++) {
    const file = files.item(i);
    if (!file) continue;
    const path = file.webkitRelativePath || file.name;
    if (!allowedPreviewPath(path) || file.size > MAX_PREVIEW_BYTES || seen.has(path)) {
      skipped++;
      continue;
    }
    seen.add(path);
    entries.push({ path, size: file.size, open: async () => file });
  }
  return { entries: entries.sort((a, b) => a.path.localeCompare(b.path)), skipped, limited: entries.length + skipped < files.length };
}

export async function chooseBrowserFolder(root: DeskFolder, cancelled: () => boolean) {
  const entries: DeskEntry[] = [];
  let seen = 0;
  let skipped = 0;
  let limited = false;
  async function walk(folder: DeskFolder, prefix: string, depth: number): Promise<void> {
    if (depth > MAX_DIRECTORY_DEPTH) {
      limited = true;
      return;
    }
    for await (const handle of folder.values()) {
      if (cancelled()) return;
      if (seen >= MAX_DEVICE_ENTRIES || entries.length >= MAX_DEVICE_FILES) {
        limited = true;
        return;
      }
      seen++;
      const name = handle.name;
      if (!allowedSegment(name)) {
        skipped++;
        continue;
      }
      const path = `${prefix}/${name}`;
      if (handle.kind === "directory") {
        if (!omittedDirectories.has(name.toLowerCase())) await walk(handle, path, depth + 1);
        else skipped++;
      } else if (allowedPreviewPath(path)) {
        // Do not open the file while browsing: read bytes only for the explicitly approved preview.
        entries.push({ path, open: () => handle.getFile() });
      } else skipped++;
    }
  }
  if (allowedSegment(root.name) && !omittedDirectories.has(root.name.toLowerCase())) await walk(root, root.name, 0);
  else skipped++;
  return { entries: entries.sort((a, b) => a.path.localeCompare(b.path)), skipped, limited };
}

export async function readBrowserText(entry: DeskEntry): Promise<string> {
  if (!allowedPreviewPath(entry.path)) throw Error("This file is not eligible for preview.");
  const file = await entry.open();
  if (file.size > MAX_PREVIEW_BYTES) throw Error("This file exceeds the 128 KB preview limit.");
  const bytes = await file.slice(0, MAX_PREVIEW_BYTES).arrayBuffer();
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw Error("Only UTF-8 text can be previewed.");
  }
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) throw Error("Binary content is not eligible for preview.");
  return text;
}
