# Kiroween 2026 submission

**Category:** Resurrection: technology that was abandoned or forgotten, rebuilt with today's tools.

## Rules checklist

| Requirement | Where it is met |
| --- | --- |
| Built with Kiro; `/.kiro` at the repository root, not ignored | `.kiro/specs`, `.kiro/steering`, `.kiro/hooks`, `.kiro/agents`, `.kiro/settings/mcp.json`. `.gitignore` does not exclude `.kiro`. |
| Public GitHub repository with an open-source licence | MIT, in `LICENSE`. |
| Source, assets and instructions needed to run it | `README.md`, `docs/getting-started/install.md`. |
| Functional application URL | A hosted instance via `docker-compose.deploy.yml`; test accounts from `npm run demo:seed`. |
| Text description of features | Below. |
| Demo video under 3 minutes on YouTube | Storyboard in [demo-script.md](./demo-script.md). |
| Write-up on how Kiro was used | [KIRO_USAGE.md](../../KIRO_USAGE.md). |
| New work during the submission period | Repository history starts 2026-11-12. Third-party code is listed below. |

## Description

MEKNOVIA is an open-source engineering workspace that helps people reconstruct forgotten technology, repair broken hardware or build an original invention, all the way from an idea to a documented build.

A project keeps everything in one place: research, parts, circuit, 3D assembly, firmware, tests and history. Every result is labelled as generated, simulated or physically verified.

What it can do:

- **Circuit builder.** Wiring checks run as you wire.
- **3D wiring view.** Click a part for step-by-step connection instructions.
- **Flowcharts.** They compile to Arduino code.
- **Firmware.** Builds run in sandboxed toolchains. The app emulates AVR, RP2040 and 8051 programs in the browser and flashes real boards over Web Serial, checking the upload by reading it back.
- **Module explorer.** It splits a board into understandable modules.
- **Classroom flow.** A student hands in a ZIP, and the teacher marks it and returns feedback.
- **Community.** Publishing includes hazard warnings, attribution and reproduction reports.
- **Agent tools.** The same engineering checks are available to AI agents through an MCP server and a Kiro power.

Prices, suppliers and research come only from live sources with the user's own keys. Without them, the app says the feature is unavailable.

## Testing instructions (for the private field of the form)

```
Sign in with judge@meknovia.demo / meknovia-demo-2026.
1. Open "Morse key: telegraph resurrection".
   - hardware/circuit.json: add a part, drag to wire, watch the checks.
   - Flowcharts: open "main" and "beep" and see the generated sketch.
   - Module explorer: see the module model.
2. Firmware > Build compiles in a sandbox (needs the worker and Docker).
   Open "Ben Eater 6502: a 1975 CPU, running again": Simulation > Run firmware runs the
   xa-assembled ROM on an emulated MOS 6502 (serial banner, LEDs counting on port B).
3. Community > Discover shows the published copy; Fork it.
4. Hand-in: sign in as student@meknovia.demo (same password) and export "Night telegraph (hand-in)".
   Sign in as lecturer@meknovia.demo, use Projects > Import, then Review & feedback.
5. AI features and live prices need a provider or supplier key in Settings.
   Without one, the app says the feature is unavailable.
```

## Third-party code

These come from npm (see `package.json`):

- avr8js
- rp2040js
- esptool-js
- @xyflow/react
- three
- Monaco editor
- @modelcontextprotocol/sdk

`public/emulators/rp2040-bootrom-b1.bin` is the Raspberry Pi RP2040 boot ROM (BSD-3-Clause), distributed with the rp2040js demo. The 8051 emulator core and the rest of the application were written for this project.
