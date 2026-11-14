import type { HardwareModule, ModuleModel } from "./schemas/modules.js";

/**
 * Read-only device diagnostics: scan what a board printed on its serial port
 * for known failure signatures, and point at the kind of module involved.
 *
 * Every finding quotes the exact log lines it is based on. Patterns are
 * well-known messages (ESP-IDF, Arduino, common libraries), not guesses about
 * the board. A finding says where to look, never that a part has failed.
 */
export type LogFinding = {
  id: string;
  title: string;
  /** What this usually means, in plain words. */
  meaning: string;
  /** What to check next. */
  check: string;
  role: HardwareModule["role"];
  /** The log lines this finding is based on (at most 3, trimmed). */
  evidence: string[];
  /** Module ids from the module model with this role. */
  modules: string[];
};

type Rule = { id: string; title: string; meaning: string; check: string; role: HardwareModule["role"]; test: RegExp };

const RULES: Rule[] = [
  { id: "brownout", title: "Brownout reset", role: "power", test: /brownout detector was triggered|rst:0xf \(brownout|BOR reset/i,
    meaning: "The supply voltage dropped too low and the chip reset itself.",
    check: "Measure the supply at the board while it runs. Try a shorter USB cable or a stronger supply, and check anything that draws a burst of current (Wi-Fi, motors, relays)." },
  { id: "watchdog", title: "Watchdog reset", role: "processing", test: /task watchdog got triggered|wdt reset|rst:0x(7|8|10) |TG[01]WDT_SYS_RESET|RTCWDT_RTC_RESET/i,
    meaning: "The program got stuck long enough for the watchdog to reset the chip.",
    check: "Look for a loop that never returns or a delay that blocks for a long time. Add a short delay or yield inside long loops." },
  { id: "panic", title: "Crash (panic)", role: "processing", test: /guru meditation error|panic'ed|abort\(\) was called|exception \(\d+\):|LoadProhibited|StoreProhibited|IllegalInstruction/i,
    meaning: "The firmware crashed, usually by using bad memory (a null pointer, an array past its end).",
    check: "Decode the backtrace with the firmware's .elf file, and look at the last code that ran before the crash." },
  { id: "stack", title: "Stack overflow", role: "memory", test: /stack overflow|stack canary watchpoint triggered|\*\*\*ERROR\*\*\* A stack overflow/i,
    meaning: "A task ran out of stack memory.",
    check: "Look for large local arrays or deep recursion; increase the task's stack size or move big buffers to global memory." },
  { id: "heap", title: "Out of memory", role: "memory", test: /out of memory|alloc(ation)? failed|heap_caps_malloc.*failed|not enough memory/i,
    meaning: "The program asked for more memory than was free.",
    check: "Reduce buffer sizes, avoid building long Strings in loops, and free memory you no longer use." },
  { id: "i2c", title: "I2C device not responding", role: "communication", test: /i2c.*(nack|timeout|error|not found)|no i2c devices found|\bnack\b.*addr|could not find a valid .*sensor|sensor not found/i,
    meaning: "The chip asked a device on the I2C bus and got no answer.",
    check: "Check SDA and SCL are not swapped, the device has power and ground, the address is right, and pull-up resistors are present." },
  { id: "sd", title: "SD card failed", role: "memory", test: /sd card (mount )?failed|card mount failed|sd\.begin.*fail|initialization failed!?$/im,
    meaning: "The SD card could not be read.",
    check: "Check the card is FAT32, fully inserted, wired to the right chip-select pin and powered at the voltage it expects." },
  { id: "wifi", title: "Wi-Fi did not connect", role: "communication", test: /wifi.*(disconnect|fail|timeout)|reason: ?(2|15|201|202)\b|STA_DISCONNECTED/i,
    meaning: "The board could not join the Wi-Fi network.",
    check: "Check the network name and password, that it is 2.4 GHz, and the signal strength near the board." },
  { id: "flash", title: "Flash or boot problem", role: "memory", test: /invalid header|flash read err|ets_main\.c|waiting for download|boot:0x[0-9a-f]+ \(DOWNLOAD/i,
    meaning: "The chip could not load the program from its flash memory, or it started in upload mode.",
    check: "Upload the firmware again. If it keeps happening, check the boot/strapping pins are not held by your circuit." },
];

/** Characters that rarely appear in real text output: a sign of the wrong baud rate. */
const GARBAGE_CHAR = "[\\uFFFD\\u0000-\\u0008\\u000E-\\u001F\\u007F-\\u009F]";
const HAS_GARBAGE = new RegExp(GARBAGE_CHAR);

const clip = (s: string) => (s.length > 160 ? `${s.slice(0, 157)}...` : s).trim();

export function analyzeDeviceLog(log: string, model?: ModuleModel | null): LogFinding[] {
  const lines = log.split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.length > 0);
  const byRole = (role: HardwareModule["role"]) => (model?.modules ?? []).filter((m) => m.role === role).map((m) => m.id);
  const out: LogFinding[] = [];

  for (const r of RULES) {
    const hits = lines.filter((l) => r.test.test(l));
    if (hits.length) out.push({ id: r.id, title: r.title, meaning: r.meaning, check: r.check, role: r.role, evidence: hits.slice(0, 3).map(clip), modules: byRole(r.role) });
  }

  // The same start-up line again and again means the board keeps resetting.
  const boot = lines.filter((l) => /^(ets |rst:0x|ESP-ROM:|boot:)/.test(l));
  if (boot.length >= 3 && !out.some((f) => f.id === "brownout" || f.id === "watchdog" || f.id === "panic"))
    out.push({ id: "bootloop", title: "Keeps restarting", role: "power", evidence: boot.slice(0, 3).map(clip), modules: byRole("power"),
      meaning: "The board restarted several times during the capture.",
      check: "Watch the reset reason in each start-up message. If none is shown, check the supply first, then the reset pin wiring." });

  const text = lines.join("\n");
  const garbage = (text.match(new RegExp(GARBAGE_CHAR, "g")) ?? []).length;
  if (text.length >= 24 && garbage / text.length > 0.08)
    out.push({ id: "baud", title: "Unreadable output", role: "communication", evidence: lines.filter((l) => HAS_GARBAGE.test(l)).slice(0, 2).map(clip), modules: byRole("communication"),
      meaning: "The output is mostly unreadable characters. This is almost always a baud-rate mismatch, not a fault.",
      check: "Set the serial monitor to the same speed as Serial.begin() in the firmware (often 9600 or 115200)." });

  return out;
}
