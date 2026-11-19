import { createHash } from "node:crypto";
import { Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { PassThrough, type Readable } from "node:stream";
import type { Db } from "mongodb";
import { EXPORT_FORMAT, priceListSchema, effectivePrice, priceListTotals, type ExportManifest, type ProjectFile } from "@meknovia/shared";
import { getStorage } from "../../storage/index.js";
import { ProjectService, toProject } from "../projects/project.service.js";
import { FilesService } from "../files/files.service.js";
import { UploadRepository } from "../uploads/upload.repository.js";
import { ResearchService } from "../research/research.service.js";
import { AuthService } from "../auth/auth.service.js";
import { BuildService } from "../build/build.service.js";

const csvCell = (v: unknown) => {
  const s = v == null ? "" : String(v);
  // Neutralize spreadsheet formula injection and quote.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

function priceListCsv(file: ProjectFile): string | null {
  const parsed = priceListSchema.safeParse(JSON.parse(file.content));
  if (!parsed.success) return null;
  const rows = [["Item", "Category", "Qty", "Specs", "Supplier", "SKU", "MPN", "Unit price", "Currency", "Line total", "Price source", "Link", "Retrieved"]];
  for (const it of parsed.data.items) {
    const offer = it.selectedOffer != null ? it.offers[it.selectedOffer] : undefined;
    const { unit, source } = effectivePrice(it);
    rows.push([
      it.name, it.category, String(it.quantity), it.specs, offer?.supplier ?? "", offer?.sku ?? "", offer?.mpn ?? "",
      unit == null ? "" : unit.toFixed(4), offer?.currency ?? parsed.data.currency,
      unit == null ? "" : (unit * it.quantity).toFixed(2), source, offer?.url ?? "", offer?.retrievedAt ?? "",
    ]);
  }
  const t = priceListTotals(parsed.data);
  rows.push([], ["Total (priced lines)", "", "", "", "", "", "", "", parsed.data.currency, t.total.toFixed(2), `${t.unpriced} unpriced${t.otherCurrency.length ? `; ${t.otherCurrency.length} in another currency, not included` : ""}`, "", ""]);
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
}

/**
 * Streams a ZIP of the whole project: project files, original uploads,
 * generated files, research, and a dossier listing what is generated,
 * compiled or verified, so nobody mistakes a draft for a tested design.
 */
export class ExportService {
  private projects: ProjectService;
  private files: FilesService;
  private uploads: UploadRepository;
  private research: ResearchService;
  constructor(private db: Db) {
    this.projects = new ProjectService(db);
    this.files = new FilesService(db);
    this.uploads = new UploadRepository(db);
    this.research = new ResearchService(db);
  }

  async build(projectId: string, userId: string): Promise<{ filename: string; stream: Readable }> {
    const doc = await this.projects.assertReadable(projectId, userId);
    const project = toProject(doc);
    const [files, assets, report] = await Promise.all([
      this.files.listInternal(doc._id),
      this.uploads.list(doc._id),
      this.research.getLatest(projectId),
    ]);

    const buildLines = await new BuildService(this.db).exportSection(doc._id, new Map(assets.map((a) => [a._id.toString(), `uploads/${a._id.toString()}-${a.name}`])));
    const out = new PassThrough();
    const zip = new Zip((err, chunk, final) => {
      if (err) return out.destroy(err);
      out.write(Buffer.from(chunk));
      if (final) out.end();
    });
    const addText = (name: string, text: string) => {
      const f = new ZipDeflate(name, { level: 6 });
      zip.add(f);
      f.push(new TextEncoder().encode(text), true);
    };

    const root = project.slug;
    const lines = [
      `# ${project.title}`, "", `Exported from MEKNOVIA on ${new Date().toISOString()}.`, "",
      `- Type: ${project.type}`, `- Status: ${project.status}`, `- Verification level: ${project.verification.level}`, `- Revision: ${project.currentRevision}`, "",
      "## Description", "", project.description, "",
      "## Files and their status", "",
      "Status meanings: draft = edited, not checked · generated = written by the AI agent, not checked · compiled = built with the real toolchain · simulated = ran in the emulator · user_verified = confirmed on real hardware.", "",
      "| Path | Rev | Written by | Status |", "|---|---|---|---|",
      ...files.map((f) => `| ${f.path} | ${f.revision} | ${f.origin} | ${f.verification} |`), "",
      ...buildLines,
      "## Uploads", "",
      ...assets.map((a) => `- uploads/${a._id.toString()}-${a.name} (${a.kind === "generated" ? "AI-generated" : "original"}, ${a.category})`), "",
      "> Generated content is guidance, not certified engineering. Verify before building, especially anything involving mains power, batteries or moving parts.",
    ];
    addText(`${root}/DOSSIER.md`, lines.join("\n"));
    addText(`${root}/project.json`, JSON.stringify(project, null, 2));
    // The manifest is what makes this ZIP importable: what it contains, with checksums to notice changes.
    const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
    const exporter = (await new AuthService(this.db).publicNames([userId])).get(userId) ?? null;
    const safeName = (n: string) => n.replace(/[\\/]/g, "_");
    const manifest: ExportManifest = {
      format: EXPORT_FORMAT,
      exportedAt: new Date().toISOString(),
      exportedBy: exporter === "A MEKNOVIA member" ? null : exporter,
      project: {
        id: project.id, title: project.title, description: project.description, type: project.type, tags: project.tags,
        safetyHazards: project.safetyHazards.filter((h): h is Exclude<typeof h, "none"> => h !== "none"), verificationLevel: project.verification.level,
      },
      files: files.map((f) => ({ path: f.path, sha256: sha(f.content), size: Buffer.byteLength(f.content) })),
      uploads: assets.map((a) => ({ zipPath: `uploads/${a._id.toString()}-${safeName(a.name)}`, name: a.name, sha256: a.sha256, size: a.size, category: a.category, description: a.description })),
    };
    addText(`${root}/meknovia-export.json`, JSON.stringify(manifest, null, 2));
    for (const f of files) {
      addText(`${root}/files/${f.path}`, f.content);
      if (f.path === "bom/price-list.json") {
        const csv = priceListCsv(f);
        if (csv) addText(`${root}/files/bom/price-list.csv`, csv);
      }
    }
    if (report) addText(`${root}/research/report-rev${report.revision}.json`, JSON.stringify(report, null, 2));

    // Stream binaries one after another (fflate requires sequential entry data).
    void (async () => {
      try {
        for (const a of assets) {
          const entry = new ZipPassThrough(`${root}/uploads/${a._id.toString()}-${safeName(a.name)}`);
          zip.add(entry);
          for await (const chunk of getStorage().read(a.storageKey)) entry.push(chunk as Uint8Array);
          entry.push(new Uint8Array(0), true);
        }
        zip.end();
      } catch (err) {
        out.destroy(err as Error);
      }
    })();

    return { filename: `${root}.zip`, stream: out };
  }
}
