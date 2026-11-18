import type { Circuit } from "./schemas/index.js";

/**
 * Circuit editing and rule checks. Pure functions over the stored
 * `meknovia.circuit/1` document, used by the client editor and by tests.
 *
 * `checkCircuit` applies simple wiring rules. It is NOT a simulation: it cannot
 * tell whether a design works, only point out common mistakes.
 */

export type PartPin = { id: string; name: string };
export type PartDef = {
  type: string;
  label: string;
  category: "passive" | "output" | "input" | "module" | "power";
  pins: PartPin[];
  /** Where a beginner would get one, shown in the palette. */
  note?: string;
  /** Set for parts that come from a plugin. */
  source?: string;
  /** Datasheets, for parts from plugins. */
  docs?: { title: string; url: string }[];
};

const p = (...names: string[]): PartPin[] => names.map((n) => ({ id: n, name: n }));

/** Built-in parts. Plugins can contribute more through `partCatalog(extra)`. */
export const PART_CATALOG: readonly PartDef[] = [
  { type: "resistor", label: "Resistor", category: "passive", pins: p("A", "B") },
  { type: "capacitor", label: "Capacitor", category: "passive", pins: p("+", "-") },
  { type: "led", label: "LED", category: "output", pins: p("A", "K"), note: "A = anode (long leg), K = cathode" },
  { type: "buzzer", label: "Buzzer", category: "output", pins: p("+", "-") },
  { type: "dc-motor", label: "DC motor", category: "output", pins: p("A", "B") },
  { type: "servo", label: "Servo", category: "output", pins: p("SIG", "VCC", "GND") },
  { type: "relay-module", label: "Relay module", category: "module", pins: p("VCC", "IN", "GND") },
  { type: "button", label: "Push button", category: "input", pins: p("1", "2") },
  { type: "potentiometer", label: "Potentiometer", category: "input", pins: p("1", "W", "2") },
  { type: "ldr", label: "Light sensor (LDR)", category: "input", pins: p("A", "B") },
  { type: "dht22", label: "DHT22 temperature/humidity", category: "module", pins: p("VCC", "DATA", "GND") },
  { type: "hc-sr04", label: "Ultrasonic distance (HC-SR04)", category: "module", pins: p("VCC", "TRIG", "ECHO", "GND") },
  { type: "oled-i2c", label: "OLED display (I2C)", category: "module", pins: p("VCC", "GND", "SCL", "SDA") },
  { type: "battery", label: "Battery", category: "power", pins: p("+", "-") },
];

export function partCatalog(extra: readonly PartDef[] = []): PartDef[] {
  const byType = new Map<string, PartDef>();
  for (const d of [...PART_CATALOG, ...extra]) if (!byType.has(d.type)) byType.set(d.type, d); // built-ins win
  return [...byType.values()];
}

export type Ref = { component: string; pin: string };
type PinRole = "power" | "ground" | "data" | "signal";

const POWER = /^(vcc|vin|vdd|5v|3v3|3\.3v|v\+)$/i;
const GROUND = /^(gnd|vss|ground)$/i;
const DATA = /^(sda|scl|mosi|miso|sck|tx|rx|data)$/i;

/** What a pin is for, judged from its name (and + / - on a battery). */
export function pinRole(circuit: Circuit, ref: Ref): PinRole {
  const comp = circuit.components.find((c) => c.id === ref.component);
  const name = (comp?.pins.find((x) => x.id === ref.pin)?.name || ref.pin).trim();
  if (comp?.type === "battery") return name === "+" ? "power" : name === "-" ? "ground" : "signal";
  if (POWER.test(name)) return "power";
  if (GROUND.test(name)) return "ground";
  if (DATA.test(name)) return "data";
  return "signal";
}

function boardOf(c: Circuit) {
  return c.board ? c.components.find((x) => x.type === c.board) : undefined;
}

type Net = Circuit["nets"][number];

function netKind(c: Circuit, conns: Ref[]): Net["kind"] {
  const roles = new Set(conns.map((r) => pinRole(c, r)));
  if (roles.has("power")) return "power";
  if (roles.has("ground")) return "ground";
  if (roles.has("data")) return "data";
  return "signal";
}

function boardPin(c: Circuit, conns: Ref[]): string | null {
  const b = boardOf(c);
  if (!b) return null;
  const r = conns.find((x) => x.component === b.id && pinRole(c, x) !== "power" && pinRole(c, x) !== "ground");
  return r ? r.pin : null;
}

const same = (a: Ref, b: Ref) => a.component === b.component && a.pin === b.pin;
const netOf = (c: Circuit, r: Ref) => c.nets.find((n) => n.connections.some((x) => same(x, r)));

function uniqueId(base: string, taken: Set<string>): string {
  const clean = base.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "part";
  let i = 1;
  while (taken.has(`${clean}${i}`)) i++;
  return `${clean}${i}`;
}

export function addComponent(c: Circuit, def: PartDef, position?: { x: number; y: number }): { circuit: Circuit; id: string } {
  if (c.components.length >= 80) throw new Error("A circuit can have at most 80 parts.");
  const id = uniqueId(def.type, new Set(c.components.map((x) => x.id)));
  const comp: Circuit["components"][number] = { id, type: def.type, label: def.label, pins: def.pins.map((x) => ({ ...x })), props: {}, ...(position ? { position } : {}) };
  return { circuit: { ...c, components: [...c.components, comp] }, id };
}

export function removeComponent(c: Circuit, id: string): Circuit {
  const nets = c.nets
    .map((n) => ({ ...n, connections: n.connections.filter((x) => x.component !== id) }))
    .filter((n) => n.connections.length >= 2);
  return { ...c, components: c.components.filter((x) => x.id !== id), nets };
}

export function moveComponent(c: Circuit, id: string, position: { x: number; y: number }): Circuit {
  return { ...c, components: c.components.map((x) => (x.id === id ? { ...x, position } : x)) };
}

/** Wire two pins together. Merges nets when both pins are already wired. */
export function connect(c: Circuit, a: Ref, b: Ref): Circuit {
  if (same(a, b)) return c;
  const has = (r: Ref) => c.components.find((x) => x.id === r.component)?.pins.some((x) => x.id === r.pin);
  if (!has(a) || !has(b)) return c;
  const na = netOf(c, a);
  const nb = netOf(c, b);
  if (na && na === nb) return c;
  const build = (base: Net | undefined, conns: Ref[], id: string): Net => {
    const kind = netKind(c, conns);
    const mcuPin = boardPin(c, conns);
    const name = base?.name || (kind === "ground" ? "GND" : kind === "power" ? "VCC" : mcuPin ?? id);
    return { id, name, kind, mcuPin, connections: conns };
  };
  if (na && nb) {
    const conns = [...na.connections, ...nb.connections.filter((x) => !na.connections.some((y) => same(x, y)))];
    const merged = build(na, conns, na.id);
    return { ...c, nets: c.nets.filter((n) => n !== nb).map((n) => (n === na ? merged : n)) };
  }
  const existing = na ?? nb;
  if (existing) {
    const add = na ? b : a;
    const merged = build(existing, [...existing.connections, add], existing.id);
    return { ...c, nets: c.nets.map((n) => (n === existing ? merged : n)) };
  }
  const id = uniqueId("net", new Set(c.nets.map((n) => n.id)));
  return { ...c, nets: [...c.nets, build(undefined, [a, b], id)] };
}

/** Remove one pin from its net. A net left with fewer than two pins disappears. */
export function disconnect(c: Circuit, ref: Ref): Circuit {
  const n = netOf(c, ref);
  if (!n) return c;
  const rest = n.connections.filter((x) => !same(x, ref));
  if (rest.length < 2) return { ...c, nets: c.nets.filter((x) => x !== n) };
  return { ...c, nets: c.nets.map((x) => (x === n ? { ...x, connections: rest, mcuPin: boardPin(c, rest) ?? null } : x)) };
}

export type CircuitIssue = {
  id: string;
  severity: "error" | "warning" | "info";
  message: string;
  /** Component ids to highlight. */
  components: string[];
};

/** Common wiring mistakes. Rule-based: it says nothing about whether the design works. */
export function checkCircuit(c: Circuit): CircuitIssue[] {
  const out: CircuitIssue[] = [];
  const comps = new Map(c.components.map((x) => [x.id, x]));
  const label = (id: string) => comps.get(id)?.label || id;

  // Dangling references.
  for (const n of c.nets)
    for (const r of n.connections) {
      const comp = comps.get(r.component);
      if (!comp) out.push({ id: `ref:${n.id}:${r.component}`, severity: "error", message: `Wire "${n.name}" refers to a part that does not exist (${r.component}).`, components: [] });
      else if (!comp.pins.some((x) => x.id === r.pin))
        out.push({ id: `pin:${n.id}:${r.component}.${r.pin}`, severity: "error", message: `Wire "${n.name}" refers to a pin that does not exist (${label(r.component)} ${r.pin}).`, components: [r.component] });
    }

  // A pin in two nets means those nets are really one.
  const seen = new Map<string, Net>();
  for (const n of c.nets)
    for (const r of n.connections) {
      const key = `${r.component}.${r.pin}`;
      const other = seen.get(key);
      if (other && other !== n)
        out.push({ id: `dup:${key}`, severity: "error", message: `${label(r.component)} pin ${r.pin} is in both "${other.name}" and "${n.name}". They are electrically one wire; merge them.`, components: [r.component] });
      seen.set(key, n);
    }

  // Power joined to ground.
  for (const n of c.nets) {
    const roles = new Set(n.connections.map((r) => pinRole(c, r)));
    if (roles.has("power") && roles.has("ground")) {
      const parts = [...new Set(n.connections.map((r) => r.component))];
      out.push({ id: `short:${n.id}`, severity: "error", message: `Short circuit: "${n.name}" joins a power pin to a ground pin.`, components: parts });
    }
  }

  // The same board pin driving two different wires.
  const byMcu = new Map<string, Net>();
  for (const n of c.nets) {
    if (!n.mcuPin) continue;
    const other = byMcu.get(n.mcuPin);
    if (other && other !== n) out.push({ id: `mcu:${n.mcuPin}`, severity: "warning", message: `Board pin ${n.mcuPin} is used by two wires ("${other.name}" and "${n.name}").`, components: [] });
    byMcu.set(n.mcuPin, n);
  }

  const wired = new Set(c.nets.flatMap((n) => n.connections.map((r) => `${r.component}.${r.pin}`)));
  const board = boardOf(c);
  for (const comp of c.components) {
    if (comp === board) continue;
    if (!comp.pins.some((x) => wired.has(`${comp.id}.${x.id}`))) {
      out.push({ id: `float:${comp.id}`, severity: "info", message: `${comp.label || comp.id} is not connected to anything yet.`, components: [comp.id] });
      continue;
    }
    for (const pin of comp.pins) {
      const role = pinRole(c, { component: comp.id, pin: pin.id });
      if ((role === "power" || role === "ground") && !wired.has(`${comp.id}.${pin.id}`))
        out.push({ id: `unpowered:${comp.id}.${pin.id}`, severity: "warning", message: `${comp.label || comp.id}: ${pin.name || pin.id} is not connected, so the part will not work.`, components: [comp.id] });
    }
  }

  // A resistor with both ends on one wire does nothing.
  for (const r of c.components.filter((x) => x.type === "resistor")) {
    const nets = r.pins.map((pin) => netOf(c, { component: r.id, pin: pin.id }));
    if (nets.length === 2 && nets[0] && nets[0] === nets[1])
      out.push({ id: `r-shorted:${r.id}`, severity: "warning", message: `${r.label || r.id} has both ends on the same wire, so it does nothing.`, components: [r.id] });
  }

  // LED without a resistor in series on either side. In series means the resistor's two ends are on different wires.
  const inSeries = (n: Net) =>
    n.connections.some((r) => {
      const comp = comps.get(r.component);
      if (comp?.type !== "resistor") return false;
      const ends = comp.pins.map((pin) => netOf(c, { component: comp.id, pin: pin.id }));
      return ends.length === 2 && !!ends[0] && !!ends[1] && ends[0] !== ends[1];
    });
  for (const led of c.components.filter((x) => x.type === "led")) {
    const nets = ["A", "K"].map((pin) => netOf(c, { component: led.id, pin })).filter((n): n is Net => !!n);
    if (nets.length < 2) continue; // still being wired
    if (!nets.some(inSeries)) out.push({ id: `led-r:${led.id}`, severity: "warning", message: `${led.label || led.id} has no series resistor on either side. Too much current can burn out the LED or the pin.`, components: [led.id] });
  }

  // Loads that need more current than a board pin can give.
  for (const comp of c.components.filter((x) => x.type === "dc-motor")) {
    for (const pin of comp.pins) {
      const n = netOf(c, { component: comp.id, pin: pin.id });
      if (n?.mcuPin) out.push({ id: `motor:${comp.id}`, severity: "warning", message: `${comp.label || comp.id} is wired straight to board pin ${n.mcuPin}. A motor needs far more current than a pin can supply; use a transistor or motor driver.`, components: [comp.id] });
    }
  }
  return out;
}

export type ConnectionStep = {
  /** This part's pin. */
  pin: { id: string; name: string };
  /** What it connects to, as readable text, e.g. 'Arduino Uno pin D13'. */
  to: string[];
  netKind: "power" | "ground" | "signal" | "data";
  netName: string;
  text: string;
};

/**
 * Plain-language wiring steps for one part, from the circuit's nets.
 * Ground first, then power, then signals: the order a beginner should wire in.
 */
export function connectionSteps(c: Circuit, componentId: string): ConnectionStep[] {
  const comp = c.components.find((x) => x.id === componentId);
  if (!comp) return [];
  const name = (r: Ref) => {
    const k = c.components.find((x) => x.id === r.component);
    return `${k?.label || r.component} pin ${k?.pins.find((p) => p.id === r.pin)?.name || r.pin}`;
  };
  const order = { ground: 0, power: 1, signal: 2, data: 3 } as const;
  const steps: ConnectionStep[] = [];
  for (const pin of comp.pins) {
    const net = netOf(c, { component: comp.id, pin: pin.id });
    if (!net) continue;
    const others = net.connections.filter((r) => !(r.component === comp.id && r.pin === pin.id));
    if (others.length === 0) continue;
    const to = others.map(name);
    const label = pin.name || pin.id;
    const kind = netKind(c, net.connections);
    steps.push({ pin, to, netKind: kind, netName: net.name, text: `Connect ${label} to ${to.join(" and ")}${net.mcuPin && !to.some((t) => t.includes(net.mcuPin!)) ? ` (board pin ${net.mcuPin})` : ""}.` });
  }
  return steps.sort((a, b) => order[a.netKind] - order[b.netKind]);
}
