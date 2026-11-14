# What works and what doesn't

This page is the honest status. The authoritative, always-current version is `PROJECT_STATUS.md` in the repository; this page summarises it.

**Legend:** ✅ built and covered by automated tests · 🟡 built, with a limit you should know · 🔧 planned (see the [roadmap](roadmap.md)) · ❌ not built.

## Accounts and security

| | |
|---|---|
| Register, sign in, sessions in HTTP-only cookies | ✅ |
| Two-factor (authenticator app, recovery codes) | ✅ |
| Password reset and email confirmation | 🟡 works only when an SMTP server is configured; tested with an in-memory mailer, not a real mail server |
| Security headers, CSP, CSRF origin check, rate limits, audit log | ✅ |
| Your own provider keys, encrypted at rest | ✅ |
| Self-service account deletion or account export | ❌ |

## Projects and files

| | |
|---|---|
| Create projects, four types, declare hazards | ✅ |
| Uploads with content-type checks; generated images | ✅ (image generation needs a capable provider) |
| Project files with revisions, conflict detection, schema validation | ✅ |
| Overview, history timeline, export ZIP with dossier | ✅ |
| **Import** a ZIP export as a new project; **review and feedback** with marks and comments; attach returned feedback | ✅ tested with two real browsers |
| Object storage on S3 | ❌ (local disk only) |

## AI-driven features (need a provider)

| | |
|---|---|
| Research report with references | ✅ (quality depends on the model; check the sources) |
| Generate the spec, parts list, circuit, 3D assembly, firmware, test plan | ✅ output is validated; never priced |
| Build planning, hardware identification, troubleshooting diagnosis, assistant (text, images, video, serial output) | ✅ |
| Voice and camera | 🟡 browser speech or provider speech; tested with fake devices |
| Tested with a real provider | 🟡 the adapters are tested against stubs; real provider behaviour hasn't been exercised in the automated tests |

## Parts and tools

| | |
|---|---|
| Parts list with owned parts, manual prices and links | ✅ |
| Mouser price search, alternatives and swap | 🟡 tested against a stubbed Mouser; needs your key; Mouser is the only supplier |
| Buildability score | ✅ |
| **Tools and equipment**: from the parts list and build plan, where to buy, costs | 🟡 built and tested against a stubbed Parallel service; needs a Parallel key; prices appear only when a page states exactly one and you choose to use it |
| Other suppliers and search providers | 🔧 (plugins) |

## Design

| | |
|---|---|
| Circuit diagram from `circuit.json`, validated | 🟡 you can view and arrange it; it is not yet an interactive builder |
| 3D assembly and enclosure | 🟡 shows parts and an enclosure: click a part to select it and focus the camera, exploded view, STL export of the enclosure. It doesn't yet show wiring, pin labels or step-by-step connection guidance |
| **Circuit builder** (place parts, draw wires, check as you go) | 🔧 |
| **Guided 3D wiring with zoom and hints** | 🔧 |
| **Flow charts and visual programming** | 🔧 |
| **Module explorer and hardware reverse engineering** | 🔧 |

## Building

| | |
|---|---|
| Build studio: plans, steps, checklists, evidence, enforced safety acknowledgements | ✅ |
| Firmware builds in Docker sandboxes (Arduino CLI, PlatformIO, native) | ✅ tested with real compiles |
| Testing records; troubleshooting | ✅ |

## Hardware

| | |
|---|---|
| Serial monitor and remembered devices (Web Serial) | ✅ tested with fake devices; needs Chrome/Edge/Brave |
| Browser upload: Uno-class, Mega 2560, Leonardo-class, ESP32, RP2040 (UF2), STM32 (serial bootloader) | 🟡 tested only against simulated bootloaders (and a mocked esptool-js); **not yet tried on real boards** |
| Upload through a debug probe, STM32 USB DFU, ESP8266, RP2350 | ❌ |
| Emulators: ATmega328P family, RP2040, 8051/8052 | 🟡 ATmega and RP2040 use mature libraries; the 8051 core is ours and was tested on SDCC output; none has been compared against real chips |
| Emulators for ESP32, STM32, Mega 2560, Z80, 6502, PIC | ❌ |
| **Reading a connected device's internals, logs and faults** | 🔧 |

## Community

| | |
|---|---|
| Publish snapshots, versions, licences, Discover, fork with attribution | ✅ |
| Evidence levels and independent reproduction reports | ✅ |
| Comments | ✅ |
| Moderation (abuse reports, admin review), following, notifications, signed-out browsing | ❌ |

## Platform

| | |
|---|---|
| Plugin system | 🔧 design in [Plugins](../developers/plugins.md) |
| Library and Components pages | ❌ placeholders |
| Teacher accounts, classes, grading | ❌ |

## What "tested" means here

Automated tests cover the server API with a real database, the emulators and flashing logic against simulations and real compiler output, and the main user journeys in a real browser. They don't cover: real boards, real AI providers, a real SMTP server, a real Mouser account, or every browser. When we say something is verified, this is the standard.
