import * as THREE from "three";
import type { Assembly, PartShape } from "@meknovia/shared";

/**
 * Parametric component models (mm, +Y up, origin at the part's base center).
 * These are representative shapes for layout and inspection, not exact CAD:
 * the viewer labels them as such. Keep keys in sync with MODEL_KEYS on the server.
 */

const mat = (color: number | string, opts: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.1, ...opts });
const M = {
  pcbBlue: mat(0x0f5c8a), pcbGreen: mat(0x0c6b3a), pcbBlack: mat(0x1a1d22), pcbPurple: mat(0x4b2a7a),
  header: mat(0x15171b), pin: mat(0xd4af37, { metalness: 0.8, roughness: 0.3 }), metal: mat(0xb8bcc4, { metalness: 0.9, roughness: 0.25 }),
  chip: mat(0x111111, { roughness: 0.4 }), white: mat(0xf2f2f2), plastic: mat(0x2b2f36), usb: mat(0xc0c4cc, { metalness: 0.85, roughness: 0.3 }),
  resistor: mat(0xd9c7a1), servo: mat(0x1b4fbf), copper: mat(0xb87333, { metalness: 0.7 }), screen: mat(0x0a1630, { emissive: 0x0b1f4a, emissiveIntensity: 0.6 }),
};

function box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y + h / 2, z);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
function cyl(r: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0, seg = 24) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), m);
  mesh.position.set(x, y + h / 2, z);
  mesh.castShadow = true;
  return mesh;
}
function headerRow(n: number, x: number, z: number, y: number, alongX = true) {
  const g = new THREE.Group();
  const len = n * 2.54;
  g.add(alongX ? box(len, 8.5, 2.5, M.header, x, y, z) : box(2.5, 8.5, len, M.header, x, y, z));
  return g;
}
function pcb(w: number, d: number, m: THREE.Material, t = 1.6) {
  return box(w, t, d, m);
}

const LED_COLORS: Record<string, number> = { red: 0xff3b30, green: 0x30d158, blue: 0x0a84ff, yellow: 0xffd60a, white: 0xf5f5f5 };

type Builder = (params: Record<string, string | number>) => THREE.Group;

export const LIBRARY: Record<string, { name: string; size: string; build: Builder }> = {
  "arduino-uno": {
    name: "Arduino Uno R3", size: "68.6 × 53.4 mm",
    build: () => {
      const g = new THREE.Group();
      g.add(pcb(68.6, 53.4, M.pcbBlue));
      g.add(box(16, 11, 12, M.usb, -28, 1.6, 15)); // USB-B
      g.add(box(13.5, 11, 9, M.plastic, -29, 1.6, -18)); // barrel jack
      g.add(box(35, 3.5, 9, M.chip, 8, 1.6, 2)); // ATmega328P
      g.add(headerRow(10, 8, -24.6, 1.6), headerRow(8, 22, -24.6, 1.6));
      g.add(headerRow(8, 4, 24.6, 1.6), headerRow(6, 22, 24.6, 1.6));
      return g;
    },
  },
  "arduino-nano": {
    name: "Arduino Nano", size: "45 × 18 mm",
    build: () => {
      const g = new THREE.Group();
      g.add(pcb(45, 18, M.pcbBlue));
      g.add(box(8, 4, 7.5, M.usb, -19, 1.6, 0), box(7, 1.2, 7, M.chip, 4, 1.6, 0));
      g.add(headerRow(15, 0, 7.6, -8.5), headerRow(15, 0, -7.6, -8.5));
      return g;
    },
  },
  "esp32-devkit": {
    name: "ESP32 DevKit", size: "55 × 28 mm",
    build: () => {
      const g = new THREE.Group();
      g.add(pcb(55, 28, M.pcbBlack));
      g.add(box(18, 3.2, 25.5, M.metal, 14, 1.6, 0)); // RF shield
      g.add(box(6, 0.4, 15, M.pcbBlack, 25, 4.8, 0));
      g.add(box(8, 3, 7.5, M.usb, -25, 1.6, 0));
      g.add(headerRow(19, 0, 12.7, -8.5), headerRow(19, 0, -12.7, -8.5));
      return g;
    },
  },
  "rpi-pico": {
    name: "Raspberry Pi Pico", size: "51 × 21 mm",
    build: () => {
      const g = new THREE.Group();
      g.add(pcb(51, 21, M.pcbGreen));
      g.add(box(7, 1, 7, M.chip, 0, 1.6, 0), box(8, 2.6, 6, M.usb, -23, 1.6, 0));
      return g;
    },
  },
  "breadboard-half": {
    name: "Half-size breadboard", size: "82 × 55 mm",
    build: () => breadboard(82, 55),
  },
  "breadboard-full": {
    name: "Full-size breadboard", size: "165 × 55 mm",
    build: () => breadboard(165, 55),
  },
  "led-5mm": {
    name: "LED 5 mm", size: "Ø5 × 8.6 mm",
    build: (p) => {
      const color = LED_COLORS[String(p.color ?? "red")] ?? LED_COLORS.red!;
      const lens = new THREE.MeshPhysicalMaterial({ color, transmission: 0.4, roughness: 0.15, emissive: color, emissiveIntensity: Number(p.on ?? 0) ? 2 : 0.15 });
      const g = new THREE.Group();
      g.add(cyl(2.9, 1, lens), cyl(2.5, 6, lens, 0, 1));
      const dome = new THREE.Mesh(new THREE.SphereGeometry(2.5, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), lens);
      dome.position.y = 7;
      g.add(dome, box(0.5, 6, 0.5, M.metal, -1.27, -6, 0), box(0.5, 7, 0.5, M.metal, 1.27, -7, 0));
      g.userData.emissive = lens;
      return g;
    },
  },
  resistor: {
    name: "Resistor (¼ W)", size: "6.3 × Ø2.4 mm",
    build: () => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(1.2, 4, 6, 16), M.resistor);
      body.rotation.z = Math.PI / 2;
      body.position.y = 1.2;
      g.add(body);
      [0xa0522d, 0x111111, 0xff8c00, 0xd4af37].forEach((c, i) => {
        const band = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 0.5, 16), mat(c));
        band.rotation.z = Math.PI / 2;
        band.position.set(-1.6 + i * 1.1, 1.2, 0);
        g.add(band);
      });
      const lead = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 14, 8), M.metal);
      lead.rotation.z = Math.PI / 2;
      lead.position.y = 1.2;
      g.add(lead);
      return g;
    },
  },
  "capacitor-electrolytic": {
    name: "Electrolytic capacitor", size: "Ø6.3 × 11 mm",
    build: () => {
      const g = new THREE.Group();
      g.add(cyl(3.15, 11, mat(0x1d3b8a)), cyl(3.16, 11, mat(0x9fb3d9, { transparent: true, opacity: 0 })));
      g.add(box(0.8, 11.05, 1.6, mat(0xc8d2e6), 2.9, 0, 0));
      return g;
    },
  },
  "push-button": {
    name: "Tactile push button", size: "6 × 6 mm",
    build: () => {
      const g = new THREE.Group();
      g.add(box(6, 3.5, 6, M.metal), cyl(1.75, 1.5, M.chip, 0, 3.5));
      return g;
    },
  },
  potentiometer: {
    name: "Potentiometer", size: "Ø16 mm",
    build: () => {
      const g = new THREE.Group();
      g.add(cyl(8, 7, M.metal), cyl(3.5, 8, M.metal, 0, 7), cyl(3, 10, mat(0x222222), 0, 15));
      return g;
    },
  },
  buzzer: {
    name: "Piezo buzzer", size: "Ø12 × 9.5 mm",
    build: () => {
      const g = new THREE.Group();
      g.add(cyl(6, 9.5, M.chip), cyl(1, 0.2, M.plastic, 0, 9.5));
      return g;
    },
  },
  "servo-sg90": {
    name: "SG90 micro servo", size: "23 × 12.2 × 29 mm",
    build: () => {
      const g = new THREE.Group();
      g.add(box(23, 22.5, 12.2, M.servo), box(32, 2.5, 12.2, M.servo, 0, 16, 0), cyl(2.4, 4, M.white, 6, 22.5, 0));
      const horn = box(20, 1.5, 5, M.white, 6, 26.5, 0);
      g.add(horn);
      g.userData.horn = horn;
      return g;
    },
  },
  "dc-motor": {
    name: "DC motor (130 size)", size: "Ø20 × 25 mm",
    build: () => {
      const g = new THREE.Group();
      const body = cyl(10, 25, M.metal);
      body.rotation.z = Math.PI / 2;
      body.position.set(0, 10, 0);
      g.add(body);
      const shaft = cyl(1, 8, M.metal);
      shaft.rotation.z = Math.PI / 2;
      shaft.position.set(16, 10, 0);
      g.add(shaft);
      return g;
    },
  },
  "battery-aa-holder": {
    name: "2×AA battery holder", size: "58 × 31 mm",
    build: () => {
      const g = new THREE.Group();
      g.add(box(58, 4, 31, M.plastic));
      for (const z of [-7.5, 7.5]) {
        const cell = cyl(7, 50, mat(0x2a2a2a));
        cell.rotation.z = Math.PI / 2;
        cell.position.set(0, 10, z);
        g.add(cell);
      }
      return g;
    },
  },
  "battery-9v": { name: "9 V battery", size: "48.5 × 26.5 × 17.5 mm", build: () => { const g = new THREE.Group(); g.add(box(26.5, 48.5, 17.5, mat(0x2b4c7e)), cyl(3, 3, M.metal, -6, 48.5, 0), cyl(3, 3, M.metal, 6, 48.5, 0)); return g; } },
  "lipo-cell": { name: "LiPo cell (1S)", size: "50 × 34 × 6 mm", build: () => { const g = new THREE.Group(); g.add(box(50, 6, 34, mat(0xa9b3c1, { metalness: 0.6 }))); return g; } },
  "oled-128x64": {
    name: "0.96\" OLED 128×64", size: "27 × 27 mm",
    build: () => {
      const g = new THREE.Group();
      g.add(pcb(27, 27, M.pcbBlue), box(26, 1.2, 15, M.screen, 0, 1.6, -1.5), headerRow(4, 0, 12, 1.6));
      return g;
    },
  },
  "lcd-16x2": {
    name: "16×2 character LCD", size: "80 × 36 mm",
    build: () => {
      const g = new THREE.Group();
      g.add(pcb(80, 36, M.pcbGreen), box(71, 7, 24, M.chip, 0, 1.6, 0), box(64, 0.5, 14, mat(0x4f7d2a, { emissive: 0x1f3a10, emissiveIntensity: 0.4 }), 0, 8.6, 0));
      return g;
    },
  },
  "ultrasonic-hcsr04": {
    name: "HC-SR04 ultrasonic sensor", size: "45 × 20 mm",
    build: () => {
      const g = new THREE.Group();
      g.add(pcb(45, 20, M.pcbBlue));
      for (const x of [-13, 13]) {
        const t = cyl(8, 12, M.metal);
        t.rotation.x = Math.PI / 2;
        t.position.set(x, 8, -6);
        g.add(t);
      }
      return g;
    },
  },
  "sensor-module": { name: "Sensor breakout module", size: "~32 × 14 mm", build: () => { const g = new THREE.Group(); g.add(pcb(32, 14, M.pcbBlue), box(6, 1.5, 6, M.chip, 6, 1.6, 0), headerRow(4, -10, 0, 1.6, false)); return g; } },
  "relay-module": { name: "5 V relay module", size: "50 × 26 mm", build: () => { const g = new THREE.Group(); g.add(pcb(50, 26, M.pcbBlue), box(19, 15.5, 15.5, M.servo, 4, 1.6, 0), box(10, 10, 15, mat(0x1e6fd9), -17, 1.6, 0)); return g; } },
  "pcb-generic": { name: "Prototype PCB", size: "parametric", build: (p) => { const g = new THREE.Group(); g.add(pcb(Number(p.width ?? 50), Number(p.depth ?? 30), M.pcbGreen)); return g; } },
  "usb-cable": { name: "USB cable (stub)", size: "—", build: () => { const g = new THREE.Group(); g.add(box(12, 6, 30, M.plastic)); return g; } },
  "jumper-wire": { name: "Jumper wire", size: "—", build: (p) => { const g = new THREE.Group(); g.add(box(Number(p.length ?? 30), 1.5, 1.5, mat(String(p.color ?? "#f97316")))); return g; } },
};

function breadboard(w: number, d: number): THREE.Group {
  const g = new THREE.Group();
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * 8);
  canvas.height = Math.round(d * 8);
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#f4f1e8";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#2a2a2a";
  const step = 2.54 * 8;
  for (let x = step; x < canvas.width - step / 2; x += step) {
    for (let y = step; y < canvas.height - step / 2; y += step) {
      if (Math.abs(y - canvas.height / 2) < step * 0.8) continue;
      ctx.fillRect(x - 4, y - 4, 8, 8);
    }
  }
  ctx.fillStyle = "#d33";
  ctx.fillRect(0, step * 0.4, canvas.width, 4);
  ctx.fillStyle = "#33c";
  ctx.fillRect(0, canvas.height - step * 0.4, canvas.width, 4);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const top = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 });
  const side = mat(0xf4f1e8);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, 9.5, d), [side, side, top, side, side, side]);
  mesh.position.y = 4.75;
  mesh.receiveShadow = true;
  g.add(mesh);
  return g;
}

const DEG = Math.PI / 180;

/** Geometry for one primitive described by the agent (or the user) in mm. */
function shapeMesh(s: PartShape): THREE.Mesh {
  const [a = 1, b = 1, c] = s.dims;
  let geo: THREE.BufferGeometry;
  switch (s.kind) {
    case "box":
      geo = new THREE.BoxGeometry(a, b, c ?? a);
      break;
    case "cylinder":
      geo = new THREE.CylinderGeometry(c ?? a, a, b, 32);
      break;
    case "cone":
      geo = new THREE.ConeGeometry(a, b, 32);
      break;
    case "sphere":
      geo = new THREE.SphereGeometry(a, 32, 16);
      break;
    case "torus":
      geo = new THREE.TorusGeometry(a, b, 16, 48);
      break;
  }
  const m = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ color: new THREE.Color(s.color), metalness: s.metalness, roughness: 0.9 - s.metalness * 0.6, transparent: s.opacity < 1, opacity: s.opacity }),
  );
  m.position.set(...s.position);
  m.rotation.set(s.rotation[0] * DEG, s.rotation[1] * DEG, s.rotation[2] * DEG);
  m.castShadow = true;
  m.receiveShadow = true;
  if (s.label) m.userData.label = s.label;
  return m;
}

export type PartSource = "shapes" | "library" | "size" | "unknown";
export const PART_SOURCE_LABELS: Record<PartSource, string> = {
  shapes: "described geometry",
  library: "built-in model",
  size: "bounding box (real size, no detail)",
  unknown: "placeholder: no geometry or size given",
};

/**
 * Geometry for any part, old or new. Order: geometry the agent described
 * from datasheets/measurements, then a built-in model shortcut, then a box
 * of the part's real size, and only then an unknown-size placeholder.
 * Never pretends: the source is reported so the UI can label it.
 */
type PartLike = Pick<Assembly["parts"][number], "model" | "params" | "shapes" | "size" | "color">;

/** Where a part's geometry will come from, without building it. */
export function partSource(part: PartLike): PartSource {
  if (part.shapes.length) return "shapes";
  if (part.model && LIBRARY[part.model]) return "library";
  return part.size ? "size" : "unknown";
}

export function buildPart(part: PartLike): { group: THREE.Group; source: PartSource } {
  if (part.shapes.length) {
    const g = new THREE.Group();
    for (const s of part.shapes) g.add(shapeMesh(s));
    return { group: g, source: "shapes" };
  }
  const entry = part.model ? LIBRARY[part.model] : undefined;
  if (entry) return { group: entry.build(part.params), source: "library" };
  const g = new THREE.Group();
  if (part.size) {
    const [w, h, d] = part.size;
    const m = box(w, h, d, mat(part.color ? new THREE.Color(part.color).getHex() : 0x8a94a6, { transparent: true, opacity: 0.85 }));
    g.add(m);
    return { group: g, source: "size" };
  }
  g.add(box(20, 10, 20, mat(0x667085, { transparent: true, opacity: 0.6 })));
  return { group: g, source: "unknown" };
}
