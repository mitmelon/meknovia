# MEKNOVIA — Product Vision

> **Tagline:** Build what the world forgot. Invent what it hasn't seen.

## What Meknovia is

Meknovia is an interactive engineering IDE that helps users research, understand,
design, construct, program, test, repair, and document real hardware projects.

It is **not** a landing page, chatbot, AI wrapper, or static dashboard. The product
is designed around a persistent engineering project, not around a conversation.

## Primary users

Beginners, makers, students, inventors, engineers, and repairers.

## Three primary project types

1. **Reconstruction** — Reconstruct forgotten inventions, historical technologies,
   abandoned prototypes, and documented-but-unfinished inventions.
2. **Invention** — Transform a user's original idea, description, photograph, or
   sketch into a buildable engineering project.
3. **Restoration** — Diagnose, repair, and restore existing broken hardware,
   including proposing a reconstruction when original parts are unavailable.
4. **Experiment** (secondary) — A learning experiment.

## Complete user journey

Idea / Discovery → Research → Engineering → Components → Procurement →
Construction → Programming → Testing → Documentation → Sharing

## Core product principles (non-negotiable)

- Build a working application, not just visual screens.
- Use real backend persistence, real authentication and authorization.
- Use a provider-independent AI abstraction layer; never hardcode one model provider.
- Never invent research results, datasheets, component specs, prices, suppliers,
  or test results.
- Always distinguish generated, researched, simulated, assembled, and physically
  verified results.
- Never expose provider API keys to the browser.
- Build the core experience so it remains usable even when an AI provider is
  unavailable.
- Avoid unnecessary AI requests and never resend entire project histories.
- Never claim an external integration works unless it actually works.
- When a third-party service is not configured, show a clean integration interface
  and an honest unavailable/configuration state — never fake success.

## Safety and trust

Safety is a core requirement. Flag mains electricity, high voltage, lithium
batteries, lasers, high temperatures, pressurized systems, moving machinery,
hazardous chemicals, medical devices, and automotive safety systems. Display
appropriate warnings, require acknowledgement for dangerous work, and never present
generated instructions as certified engineering advice.

## Definition of done (north star)

A user can register and log in; create a project; persist after refresh; upload and
preview materials; navigate the IDE workspace; create and edit project artifacts;
see background tasks report real status; use AI through a configured provider with
graceful provider-error handling; have the copilot retrieve relevant project
context; edit and save BOM items; save build steps and progress; record test
results; preserve project history; protect private projects; start the app via
documented instructions; and have automated tests covering core workflows.

A feature that is not implemented must be clearly identified as unavailable or
planned. Never simulate completion.

## Current status

The project is in early foundation-building (Phase 1). See
`.kiro/specs/meknovia/tasks.md` for implemented vs. planned status.
