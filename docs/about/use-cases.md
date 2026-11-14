# What to use MEKNOVIA for

MEKNOVIA is for anyone who wants to **make, repair, understand or teach real hardware**. These are the things people use it for, with what to do in the app for each. Each one links to the guide pages that go deeper.

## 1. Make something you thought of

*A teenager wants an alarm that goes off when someone opens their bedroom door. A gardener wants to know when the soil is dry.*

Start an **invention** project and describe it roughly. MEKNOVIA turns it into a spec, a parts list, a circuit, a 3D case, firmware you can run in an emulator, and a step-by-step build plan. Build it, record what you measured, and keep it or share it.

→ [Your first project](../getting-started/first-project.md) · [Engineering files](../guides/engineering.md) · [Build studio](../guides/build-studio.md)

## 2. Fix what's broken

*A grandparent's radio crackles then dies. A family's old clock radio won't set its time. A toy robot stopped moving.*

Start a **restoration** project. Add photos of the device and the board. Use **Troubleshooting** to work through the fault with the **safest and cheapest checks first**, writing down each result. Read the board's serial output if it has one. The safety panel stops you at anything dangerous (mains, charged capacitors, old batteries).

→ [Troubleshooting](../guides/troubleshooting.md) · [Hardware and serial monitor](../guides/hardware.md) · [Safety](../guides/safety.md)

## 3. Bring back something forgotten

*A 1980s synthesiser design from a magazine. A hand-cranked instrument from a patent. A trainer board nobody makes any more.*

Start a **reconstruction** project. Upload the patent scans, photos, and notes. Research writes a report that says **what is known and what is missing**, with references to check. MEKNOVIA doesn't fill gaps in history with guesses. For old chips (8051, Z80, 6502, PIC) it picks a real toolchain and, where one exists, an emulator.

→ [Project types](../guides/project-types.md) · [Research](../guides/research.md) · [Supported hardware](../reference/hardware-support.md)

## 4. Learn electronics by doing

*A beginner who has never held a multimeter. A self-taught maker moving from Arduino to ESP32 or Pico.*

Follow the **learning path**. Each stage gives you a project, what to be able to explain, and a check you can show: *Simulated*, then *Built*, then *Tested*. Set your explanation level to *simple* and the app explains in plain language.

→ [Learn from zero](../learn/from-zero.md) · [A path from beginner to professional](../learn/path.md)

## 5. Teach and assess

*A lecturer runs an embedded systems module. A makerspace runs a Saturday workshop.*

Students export their project, hand it in, and the lecturer **imports** it, reads the files and history, adjusts things, **marks it with criteria and comments tied to files and lines**, and **exports it back**. The student attaches the returned ZIP and sees the mark and every comment, and ticks them off as they fix them. Evidence levels and test records show process, not only the final demo.

→ [Hand in, mark, return](../guides/hand-in.md) · [For educators](../educators/README.md) · [Assessing student work](../educators/assessment.md)

## 6. Prototype and document for work

*An engineer needs a quick proof of concept with a bill of materials and notes a colleague can follow.*

Identify the chip, get a sandboxed toolchain, compile, upload from the browser, test, and **export a dossier** that says exactly what's generated, compiled, simulated and verified. Price the parts from real listings. Keep the revision history.

→ [Firmware](../guides/firmware.md) · [Parts and prices](../guides/parts.md) · [Export](../guides/export.md)

## 7. Cost a project before you commit

*"What will this cost me, tools included?"*

The parts list totals real prices, flags what's unpriced, and compares alternatives. The **Tools** section lists the tools the build needs, where to buy them and what they cost, from real pages.

→ [Parts](../guides/parts.md) · [Tools and equipment](../guides/tools.md)

## 8. Share a design, and have it checked

*A maker wants others to build their design and tell them if it works.*

Publish a snapshot under a licence you choose. Others read it, **fork** it with attribution kept, and post **reports** that say whether it worked. A design that someone else built successfully becomes **Reproduced**.

→ [Verify and share](../guides/share.md)

## 9. Run a repair café or club

*A volunteer group fixes things for neighbours.*

Each repair is a project: photos, checks, results, the fix. Export it as the record, or publish it so the next volunteer who sees the same fault starts further ahead.

## 10. Keep your own work safe

Everything is in plain files you can export any time, import on another machine, and read without MEKNOVIA.

→ [Export](../guides/export.md) · [Hand in, mark, return](../guides/hand-in.md)

## What it is not for

- **Certified or regulated products.** Anything sold, or on mains power, in a vehicle or a medical setting, needs proper engineering and certification. MEKNOVIA's output is a starting point, not a sign-off.
- **Analogue circuit simulation or PCB layout.** Use SPICE and a PCB tool for those.
- **Replacing a supervisor.** It flags hazards; it can't see your workbench.
