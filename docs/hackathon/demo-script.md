# Demo video script (under 3 minutes)

Record the real app, no mock-ups. Rules: YouTube, public, under 3:00, no copyrighted music, no third-party logos. Show it running on the device it was built for (a desktop browser).

Setup: `npm run demo:seed`, sign in as `judge@meknovia.demo`. Keep a Pico or Arduino Uno connected if you have one. If you don't, skip the flashing shot. Do not show a simulation as if it were hardware.

| Time | Show | Say |
|---|---|---|
| 0:00 | Landing page, then the dashboard | "Old technology is forgotten faster than it is documented. MEKNOVIA is an engineering workspace that helps a beginner reconstruct it, repair it or invent something new." |
| 0:15 | Open "Morse key: telegraph resurrection" | "A project is a persistent workspace: research, parts, circuit, firmware, tests, history." |
| 0:30 | Overview: hazards, verification level "proposed" | "Everything is labelled generated, simulated or physically verified. Nothing starts as verified." |
| 0:45 | Tools & equipment, Parts and price lookup (unavailable state if no key) | "Prices come from live suppliers only. With no key it says so. It never makes up a price." |
| 1:05 | Firmware: build, then emulate | "The firmware compiles in a sandboxed container. Here it runs in the in-browser emulator." |
| 1:25 | Flash a board (if hardware is present) | "Flashing happens in the browser over Web Serial, with read-back verification." |
| 1:45 | Export, sign in as `student@`, then import as `lecturer@` | "A student hands in a project as a ZIP. The lecturer imports it as a private copy." |
| 2:05 | Review & feedback, export back, student imports the review | "The lecturer marks it, sends it back, and the feedback travels with the project." |
| 2:25 | Publish, Discover, Fork | "Publishing creates a snapshot with attribution and hazard warnings. Others fork it and report whether they reproduced it." |
| 2:45 | Kiro: show `.kiro/specs` and hooks | "Built with Kiro: a spec with requirement IDs, steering, hooks and property-based tests." |
| 2:55 | End card with repo URL | "MEKNOVIA. Build what the world forgot." |

Only include features that work on the day you record. Trim anything that fails.
