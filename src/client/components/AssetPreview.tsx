import { useQuery } from "@tanstack/react-query";
import { FileQuestion } from "lucide-react";
import type { ProjectAsset } from "@meknovia/shared";
import { assetUrl } from "../lib/upload.js";
import { Spinner } from "./ui.js";
import { SafeImage } from "./SafeImage.js";

/**
 * Preview for any stored asset. Images and SVG render through <img> (SVG
 * scripts can't run there; the server also sends a sandbox CSP). PDFs render in the browser
 * viewer; videos stream with range requests; text is fetched and shown as-is.
 */
export function AssetPreview({ projectId, asset, className }: { projectId: string; asset: ProjectAsset; className?: string }) {
  const url = assetUrl(projectId, asset.id);

  if (asset.fileKind === "image" || asset.fileKind === "svg") {
    return <SafeImage src={url} alt={asset.description ?? asset.name} className={className ?? "max-h-full max-w-full object-contain"} />;
  }
  if (asset.fileKind === "video") {
    return <video src={url} controls preload="metadata" className={className ?? "max-h-full max-w-full"} />;
  }
  if (asset.fileKind === "pdf") {
    return <iframe src={url} title={asset.name} className={className ?? "h-full w-full rounded bg-white"} />;
  }
  if (asset.fileKind === "text") return <TextPreview url={url} />;
  return <FileQuestion className="text-text-muted" />;
}

function TextPreview({ url }: { url: string }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["asset-text", url],
    queryFn: async () => {
      const res = await fetch(url, { credentials: "include" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.text();
    },
  });
  if (isLoading) return <Spinner />;
  if (isError) return <p className="text-xs text-error">Could not load this file.</p>;
  return (
    <pre className="h-full w-full overflow-auto rounded-md border border-border-subtle bg-bg-main p-4 font-mono text-xs leading-5 text-text-primary">
      {data}
    </pre>
  );
}
