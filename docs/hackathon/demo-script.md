# Demo video
The demo is recorded from the real app by a script: every screen is the app responding to real clicks, and the agents are the real ones, so their output differs between runs.
The demo is recorded from the real app by a script, so it is the same every time and every screen is the app responding to real clicks.

```bash
npm run build
npx playwright-core install ffmpeg   # once: Playwright's video encoder (2 MB, user cache)
# once: offline narration voice (Piper, en_US-joe, CC0)
python3 -m pip install --target ~/.cache/meknovia/piper/py piper-tts
curl -L -o ~/.cache/meknovia/piper/en_US-joe-medium.onnx https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/joe/medium/en_US-joe-medium.onnx
curl -L -o ~/.cache/meknovia/piper/en_US-joe-medium.onnx.json https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/joe/medium/en_US-joe-medium.onnx.json
npm run demo:record
```

It starts MEKNOVIA on its own database (`meknovia_demo_record`, wiped first) with a real background worker, seeds the supporting projects (compiling their firmware in the sandbox), and records the video in Chrome with the AI, search and supplier keys in `.env`. Agent waits are kept but sped up, with an on-screen "Time-lapse · N s of real time" counter. Narration is synthesised offline and mixed in. Output: `demo/meknovia-demo.mp4` (1440×900, about 2:50). Your other data is not touched. The script warns if the video runs over 2:58.

The final edit is one streaming ffmpeg pass (about 400 MB of memory). The script prints where to cut in an optional clip of a real board being flashed, right after the telegraph's emulator scene. Browser flashing needs a person to pick the port in Chrome, so it can't be scripted.

A run takes 10 to 15 minutes, mostly agent time. If an agent's output can't be shown (for example a rejected circuit), that scene is skipped, listed at the end of the run, and a screenshot is saved as `demo/demo-skip-<scene>.png`.

Credits to show with the video: board photo "Arduino Uno - R3" by SparkFun Electronics (CC BY 2.0); narration is an AI voice (Piper, en_US-joe, CC0). Say in the video description that the voice is synthetic.

## What is real and what is a sample

Everything on screen runs for real: the agents (research, engineering, sourcing), the circuit checks, the 3D view, the flowchart stepper, the sandboxed compiles (Arduino and the 6502 ROM, assembled with xa), the emulators running that output, and the device-log analysis. The Kiro cards quote the repository's own `.kiro` files, read when the video is recorded (task counts, the steering rule, hook names, MCP tool names, agent names).

One thing is a **sample**: the ESP32 serial log in the repair scene, because capturing one needs a real board. It says "(demo: sample serial log)" on screen. Don't describe it as a live capture.

## The story (about 2:50; times from the last take, agent output varies)

| Time | Part | On screen | Narration (summary) |
| --- | --- | --- | --- |
| 0:00 | What it is | Title card | An open-source engineering workspace for real hardware, on your own computer. |
| 0:08 | What it is | Telegraph project: circuit, then 3D | One project holds research, circuit, 3D, parts and prices, firmware, tests and repairs. |
| 0:17 | What it is | Emulator running the compiled sketch | Firmware compiled for real, run on an emulated chip. |
| 0:23 | What it is | Flowchart stepper | Beginners program with flowcharts; teachers run classes. |
| 0:29 | What it is | Project overview | Agents do the heavy lifting; every result says where it came from. |
| 0:35 | Kiro | Spec card (tasks done, recent tasks) | Built from a Kiro spec. |
| 0:44 | Kiro | Steering card (the "never invent" rule) | Rules given once; every feature follows them. |
| 0:52 | Kiro | Hooks card | One hook blocks commits that contain an API key. |
| 1:00 | Kiro | MCP and agents card | Kiro's agents get MEKNOVIA's engineering rules; anyone can build a checked plugin. |
| 1:05 | Resurrection | MOS 6502 (1975) on a Ben Eater-style computer: serial banner and LEDs counting | Assembled in the sandbox, running again instruction by instruction. |
| 1:22 | Resurrection | New reconstruction: the 1844 telegraph, with a board photo uploaded | Describe it, add a photo. |
| 1:32 | Resurrection | Research agent (time-lapse), labelled report | Findings are labelled AI research. |
| 1:45 | Resurrection | Engineering agent (time-lapse), checked circuit, 3D | Drafted files; wiring rules check the circuit. |
| 2:05 | Resurrection | Sourcing agent (time-lapse), price list | Prices quoted from shop pages; nothing chosen for you; no mixed currencies. |
| 2:20 | Resurrection | Sandboxed compile (time-lapse), ATmega emulator | The telegraph's new brain runs. |
| 2:36 | Resurrection | Repair: device log, brownout found | Paste what it printed. |
| 2:44 | Close | End card with credits | Open source, built with Kiro. |

## Before uploading

1. Watch it once at full speed and listen to the narration (the script checks levels and silences, not how it sounds).
2. Optional: cut in your own clip of a real board being flashed at the printed time. Don't add a board clip you didn't film.
3. Keep it **under 3:00**, use **no copyrighted music**, upload it to YouTube as **Public**, and say in the description that the voice is an AI voice.
