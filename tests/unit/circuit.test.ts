import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addComponent, checkCircuit, connectionSteps, circuitSchema, connect, disconnect, partCatalog, PART_CATALOG, removeComponent, type Circuit, type Ref } from "../../src/shared/index.js";

const uno = (): Circuit => ({
  format: "meknovia.circuit/1",
  board: "arduino-uno",
  components: [
    { id: "uno", type: "arduino-uno", label: "Arduino Uno", props: {}, pins: ["D13", "D2", "5V", "GND"].map((n) => ({ id: n, name: n })) },
  ],
  nets: [],
  notes: "",
});

const def = (t: string) => PART_CATALOG.find((d) => d.type === t)!;
const add = (c: Circuit, t: string) => addComponent(c, def(t));

describe("circuit editing", () => {
  it("wires an LED with a resistor and infers the nets", () => {
    let c = uno();
    const led = add(c, "led"); c = led.circuit;
    const r = add(c, "resistor"); c = r.circuit;
    c = connect(c, { component: "uno", pin: "D13" }, { component: r.id, pin: "A" });
    c = connect(c, { component: r.id, pin: "B" }, { component: led.id, pin: "A" });
    c = connect(c, { component: led.id, pin: "K" }, { component: "uno", pin: "GND" });
    expect(c.nets).toHaveLength(3);
    expect(c.nets.find((n) => n.mcuPin === "D13")?.kind).toBe("signal");
    expect(c.nets.find((n) => n.kind === "ground")?.name).toBe("GND");
    expect(circuitSchema.safeParse(c).success).toBe(true);
    expect(checkCircuit(c).filter((i) => i.severity !== "info")).toEqual([]);
  });

  it("warns about an LED with no resistor, a short, an unpowered module and a motor on a pin", () => {
    let c = uno();
    const led = add(c, "led"); c = led.circuit;
    c = connect(c, { component: "uno", pin: "D13" }, { component: led.id, pin: "A" });
    c = connect(c, { component: led.id, pin: "K" }, { component: "uno", pin: "GND" });
    expect(checkCircuit(c).some((i) => i.id === `led-r:${led.id}`)).toBe(true);

    c = connect(c, { component: "uno", pin: "5V" }, { component: "uno", pin: "GND" });
    expect(checkCircuit(c).some((i) => i.id.startsWith("short:") && i.severity === "error")).toBe(true);

    const dht = add(c, "dht22"); c = dht.circuit;
    c = connect(c, { component: dht.id, pin: "DATA" }, { component: "uno", pin: "D2" });
    expect(checkCircuit(c).filter((i) => i.id.startsWith("unpowered:")).map((i) => i.message).join()).toContain("VCC");

    const m = add(c, "dc-motor"); c = m.circuit;
    c = connect(c, { component: m.id, pin: "A" }, { component: "uno", pin: "D2" });
    expect(checkCircuit(c).some((i) => i.id === `motor:${m.id}`)).toBe(true);
  });

  it("reports hand-edited documents with dangling references", () => {
    const c = uno();
    c.nets.push({ id: "n1", name: "x", kind: "signal", mcuPin: null, connections: [{ component: "uno", pin: "D13" }, { component: "ghost", pin: "A" }] });
    c.nets.push({ id: "n2", name: "y", kind: "signal", mcuPin: null, connections: [{ component: "uno", pin: "D13" }, { component: "uno", pin: "nope" }] });
    const ids = checkCircuit(c).map((i) => i.id);
    expect(ids.some((i) => i.startsWith("ref:"))).toBe(true);
    expect(ids.some((i) => i.startsWith("pin:"))).toBe(true);
    expect(ids).toContain("dup:uno.D13");
  });

  it("built-in parts win over plugin parts with the same type", () => {
    const cat = partCatalog([{ type: "led", label: "Fake LED", category: "output", pins: [] }, { type: "x-sensor", label: "X", category: "module", pins: [{ id: "S", name: "S" }] }]);
    expect(cat.find((d) => d.type === "led")?.label).toBe("LED");
    expect(cat.some((d) => d.type === "x-sensor")).toBe(true);
  });
});

/** Random edit sequences. */
type Op = { k: "add"; t: number } | { k: "connect"; a: number; b: number } | { k: "disconnect"; a: number } | { k: "remove"; a: number };
const opArb = fc.oneof(
  fc.record({ k: fc.constant("add" as const), t: fc.nat(PART_CATALOG.length - 1) }),
  fc.record({ k: fc.constant("connect" as const), a: fc.nat(200), b: fc.nat(200) }),
  fc.record({ k: fc.constant("disconnect" as const), a: fc.nat(200) }),
  fc.record({ k: fc.constant("remove" as const), a: fc.nat(50) }),
);

function pins(c: Circuit): Ref[] {
  return c.components.flatMap((x) => x.pins.map((p) => ({ component: x.id, pin: p.id })));
}
function run(ops: Op[]): Circuit {
  let c = uno();
  for (const op of ops) {
    const all = pins(c);
    if (op.k === "add") {
      if (c.components.length < 12) c = addComponent(c, PART_CATALOG[op.t]!).circuit;
    } else if (all.length) {
      if (op.k === "connect") c = connect(c, all[op.a % all.length]!, all[op.b % all.length]!);
      else if (op.k === "disconnect") c = disconnect(c, all[op.a % all.length]!);
      else if (c.components.length > 1) c = removeComponent(c, c.components[1 + (op.a % (c.components.length - 1))]!.id);
    }
  }
  return c;
}

describe("circuit editing properties", () => {
  it("any edit sequence keeps the document valid: schema ok, nets of 2+, each pin in at most one net, no dangling refs", () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 60 }), (ops) => {
        const c = run(ops);
        expect(circuitSchema.safeParse(c).success).toBe(true);
        const seen = new Set<string>();
        for (const n of c.nets) {
          expect(n.connections.length).toBeGreaterThanOrEqual(2);
          for (const r of n.connections) {
            const key = `${r.component}.${r.pin}`;
            expect(seen.has(key)).toBe(false);
            seen.add(key);
          }
        }
        const ids = checkCircuit(c).map((i) => i.id);
        expect(ids.filter((i) => i.startsWith("ref:") || i.startsWith("pin:") || i.startsWith("dup:"))).toEqual([]);
      }),
      { numRuns: 200 },
    );
  });

  it("connect is symmetric and idempotent; disconnect undoes a lone connection", () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 30 }), fc.nat(200), fc.nat(200), (ops, i, j) => {
        const c = run(ops);
        const all = pins(c);
        const a = all[i % all.length]!, b = all[j % all.length]!;
        const sig = (x: Circuit) => JSON.stringify(x.nets.map((n) => n.connections.map((r) => `${r.component}.${r.pin}`).sort()).map((l) => l.join("|")).sort());
        expect(sig(connect(c, a, b))).toBe(sig(connect(c, b, a)));
        expect(sig(connect(connect(c, a, b), a, b))).toBe(sig(connect(c, a, b)));
      }),
      { numRuns: 200 },
    );
    let c = uno();
    const l = add(c, "led"); c = l.circuit;
    const wired = connect(c, { component: "uno", pin: "D13" }, { component: l.id, pin: "A" });
    expect(disconnect(wired, { component: l.id, pin: "A" }).nets).toEqual([]);
  });
});

describe("series resistor rule", () => {
  it("a resistor with both ends on the LED's wire does not count", () => {
    let c = uno();
    const led = add(c, "led"); c = led.circuit;
    const r = add(c, "resistor"); c = r.circuit;
    c = connect(c, { component: "uno", pin: "D13" }, { component: led.id, pin: "A" });
    c = connect(c, { component: r.id, pin: "A" }, { component: led.id, pin: "A" });
    c = connect(c, { component: r.id, pin: "B" }, { component: led.id, pin: "A" });
    c = connect(c, { component: led.id, pin: "K" }, { component: "uno", pin: "GND" });
    const ids = checkCircuit(c).map((i) => i.id);
    expect(ids).toContain(`led-r:${led.id}`);
    expect(ids).toContain(`r-shorted:${r.id}`);
  });
});

describe("connection steps", () => {
  it("lists ground first, then power, then signals, in plain words", () => {
    let c = uno();
    const dht = add(c, "dht22"); c = dht.circuit;
    c = connect(c, { component: dht.id, pin: "DATA" }, { component: "uno", pin: "D2" });
    c = connect(c, { component: dht.id, pin: "VCC" }, { component: "uno", pin: "5V" });
    c = connect(c, { component: dht.id, pin: "GND" }, { component: "uno", pin: "GND" });
    const steps = connectionSteps(c, dht.id);
    expect(steps.map((s) => s.pin.id)).toEqual(["GND", "VCC", "DATA"]);
    expect(steps[0]!.text).toBe("Connect GND to Arduino Uno pin GND.");
    expect(connectionSteps(c, "ghost")).toEqual([]);
    expect(connectionSteps(c, "uno").length).toBe(3);
  });
});
