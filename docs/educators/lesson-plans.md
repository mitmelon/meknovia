# Lesson plans

Four lessons that use real features and produce checkable evidence. Each fits a 90-minute session, with the third and fourth over two. They assume [Classroom setup](classroom-setup.md) is done.

---

## Lesson 1: Light and a loop (no hardware needed)

**Aim:** students understand a circuit, a pin and a program, and see the difference between *compiles* and *works*.

**You need:** a published starter project of your own (an Arduino Uno LED blink) for students to fork. Or let them generate one with an AI provider.

1. **Hook (10 min).** Show a blinking LED in the **Simulation** panel. Ask: *is this the real thing?*
2. **Fork and explore (20 min).** Students fork the starter and open `circuit.json`. Ask them to name each part and what each wire is.
3. **Predict (10 min).** Before running anything, each student writes in Testing: *test name, expected result* ("LED on D13 turns on and off about every half second").
4. **Build and run (20 min).** **Firmware → Build**, then **Simulation → Run firmware**. Compare with the prediction.
5. **Break it (20 min).** Change the delay or the pin number in the source. Rebuild. Observe: what changed in the simulator, and what would have to change in the wiring?
6. **Record (10 min).** **Record result** in the simulator, then add their own note. Point out it's saved as *inconclusive* and why.

**Evidence to collect:** a simulation test record per student; the fork's revision history.
**Level reached:** *Simulated*.
**Discuss:** why isn't a simulated pass the same as a real one?

---

## Lesson 2: Measure before you believe

**Aim:** reading a datasheet and a multimeter, and recording measurements.

**You need:** multimeters, a battery pack (4×AA), resistors, LEDs, breadboards.

1. **Predict (10 min).** With Ohm's law, calculate the current through a 220 Ω resistor from 4.5 V. Write it as an *expected result*.
2. **Build the loop (25 min).** Battery, resistor, LED on a breadboard. Power **off** while wiring.
3. **Check for shorts (10 min).** Continuity test with the battery disconnected.
4. **Measure (20 min).** Voltage across the resistor and the LED, then current in series.
5. **Record (15 min).** In **Testing**, one record per measurement with the name, value and unit, and *pass/fail* against the prediction. Attach a photo.
6. **Reflect (10 min).** Where did reality differ, and why? (Meter accuracy, battery voltage under load, LED forward voltage.)

**Evidence:** test records with measurements and photos.
**Safety:** low voltage only; no shorts; discuss why.

---

## Lesson 3 (two sessions): Build the soil moisture alarm

**Aim:** a complete small project, from plan to test.

**Session A: design.** Students create a project (type *invention*), declare hazards (battery), and use **Generate project files** (or write them). They check the circuit against the README, price the parts in the parts list (mark what's in the kit as *owned*), and read the build plan.

**Session B: build and test.** Follow the **Build** plan, marking steps and attaching a photo to each stage. Students calibrate the dry threshold in air and in water and record both. They use **Troubleshooting** for whatever goes wrong.

**Evidence:** build progress with photos on each stage; at least two manual test records; one troubleshooting issue with a resolution.
**Level reached:** *Built*, then *Tested*.

---

## Lesson 4 (two sessions): Peer reproduction

**Aim:** experience why independent reproduction matters.

**Session A.** Each student publishes the project from Lesson 3 (title, summary, licence, hazards reviewed). The class chooses a licence together and discusses what it means.

**Session B.** Each student **forks a classmate's project** and builds it *only from what's published*. They post a report: worked, partly, or didn't, with what they built and what happened. Authors read the reports and write a new version with a change note.

**Evidence:** a published project and its versions, a report written and one received.
**Level reached:** *Reproduced* for projects that got a successful report.
**Discuss:** what was missing from the instructions? What would have made the report unnecessary?

---

## Adapting

- **Older students:** use a different chip (an ESP32 or a Pico). Let **Identify hardware** configure the toolchain, then compare `build.json` between two boards.
- **Restoration or history:** a *reconstruction* project, where the research report's *missing information* is the assignment.
- **No computers per student:** pairs per computer; one drives while the other writes the expected result.
