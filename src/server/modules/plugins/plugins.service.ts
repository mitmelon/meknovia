import { ObjectId, type Db } from "mongodb";
import { MAX_PLUGINS_PER_USER, pluginIdSchema, pluginSchema, setPluginEnabledSchema, type InstalledPlugin, type PluginDoc } from "@meknovia/shared";
import { COLLECTIONS } from "../../db/mongo.js";
import { HttpError, badRequest, notFound } from "../../utils/index.js";

interface PluginRow {
  _id: ObjectId;
  userId: ObjectId;
  pluginId: string;
  enabled: boolean;
  installedAt: Date;
  plugin: PluginDoc;
}
const toDto = (r: PluginRow): InstalledPlugin => ({ id: r.pluginId, enabled: r.enabled, installedAt: r.installedAt.toISOString(), plugin: r.plugin });

/** Data-only plugins, installed per user. Nothing a plugin contains is ever executed. */
export class PluginService {
  constructor(private readonly db: Db) {}
  private get col() {
    return this.db.collection<PluginRow>(COLLECTIONS.userPlugins);
  }

  async list(userId: string): Promise<InstalledPlugin[]> {
    const rows = await this.col.find({ userId: new ObjectId(userId) }).sort({ installedAt: 1 }).toArray();
    return rows.map(toDto);
  }

  async install(userId: string, body: unknown): Promise<InstalledPlugin> {
    const parsed = pluginSchema.safeParse(body);
    if (!parsed.success) throw badRequest("That is not a valid MEKNOVIA plugin.", parsed.error.flatten());
    const plugin = parsed.data;
    const uid = new ObjectId(userId);
    const existing = await this.col.findOne({ userId: uid, pluginId: plugin.id });
    if (!existing && (await this.col.countDocuments({ userId: uid })) >= MAX_PLUGINS_PER_USER)
      throw new HttpError(409, "PLUGIN_LIMIT", `You can install at most ${MAX_PLUGINS_PER_USER} plugins. Remove one first.`);
    const now = new Date();
    // Reinstalling the same id replaces it (an update) and keeps the on/off choice.
    await this.col.updateOne(
      { userId: uid, pluginId: plugin.id },
      { $set: { plugin }, $setOnInsert: { enabled: true, installedAt: now } },
      { upsert: true },
    );
    return toDto((await this.col.findOne({ userId: uid, pluginId: plugin.id }))!);
  }

  async setEnabled(userId: string, pluginId: string, body: unknown): Promise<InstalledPlugin> {
    const id = pluginIdSchema.safeParse(pluginId);
    const parsed = setPluginEnabledSchema.safeParse(body);
    if (!id.success || !parsed.success) throw badRequest("Invalid request.");
    const r = await this.col.findOneAndUpdate({ userId: new ObjectId(userId), pluginId: id.data }, { $set: { enabled: parsed.data.enabled } }, { returnDocument: "after" });
    if (!r) throw notFound("Plugin not installed");
    return toDto(r);
  }

  async remove(userId: string, pluginId: string): Promise<void> {
    const id = pluginIdSchema.safeParse(pluginId);
    if (!id.success) throw notFound("Plugin not installed");
    const r = await this.col.deleteOne({ userId: new ObjectId(userId), pluginId: id.data });
    if (r.deletedCount === 0) throw notFound("Plugin not installed");
  }

  async purgeUser(userId: string): Promise<void> {
    await this.col.deleteMany({ userId: new ObjectId(userId) });
  }
}
