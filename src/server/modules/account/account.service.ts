import { zipSync, strToU8 } from "fflate";
import type { Db } from "mongodb";
import { deleteAccountSchema } from "@meknovia/shared";
import { AuthService } from "../auth/auth.service.js";
import { SecurityService } from "../auth/security.service.js";
import { ClassesService } from "../classes/classes.service.js";
import { CommunityService } from "../community/community.service.js";
import { CredentialsService } from "../credentials/credentials.service.js";
import { ExportService } from "../export/export.service.js";
import { PluginService } from "../plugins/plugins.service.js";
import { ProjectService } from "../projects/project.service.js";

async function toBuffer(stream: NodeJS.ReadableStream): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  for await (const c of stream) chunks.push(Buffer.isBuffer(c) ? c : typeof c === "string" ? Buffer.from(c) : Buffer.from(c as unknown as Uint8Array));
  return new Uint8Array(Buffer.concat(chunks));
}

/**
 * The whole account: export everything, or delete everything. Both go through
 * the owning modules' services, so a project is exported and deleted exactly as
 * it would be one at a time.
 */
export class AccountService {
  constructor(private readonly db: Db) {}

  /** A ZIP with account.json and every owned project as its normal export ZIP. Saved keys are never included. */
  async export(userId: string): Promise<{ filename: string; data: Uint8Array }> {
    const projects = new ProjectService(this.db);
    const exporter = new ExportService(this.db);
    const [profile, credentials, plugins, classes, community, ids] = await Promise.all([
      new AuthService(this.db).getProfile(userId),
      new CredentialsService(this.db).list(userId),
      new PluginService(this.db).list(userId),
      new ClassesService(this.db).list(userId),
      new CommunityService(this.db).dataOf(userId),
      projects.idsOwnedBy(userId),
    ]);
    const entries: Record<string, Uint8Array> = {};
    for (const id of ids) {
      const { filename, stream } = await exporter.build(id, userId);
      entries[`projects/${id}-${filename}`] = await toBuffer(stream);
    }
    const account = {
      format: "meknovia.account-export/1",
      exportedAt: new Date().toISOString(),
      profile,
      // Which providers have a saved key (last 4 characters only); the keys themselves are not exported.
      savedKeys: credentials,
      plugins,
      classes,
      community,
      projects: Object.keys(entries),
    };
    entries["account.json"] = strToU8(JSON.stringify(account, null, 2));
    entries["README.txt"] = strToU8("MEKNOVIA account export.\naccount.json: your profile, classes, plugins, publications and comments.\nprojects/: each project as a ZIP you can import into MEKNOVIA (Projects > Import).\nSaved API keys are not included.\n");
    return { filename: `meknovia-account-${new Date().toISOString().slice(0, 10)}.zip`, data: zipSync(entries, { level: 6 }) };
  }

  /** Delete the account and everything it owns. Irreversible; needs the password (and 2FA code) again. */
  async delete(userId: string, input: unknown): Promise<{ projects: number; publications: number }> {
    const body = deleteAccountSchema.parse(input);
    const security = new SecurityService(this.db);
    await security.confirmIdentity(userId, body.password, body.code);
    const projects = new ProjectService(this.db);
    const ids = await projects.idsOwnedBy(userId);
    for (const id of ids) await projects.delete(id, userId); // same cascade (files, uploads, builds) as deleting one project
    const { publications } = await new CommunityService(this.db).purgeUser(userId);
    await Promise.all([
      new ClassesService(this.db).purgeUser(userId),
      new PluginService(this.db).purgeUser(userId),
      new CredentialsService(this.db).purgeUser(userId),
    ]);
    await security.purgeUser(userId); // last: the user record and sessions
    return { projects: ids.length, publications };
  }
}
