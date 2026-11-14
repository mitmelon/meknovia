# Core ideas

## A project is a set of files and records

Everything in a project is stored on the server and survives a refresh:

- **Files:** the spec, parts list, circuit, 3D assembly, firmware, build plan and your own notes. Text files live in the database with a full revision history.
- **Uploads:** photos, PDFs, videos. Kept unchanged as evidence and stored outside the database.
- **Records:** test results, build progress, troubleshooting issues, research reports, the project timeline.

Nothing lives only in a chat. The assistant reads your project; it doesn't replace it.

## Files have revisions

Every save creates a new revision. If you open a file, someone (or something) else changes it, and you then save, you get a *revision conflict* instead of silently overwriting. The **Revision history** button in the editor toolbar lists earlier versions and lets you restore one.

## Labels tell you how much to trust something

MEKNOVIA separates what a thing **is** from how much anyone has **checked** it.

### Files

| Label | Meaning |
| --- | --- |
| **draft** | You edited it. Nothing has checked it since. |
| **AI-generated** | Written by the agent. Not compiled, simulated or checked. |
| **compiled** | Built successfully with the real toolchain. Not tested on hardware. |
| **simulated** | Ran in the emulator. Not tested on hardware. |
| **verified** | You confirmed it works on real hardware. |

Editing a file resets its label to *draft*, because it is no longer the thing that was checked.

### Prices

| Source | Meaning |
| --- | --- |
| **supplier listing** | A real listing returned by a supplier, with its link and the time it was read |
| **you entered** | A price or link you typed |
| **owned** | You already have it |
| **no price** | Nobody has priced it. It counts as unpriced in totals |

There is no "estimated price". If a price can't be sourced, the line stays empty.

### Whole projects: the evidence levels

| Level | What backs it |
| --- | --- |
| **Proposed** | A design nobody has checked yet |
| **Simulated** | A simulation run is recorded in Testing |
| **Built** | The build plan is finished and at least one step has evidence attached |
| **Tested** | Built, plus a hands-on test with the outcome *pass* |
| **Reproduced** | Someone other than the author built it from the published version and reported success |

The level never changes by itself, and you can only record a level your project's records support. See [Verify and share](../guides/share.md).

## Buildability is not correctness

The **buildability** score on the overview says how close a project is to something you could build: parts priced and in stock, a valid circuit, firmware that compiled, a build plan. It says nothing about whether the design is *right*. Only testing on real hardware shows that.

## Tasks run in the background

Research, file generation, price search, build planning and firmware builds run as background tasks. They appear in the bottom panel (**Activity**) with real status. You can leave the page and come back. They need the worker process to be running.

## AI is a tool, not the source of truth

The agent proposes; you decide. Model output is validated before it changes your files: a generated circuit that references a pin that doesn't exist, or a build plan that isn't valid, is rejected and retried, not saved. Generated text is always labelled as generated.

## Your project is private

A working project can only be opened by you. When you share, MEKNOVIA publishes a **copy** (a snapshot) that others can read and fork, and nothing else. Your uploads, conversations, test measurements, history, API keys and email are never part of it.
