# Roadmap

Everything here is **planned, not built**. It is listed in the order that lets each step stand on the one before. The full requirement text is in the spec (`.kiro/specs/meknovia/`).

## The idea behind it

MEKNOVIA shouldn't be a fixed product. It should be a **platform people extend**, with a core good enough that nobody can ignore it. That shapes the order: make the core capabilities clean interfaces, then open them to plugins, then build the new experiences on top.

## 1. Tools and equipment (built; see [Tools and equipment](../guides/tools.md))

Every project needs tools as well as parts. The app shows **the tools it will need, where to get them, and what they cost**. This is now built: what remains is trying it against the live Parallel service and adding more search providers as plugins.

- Tools come from the parts list (category *tool*) and from the **build plan's steps**, so "soldering iron", "multimeter", "wire strippers" are listed once with the steps that need them.
- **Where to buy** is found with a **web search provider**. The first is **Parallel** (parallel.ai). You bring your own key in **Settings → AI providers & keys**, as with AI and Mouser. Without a key the feature says it's unavailable.
- **Cost** is shown only when it was found on a real page (with the link, an excerpt and when it was read) or entered by you. It is never estimated.
- Mark tools you already own; totals separate parts from tools.

## 2. Circuit builder and guided wiring

- An **interactive circuit builder**: place parts from a library, draw wires between pins, get live checks (a pin that doesn't exist, two outputs on one net, a missing ground, a voltage mismatch).
- The **3D view shows the circuit**: labelled parts, pins and wires. Click a part and the camera **zooms to that area** and walks through **how to connect it, step by step**, with a hint for what each pin and part does.
- Both stay linked to `circuit.json` and `cad/assembly.json`.

## 3. Visual programming with connected flow charts

For people who think in diagrams rather than code.

- A project has **modules**, each its own **chart**: a flow chart you build from blocks (read an input, compare, wait, set an output, send serial…).
- Charts **connect to each other**: the output of one module's chart feeds the next, like wiring blocks together, based on the project you're working on.
- Charts compile to real source code for the project's chip, shown side by side, so people learn the code as they go. They run in the emulator where one exists.

## 4. The hardware explorer

The most ambitious part: **take a board apart without a screwdriver.**

- **Upload a board** (photos, a schematic, a name, a part number). An agent **splits it into modules** (power input, regulator, microcontroller, memory, drivers, transistor stages, connectors…), identifies components it can read from markings, and explains **what each does**, with hints on screen.
- Click a module to see **everything known about it**: its components, how they connect, the datasheets, what it should measure, its role in the whole.
- For programmable chips, show the **memory map and what's known of the CPU's memory**, where the chip allows reading it.
- **Connect the real device** and let agents **read it** (over the serial and debug interfaces it exposes), collect **logs and data**, compare against what each module should do, point at **the component that isn't working**, and explain it to the user.

Honest limits to design for: many chips are **read-protected** by design; reading a device needs the right physical interface (UART, SWD, JTAG, USB) and often the right wiring; what can be inferred from photos is a hypothesis. Every finding will be labelled by how it was learned (read from the device, measured, inferred from a photo, guessed) and nothing will be presented as certain that isn't.

## 5. Plugins

The extension system described in [Plugins (planned)](../developers/plugins.md): suppliers, search providers, AI providers, chip profiles, module libraries, part models, templates, flash protocols, emulators, toolchain recipes, agent tools and panels, in data-only, sandboxed-browser and restricted-server tiers.

## Smaller items

- Moderation for the community; following creators; notifications; reading shared work without signing in.
- Library and Components pages.
- Teacher accounts, classes and assessment helpers.
- More emulators (ESP32, STM32, Z80, 6502, PIC) and more upload paths (debug probes, USB DFU).
- S3-compatible storage.
- Account deletion and data export.
- Trying the uploaders and emulators on a wide range of real boards.

## How we'll decide

Safety and honesty first, then what helps a first-time builder most, then what unlocks others to build with us. If you have a use case that should reorder this list, say so.
