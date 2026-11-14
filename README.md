# MEKNOVIA

> Build what the world forgot. Invent what it hasn't seen.

MEKNOVIA is an open-source engineering workspace for real hardware. It takes a
builder from an idea, a broken device or a forgotten invention to a working,
documented build: research, parts and prices, circuit, 3D assembly, firmware,
upload, testing, troubleshooting, and sharing.

It is made for beginners, students, teachers, makers and repairers. Every result
is labelled for what it is (generated, simulated, assembled or physically
verified), and the app never invents prices, datasheets, citations or test
results. It stays usable without any AI provider.

It runs on your own computer. A hosted instance can be deployed for people who
don't have a suitable machine.

## What you can do

| Area | What it does |
| --- | --- |
| **Projects** | Reconstruction, invention, restoration or experiment, each a persistent workspace with a revisioned file tree and full history. |
| **Research and parts** | Agent-assisted research; a parts list with live supplier prices (Mouser) and where to buy tools (Parallel web search), using your own keys. |
| **Circuit builder** | Drag to wire parts; live wiring checks (shorts, missing resistors, unpowered modules, motors on pins). |
| **3D wiring view** | The assembly in 3D with wires and labels; click a part to zoom in and get step-by-step connection instructions. |
| **Flowcharts** | One chart per program module, charts that call each other, compiled to an Arduino sketch. |
| **Firmware** | The agent identifies the hardware and configures a sandboxed toolchain (Arduino CLI, PlatformIO, SDCC, cc65 and more). Builds run in Docker with no network. |
| **Upload and emulate** | Flash from the browser over Web Serial (AVR, ATmega2560, ATmega32U4, STM32, RP2040, ESP32) with read-back checks. Run builds in-browser on AVR, RP2040 and 8051 emulators. |
| **Module explorer** | Split a board into modules with explanations and hints; an agent can propose the split from a photo, and you decide what to accept. |
| **Build studio** | A step-by-step build plan with checklists, photo evidence and safety acknowledgements. |
| **Testing and troubleshooting** | Test records with evidence levels, and guided diagnosis of faults. |
| **Hand in and review** | Export a project as a ZIP; a teacher imports it, marks it and returns feedback that travels with the project. |
| **Community** | Publish snapshots with attribution and hazard warnings; others fork them and report whether they reproduced the build. |
| **Plugins** | Data-only plugins add circuit parts and chip profiles. |
| **Assistant** | Project-aware assistant with camera and voice, through Gemini, Bedrock, OpenAI-compatible, Anthropic or Meta models. |

## Install and run on your computer

Requirements: Node.js 20+, npm 10+, MongoDB 8, Redis 8, and Docker for firmware builds.

```bash
git clone https://github.com/mitmelon/meknovia.git
cd meknovia
docker compose up -d        # MongoDB and Redis
npm install
cp .env.example .env        # works as-is on your own machine
npm run dev                 # app on http://localhost:5173
npm run dev:worker          # background jobs, in a second terminal
```

Build the firmware toolchain images once (see [Install](docs/getting-started/install.md)).
AI providers, supplier and search keys are optional. Add them in `.env` or per user in
**Settings**.

To explore with sample data, run `npm run demo:seed`. It creates three local accounts
(`judge@`, `student@` and `lecturer@meknovia.demo`, password `meknovia-demo-2026`), a sample
project with a circuit, flowcharts and a module model, a published copy, and a hand-in ZIP in
`demo/`. Use it only on a database without real users.

## Host it for others

`docker-compose.deploy.yml` runs the web app, the worker, MongoDB and Redis:

```bash
export SESSION_SECRET=$(openssl rand -hex 24) ENCRYPTION_KEY=$(openssl rand -base64 32)
docker compose -f docker-compose.deploy.yml up -d --build
```

Put HTTPS in front of it: camera, microphone and Web Serial need a secure origin. See
[Deploying](docs/developers/deployment.md) for the checklist and security notes.

## Documentation

Full documentation is in [`docs/`](docs/README.md), organised for
[getting started](docs/getting-started/install.md), [guides](docs/guides/README.md),
[educators](docs/educators/README.md), [developers](docs/developers/README.md) and
[reference](docs/reference/README.md).

- What is built and what is verified: [PROJECT_STATUS.md](PROJECT_STATUS.md)
- Why it is built this way: [TECHNICAL_DECISIONS.md](TECHNICAL_DECISIONS.md)

## Built with Kiro

MEKNOVIA was built with [Kiro](https://kiro.dev). The `.kiro/` directory contains the spec
(requirements, design, tasks), steering, agent hooks, custom agents and the MCP configuration.
The app's engineering checks are also available to AI agents as an MCP server
(`npm run mcp`) and as a Kiro power in `powers/meknovia-hardware`. Details are in
[KIRO_USAGE.md](KIRO_USAGE.md).

## Development

```bash
npm run typecheck
npm test                         # unit and integration tests (needs MongoDB and Redis)
npm run build && npm run test:e2e  # browser tests in real Chrome
```

One application, one `package.json`: `src/client` (React), `src/server` (Fastify, workers,
MCP server) and `src/shared` (Zod contracts). See [Contributing](docs/developers/contributing.md).

## Safety

MEKNOVIA flags mains electricity, high voltage, lithium batteries, lasers, heat, pressure,
moving machinery and chemicals, and requires acknowledgement before dangerous steps.
Generated instructions are not certified engineering advice. See [Safety](docs/guides/safety.md).

## License

[MIT](LICENSE)
