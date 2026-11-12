import { HARDWARE_TARGETS, type ResearchReport } from "@meknovia/shared";
import type { ProjectDoc } from "../projects/project.repository.js";

/** Component models the client's 3D library can render (keep in sync with src/client/features/cad/library.ts). */
export const MODEL_KEYS = [
  "arduino-uno", "arduino-nano", "esp32-devkit", "rpi-pico", "breadboard-half", "breadboard-full",
  "led-5mm", "resistor", "capacitor-electrolytic", "push-button", "potentiometer", "buzzer",
  "servo-sg90", "dc-motor", "battery-aa-holder", "battery-9v", "lipo-cell", "oled-128x64",
  "lcd-16x2", "ultrasonic-hcsr04", "sensor-module", "relay-module", "pcb-generic", "usb-cable", "jumper-wire",
] as const;

export function kitSystemPrompt(): string {
  return `You are MEKNOVIA's engineering agent. You produce the initial project files for a real, physically buildable hardware project.

Hard rules:
- Never invent prices, suppliers, stock levels, or test results. The price list contains NO prices: prices come only from real supplier lookups later.
- Prefer common, cheap, widely available parts. Keep the design low-voltage (≤12 V DC) unless the brief clearly requires otherwise, and call out every hazard.
- Firmware must be real, complete, compilable Arduino C++ for the chosen board. It will be compiled with arduino-cli; no pseudo-code, no placeholders like "// your code here". Use only the Arduino core (no third-party libraries) unless essential; list any library you use.
- If something is uncertain (exact part values, dimensions), say so in the README instead of presenting it as fact.
- Respond with ONE JSON object only, no prose around it.`;
}

export function kitUserPrompt(project: ProjectDoc, research: ResearchReport | null, assetNames: string[]): string {
  const targets = HARDWARE_TARGETS.map((t) => `${t.id} (${t.name}; compile ${t.compile.supported ? "yes" : "no"}, simulate ${t.simulate.supported ? "yes" : "no"})`).join("; ");
  return `Project: ${project.title}
Type: ${project.type}
Brief: ${project.description}
${project.budget ? `Budget: ${project.budget} ${project.currency ?? ""}` : ""}
${research?.whatItIs ? `Research summary: ${research.whatItIs}\nProposed approach: ${research.proposedApproach ?? "n/a"}` : "No research yet."}
${assetNames.length ? `User uploaded: ${assetNames.join(", ")}` : ""}

Board targets (choose one; strongly prefer a target with compile=yes and simulate=yes when the project fits it): ${targets}

Return JSON with exactly these keys:
{
  "readme": "Markdown project specification: Overview, How it works (for a beginner), Requirements, Safety notes, Bill of materials summary (no prices), Wiring (pin by pin), Assembly steps (numbered), Firmware notes, Flashing instructions for the chosen board, Testing checklist, Known unknowns.",
  "priceList": { "format": "meknovia.price-list/1", "currency": "USD", "items": [ { "id": "led1", "name": "Red LED 5mm", "category": "component|tool|material", "quantity": 1, "specs": "precise search keywords, e.g. 'LED red 5mm through hole 20mA'", "usedBy": ["led1"], "offers": [], "selectedOffer": null, "userUnitPrice": null, "owned": false, "notes": "" } ], "sourcedAt": null, "sourcingNote": null },
  "circuit": { "format": "meknovia.circuit/1", "board": "<target id or null>", "components": [ { "id": "mcu", "type": "arduino-uno", "label": "Arduino Uno", "pins": [ { "id": "D13", "name": "D13" }, { "id": "GND", "name": "GND" }, { "id": "5V", "name": "5V" } ], "props": {} } ], "nets": [ { "id": "n1", "name": "LED drive", "kind": "signal|power|ground|data", "mcuPin": "D13 or null", "connections": [ { "component": "mcu", "pin": "D13" }, { "component": "r1", "pin": "1" } ] } ], "notes": "" },
  "assembly": { "format": "meknovia.assembly/1", "units": "mm", "enclosure": { "width": 90, "depth": 70, "height": 40, "wall": 2, "lidHeight": 3, "holes": [ { "face": "front|back|left|right|top", "u": 0, "v": 0, "diameter": 5, "label": "LED" } ] }, "parts": [ { "id": "mcu", "model": "<one of: ${MODEL_KEYS.join(", ")}>", "label": "Arduino Uno", "position": [0, 0, 0], "rotation": [0, 0, 0], "params": {} } ] },
  "firmware": { "target": "<target id>", "code": "complete .ino source", "libraries": [] },
  "tests": "Markdown test plan: numbered tests with procedure, expected result, and what to measure. Mark which ones the simulator can check and which need real hardware."
}

Circuit rules: every net has ≥2 connections; every connection references a declared component id and one of its pin ids; the MCU's component type is the target id; use mcuPin on nets driven by an MCU pin. Assembly: positions in mm, origin at the enclosure floor center, +Y up; part ids should match circuit component ids where they are the same physical part.`;
}
