# Engineering files

The **Engineering** section lists the files a buildable project needs, whether they exist yet, and how far each has been checked.

![The engineering panel](../assets/screens/22-engineering.webp)

## Generate project files

**Generate project files** (also in the header) creates, in one background task:

| File | Content |
|---|---|
| `README.md` | The spec: overview, how it works, requirements, safety notes, wiring, assembly, firmware and flashing, testing checklist, known unknowns |
| `bom/price-list.json` | The parts and tools, **without prices** |
| `hardware/circuit.json` | Components, pins and nets |
| `cad/assembly.json` | 3D parts and an enclosure |
| `firmware/…` and `firmware/build.json` | Source code and how to build and upload it for the identified hardware |
| `docs/test-plan.md` | What to test and how |

**With an AI provider** the agent writes them from your project description, research and photos. Each result is checked before it is saved: the circuit must be consistent (every connection points at a component and pin that exist, every net joins at least two points), and anything that doesn't fit its file format is rejected. Prices are removed from model output on purpose: a model can't know what a part costs today, so the parts list starts unpriced. You price it in [Parts](parts.md).

**Without an AI provider** the same button creates empty templates for any file that doesn't exist yet. It never overwrites a file you've written.

{% hint style="info" %}
With an AI provider, generating again **writes new revisions of the generated files**, replacing what is there now. The previous version stays in each file's revision history, but if you've edited the parts list or circuit by hand, load your version back from history (or copy it aside first) rather than regenerating over it.
{% endhint %}

## The circuit

`hardware/circuit.json` opens as a diagram you can move around. Each part lists its pins; each wire is a connection in a net, coloured by kind (power, ground, signal, data). A signal driven by the microcontroller names its **controller pin** (`mcuPin`), spelled the way the chip's own documentation spells it: `D13` or `A0` on an Arduino, `GP15` on a Raspberry Pi Pico, `P1.0` on an 8051. The simulator matches on these names to light LEDs.

![The circuit](../assets/screens/32-file-circuit.webp)

The diagram records how you intend to wire things. MEKNOVIA doesn't simulate the analogue behaviour of a circuit, so a diagram that looks right isn't proof the circuit works.

## The 3D assembly

`cad/assembly.json` places parts in a 3D scene with an enclosure that can have holes for LEDs, buttons and cables. Parts come from a built-in library (Arduino Uno and Nano, ESP32 DevKit, Raspberry Pi Pico, breadboards, LEDs, resistors, capacitors, push buttons, SG90 servo, DC motor, battery holders, 9 V battery, LiPo cell, OLED, 16×2 LCD, HC-SR04, relay module, generic sensor modules, prototype PCB, jumper wires), or from **primitives** (boxes, cylinders, spheres, cones, tori) the agent combines for anything else. Each part records whether its dimensions come from a datasheet, were measured, or are estimated.

![The 3D assembly](../assets/screens/33-file-assembly-3d.webp)

Check dimensions against the real part before you cut or print an enclosure.

## Test plan

`docs/test-plan.md` is written to be followed with a multimeter and the real device. Record the outcomes in [Testing](testing.md).
