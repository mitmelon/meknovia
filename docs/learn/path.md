# A path from beginner to professional

Each stage below gives you something to **do** in MEKNOVIA, what you should be able to explain afterwards, and what to be careful of. Move on when you can do the "show it" item without help.

{% hint style="info" %}
Times are rough guidelines for part-time learning. The evidence levels (Simulated, Built, Tested, Reproduced) are a good way to check your own progress: each stage should leave you with a project that's reached a higher level.
{% endhint %}

## Stage 1: Light something up (a few evenings)

**Do:** the [first project](../getting-started/first-project.md), or a plain LED blink. Create the project, generate or write the files, build the firmware, run it in the emulator.

**Learn:** voltage, current, resistance; why an LED needs a resistor; what a microcontroller does; the difference between compiling and working.

**Show it:** an LED blinking in the simulator, and an explanation of every line in its `circuit.json`. Evidence level: *Simulated*.

## Stage 2: Build it for real (a few weekends)

**Do:** buy the parts (use the parts list and, if you have a key, Mouser), follow the **Build** plan step by step, attach a photo to each stage, and record at least three tests.

**Learn:** reading a datasheet, using a multimeter (continuity, voltage), breadboards, soldering basics, checking for shorts before powering.

**Show it:** a working build with photos on the steps and passing manual tests. Evidence level: *Tested*.

**Careful:** battery polarity, shorts, hot soldering irons.

## Stage 3: Sense and respond (a month or two)

**Do:** add a sensor and a decision. Read analogue values, calibrate a threshold, print readings on the **serial monitor**. Use **Troubleshooting** every time something fails and write the resolution.

**Learn:** analogue-to-digital conversion, noise, debouncing, calibration, timing without `delay()`, reading serial output.

**Show it:** a calibration test record with real measurements, and a resolved troubleshooting issue.

## Stage 4: Different chips and tools (months)

**Do:** try a second family of board: an **ESP32** or a **Raspberry Pi Pico**. Let **Identify hardware** configure the toolchain, then **upload from the browser**. Run the Pico firmware in the emulator. Try an 8051 on the emulator for a look at a very different, older design.

**Learn:** that a chip is a family with a toolchain, a memory map and a bootloader; reading a chip's documentation; what a bootloader is; how timers and interrupts really work.

**Show it:** the same behaviour on two different chips, with `build.json` explaining the differences.

## Stage 5: Design, don't just follow (a year)

**Do:** start from your own idea, not a template. Write the README before the circuit. Pick parts yourself using **alternatives**, check each against its datasheet, and design the enclosure in the 3D assembly. Declare hazards honestly.

**Learn:** power budgets, voltage levels (3.3 V vs 5 V), protection (reverse polarity, fusing), buses (I²C, SPI, UART), choosing parts for availability and cost, designing for testing.

**Show it:** a design with a parts list you could actually order, a build plan someone else can follow, and a test plan with expected results written *before* testing.

## Stage 6: Share and be checked (ongoing)

**Do:** publish a version. Fork someone else's project and build it. Write an honest report, including if it failed. Answer questions in discussions.

**Learn:** that a design is only credible once someone else has built it from your instructions; how to write for a reader who can't ask you questions; how to give and take reproduction reports.

**Show it:** a project at *Reproduced*, and a report you wrote on someone else's.

## Stage 7: Professional practice

What changes in a professional setting that MEKNOVIA, being a workshop tool, does **not** do for you:

- **Standards and certification.** Anything sold, or connected to mains power or a vehicle, has legal requirements (CE, FCC, UL, battery transport, RoHS). MEKNOVIA's output is not certified.
- **Simulation of the analogue circuit** (SPICE) and **PCB layout** (KiCad, Altium). MEKNOVIA doesn't produce either.
- **Version control and review.** Export the project's ZIP into git; have another engineer review the circuit and the firmware.
- **Manufacturing.** Design for assembly, test jigs, supply-chain risk.
- **Safety engineering.** Hazard analysis, fault tolerance, failure modes.

Use MEKNOVIA for what it's good at: researching, prototyping, documenting and sharing. Use the proper professional tools when the stakes require them.

## If you're stuck

- Re-read [Core ideas](../getting-started/concepts.md).
- Use **Troubleshooting** and write down what you tried.
- Ask in the project's discussion, or ask the assistant with your serial output attached.
- See [Troubleshooting and FAQ](../reference/troubleshooting.md).
