# MEKNOVIA

> Build what the world forgot. Invent what it hasn't seen.

MEKNOVIA is an engineering workspace for real hardware. You bring an idea, an old device, a broken gadget or a sketch. It helps you research it, design it, list and price the parts, plan the build, write and compile the firmware, test it, document it, and, if you want, share it.

It is built around a **project that persists**, not around a chat. Everything you and the AI produce is a file or a record you can open, edit, version and export.

![A MEKNOVIA workspace showing the overview of a project](assets/screens/20-workspace-overview.webp)

## Three things to know first

1. **Honest by design.** MEKNOVIA never invents research results, datasheets, prices, suppliers or test results. Every price comes from a supplier listing or from you. Every result says whether it was *generated*, *compiled*, *simulated* or *tested on real hardware*. When something isn't set up (an AI provider, a parts supplier, email) it says so instead of pretending.
2. **AI is optional.** Without an AI provider you can still create projects, edit files, enter prices, plan and track a build, compile firmware, run it in an emulator, record tests, export, and share. The AI adds research, file generation, planning and an assistant.
3. **Safety is part of the tool.** Mains electricity, high voltage, lithium batteries, lasers, heat, pressure, moving machinery, chemicals, medical devices and automotive safety systems are flagged, need an acknowledgement before you start dangerous steps, and stay attached to anything you share. Nothing here is certified engineering advice. See [Safety](guides/safety.md).

## Find your path

| You are… | Start here |
|---|---|
| **New to electronics** | [Learn from zero](learn/from-zero.md), then [Your first project](getting-started/first-project.md) |
| **A maker, student or engineer** | [Install](getting-started/install.md), then the [User guide](guides/README.md) |
| **A teacher or workshop leader** | [For educators](educators/README.md) |
| **Restoring or reconstructing something old** | [Project types](guides/project-types.md) and [Firmware](guides/firmware.md) |
| **A developer** | [For developers](developers/README.md) |
| **Looking for something specific** | [Reference](reference/README.md) and [Troubleshooting](reference/troubleshooting.md) |

## What is real today, and what is not

The honest status is kept in [What works and what doesn't](reference/status.md). In short: accounts, projects, files, parts lists, the build studio, firmware builds in sandboxes, browser upload to six board families, emulators for three chip families, testing, export and the community are implemented and covered by automated tests. Browser upload and the emulators have been tested against simulated devices and real compiled programs, but not yet against a broad range of real boards. Some features need an AI key, a Mouser key or an SMTP server before they do anything.
