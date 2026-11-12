import { Users } from "lucide-react";
import { PlannedPage } from "../components/PlannedPage.js";

export function Community() {
  return (
    <PlannedPage
      title="Community"
      icon={Users}
      phase="Phase 5"
      description="Follow creators, fork projects, share test results and discuss engineering problems."
      bullets={["Publishing is always an explicit choice. Projects are private by default.", "Forks keep attribution and a link to the original."]}
    />
  );
}
