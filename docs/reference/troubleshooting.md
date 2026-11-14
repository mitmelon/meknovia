# Troubleshooting and FAQ

First stop: **Settings → System**. It shows what this server can do right now (database, queue, AI providers, Docker toolchains) and what your browser supports.

## Setting up

**The page loads but every request fails.** The API isn't running, or the dev server's proxy points at the wrong port. The API listens on `PORT` (4000 by default); `vite.config.ts` must proxy `/api` to the same port.

**A task stays "pending" forever.** The worker isn't running. Start it (`npm run dev:worker` or `npm run worker`). Check Redis is reachable.

**`npm run build` makes a development bundle.** `NODE_ENV` is set in `.env`. Remove it.

**The server won't start in production.** `SESSION_SECRET` must be set and at least 16 characters.

**Saved API keys stopped working after a redeploy.** `ENCRYPTION_KEY` (or `SESSION_SECRET` if it isn't set) changed. Saved keys and two-factor enrolments are encrypted with it and can't be read. Put the old value back, or re-enter the keys.

## AI

**"Assistant unavailable" or `AI_UNAVAILABLE`.** No provider is configured. Add a key in **Settings → AI providers & keys** or set one on the server.

**A provider error appears.** The message comes from the provider (bad key, quota, model not enabled, rate limit). Test the key in Settings. For Bedrock, the models must be enabled in your AWS account and region. For OpenAI-compatible and Anthropic, the model name is required.

**Generated files were rejected.** The model returned something that didn't match the file format (for example a circuit pointing at a pin that doesn't exist). It is retried once. If it still fails, nothing is saved. Try again, or write the file yourself.

## Parts

**"Supplier unavailable".** No Mouser key. Add one, or enter prices by hand.

**Some parts have no price.** Nothing in stock matched your search words in the quantity you need. Change the search words, check stock, or enter a price yourself.

## Firmware

**"Unavailable" on a build.** Docker or the toolchain image isn't available to the worker. Build the images and check **Settings → System**.

**The first build is very slow.** It installs the board core (ESP32 is about 1 GB). Later builds are fast.

**Compile failed.** Open the build's log. **Identify hardware** can read a failed log and propose a fix.

**Succeeded, but it doesn't work on my board.** A build only proves it compiles. Check the wiring and power, use the serial monitor, and see Troubleshooting.

## Upload from the browser

**No "Upload from the browser" panel.** `flashing.protocol` isn't set in `build.json`, or the chip isn't one MEKNOVIA can verify. Follow the written steps.

**"The board didn't answer."** Wrong port, wrong board, wrong baud rate in `build.json`, or another program has the port open (close the Arduino IDE's Serial Monitor). A charge-only USB cable is a common cause.

**"Wrong chip".** The chip on that port isn't the one in `build.json`. Pick the right port, or fix the hardware entry.

**Leonardo/Micro: it asks me to upload again.** That's expected. The board restarts into its bootloader and appears as a new USB device. Press Upload again and choose the new port.

**Pico: no RPI-RP2 drive.** Hold BOOTSEL while plugging it in.

**STM32: no answer.** BOOT0 must be high and the chip reset. TX and RX must cross, ground must be connected, and the serial settings must be 8 data bits, even parity, 1 stop bit (MEKNOVIA sets them).

**ESP32 can't connect.** Hold **BOOT** while it starts. Try 115200 baud in `build.json`.

**The browser says it can't use serial.** Use Chrome, Edge or Brave on a computer, on `localhost` or HTTPS.

## Simulation

**"No emulator for this chip".** Emulators exist for the ATmega328P family, the RP2040 and the 8051/8052. The Flow view still works.

**LEDs don't light.** The circuit's `mcuPin` names must match the chip's pin names (`D13`, `GP25`, `P1.0`).

**Pico: no Serial output.** Use `Serial` (USB) or `Serial1` (UART0). Output appears once the program has started USB.

## Accounts

**I forgot my password.** If the sign-in page shows **Forgot password?**, email is set up: use it. If not, the server's administrator must help.

**I lost my authenticator.** Use a recovery code at the two-factor prompt.

**Too many attempts.** Sign-in, two-factor and password reset are rate-limited. Wait for the time shown.

## Sharing

**Publish says I need a display name.** Set one in **Settings → Account**.

**I can't fork a project.** Its licence is *View only*, or it has been withdrawn.

**I can't post a report.** You must have forked the project, and you can't report on your own work.

## FAQ

**Does it work without AI?** Yes. See [Core ideas](../getting-started/concepts.md). AI adds research, generation, planning and the assistant.

**Is my project private?** Yes. Only publishing a snapshot shares anything, and only its text files.

**Can I use it offline?** The app runs on a server you control. Browser features like upload need only your browser and the board. Firmware builds work offline once cores are cached. AI and price search need the internet.

**Is the output safe to build?** Not automatically. Read [Safety](../guides/safety.md).

**Can I move my work elsewhere?** Yes: [Export](../guides/export.md) gives you plain files.
