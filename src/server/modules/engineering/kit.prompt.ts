import type { ResearchReport } from "@meknovia/shared";
import type { ProjectDoc } from "../projects/project.repository.js";

/**
 * Optional shortcuts the client renders with detailed built-in models. Any
 * other part (old, rare, custom) is described with `shapes` from its real
 * dimensions. Keep in sync with src/client/features/cad/library.ts.
 */
export const MODEL_SHORTCUTS = [
  "arduino-uno", "arduino-nano", "esp32-devkit", "rpi-pico", "breadboard-half", "breadboard-full",
  "led-5mm", "resistor", "capacitor-electrolytic", "push-button", "potentiometer", "buzzer",
  "servo-sg90", "dc-motor", "battery-aa-holder", "battery-9v", "lipo-cell", "oled-128x64",
  "lcd-16x2", "ultrasonic-hcsr04", "sensor-module", "relay-module", "pcb-generic", "usb-cable", "jumper-wire",
] as const;

export function kitSystemPrompt(): string {
  return `You are MEKNOVIA's engineering agent. You produce the initial project files for a real, physically buildable hardware project.

Hard rules:
- Never invent prices, suppliers, stock levels, or test results. The price list contains NO prices: prices come only from real supplier lookups later.
- Work with the hardware the project actually involves. For reconstructions and restorations that may be old, obsolete or obscure parts (valves, discrete logic, 8051/6502/Z80/PIC systems, relays, mechanical parts). Don't swap them for modern parts unless the brief asks for that, and if you suggest a substitute, say so explicitly.
- For new inventions prefer common, widely available parts. Keep designs low-voltage (≤12 V DC) unless the brief clearly requires otherwise, and call out every hazard.
- If something is uncertain (exact part values, dimensions, pinouts), say so in the README instead of presenting it as fact.
- Firmware is configured in a separate step that verifies the toolchain; do NOT include firmware here.
- Respond with ONE JSON object only, no prose around it.`;
}

export function kitUserPrompt(project: ProjectDoc, research: ResearchReport | null, assetNames: string[]): string {
  return `Project: ${project.title}
Type: ${project.type}
Brief: ${project.description}
${project.budget ? `Budget: ${project.budget} ${project.currency ?? ""}` : ""}
${research?.whatItIs ? `Research summary: ${research.whatItIs}\nProposed approach: ${research.proposedApproach ?? "n/a"}` : "No research yet."}
${assetNames.length ? `User uploaded: ${assetNames.join(", ")}` : ""}

Return JSON with exactly these keys:
{
  "readme": "Markdown project specification: Overview, How it works (for a beginner), Requirements, Safety notes, Bill of materials summary (no prices), Wiring (pin by pin), Assembly steps (numbered), Testing checklist, Known unknowns.",
  "priceList": { "format": "meknovia.price-list/1", "currency": "USD", "items": [ { "id": "led1", "name": "Red LED 5mm", "category": "component|tool|material", "quantity": 1, "specs": "precise search keywords incl. manufacturer part number when known", "usedBy": ["led1"], "offers": [], "selectedOffer": null, "userUnitPrice": null, "owned": false, "notes": "" } ], "sourcedAt": null, "sourcingNote": null },
  "circuit": { "format": "meknovia.circuit/1", "board": "<type of the controlling component, or null if there is none>", "components": [ { "id": "u1", "type": "free text, e.g. 'AT89S52' or 'ECC83 triode'", "label": "…", "pins": [ { "id": "P1.0", "name": "P1.0" } ], "props": {} } ], "nets": [ { "id": "n1", "name": "…", "kind": "signal|power|ground|data", "mcuPin": "controller pin id driving this net, or null", "connections": [ { "component": "u1", "pin": "P1.0" }, { "component": "r1", "pin": "1" } ] } ], "notes": "" },
  "assembly": { "format": "meknovia.assembly/1", "units": "mm", "enclosure": { "width": 90, "depth": 70, "height": 40, "wall": 2, "lidHeight": 3, "holes": [ { "face": "front|back|left|right|top", "u": 0, "v": 0, "diameter": 5, "label": "LED" } ] } | null,
    "parts": [ { "id": "u1", "model": null, "label": "AT89S52 on 40-pin DIP socket", "position": [0, 0, 0], "rotation": [0, 0, 0], "size": [52, 6, 15], "dimensionsSource": "datasheet|measured|estimated",
      "shapes": [ { "kind": "box", "dims": [52, 4, 15], "position": [0, 2, 0], "rotation": [0, 0, 0], "color": "#1b1b1f", "metalness": 0.1, "label": "DIP-40 body" }, { "kind": "cylinder", "dims": [0.25, 3], "position": [-24, -1.5, 7.6], "color": "#c0c4cc", "metalness": 0.9, "label": "pin 1" } ] } ] },
  "tests": "Markdown test plan: numbered tests with procedure, expected result, and what to measure. Mark which ones need real hardware."
}

Circuit rules: every net has ≥2 connections; every connection references a declared component id and one of its pin ids; use mcuPin on nets driven by a controller pin, spelled the way the chip's own documentation does: D13 / A0 on Arduino AVR boards, GP15 on a Raspberry Pi Pico, P1.0 on an 8051. The simulator matches on these names.
Assembly rules: positions in mm, origin at the enclosure floor centre, +Y up. Describe EVERY part's geometry with "shapes" (box: [w,h,d]; cylinder/cone: [radius, height, topRadius?]; sphere: [radius]; torus: [radius, tube]) using real dimensions from datasheets when known; mark "dimensionsSource" honestly. You MAY instead set "model" to one of these built-in shortcuts when the part is exactly that: ${MODEL_SHORTCUTS.join(", ")}. Part ids should match circuit component ids for the same physical part.`;
}
