// Turns agent input (file paths, URLs) into self-contained data the sandboxed
// view can render without network or file access.
import { readFile, stat } from "node:fs/promises";
import { extname, isAbsolute } from "node:path";
import type { MediaInput, ResolvedMedia } from "../shared/cards.js";

/** Largest file inlined into a card; the card travels over postMessage as JSON. */
export const MAX_INLINE_BYTES = 4 * 1024 * 1024;

const IMAGE_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".avif": "image/avif",
};

/** Files shown as text: code, docs, data and diffs. Anything else is refused, so a card can't surface keys or other secrets. */
const TEXT_TYPES = new Set([
  ".txt", ".md", ".markdown", ".json", ".yaml", ".yml", ".toml", ".csv", ".diff", ".patch", ".log",
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".css", ".scss", ".py", ".rb", ".go", ".rs", ".swift",
  ".kt", ".java", ".c", ".h", ".cpp", ".sh", ".sql", ".xml", ".vue", ".svelte",
]);

/** Paths a card never reads, whatever the extension. */
function isSensitive(path: string): boolean {
  const parts = path.split(/[\\/]/);
  const name = parts[parts.length - 1] ?? "";
  if (name.startsWith(".env") || /^id_[a-z0-9]+/i.test(name) || /\.(pem|key|p12|pfx)$/i.test(name)) return true;
  return parts.some((p) => [".ssh", ".aws", ".gnupg", ".kube", ".docker", "secrets", "gcloud"].includes(p));
}

async function readSmallFile(path: string): Promise<Buffer> {
  if (!isAbsolute(path)) throw new Error(`path must be absolute: ${path}`);
  if (isSensitive(path)) throw new Error(`not shown, looks like a secrets file: ${path}`);
  const info = await stat(path);
  if (!info.isFile()) throw new Error(`not a file: ${path}`);
  if (info.size > MAX_INLINE_BYTES) {
    throw new Error(`file is ${Math.round(info.size / 1024)} KB, over the ${MAX_INLINE_BYTES / 1024 / 1024} MB limit: ${path}`);
  }
  return readFile(path);
}

export async function resolveMedia(media: MediaInput | undefined): Promise<ResolvedMedia | undefined> {
  if (!media) return undefined;
  const caption = media.caption;
  try {
    if (media.html !== undefined) return { kind: "html", html: media.html, caption };
    if (media.text !== undefined) return { kind: "text", text: media.text, caption };
    if (media.url) {
      if (!/^https:\/\//i.test(media.url) && !/^data:image\//i.test(media.url)) {
        return { kind: "missing", reason: `only https or data:image URLs are shown: ${media.url}`, caption };
      }
      return { kind: "image", src: media.url, caption };
    }
    if (media.path) {
      const ext = extname(media.path).toLowerCase();
      const type = IMAGE_TYPES[ext];
      const isHtml = ext === ".html" || ext === ".htm";
      if (isSensitive(media.path)) throw new Error(`not shown, looks like a secrets file: ${media.path}`);
      if (!type && !isHtml && !TEXT_TYPES.has(ext)) {
        return { kind: "missing", reason: `file type ${ext || "(none)"} is not shown: ${media.path}`, caption };
      }
      const bytes = await readSmallFile(media.path);
      if (isHtml) return { kind: "html", html: bytes.toString("utf8"), caption };
      if (!type) return { kind: "text", text: bytes.toString("utf8"), caption };
      return { kind: "image", src: `data:${type};base64,${bytes.toString("base64")}`, caption };
    }
    return { kind: "missing", reason: "no path, url, html or text given", caption };
  } catch (error) {
    return { kind: "missing", reason: (error as Error).message, caption };
  }
}

export async function resolveHtml(variant: { html?: string; path?: string }): Promise<string> {
  if (variant.html !== undefined) return variant.html;
  if (variant.path) {
    if (!/\.html?$/i.test(variant.path)) {
      return `<p style="font:14px system-ui;color:#b42318">Only .html files can be shown: ${escapeHtml(variant.path)}</p>`;
    }
    try {
      return (await readSmallFile(variant.path)).toString("utf8");
    } catch (error) {
      return `<p style="font:14px system-ui;color:#b42318">Could not load ${escapeHtml(variant.path)}: ${escapeHtml((error as Error).message)}</p>`;
    }
  }
  return `<p style="font:14px system-ui">No html or path given for this variant.</p>`;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
