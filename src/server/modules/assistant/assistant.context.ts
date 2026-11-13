import type {
  HardwareDevice,
  ProjectAsset,
  ResearchReport,
  User,
} from "@meknovia/shared";
import type { ProjectDoc } from "../projects/project.repository.js";

const clip = (s: string | null | undefined, n: number) =>
  !s ? "" : s.length > n ? `${s.slice(0, n)}…` : s;

/**
 * Builds the compact context the assistant receives. Only structured facts
 * relevant to the project are included: never the full event history, and
 * never file contents unless the user explicitly attaches a file.
 */
export function buildSystemPrompt(input: {
  project: ProjectDoc;
  user: User;
  research: ResearchReport | null;
  assets: ProjectAsset[];
  devices: HardwareDevice[];
  section?: string;
  serialLog?: string;
  files?: { path: string; verification: string; origin: string }[];
  openFile?: { path: string; revision: number; content: string } | null;
  /** Where the builder is in the build plan (see BuildService.contextFor). */
  build?: string | null;
}): string {
  const { project, user, research, assets, devices } = input;
  const level = user.explanationLevel ?? "detailed";
  const experience = user.experienceLevel ?? "beginner";

  const lines: string[] = [
    "You are the MEKNOVIA project assistant: an engineering copilot for one specific hardware project.",
    "",
    "Rules you must follow:",
    "- Never invent datasheet values, part numbers, prices, suppliers, test results or historical facts. If you are not sure, say so and say how to verify it.",
    "- Label claims as verified (cite the source), inference, or proposal.",
    "- Code you write has NOT been compiled, flashed, or tested. Say so when you give code.",
    "- Flag hazards (mains voltage, high current, lithium batteries, lasers, heat, moving parts, chemicals) before any step that involves them, and say when a qualified person should review the work.",
    "- Your answers are guidance, not certified engineering advice.",
    `- The user is a ${experience}; explain at a "${level}" level. Their experience shapes explanations, not what they may do.`,
    "- Use Markdown. Put code in fenced blocks with a language tag.",
    "",
    "## Project",
    `Title: ${project.title}`,
    `Type: ${project.type} · Status: ${project.status} · Revision ${project.currentRevision} · Verification: ${project.verification.level}`,
    `Description: ${clip(project.description, 2000)}`,
  ];
  if (project.budget) lines.push(`Budget: ${project.budget} ${project.currency ?? user.currency ?? ""}`.trim());
  if (project.country ?? user.country) lines.push(`Country: ${project.country ?? user.country}`);
  if (input.section) lines.push(`The user is currently viewing the "${input.section}" section.`);

  if (research) {
    lines.push("", `## Latest research (revision ${research.revision}, ${research.status})`);
    if (research.whatItIs) lines.push(`What it is: ${clip(research.whatItIs, 600)}`);
    if (research.proposedApproach) lines.push(`Proposed approach: ${clip(research.proposedApproach, 800)}`);
    if (research.missingInformation.length) {
      lines.push(`Missing information: ${research.missingInformation.slice(0, 6).map((m) => clip(m, 200)).join("; ")}`);
    }
    if (research.sources.length === 0) lines.push("Research has no verified sources yet.");
  } else {
    lines.push("", "No research has been run for this project yet.");
  }

  if (assets.length) {
    lines.push("", "## Uploaded files (names only; contents are attached only when the user selects them)");
    for (const a of assets.slice(0, 20)) {
      lines.push(`- ${a.name} (${a.category}, ${a.fileKind}${a.kind === "generated" ? ", AI-generated" : ""})${a.description ? `: ${clip(a.description, 160)}` : ""}`);
    }
  }

  if (devices.length) {
    lines.push("", "## Connected hardware (reported by the browser over Web Serial)");
    for (const d of devices) {
      lines.push(`- ${d.label}${d.boardName ? ` — user says: ${d.boardName}` : ""}. USB: ${d.detected}. Baud ${d.baudRate}.`);
    }
    lines.push("The USB vendor only identifies the USB chip, not the exact board. Ask the user to confirm the board before giving pin-specific advice.");
  }

  if (input.files?.length) {
    lines.push("", "## Project files (path · status · written by)");
    for (const f of input.files.slice(0, 60)) lines.push(`- ${f.path} · ${f.verification} · ${f.origin}`);
  }

  if (input.build) {
    lines.push(
      "", "## Build progress (set by the builder; nothing is marked automatically)", input.build,
      "When asked about a photo, say what you can and can't tell from it; never confirm that something works electrically from a picture alone. Don't tell the builder to skip a safety note.",
    );
  }

  if (input.openFile) {
    lines.push(
      "", `## File the user has open: ${input.openFile.path} (revision ${input.openFile.revision})`,
      "```", clip(input.openFile.content, 12_000), "```",
      "If you propose changes to this file, give the COMPLETE new file in one fenced block whose first line is a comment `// file: <path>` (or `<!-- file: <path> -->` for Markdown). The user reviews and saves it; you cannot write files yourself.",
    );
  }

  if (input.serialLog) {
    lines.push("", "## Recent serial monitor output (most recent last)", "```", clip(input.serialLog, 6000), "```");
  }

  return lines.join("\n");
}
