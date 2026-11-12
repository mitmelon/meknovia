import type { AssetCategory, ProjectAsset } from "@meknovia/shared";
import { ApiError } from "./api.js";

export interface UploadResult {
  uploaded: ProjectAsset[];
  rejected: { name: string; code: string; message: string }[];
}

/**
 * Upload files with real progress (XHR exposes upload progress; fetch doesn't).
 * Partial success is normal: rejected files are reported per file.
 */
export function uploadFiles(
  projectId: string,
  files: File[],
  opts: { category?: AssetCategory; description?: string; onProgress?: (fraction: number) => void } = {},
): Promise<UploadResult> {
  const form = new FormData();
  if (opts.category) form.append("category", opts.category);
  if (opts.description) form.append("description", opts.description);
  for (const f of files) form.append("files", f, f.name);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/v1/projects/${projectId}/assets`);
    xhr.withCredentials = true;
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => e.lengthComputable && opts.onProgress?.(e.loaded / e.total);
    xhr.onload = () => {
      const body = xhr.response as { data?: UploadResult; error?: { code: string; message: string; details?: { rejected?: UploadResult["rejected"] } } };
      if (xhr.status >= 200 && xhr.status < 300 && body?.data) return resolve(body.data);
      // All files rejected: surface them as a normal result.
      if (body?.error?.details?.rejected?.length) return resolve({ uploaded: [], rejected: body.error.details.rejected });
      reject(new ApiError(xhr.status, body?.error?.code ?? "UPLOAD_FAILED", body?.error?.message ?? "Upload failed"));
    };
    xhr.onerror = () => reject(new ApiError(0, "NETWORK_ERROR", "Network error during upload"));
    xhr.send(form);
  });
}

export const assetUrl = (projectId: string, assetId: string, download = false) =>
  `/api/v1/projects/${projectId}/assets/${assetId}/content${download ? "?download=1" : ""}`;
