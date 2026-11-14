# Assessing student work

MEKNOVIA records the *process*, so you can assess more than a final demo. Everything below is something a student's project actually holds. Ask for an **export ZIP** (with its `DOSSIER.md`) and **import it** into your own account ([Hand in, mark, return](../guides/hand-in.md)), or a link to a published project. Record the mark and comments in **Review & feedback** and send the ZIP back.

## What there is to look at

| Evidence | Where | What it tells you |
|---|---|---|
| **Spec** (`README.md`) | Files | Do they understand what they're building and what could go wrong? Are *Known unknowns* honest? |
| **Parts list** | `bom/price-list.json` | Can they choose and price parts? Did they check alternatives against datasheets? |
| **Circuit** | `hardware/circuit.json` | Is it complete, consistent and correct for the chip? |
| **Firmware** | `firmware/…` | Does it do what the spec says? Is it readable? |
| **Revision history** | each file | Did the design evolve, or arrive all at once? |
| **Build progress** | Build | Did they work step by step, with photos and notes? |
| **Test records** | Testing | Did they predict, measure and compare honestly? Including failures. |
| **Troubleshooting** | Troubleshooting | Do they diagnose methodically, with the safest check first? |
| **Evidence level** | Verify & share | How far is the work backed by records? |
| **Reports** | a published project | How did their work hold up for someone else? Are the reports they wrote on others' work useful? |
| **Declared hazards** | Overview | Did they take safety seriously? |

## A rubric you can adapt

| Criterion | Developing | Secure | Excellent |
|---|---|---|---|
| **Understanding** | README restates the task | README explains how it works and why parts were chosen | README anticipates failure modes and states known unknowns |
| **Design** | circuit or parts incomplete | consistent circuit, priced parts, compiles | alternatives compared; choices justified from datasheets |
| **Process** | few revisions, no build photos | steady revisions; photos on most stages | each change explained; notes on blocked or skipped steps |
| **Testing** | no tests, or only simulated | manual tests with measurements and expected results written beforehand | repeats after changes; failures recorded and explained |
| **Troubleshooting** | guesses | ranked checks, results written down | root cause found, resolution recorded, lesson stated |
| **Safety** | hazards undeclared | hazards declared, steps acknowledged | hazards analysed and mitigations in the plan |
| **Communication** | unpublished or unclear | clear README and summary | peers could (and did) reproduce it |

## Using the evidence levels

Levels are a quick sanity check, not a grade.

| Level | Reasonable expectation |
|---|---|
| *Proposed* | a design, not yet checked |
| *Simulated* | the student ran it and recorded a simulation result |
| *Built* | the build was completed with photographic evidence |
| *Tested* | built and passed hands-on tests |
| *Reproduced* | someone else built it from the published version |

Be aware of what each level **can't** show. *Built* depends on the student marking steps done; *Tested* depends on their own records. The tool can't see the bench. Combine the records with a demonstration or a short viva.

## Reading a build for integrity

- **Photo and note on each stage?** Real work leaves traces; fabricated work tends to be tidy.
- **Test timestamps and project revision** each result was recorded against. Do they match the history?
- **Simulation vs manual:** a test labelled *manual* with no photo and no measurements deserves a question.
- **Forked from?** The overview and `docs/ATTRIBUTION.md` show a fork's origin. Check they credited it and changed something.

## Assessing peer reports

A good report states what they built, with which parts, what happened, and what the instructions lacked. "It worked" alone isn't a report. A failed report with a clear cause is strong work.

## Fairness

AI can write plausible files and plans. If students may use it, assess what the AI *can't* do: the real measurements, the photos, the decisions in the notes, the troubleshooting log, and being able to explain the circuit out loud.
