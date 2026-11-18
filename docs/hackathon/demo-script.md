# Demo video

The demo is recorded from the real app by a script, so it is the same every time and every screen is the app responding to real clicks.

```bash
npm run build
npx playwright-core install ffmpeg   # once: Playwright's video encoder (2 MB, user cache)
npm run demo:record
```

It starts MEKNOVIA on its own database (`meknovia_demo_record`, wiped first), seeds the demo through the API, compiles the firmware in the sandbox, drives Chrome through the story with captions, and writes `demo/meknovia-demo.mp4` (1440×900, about 1:52, no sound). Your other data is not touched. The firmware toolchain image must be built for the emulator scene (see the install guide); without it that scene is skipped.

## What is real and what is a sample

Everything on screen runs for real: the circuit checks, the 3D view, the flowchart compiler and stepper, the sandboxed compile, the emulator executing the compiled `.hex`, the device-log analysis, plugins, classes and publishing.

One thing is a **sample**: the ESP32 serial log in the repair scene, because capturing one needs a real board. It says "(demo: sample serial log)" on screen. Don't describe it as a live capture.

## The story (about 1:52)

| Time | Scene | Caption on screen |
| --- | --- | --- |
| 0:00 | Title card | Build what the world forgot. |
| 0:05 | Landing, sign in | It runs on your own computer, and works without any AI provider. |
| 0:12 | Dashboard | Every project is a persistent workspace… |
| 0:16 | Morse key project | Resurrection: the 19th-century electric telegraph, rebuilt… / Nothing counts as verified until it's proven… |
| 0:25 | Circuit builder | Design the circuit by dragging wires… / Live checks catch the mistakes beginners make… |
| 0:36 | 3D wiring view | In 3D, click a part to zoom in and get step-by-step wiring instructions. |
| 0:42 | Flowcharts | Program it with flowcharts… / Step through the logic block by block… |
| 0:53 | Emulator | That code was compiled in a sandbox. Here the real .hex runs on an emulated ATmega328P. |
| 1:00 | Components | Forgotten hardware too: 8051, 6502 and Z80… |
| 1:06 | Repair | Attach what the board printed. MEKNOVIA finds the brownout… / The board is split into modules… |
| 1:17 | Plugins | Anyone can add parts and chips with plugins. This one was written and checked by a Kiro agent. |
| 1:22 | Classroom | Students hand in projects… / …and returns the feedback straight into the student's project. |
| 1:30 | Discover, signed out | Share it with the world… |
| 1:36 | Closing card | Built with Kiro. |

## Finishing the video

1. **Add a Kiro clip (about 30 s), recorded yourself.** It's the strongest proof of "Technological Implementation". In Kiro:
   - Pick the **plugin-author** agent.
   - Ask: "Write a plugin for a 4-pin BME280 I2C breakout: VIN, GND, SCL, SDA. Datasheet: <https://www.bosch-sensortec.com/media/boschsensortec/downloads/datasheets/bst-bme280-ds002.pdf>".
   - Show it calling the MEKNOVIA tools, saving `plugins/…json` and listing the wiring steps.
   - Optionally show `.kiro/` (specs, steering, hooks, agents) for a few seconds.
   - Cut it in before the closing card.
2. **Record a voice-over.** Read the captions, or use this:

   > Old technology disappears faster than anyone documents it. MEKNOVIA is an open-source workspace that helps beginners, students and repairers bring it back. Here, a 19th-century telegraph. You draw the circuit, and MEKNOVIA catches the mistakes a beginner makes. Click a part in 3D and it tells you how to wire it. Program it with flowcharts; MEKNOVIA compiles them to Arduino code, builds it in a sandbox and runs it on an emulated chip, even old ones like the Z80. Repairing a board? Paste what it printed and MEKNOVIA points at the part to check. Teachers run classes; students hand in and get feedback. And it was built with Kiro: specs, steering, hooks, custom agents, and an MCP server that lets AI agents use MEKNOVIA's own engineering rules, like this agent writing a plugin. MEKNOVIA. Build what the world forgot.

3. Keep it **under 3:00**, use **no copyrighted music**, and upload it to YouTube as **Public**.
