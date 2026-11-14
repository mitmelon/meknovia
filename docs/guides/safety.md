# Safety

Hardware can hurt people. Mains electricity can kill. Lithium batteries can burn. A soldering iron, a laser or a motor can injure you before you notice. MEKNOVIA treats safety as part of the tool, and is honest about how much it can do.

{% hint style="danger" %}
**MEKNOVIA is not certified engineering advice.** Everything it generates, including plans, circuits, firmware, safety notes and diagnostic checks, is a proposal from software. A human who understands the hazards must check it. If you're not sure it is safe, it isn't.
{% endhint %}

## Declaring hazards

When you create a project (step *A few quick questions*) or on the **Overview**, say which of these your project involves. Hover a hazard for what it means.

| Hazard | Think of |
|---|---|
| Mains electricity | anything plugged into the wall |
| High voltage | above about 50 V, CRTs, flyback transformers, flash and tube supplies, charged capacitors |
| High current | power supplies, motors, batteries that can melt wire if shorted |
| Lithium battery | Li-ion and LiPo cells |
| Laser | any laser diode or module |
| High temperature | heaters, hot-air, anything that burns or ignites |
| Pressure | compressed gas or liquid |
| Moving machinery | motors, blades, gears |
| Hazardous chemicals | acids, solvents, flux fumes, electrolyte |
| Medical device | anything that diagnoses or treats a person |
| Automotive safety | brakes, steering, airbags |

If you're unsure, **declare it**. Nothing is lost by being cautious.

## What a declared hazard does

- A **Safety review required** panel shows on the project overview.
- The agent that writes your **build plan** is told about it, so the plan should contain matching safety steps.
- **Publishing** requires you to confirm you've reviewed the hazards, and the warnings are shown on the public page.
- A copy someone **forks** inherits the declared hazards.

## Safety in the build plan

Each step has a safety level: none, **caution** or **danger**. A step that needs an acknowledgement can't be started or finished until you've read and acknowledged its note. **Danger** steps always need it, and the server enforces it, not just the page.

## Rules of thumb

- **Mains power:** don't build or open mains-powered projects unless you are trained to. Use an isolated, enclosed, fused supply; prefer a ready-made certified adapter and work at low voltage instead.
- **Lithium cells:** use a proper charger and protection circuit. Never charge unattended. Never use a swollen or damaged cell.
- **Old equipment:** capacitors and CRTs can hold a lethal charge long after unplugging. Discharge them correctly or leave them alone.
- **Power off first** when wiring, and check for shorts with a multimeter before connecting a battery or supply for the first time.
- **Eyes and hands:** wear eye protection when soldering, cutting or using lasers.
- **Medical, automotive and similar:** don't use a hobby-built design for anything that affects someone's health or a vehicle's safety.

## What MEKNOVIA can't do

It can't see your workbench. It can't tell if a wire is mis-connected, if a part is counterfeit, or if your supply is what you think it is. A passing build, a green simulation or a photo is not a safety check.

## Sharing and safety

If you publish a project, its declared hazards stay on it. Anyone who builds from a shared design is responsible for checking it. See [Verify and share](share.md).
