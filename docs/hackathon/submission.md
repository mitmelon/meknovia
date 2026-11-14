# Kiroween 2026 submission kit

Category: **Resurrection** (reconstruct forgotten technology). Change it in the form if you disagree. Do not claim a bonus you don't qualify for.

## Checklist against the official rules

| Rule | State |
|---|---|
| Built with Kiro, `.kiro/` at repo root and not in `.gitignore` | Done. Contains `specs/`, `steering/`, `hooks/`. |
| Public GitHub repo (not GitLab/Bitbucket) | **You**: push and make it public. |
| Open-source licence detectable in the repo's About box | `LICENSE` is MIT. GitHub detects it after the push. Check the About box. |
| Working app URL, free for judges until judging ends (Jan 29, 2027) | **You**: deploy with `docker-compose.deploy.yml`, then run `demo:seed` so judges can sign in. |
| Login details and instructions in the form's private field | Use the text below. |
| Text description of features | Draft below. |
| Demo video under 3 minutes, public on YouTube, no copyrighted music | **You**: record from [demo-script.md](./demo-script.md). |
| Write-up on how Kiro was used | [KIRO_USAGE.md](../../KIRO_USAGE.md). Edit it if you used more than it says. |
| New project built during the submission period (from Oct 30, 2026) | History starts 2026-11-12. Pre-existing code is disclosed below. |
| Third-party services you are authorised to use | AI providers, Mouser and Parallel are used only with keys users supply. |
| English | Yes. |

## Bonus prizes (only if true)

- **Blog post**: publish a post on a third-party platform that says it was written for the Kiroween 2026 hackathon. Paste the URL.
- **Social Blitz**: a post that *starts with* `#KiroweenHackathon26`, about your favourite thing about Kiro, posted before Dec 4. Paste the link.
- **Student**: only if every team member is currently enrolled. Provide LinkedIn, student email, year, degree and school.
- **Startup, Ghost of Kiroween Past, Kiro Crew**: skip unless they apply. This project is not a Kiro Crew app.
- **Best Demo**: awarded from the Presentation score, so the video matters.

Also: request Kiro credits through the Credit Request Form by **Dec 1, 12:00 pm PT**. Submission closes **Dec 4, 2:00 pm PT** with no extensions.

## Disclosed third-party code

Standard dependencies from npm (see `package.json`) plus:

- `avr8js` (AVR emulator), `rp2040js` (RP2040 emulator), `esptool-js`, `@xyflow/react`, `three`, Monaco editor.
- `public/emulators/rp2040-bootrom-b1.bin`: Raspberry Pi RP2040 boot ROM, distributed with the rp2040js demo (BSD-3-Clause, Raspberry Pi Trading Ltd). See the README next to it.
- The 8051 emulator core and all other application code were written for this project.

## Testing instructions (paste into the private field)

```
Open <YOUR APP URL>. Sign in with:
  judge@meknovia.demo / meknovia-demo-2026

1. Open "Morse key: telegraph resurrection". See Overview, Files, Firmware, Tools & equipment.
2. Firmware > build. Needs the worker and Docker; it reports plainly if unavailable.
3. Community > Discover shows the published copy; Fork it.
4. Hand-in flow: sign in as student@meknovia.demo (same password), export "Night telegraph (hand-in)".
   Sign in as lecturer@meknovia.demo, Projects > Import, upload the ZIP, open Review & feedback.
5. AI features and live prices need a provider/supplier key (Settings). Without one the app says
   "unavailable". It never invents results.
```

## Description draft

MEKNOVIA is an engineering IDE for people who want to reconstruct forgotten technology, repair broken hardware or build an original invention, from a first idea to a documented, shareable project. It keeps a persistent project (research, parts, circuit, firmware, tests, history) and labels every result as generated, simulated or physically verified. It compiles firmware in sandboxed containers, emulates AVR, RP2040 and 8051 programs in the browser, and flashes real boards over Web Serial with read-back checks. Students can hand in a project as a ZIP, a lecturer imports it, marks it and sends it back with feedback. Published projects carry hazard warnings, attribution and reproduction reports. Prices and suppliers come only from live lookups with the user's own keys.

What is not done is listed in [PROJECT_STATUS.md](../../PROJECT_STATUS.md).
