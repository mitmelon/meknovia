# Circuit builder, 3D wiring, flowcharts and module explorer

Four tools for people who want to understand and design hardware without writing everything by hand. Everything they make is an ordinary project file, so it is saved in your history, exported in the ZIP, and can be handed in or published like the rest of the project.

## Circuit builder

Open **hardware/circuit.json** in the file tree.

- **Add part** puts a part from the list into the diagram. Resistors, LEDs, buttons, a buzzer, a motor, a servo, a potentiometer, a light sensor, a few modules and a battery are built in. Plugins can add more (see below).
- **Wire** by dragging from one pin to another. Dragging onto a wire that already exists joins them into one connection.
- **Select and press Delete** to remove a part or a wire. Drag a part to move it.
- **Save** writes the file. **Discard** drops your unsaved changes.

The **Checks** panel on the right points out common mistakes as you wire: power joined to ground, an LED with no resistor in series, a resistor with both ends on the same wire, a sensor or module whose power pin isn't connected, a motor wired straight to a board pin, and references to parts or pins that don't exist. These are wiring rules. The panel does not simulate the circuit and cannot tell you the design works. Always check a design against the datasheets of your real parts.

## 3D wiring view

Open **cad/assembly.json**. If the project also has a circuit, the 3D view draws the circuit's connections as wires between the parts.

- Wires are coloured by kind (red power, grey ground, amber signal, blue data). Labels show part names and connection names. Toggle both from the toolbar.
- **Click a part** (or pick it in the list) to zoom to it. The card shows **How to connect it**: ground first, then power, then signals, in plain words.
- **Wire ends are approximate.** MEKNOVIA does not know where each pin is on a 3D model, so wire ends are spread along the top edge of each part in pin order. Use the steps, not the exact position of a wire, when you build. Wires to a part that has no 3D model are not drawn, and the view says how many.

## Flowcharts

Open **Flowcharts** in the workspace list. Each chart is one **module** of your program, stored as `software/charts/<name>.json`.

1. Type a name (lowercase, like `blink_led`), choose when it runs, and press **New chart**:
   - *Runs forever* repeats like Arduino's `loop()`.
   - *Runs once at start* is `setup()`.
   - *Runs when another chart calls it* is a helper.
2. Use **Add** to put blocks in: set pin, dim pin (PWM), wait, read pin, set or change a variable, if, print to serial, or run another chart.
3. Connect blocks by dragging from the dot under one block to the dot above the next. An **If** block has a *yes* and a *no* exit.
4. Click a block to set its values on the right. A block with a bad value turns red and the chart can't be saved until it is fixed.

The **Generated sketch** panel shows the Arduino code for all your charts. **Use as main firmware** replaces `firmware/main/main.ino` after you confirm; the old version stays in its history. Then use **Firmware** to build, emulate and upload as usual.

**Step through** runs the charts block by block, in the same order as the generated sketch: setup charts once, then the loop charts. The current block lights up, and the panel shows the pins (as on/off levels), variables and serial output. Set the value each read pin sees to try both sides of an If. It is a logic preview. Waits pass instantly and nothing electrical is simulated; use the emulator in Simulation for that.

Limits, on purpose: a chart is a one-way path (to repeat something, use the *forever* trigger), charts can't call each other in a circle, and a pin can't be both an input and an output. MEKNOVIA checks the structure of the sketch. Whether it builds for your board is decided by the real compiler in **Firmware**.

## Module explorer

Open **Module explorer** to split a board into the parts that do one job each: power input, main chip, memory, buttons, output and so on.

- **Add** a module, give it a name and say what it does and what a beginner could look at to check it. **Mark where it is** lets you drag a box on a photo of the board.
- Each module records **how you know**: *read* on the board or in a document, *judged from the photo*, *assumed* from general knowledge, or *measured* by you. A separate **condition** (unknown, ok, suspect, failed) is your own finding.
- The photo list shows the photos you uploaded first. AI concept renders come last, because a render is not evidence of what your board looks like.
- **Ask the agent to split this board** sends the photo to your AI provider. The answer is saved as a **proposal**. It never becomes your module model until you press **Accept**. An agent can't claim anything was measured and can't say a module is fine or broken, because it cannot test your board. Without a provider the button reports that plainly and you can still fill everything in by hand.

Not built yet: reading a connected device and finding a failing part from logs. The module model is the foundation for that.

## Plugins add parts

**Settings → Plugins** installs a small JSON file that adds parts (and chip profiles) to the circuit builder. These are data-only: nothing in a plugin is ever run. Parts from a plugin show the plugin's name in the part list. See [Plugins](../developers/plugins.md).
