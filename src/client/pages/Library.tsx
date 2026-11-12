import { Library as LibraryIcon } from "lucide-react";
import { PlannedPage } from "../components/PlannedPage.js";

export function Library() {
  return (
    <PlannedPage
      title="Library"
      icon={LibraryIcon}
      phase="Phase 5"
      description="A public engineering library of published projects."
      bullets={["Published projects with research, designs, BOM, firmware and test evidence.", "Verification levels: proposed, simulated, built, tested, independently reproduced."]}
    />
  );
}
