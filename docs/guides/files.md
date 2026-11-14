# Files and revisions

There are two kinds of file in a project.

## Uploads (evidence)

Photos, sketches, documents, patents and videos you add under **Files**.

![The Files section](../assets/screens/21-workspace-files.webp)

- **Originals are never modified.** What you uploaded is what stays.
- The content of each file is **checked against its type**. A file that claims to be an image but isn't is rejected.
- Files are sorted into *Photos & sketches*, *Documents & patents*, *Videos*, *Source files* and *AI-generated*.
- Large files are stored outside the database, not in it.
- With an image-capable AI provider you can **render a concept image** from a prompt. The result is stored as *AI-generated* and never replaces your originals.

## Project files (the source tree)

The explorer shows an editor-style tree. These are text files kept in the database with their full history:

| File | What it is |
|---|---|
| `README.md` | The spec: how it works, requirements, safety notes, wiring, assembly, known unknowns |
| `bom/price-list.json` | The parts list with prices ([guide](parts.md)) |
| `hardware/circuit.json` | The circuit: parts, pins and connections |
| `cad/assembly.json` | The 3D assembly and enclosure |
| `firmware/…` | Your source code |
| `firmware/build.json` | The hardware and how to build and upload for it ([reference](../reference/build-json.md)) |
| `build/plan.json` | The build plan ([guide](build-studio.md)) |
| `docs/…` | Test plan, notes, attribution if you forked |

Open any of them from the explorer. The parts list, circuit and assembly open in **visual editors** with a *raw JSON* toggle. Code opens in the Monaco editor (the editor behind VS Code) with syntax colouring.

### Rules that keep files trustworthy

- **Structured files are validated when saved.** If `circuit.json` isn't valid JSON, or doesn't match its format, the save is refused with the reason. A bad file can't be stored by mistake, and neither can bad model output.
- **Revisions.** Every save is a new revision. The **Revision history** button in the editor toolbar lists them, and lets you load an earlier one into the editor (save to restore it). Up to 50 revisions are kept per file.
- **Conflicts.** If the file changed since you opened it, your save is refused rather than overwriting. Reload to see the latest.
- **Labels.** Each file shows how far it has been checked (draft, AI-generated, compiled, simulated, verified). See [Core ideas](../getting-started/concepts.md).
- **Binary files don't go here.** Only text lives in the project tree. Upload photos and PDFs instead.

### Tabs

Files open as tabs next to the sections. The small dot on a file in the explorer is its label: grey is *draft*, yellow *AI-generated*, blue *compiled or simulated*, green *verified*.
