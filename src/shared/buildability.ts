import { effectivePrice, type PriceList } from "./schemas/project-files.js";

/** Facts about a project, read from its real records. Nothing here is guessed. */
export interface BuildabilityFacts {
  priceList: PriceList | null;
  circuit: { present: boolean; problems: string[] };
  firmware: {
    /** firmware/build.json exists and names a toolchain that can build. */
    configured: boolean;
    /** Latest build, if any. `stale` = the sources changed since it compiled. */
    latest: { status: "queued" | "running" | "succeeded" | "failed" | "unavailable"; stale: boolean } | null;
  };
  plan: { present: boolean; blockedSteps: number };
}

export interface BuildabilityResult {
  score: number;
  /** 0-100 per factor. A factor that doesn't apply is left out. */
  breakdown: Record<string, number>;
  blockers: string[];
}

export const BUILDABILITY_WEIGHTS = { parts: 35, circuit: 20, firmware: 25, plan: 20 } as const;
export const BUILDABILITY_LABELS: Record<string, string> = { parts: "Parts", circuit: "Circuit", firmware: "Firmware", plan: "Build plan" };

const names = (xs: string[], n = 3) => (xs.length > n ? `${xs.slice(0, n).join(", ")} and ${xs.length - n} more` : xs.join(", "));

/**
 * How close the project is to being buildable, from what the project actually
 * holds: priced and in-stock parts, a valid circuit, firmware that compiled
 * (and hasn't changed since), and a build plan. It says nothing about whether
 * the design works: only testing on real hardware shows that.
 */
export function assessBuildability(f: BuildabilityFacts): BuildabilityResult {
  const breakdown: Record<string, number> = {};
  const blockers: string[] = [];

  // Parts: every part you need to buy has a price, and the chosen supplier has enough.
  const needed = f.priceList?.items.filter((i) => i.category !== "tool") ?? [];
  if (!f.priceList || needed.length === 0) {
    breakdown.parts = 0;
    blockers.push("There is no parts list yet.");
  } else {
    const unpriced = needed.filter((i) => effectivePrice(i).unit == null).map((i) => i.name);
    const short = needed.filter((i) => {
      const o = i.owned || i.userUnitPrice != null || i.selectedOffer == null ? null : i.offers[i.selectedOffer];
      return o?.stock != null && o.stock < i.quantity;
    }).map((i) => i.name);
    breakdown.parts = Math.round(((needed.length - unpriced.length) / needed.length) * 100);
    if (unpriced.length) blockers.push(`${unpriced.length} part${unpriced.length === 1 ? " has" : "s have"} no price or supplier: ${names(unpriced)}.`);
    if (short.length) blockers.push(`The chosen supplier has too little stock for: ${names(short)}.`);
    if (short.length) breakdown.parts = Math.max(0, breakdown.parts - Math.min(40, short.length * 10));
  }

  // Circuit
  if (!f.circuit.present) {
    breakdown.circuit = 0;
    blockers.push("There is no circuit yet.");
  } else if (f.circuit.problems.length) {
    breakdown.circuit = 40;
    blockers.push(`The circuit has ${f.circuit.problems.length} problem${f.circuit.problems.length === 1 ? "" : "s"}: ${names(f.circuit.problems, 2)}.`);
  } else breakdown.circuit = 100;

  // Firmware: only counts when this project has firmware that can be built by a toolchain.
  if (f.firmware.configured) {
    const b = f.firmware.latest;
    if (!b) {
      breakdown.firmware = 0;
      blockers.push("The firmware has never been compiled.");
    } else if (b.status === "succeeded") {
      breakdown.firmware = b.stale ? 60 : 100;
      if (b.stale) blockers.push("The firmware changed since it last compiled. Build it again.");
    } else if (b.status === "queued" || b.status === "running") breakdown.firmware = 30;
    else {
      breakdown.firmware = 10;
      blockers.push(b.status === "unavailable" ? "The firmware couldn't be built on this server (toolchain unavailable)." : "The last firmware build failed.");
    }
  }

  // Plan
  if (!f.plan.present) {
    breakdown.plan = 0;
    blockers.push("There is no build plan yet.");
  } else if (f.plan.blockedSteps > 0) {
    breakdown.plan = 50;
    blockers.push(`${f.plan.blockedSteps} build step${f.plan.blockedSteps === 1 ? " is" : "s are"} marked blocked.`);
  } else breakdown.plan = 100;

  let weighted = 0;
  let total = 0;
  for (const [k, v] of Object.entries(breakdown)) {
    const w = BUILDABILITY_WEIGHTS[k as keyof typeof BUILDABILITY_WEIGHTS] ?? 0;
    weighted += w * v;
    total += w;
  }
  return { score: total ? Math.round(weighted / total) : 0, breakdown, blockers };
}
