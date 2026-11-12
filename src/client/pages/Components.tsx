import { Cpu } from "lucide-react";
import { PlannedPage } from "../components/PlannedPage.js";

export function ComponentsPage() {
  return (
    <PlannedPage
      title="Components"
      icon={Cpu}
      phase="Phase 2"
      description="Component intelligence: search parts, compare alternatives and check compatibility."
      bullets={["Structured specs with datasheet references.", "Substitution checks that list affected pins, voltages, firmware and wiring.", "Prices only from verified listings or ones you enter. Never invented."]}
    />
  );
}
