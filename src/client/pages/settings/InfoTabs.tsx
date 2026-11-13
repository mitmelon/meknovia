import { BookOpen } from "lucide-react";
import { Kbd } from "../../components/Kbd.js";
import { MOD } from "../../lib/format.js";
import { useHealth } from "../../hooks/useAiStatus.js";
import { Group, Page, Row } from "./kit.js";

const SHORTCUTS: { group: string; items: { keys: string[]; what: string }[] }[] = [
  {
    group: "Anywhere",
    items: [
      { keys: [MOD, "K"], what: "Search, jump to anything, run a command" },
      { keys: [MOD, "Shift", "P"], what: "Open the command palette" },
    ],
  },
  {
    group: "Inside a project",
    items: [
      { keys: [MOD, "B"], what: "Show or hide the explorer" },
      { keys: [MOD, "J"], what: "Show or hide the bottom panel" },
      { keys: [MOD, "I"], what: "Show or hide the assistant" },
      { keys: ["Alt", "W"], what: "Close the current tab" },
      { keys: ["←", "→"], what: "Move between tabs (with a tab focused)" },
      { keys: ["Middle click"], what: "Close a tab" },
    ],
  },
  {
    group: "Code editor",
    items: [
      { keys: [MOD, "S"], what: "Save the file" },
      { keys: [MOD, "F"], what: "Find in the file" },
      { keys: [MOD, "/"], what: "Comment or uncomment lines" },
      { keys: ["Alt", "↑ / ↓"], what: "Move the line up or down" },
    ],
  },
  {
    group: "Assistant",
    items: [
      { keys: ["Enter"], what: "Send the message" },
      { keys: ["Shift", "Enter"], what: "New line" },
    ],
  },
];

export function ShortcutsTab() {
  return (
    <Page title="Keyboard shortcuts" intro="Everything has a button too. These are just faster.">
      {SHORTCUTS.map((g) => (
        <Group key={g.group} title={g.group}>
          {g.items.map((i) => (
            <Row key={i.what} label={i.what}>
              <span className="flex items-center gap-1">{i.keys.map((k) => <Kbd key={k}>{k}</Kbd>)}</span>
            </Row>
          ))}
        </Group>
      ))}
    </Page>
  );
}

export function AboutTab() {
  const health = useHealth();
  return (
    <Page title="About" intro="Build what the world forgot. Invent what it hasn't seen.">
      <Group>
        <Row label="MEKNOVIA" hint="An engineering workspace for researching, designing, building, programming and testing real hardware.">
          <span className="font-mono text-sm text-text-secondary">v{health.data?.version ?? "…"}</span>
        </Row>
        <Row label="Documentation" hint="Guides for beginners, educators and developers.">
          <span className="flex items-center gap-1.5 text-sm text-text-secondary"><BookOpen size={14} /> In the project's <code className="font-mono text-xs">docs/</code> folder</span>
        </Row>
      </Group>
      <Group title="How honest it is" footer="MEKNOVIA's guidance is not certified engineering advice. Have a qualified person review anything involving mains power, high voltage, batteries, lasers or moving parts.">
        <Row label="Generated vs. verified" hint="Every file and result is labelled: draft, generated, compiled, simulated, or verified by you on real hardware." />
        <Row label="No invented facts" hint="Prices come from real supplier listings, datasheet values from you or the part itself, and nothing is marked done or passed automatically." />
        <Row label="Your keys, your data" hint="Provider keys are encrypted and stay on the server. Nothing is sent to a provider until you use a feature that needs it." />
      </Group>
    </Page>
  );
}
