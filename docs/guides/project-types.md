# Project types

You choose a starting point when you create a project. It sets the questions you're asked and the way research and planning are framed. The files and tools are the same for all four.

| Type | Use it when | What to give it |
|---|---|---|
| **Reconstruction** | You want to bring back a forgotten invention, a historical device or an abandoned prototype. | The name, era, any photos, patents, manuals or sketches you have. |
| **Invention** | You have an idea of your own. | A rough description, sketches or photos. Rough is fine. |
| **Restoration** | Something you own is broken, or its parts are no longer made. | What it is, what it does or doesn't do, photos of the board and chips. |
| **Experiment** | You want to learn something or try a technique. | What you want to find out. |

## Reconstruction

Old designs rarely have complete records. MEKNOVIA's rule is that **missing information stays missing**. Research marks claims as unverified until a source is confirmed, and nothing is invented to fill a gap in the history. Typical flow:

1. Upload what exists: scans of patents, photos, schematics, notes.
2. Run **Research** (needs an AI provider). Read the references and check them yourself.
3. **Engineering → Generate project files** to get a modern, buildable interpretation: its spec says what is original and what is your reconstruction.
4. For parts that are no longer made, use [alternatives](parts.md) and check every substitute against its datasheet.

Old and obscure hardware is welcome. There is no list of supported boards: for firmware, MEKNOVIA identifies the real chip and picks a real toolchain for it (including 8051, Z80, 6502 and PIC through the *native* toolchain). See [Firmware](firmware.md).

## Invention

Start rough. The generated spec lists *Known unknowns*, which is your to-do list. Build the smallest version that tests the riskiest idea first, and record tests as you go.

## Restoration

Put the board photos in **Files**, then ask the assistant to look at them (see [the assistant](assistant.md)). Use **Hardware** to connect the device and watch its serial output. Use **Troubleshooting** to work through the fault with the safest checks first. If original parts are gone, ask the agent to propose a replacement design that does the same job, then check it the same way as anything else: it is a proposal, not a repair procedure.

{% hint style="warning" %}
Old equipment can hold dangerous energy: mains-powered gear, CRT and high-voltage supplies, capacitors that stay charged, old batteries. Read [Safety](safety.md) before you open anything.
{% endhint %}

## Experiment

A lighter project for learning. The same evidence rules apply, so an experiment you simulate and test properly can be shared like any other.
