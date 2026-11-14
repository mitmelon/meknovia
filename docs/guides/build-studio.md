# Build studio

**Build** turns your project into a step-by-step plan you work through. The plan is a file (`build/plan.json`); your progress is stored separately.

![The build studio](../assets/screens/23-build.webp)

## Getting a plan

- **Plan with the agent** (needs an AI provider) reads your spec, parts, circuit, firmware and test plan and writes stages and steps, ordered so mistakes are cheap: check parts, small sub-assemblies, continuity checks with the power off, power-up last. You can add notes first ("I only have a soldering iron, no breadboard").
- **Start an empty plan** gives you a starter you edit by hand.
- If you **plan again**, steps that haven't changed keep their ids, so your progress carries over. Progress for steps that no longer exist is kept but hidden.

## A step

Each step has:

- **Instructions** (formatted text), the **parts** and **tools** it uses, an estimated time.
- A **checklist** you tick off.
- An **expected result**, so you know what "right" looks like.
- An **evidence hint** (what a useful photo shows).
- A **kind**: prepare, solder, assemble, wire, program, test, safety, other.
- A **safety note** with a level: none, caution or danger.

## You decide the status

Set each step to **to do**, **doing**, **done**, **skipped** or **blocked**. MEKNOVIA never changes a status for you. You can add a **note** and up to 12 photos or videos as **evidence** (upload new ones or pick from your project's uploads). A photo is evidence, not verification: it shows what you did, not that it's right.

**Blocked** is always allowed, because saying you're stuck should never be refused. Use **Ask the assistant to look** on a step to send it, with your photos, to the assistant.

## Safety is enforced

A step with `requiresAck` (always the case for **danger** steps) can't be moved to *doing* or *done* until you've read and acknowledged its safety note. This is enforced by the server, not just the page. The acknowledgement is recorded with a time.

## What the plan feeds

- The **assistant** sees a short summary: how far you are, the current step, your checklist and your note. It doesn't get the whole plan.
- The **export** includes a progress table.
- The **evidence level** *Built* needs every step done or skipped, with evidence on at least one. See [Verify and share](share.md).

## Writing a plan by hand

The format is in [Data and file formats](../developers/data-model.md). Keep step ids lowercase with dashes (`wire-led`) and don't rename them if you want progress to follow.
