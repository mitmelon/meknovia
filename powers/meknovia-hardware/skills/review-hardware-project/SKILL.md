---
name: review-hardware-project
description: Check a MEKNOVIA hardware project's circuit, flowcharts and configuration files with the MEKNOVIA MCP tools, and explain the findings to a beginner.
---
# Review a hardware project

Use the `meknovia` MCP tools. They run the same checks as the MEKNOVIA app.

1. `validate_project_file` for every structured file (`hardware/circuit.json`, `software/charts/*.json`, `hardware/modules.json`, `firmware/build.json`, `cad/assembly.json`, `bom/price-list.json`, `build/plan.json`). Report format problems first.
2. `check_circuit` on the circuit. List errors, then warnings, then notes.
3. `wiring_steps` for each part the builder has to connect.
4. `compile_flowcharts` with all charts at once.
5. `hardware_support` with the chip from `firmware/build.json`.

Say what the checks found and what they cannot know. They are rules, not a simulation: never call a design safe, working or verified. Never invent part numbers, ratings or prices.

## Setup

The power starts the server from a MEKNOVIA checkout. Clone the repository, run `npm install`, and set `MEKNOVIA_DIR` to the checkout's path.
