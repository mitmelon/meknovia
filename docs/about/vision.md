# What MEKNOVIA is for

> Build what the world forgot. Invent what it hasn't seen.

## The idea

Hardware used to be something you learned from a relative, a club or a library. Now most people have never opened a device, and the knowledge to repair or recreate old things is disappearing as fast as the things themselves.

MEKNOVIA exists so that **anyone can make, repair and understand real hardware at home**: a teenager who wants to build a gadget they thought of, a grandparent whose radio stopped working, a student on a first electronics course, a repairer with a box of dead boards, an engineer rebuilding a forgotten design.

It does this as a **workspace**, not a chatbot. A project persists, you can open every file, and every claim says how much it has been checked.

See [Use cases](use-cases.md) for what people actually do with it.

## Who it is for

| If you are… | MEKNOVIA helps you… |
|---|---|
| **A young maker** who has an idea and a phone full of videos | turn the idea into a parts list, a circuit, code and a step-by-step plan you can actually follow |
| **Someone older with a broken radio, clock or toy** | find out what is wrong, safely, one cheap check at a time, and decide what to replace |
| **A beginner** | learn by doing a real project, with explanations at the level you choose |
| **A teacher** | run a class where students produce evidence, not just answers |
| **A restorer or historian** | reconstruct something with the gaps in the record left visible |
| **An experienced engineer** | skip the boilerplate: identify the chip, get a toolchain, emulate, upload, document |

## What we want to achieve

1. **Make building feel possible.** A first-timer should reach a blinking light, then something useful, without getting lost.
2. **Make repair normal again.** Understand what is inside a device and what each part does, and diagnose it without guessing.
3. **Make knowledge last.** Forgotten designs are reconstructed, documented and shared with the history kept honest.
4. **Keep people safe.** Hardware can hurt. Hazards are flagged, dangerous steps need acknowledgement, and nothing is presented as certified.
5. **Keep it honest.** Never invent a price, a datasheet, a source or a test result. Say what is generated, simulated, built or verified.
6. **Keep it open.** Work can be exported, shared under a licence you choose, forked with attribution and reproduced by others. The platform can be extended by other people.

## How it works, in one paragraph

You describe an idea, a broken device or something you want to bring back. MEKNOVIA researches it, writes the spec, lists the parts and tools with real prices where it can find them, draws the circuit and the 3D model, plans the build, identifies the chip and configures a real toolchain, compiles the firmware in a sandbox, runs it in an emulator, uploads it from your browser, helps you test and fix it, and lets you share the result for others to build and check. AI does the heavy lifting where it exists. **Everything still works without it**, because the project is the product.

## Principles we won't give up

- **Evidence over claims.** Levels like *Built* and *Tested* are backed by your own records and never granted automatically.
- **Private by default, shared on purpose.** Your working project is only yours.
- **You hold the keys.** You can bring your own AI and search keys; they stay on the server and are never shown again.
- **Honest limits.** If something isn't set up, isn't built yet, or hasn't been tried on real hardware, the interface and these docs say so. See [What works and what doesn't](../reference/status.md).
- **Small, real steps.** A tool that makes a beginner feel capable is worth more than one that impresses an expert once.

## Where it is going

The core is built. The roadmap, kept in [the spec](../reference/roadmap.md), adds: a **plugin system** so other developers can extend it; a **tools and equipment** guide with where to buy and what it costs; a hands-on **circuit builder** and a guided 3D wiring view; **visual programming** with connected flow charts; and a **hardware explorer** that takes a board you upload and breaks it into understandable modules, then, when you connect the real device, reads it, logs it and helps find what's failing.
