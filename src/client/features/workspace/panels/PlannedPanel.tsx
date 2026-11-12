import { Bot, Construction } from "lucide-react";
import { useWorkspace } from "../../../state/workspace.js";
import { useAssistantDraft } from "../../../state/assistant-draft.js";
import { Button, EmptyState } from "../../../components/ui.js";
import type { SectionDef } from "../sections.js";

const DESCRIPTIONS: Record<string, string> = {
  engineering: "Coordinated system, electrical, mechanical and software architecture as structured, revisioned artifacts.",
  components: "Bill of materials with quantities, specs, alternatives, owned/purchased tracking and real prices you enter.",
  build: "Step-by-step guided build with verification checklists, measurements and photo evidence.",
  software: "Firmware editor (Monaco), file tree, build configuration, sandboxed compilation and flashing.",
  simulation: "Circuit, logic and firmware simulation through real engines, kept separate from physical verification.",
  testing: "Test plans and real recorded outcomes (pass, fail, inconclusive) with measurements.",
  troubleshooting: "Report a problem at any stage and work through ranked diagnostic checks.",
  documentation: "Export a project dossier with research, design, BOM, build log and test evidence.",
};

/** Honest placeholder for sections that aren't built yet. No fake content. */
export function PlannedPanel({ section }: { section: SectionDef }) {
  const set = useWorkspace((s) => s.set);
  const handoff = useAssistantDraft((s) => s.handoff);
  return (
    <div className="mx-auto max-w-xl pt-10">
      <EmptyState
        icon={Construction}
        title={`${section.label}: planned for ${section.planned}`}
        action={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              set({ assistantOpen: true });
              handoff({ text: `Help me plan the ${section.label.toLowerCase()} for this project. What should I figure out first?` });
            }}
          >
            <Bot size={14} /> Plan it with the assistant
          </Button>
        }
      >
        <p>{DESCRIPTIONS[section.id] ?? "This module is on the roadmap."}</p>
        <p className="mt-2 text-text-muted">It isn't available yet, so nothing here is simulated. Your project data is kept and will carry over.</p>
      </EmptyState>
    </div>
  );
}
