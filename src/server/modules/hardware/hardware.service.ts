import { ObjectId, type Db } from "mongodb";
import {
  describeUsbDevice,
  registerHardwareSchema,
  updateHardwareSchema,
  type HardwareDevice,
} from "@meknovia/shared";
import { COLLECTIONS } from "../../db/mongo.js";
import { ProjectService } from "../projects/project.service.js";
import { notFound, oid } from "../../utils/index.js";

interface DeviceDoc {
  _id: ObjectId;
  projectId: ObjectId;
  label: string;
  transport: "web-serial";
  usbVendorId: number | null;
  usbProductId: number | null;
  boardName: string | null;
  baudRate: number;
  lastConnectedAt: Date | null;
  createdAt: Date;
}

function toDevice(d: DeviceDoc): HardwareDevice {
  return {
    id: oid(d._id),
    projectId: oid(d.projectId),
    label: d.label,
    transport: d.transport,
    usbVendorId: d.usbVendorId,
    usbProductId: d.usbProductId,
    detected: describeUsbDevice(d.usbVendorId),
    boardName: d.boardName,
    baudRate: d.baudRate,
    lastConnectedAt: d.lastConnectedAt?.toISOString() ?? null,
    createdAt: d.createdAt.toISOString(),
  };
}

/**
 * Hardware devices attached to a project. The serial connection lives in the
 * browser; this records what was connected so the project (and its assistant)
 * remembers the hardware between sessions.
 */
export class HardwareService {
  private projects: ProjectService;
  constructor(private db: Db) {
    this.projects = new ProjectService(db);
  }

  private col() {
    return this.db.collection<DeviceDoc>(COLLECTIONS.hardwareDevices);
  }

  async list(projectId: string, userId: string): Promise<HardwareDevice[]> {
    const project = await this.projects.assertReadable(projectId, userId);
    return (await this.col().find({ projectId: project._id }).sort({ createdAt: 1 }).toArray()).map(toDevice);
  }

  /** Internal: devices for context building (caller already authorized). */
  async listForContext(projectId: ObjectId): Promise<HardwareDevice[]> {
    return (await this.col().find({ projectId }).limit(10).toArray()).map(toDevice);
  }

  /**
   * Register a device. Re-registering the same USB vendor/product pair updates
   * the existing record instead of creating duplicates.
   */
  async register(projectId: string, userId: string, input: unknown): Promise<HardwareDevice> {
    const project = await this.projects.assertWritable(projectId, userId);
    const p = registerHardwareSchema.parse(input);
    const now = new Date();
    const vid = p.usbVendorId ?? null;
    const pid = p.usbProductId ?? null;

    if (vid !== null && pid !== null) {
      const existing = await this.col().findOneAndUpdate(
        { projectId: project._id, usbVendorId: vid, usbProductId: pid },
        { $set: { baudRate: p.baudRate, lastConnectedAt: now } },
        { returnDocument: "after" },
      );
      if (existing) return toDevice(existing);
    }

    const doc: DeviceDoc = {
      _id: new ObjectId(),
      projectId: project._id,
      label: p.label,
      transport: "web-serial",
      usbVendorId: vid,
      usbProductId: pid,
      boardName: p.boardName ?? null,
      baudRate: p.baudRate,
      lastConnectedAt: now,
      createdAt: now,
    };
    await this.col().insertOne(doc);
    await this.projects.recordEvent(project._id, "hardware_connected", `Connected ${p.label} (${describeUsbDevice(vid)})`, userId);
    return toDevice(doc);
  }

  async update(projectId: string, deviceId: string, userId: string, input: unknown): Promise<HardwareDevice> {
    const project = await this.projects.assertWritable(projectId, userId);
    const p = updateHardwareSchema.parse(input);
    if (!ObjectId.isValid(deviceId)) throw notFound("Device not found");
    const set: Partial<DeviceDoc> = {};
    if (p.label !== undefined) set.label = p.label;
    if (p.boardName !== undefined) set.boardName = p.boardName;
    if (p.baudRate !== undefined) set.baudRate = p.baudRate;
    if (p.connected) set.lastConnectedAt = new Date();
    const doc = await this.col().findOneAndUpdate(
      { _id: new ObjectId(deviceId), projectId: project._id },
      { $set: set },
      { returnDocument: "after" },
    );
    if (!doc) throw notFound("Device not found");
    return toDevice(doc);
  }

  async remove(projectId: string, deviceId: string, userId: string): Promise<void> {
    const project = await this.projects.assertWritable(projectId, userId);
    if (!ObjectId.isValid(deviceId)) throw notFound("Device not found");
    const res = await this.col().deleteOne({ _id: new ObjectId(deviceId), projectId: project._id });
    if (res.deletedCount === 0) throw notFound("Device not found");
  }
}
