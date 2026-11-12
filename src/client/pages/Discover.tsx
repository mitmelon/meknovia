import { Compass } from "lucide-react";
import { PlannedPage } from "../components/PlannedPage.js";

export function Discover() {
  return (
    <PlannedPage
      title="Discover"
      icon={Compass}
      phase="Phase 5"
      description="Explore forgotten inventions and technologies by category."
      bullets={[
        "Categories: forgotten electronics, historical computing, early robotics, energy, scientific instruments, unfinished prototypes.",
        "Each entry lists its evidence and references, and says how hard it is to rebuild.",
        "Any sample entries will be clearly labelled as samples.",
      ]}
    />
  );
}
