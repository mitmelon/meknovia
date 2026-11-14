# Hardware and serial monitor

**Hardware** connects a real board to your browser so you can watch its output and give the assistant real context.

![The hardware section](../assets/screens/25-hardware.webp)

## Requirements

Web Serial works in **Chrome, Edge and Brave** on a computer, on `localhost` or over HTTPS. Firefox and Safari don't support it. The connection lives only in your browser tab. The server stores a record of devices you've used, never a live connection.

## Connect a board

1. Pick a **baud rate** (9600 and 115200 are the usual ones; use what your firmware sets in `Serial.begin`).
2. Press **Connect** and choose the port in the browser's dialog. The browser asks you each time; MEKNOVIA can't pick for you.
3. The board appears in the device list. MEKNOVIA shows what the USB IDs *likely* are (for example a common USB-serial chip). That is a hint from the IDs, not an identification: confirm the real board by its markings. You can name it.

Devices you've connected are remembered per project, so the assistant knows what hardware you use. **Forget this device** removes it.

## Serial monitor

Open the **Serial** tab in the bottom panel. You can read output, send text, clear the log, and pulse **DTR/RTS** to reset boards that reset that way. The most recent output can be included in a message to the assistant.

{% hint style="info" %}
Only one thing can use a serial port at a time. If another program (the Arduino IDE's Serial Monitor, for example) has it open, connecting fails. Uploading from the browser disconnects the monitor first.
{% endhint %}

## Boards that don't show up

- Try another USB cable. Many are charge-only.
- Some clones need a driver for their USB-serial chip.
- On Linux you may need to add your user to the `dialout` group.
- See [Troubleshooting and FAQ](../reference/troubleshooting.md).
