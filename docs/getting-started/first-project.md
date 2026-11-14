# Your first project

This walks through one small project from nothing to a tested, exportable design: a **soil moisture alarm** that lights an LED and sounds a buzzer when a plant's soil is too dry. It uses an Arduino Uno, the most common starter board.

You can follow it **with or without an AI provider**. Where the AI would help, the page says what to do instead if you don't have one.

{% hint style="info" %}
Nothing in this walk-through needs you to own any hardware. You can do every step except the last physical ones (building and testing on the bench) on screen.
{% endhint %}

## 1. Create your account

Open the app, choose **Create account**, and use an email and a password of at least 8 characters. You are asked a few things once:

- **Display name.** Shown only if you later publish a project.
- **Country and currency.** Used for price display and shipping hints.
- **Experience level** (beginner, maker, student, engineer, researcher) and **explanation level** (simple, detailed, technical). They change how things are explained, never what you're allowed to do.

You can change all of it later in **Settings → Account**.

![Account settings](../assets/screens/40-settings-account.webp)

## 2. Start a project

Choose **New project**. There are four starting points: *reconstruct* something forgotten, build your own *invention*, *restore* something broken, or run a learning *experiment*. See [Project types](../guides/project-types.md). For this walk-through choose **invention**.

1. **Describe it.** Give it a name and write what you want, roughly:
   *"A small device that beeps when my plant's soil gets too dry. Battery powered, with a buzzer and an LED."* You can drop in photos, sketches or PDFs. They are kept unchanged as evidence.
2. **Quick questions.** Everything is optional: the tools you own, your budget and similar. They tailor explanations and cost estimates.
3. **Review.** A page lists exactly what will happen. Nothing happens until you confirm. With an AI provider configured it also starts a research run; without one it creates an outline for you to fill in.

![The new project page](../assets/screens/12-new-project.webp)

Your project is **private**. Only you can open it.

## 3. Look around the workspace

The left side is the **explorer**: your project's files on top, then the sections (Overview, Files, Research, Engineering, Build, Hardware, Firmware, Simulation, Testing, Troubleshooting, Export, Verify & share, History). The middle is the editor with tabs. The right side is the assistant. The bottom panel shows background tasks.

![The workspace overview](../assets/screens/20-workspace-overview.webp)

Panels hide and show with `Ctrl/⌘ B` (explorer), `Ctrl/⌘ J` (bottom panel) and `Ctrl/⌘ I` (assistant). `Ctrl/⌘ K` searches everything.

## 4. Get the engineering files

Open **Engineering**. It lists the files a buildable project needs: a spec (`README.md`), a parts list, a circuit, a 3D assembly, firmware and a test plan.

- **With an AI provider:** choose **Generate project files**. The agent writes all of them from your description. Every generated file is labelled *AI-generated* until something checks it.
- **Without one:** the same button creates empty templates for any file that doesn't exist yet. Fill them in yourself; the editors for the parts list, circuit and 3D assembly are visual.

![The engineering panel](../assets/screens/22-engineering.webp)

Read the generated README before you trust it. It is a draft written by a model.

## 5. Price the parts

Open `bom/price-list.json` (the **parts list**). Each line has a name, a quantity and a search description. You can:

- type a price yourself (marked *you entered*),
- mark a part you already own (price 0),
- click **Find cheapest parts** if you have a Mouser key: it looks up real in-stock listings and picks the cheapest that has enough stock,
- open **Find alternative parts** on a line to compare other real listings.

Prices never come from a guess. A line with no price says so. See [Parts, prices and alternatives](../guides/parts.md).

![The parts list](../assets/screens/34-file-price-list.webp)

## 6. Check the circuit and the 3D model

`hardware/circuit.json` opens as a diagram, and `cad/assembly.json` as a 3D model with an enclosure. Both are real files you can edit. The diagram shows how parts connect; it does not prove the circuit works.

![The circuit diagram](../assets/screens/32-file-circuit.webp)

## 7. Build and run the firmware

Open **Firmware**. MEKNOVIA doesn't keep a list of supported boards. The hardware and how to build for it are written in `firmware/build.json`. With an AI provider, **Identify hardware** reads your project, works out what board and chip it is, and writes that file. Without one, you write it (the Uno example is in [build.json](../reference/build-json.md)).

Then press **Build**. The code compiles in a Docker sandbox. A green *Succeeded* means it **compiles**. It does not mean it works on your hardware.

![The firmware panel](../assets/screens/24-firmware.webp)

Next open **Simulation → Run firmware**. The built program runs in an emulator, and you see the pins change and the serial text appear. See [Simulation](../guides/simulation.md).

![Running the firmware in the emulator](../assets/screens/35-simulation.webp)

## 8. Plan and follow the build

Open **Build**. It holds a step-by-step plan (`build/plan.json`) in stages. With an AI provider you can ask it to write the plan from your files; otherwise write it yourself. You mark each step yourself: **doing**, **done**, **skipped** or **blocked**. MEKNOVIA never marks a step done for you, and a photo you attach is *evidence*, not proof.

Steps with a safety note stop you until you acknowledge it. Dangerous steps always do.

![The build studio](../assets/screens/23-build.webp)

## 9. Record what really happened

When you've built it, open **Testing** and record what you measured: the name of the test, what you did, what you expected, what happened, and the outcome (pass, fail, inconclusive, pending). Tests recorded from the emulator are labelled *simulation* and saved as *inconclusive*, so they can never be mistaken for real results.

![Testing](../assets/screens/26-testing.webp)

If something goes wrong, use **Troubleshooting**: describe the problem and work through checks ranked from safest and cheapest first.

## 10. Keep it, or share it

- **Export** downloads one ZIP with every file, your original uploads, a CSV price list and a dossier that states what is generated, compiled or verified.
- **Verify & share** shows how much of your project is backed by evidence, and lets you publish a snapshot to the community. See [Verify and share](../guides/share.md).

![Verify and share](../assets/screens/50-verify-share.webp)

## What next

- Read [Core ideas](concepts.md) to understand how MEKNOVIA labels what is real.
- Follow [A path from beginner to professional](../learn/path.md) for what to try next.
- Read [Safety](../guides/safety.md) before you power anything.
