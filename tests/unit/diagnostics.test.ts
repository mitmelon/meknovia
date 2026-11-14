import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { analyzeDeviceLog, moduleModelSchema } from "../../src/shared/index.js";

const model = moduleModelSchema.parse({
  format: "meknovia.modules/1", source: "user",
  modules: [
    { id: "psu", name: "Power", role: "power", evidence: "assumed" },
    { id: "mcu", name: "ESP32", role: "processing", evidence: "read" },
    { id: "bus", name: "Sensor bus", role: "communication", evidence: "assumed" },
  ],
});
const ids = (log: string) => analyzeDeviceLog(log, model).map((f) => f.id);

describe("device log analysis", () => {
  it("recognises ESP32 brownouts and points at the power module, quoting the line", () => {
    const log = "ets Jun  8 2016 00:22:57\n\nrst:0xc (SW_CPU_RESET),boot:0x13\nBrownout detector was triggered\n\nets Jun  8 2016 00:22:57\n";
    const f = analyzeDeviceLog(log, model);
    expect(f.map((x) => x.id)).toEqual(["brownout"]);
    expect(f[0]).toMatchObject({ role: "power", modules: ["psu"], evidence: ["Brownout detector was triggered"] });
  });
  it("recognises crashes, watchdogs, memory and bus problems", () => {
    expect(ids("Guru Meditation Error: Core  1 panic'ed (LoadProhibited). Exception was unhandled.\nBacktrace: 0x400d1234")).toEqual(["panic"]);
    expect(ids("E (10023) task_wdt: Task watchdog got triggered.")).toEqual(["watchdog"]);
    expect(ids("***ERROR*** A stack overflow in task loopTask has been detected.")).toEqual(["stack"]);
    expect(ids("Could not find a valid BME280 sensor, check wiring!")).toEqual(["i2c"]);
    expect(ids("Card Mount Failed")).toEqual(["sd"]);
  });
  it("calls repeated restarts a boot loop when no reason is printed", () => {
    expect(ids("rst:0x1 (POWERON_RESET)\nready\nrst:0x1 (POWERON_RESET)\nready\nrst:0x1 (POWERON_RESET)\n")).toEqual(["bootloop"]);
  });
  it("calls garbage a baud-rate mismatch, not a fault", () => {
    const f = analyzeDeviceLog("\u0000\uFFFD\u0013x\uFFFD\u0002\u0010\uFFFD\u0000\u0001ab\uFFFD\u0003\u0004\u0005\uFFFD\u0006\u0007\u0008\uFFFDcd\uFFFD\u0000\uFFFD\u0013\uFFFD\uFFFD\u0012\u0011\u0010\uFFFD\uFFFD\u0001\u0002\u0003\u0004");
    expect(f.map((x) => x.id)).toEqual(["baud"]);
    expect(f[0]!.meaning).toMatch(/not a fault/);
  });
  it("says nothing about a healthy log, and works without a module model", () => {
    expect(ids("ready\nTemperature: 21.5 C\nHumidity: 40 %\nTemperature: 21.6 C\n")).toEqual([]);
    expect(analyzeDeviceLog("Brownout detector was triggered")[0]!.modules).toEqual([]);
  });
});

describe("device log properties", () => {
  it("every finding quotes lines that really are in the log, and only names modules that exist", () => {
    const known = ["Brownout detector was triggered", "Guru Meditation Error: Core 0 panic'ed", "Task watchdog got triggered", "Card Mount Failed", "rst:0x1 (POWERON_RESET)", "hello", "value=42"];
    fc.assert(
      fc.property(fc.array(fc.oneof(fc.constantFrom(...known), fc.string({ maxLength: 60 })), { maxLength: 40 }), (parts) => {
        const log = parts.join("\n");
        const lines = new Set(log.split(/\r?\n/).map((l) => l.trim()));
        for (const f of analyzeDeviceLog(log, model)) {
          expect(f.evidence.length).toBeGreaterThan(0);
          for (const e of f.evidence) expect([...lines].some((l) => l.startsWith(e.replace(/\.\.\.$/, "")))).toBe(true);
          for (const m of f.modules) expect(["psu", "mcu", "bus"]).toContain(m);
        }
      }),
      { numRuns: 300 },
    );
  });
});
