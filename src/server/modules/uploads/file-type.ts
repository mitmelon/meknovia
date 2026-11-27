import { extname } from "node:path";
import { UPLOAD_EXTENSIONS, type FileKind } from "@meknovia/shared";

/** Bytes inspected to identify a file. */
export const SNIFF_BYTES = 8192;

const TEXT_MIME: Record<string, string> = {
  ".md": "text/markdown",
  ".markdown": "text/markdown",
  ".csv": "text/csv",
  ".json": "application/json",
  ".yaml": "text/yaml",
  ".yml": "text/yaml",
};

export interface DetectedType {
  kind: FileKind;
  mimeType: string;
}

/** Map a filename extension to the kind it claims to be. */
export function kindForExtension(filename: string): FileKind | null {
  const ext = extname(filename).toLowerCase();
  for (const [kind, exts] of Object.entries(UPLOAD_EXTENSIONS) as [FileKind, string[]][]) {
    if (exts.includes(ext)) return kind;
  }
  return null;
}

function looksLikeText(head: Buffer): boolean {
  if (head.includes(0)) return false;
  // Reject if the sample is not valid UTF-8 (ignore a possibly cut last char).
  const sample = head.subarray(0, Math.max(0, head.length - 4));
  return !new TextDecoder("utf-8", { fatal: false }).decode(sample).includes("\uFFFD");
}

/**
 * Identify a file from its content, cross-checked against its extension.
 * The client's MIME type is never trusted. Returns null for anything that is
 * not an accepted type or whose content contradicts its extension.
 */
export function detectFileType(filename: string, head: Buffer): DetectedType | null {
  const claimed = kindForExtension(filename);
  if (!claimed) return null;
  const ext = extname(filename).toLowerCase();
  const ascii = (a: number, b: number) => head.subarray(a, b).toString("ascii");

  switch (claimed) {
    case "image": {
      if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return { kind: "image", mimeType: "image/jpeg" };
      if (head[0] === 0x89 && ascii(1, 4) === "PNG") return { kind: "image", mimeType: "image/png" };
      if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return { kind: "image", mimeType: "image/webp" };
      if (ascii(0, 4) === "GIF8") return { kind: "image", mimeType: "image/gif" };
      return null;
    }
    case "pdf":
      return ascii(0, 5) === "%PDF-" ? { kind: "pdf", mimeType: "application/pdf" } : null;
    case "video": {
      if (ascii(4, 8) === "ftyp") {
        return { kind: "video", mimeType: ext === ".mov" ? "video/quicktime" : "video/mp4" };
      }
      if (head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
        return { kind: "video", mimeType: "video/webm" };
      }
      return null;
    }
    case "svg": {
      if (!looksLikeText(head)) return null;
      return /<svg[\s>]/i.test(head.toString("utf8")) ? { kind: "svg", mimeType: "image/svg+xml" } : null;
    }
    case "text":
      return looksLikeText(head)
        ? { kind: "text", mimeType: TEXT_MIME[ext] ?? "text/plain" }
        : null;
  }
}
