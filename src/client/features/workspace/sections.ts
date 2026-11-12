import {
  BookOpen,
  CircuitBoard,
  Code2,
  FileText,
  FlaskConical,
  FolderOpen,
  Hammer,
  History,
  LayoutDashboard,
  Search,
  ShieldCheck,
  Stethoscope,
  Usb,
  type LucideIcon,
} from "lucide-react";
import type { SectionId } from "../../state/workspace.js";

export interface SectionDef {
  id: SectionId;
  label: string;
  icon: LucideIcon;
  /** Not built yet: opens an honest "planned" panel. */
  planned?: string;
  children?: { label: string; filter?: string }[];
}

/** The project explorer tree. Order follows the engineering journey. */
export const SECTIONS: SectionDef[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  {
    id: "files",
    label: "Files",
    icon: FolderOpen,
    children: [
      { label: "Photos & sketches", filter: "visual" },
      { label: "Documents & patents", filter: "documents" },
      { label: "Videos", filter: "video" },
      { label: "Source files", filter: "source" },
      { label: "AI-generated", filter: "generated" },
    ],
  },
  { id: "research", label: "Research", icon: Search, children: [{ label: "Report" }, { label: "References" }] },
  { id: "engineering", label: "Engineering", icon: CircuitBoard },
  { id: "build", label: "Build", icon: Hammer, planned: "Phase 2", children: [{ label: "Assembly guide" }, { label: "Wiring" }, { label: "Progress" }] },
  { id: "hardware", label: "Hardware", icon: Usb, children: [{ label: "Devices" }, { label: "Serial monitor", filter: "serial" }] },
  { id: "software", label: "Firmware", icon: Code2 },
  { id: "simulation", label: "Simulation", icon: FlaskConical },
  { id: "testing", label: "Testing", icon: ShieldCheck },
  { id: "troubleshooting", label: "Troubleshooting", icon: Stethoscope },
  { id: "documentation", label: "Export", icon: BookOpen },
  { id: "history", label: "Project history", icon: History },
];

export const SECTION_BY_ID = Object.fromEntries(SECTIONS.map((s) => [s.id, s])) as Record<SectionId, SectionDef>;
export const sectionIcon = (id: SectionId): LucideIcon => SECTION_BY_ID[id]?.icon ?? FileText;
