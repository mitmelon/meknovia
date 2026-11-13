import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { FirmwareToolchain } from "@meknovia/shared";
import { env } from "../../config/env.js";
import { getRedis } from "../../db/redis.js";

/**
 * Real firmware toolchains in throwaway Docker containers.
 *
 * MEKNOVIA has no board list. Each project's firmware/build.json (written by
 * the agent from the hardware it identified, or by the user) says which
 * toolchain to use and how. A build has up to two phases:
 *
 *  1. setup (arduino-cli, platformio): installs exactly the cores/platforms
 *     and libraries the config names into a cache volume dedicated to that
 *     spec. Network on, but no project code is mounted, and only the package
 *     manager runs, with validated arguments.
 *  2. compile: the project sources with `--network none`, read-only root,
 *     the cache volume read-only, CPU/memory/PID limits, all capabilities
 *     dropped, no environment from this process, and a hard timeout.
 */

export interface CompileInput {
  toolchain: Exclude<FirmwareToolchain, { kind: "none" }>;
  /** Files relative to the source directory. */
  files: Record<string, string>;
  /** Source directory name (Arduino sketch name). */
  sourceName: string;
  onPhase?: (phase: "setup" | "compile", message: string) => Promise<void> | void;
}

export interface CompileResult {
  ok: boolean;
  unavailable?: string;
  log: string;
  artifact: { name: string; data: Buffer } | null;
  sizes: { flash: number | null; ram: number | null } | null;
  durationMs: number;
}

const MAX_LOG = 96 * 1024;
const SAFE_NAME = /^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)*$/;
const READY = ".meknovia-ready";

function run(cmd: string, args: string[], timeoutMs: number): Promise<{ code: number | null; out: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    // No shell: arguments are passed as an array.
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], env: { PATH: process.env.PATH ?? "/usr/bin:/bin" } });
    let out = "";
    let timedOut = false;
    const add = (b: Buffer) => {
      if (out.length < MAX_LOG) out += b.toString("utf8");
    };
    child.stdout.on("data", add);
    child.stderr.on("data", add);
    const t = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    child.on("error", (e) => {
      clearTimeout(t);
      resolve({ code: null, out: `${out}\n${e.message}`, timedOut });
    });
    child.on("close", (code) => {
      clearTimeout(t);
      resolve({ code, out, timedOut });
    });
  });
}

const imageFor = (kind: CompileInput["toolchain"]["kind"]) =>
  kind === "arduino-cli" ? env.FIRMWARE_ARDUINO_IMAGE : kind === "platformio" ? env.FIRMWARE_PLATFORMIO_IMAGE : env.FIRMWARE_NATIVE_IMAGE;

const DOCKERFILE_DIR: Record<CompileInput["toolchain"]["kind"], string> = {
  "arduino-cli": "arduino-cli",
  platformio: "platformio",
  native: "native",
};

/** null when the toolchain image is ready, otherwise an honest reason. */
export async function toolchainUnavailable(kind: CompileInput["toolchain"]["kind"]): Promise<string | null> {
  const image = imageFor(kind);
  const r = await run("docker", ["image", "inspect", "--format", "{{.Id}}", image], 15_000);
  if (r.code === 0) return null;
  if (/not found|No such image/i.test(r.out)) {
    return `The ${kind} toolchain image ${image} isn't built. Run: docker build -t ${image} infrastructure/docker/${DOCKERFILE_DIR[kind]}`;
  }
  return `Docker isn't available to the worker (${r.out.trim().slice(0, 200) || "unknown error"})`;
}

/** Status of every toolchain, for the UI and the agent's planning prompt. */
export async function toolchainStatus() {
  const kinds = ["arduino-cli", "platformio", "native"] as const;
  const entries = await Promise.all(kinds.map(async (k) => [k, await toolchainUnavailable(k)] as const));
  return Object.fromEntries(entries) as Record<(typeof kinds)[number], string | null>;
}

let nativeToolsCache: { at: number; tools: Record<string, string> } | null = null;
/** Tools installed in the native image (probed, so the agent only picks what exists). */
export async function nativeTools(): Promise<Record<string, string>> {
  if (nativeToolsCache && Date.now() - nativeToolsCache.at < 10 * 60_000) return nativeToolsCache.tools;
  if (await toolchainUnavailable("native")) return {};
  const r = await run("docker", ["run", "--rm", "--network", "none", "--read-only", "--cap-drop", "ALL", "--memory", "256m", env.FIRMWARE_NATIVE_IMAGE, "--probe"], 60_000);
  try {
    const tools = JSON.parse(r.out.trim().split("\n").pop() ?? "{}") as Record<string, string>;
    nativeToolsCache = { at: Date.now(), tools };
    return tools;
  } catch {
    return {};
  }
}

// ---------------------------------------------------------------------------
// Toolchain cache volumes
// ---------------------------------------------------------------------------

/** What gets installed, canonicalised. One cache volume per distinct spec. */
function setupSpec(t: CompileInput["toolchain"]): { key: string; spec: unknown } | null {
  let spec: unknown;
  if (t.kind === "arduino-cli") {
    spec = { k: t.kind, img: env.FIRMWARE_ARDUINO_IMAGE, p: t.platform, v: t.platformVersion, u: [...t.boardManagerUrls].sort(), l: [...t.libraries].sort() };
  } else if (t.kind === "platformio") {
    spec = { k: t.kind, img: env.FIRMWARE_PLATFORMIO_IMAGE, p: t.platform, b: t.board, f: t.framework, l: [...t.libDeps].sort() };
  } else return null;
  const key = createHash("sha256").update(JSON.stringify(spec)).digest("hex").slice(0, 20);
  return { key: `mk-tc-${t.kind}-${key}`, spec };
}

const sandbox = (memory: string, cpus: string, pids: string) => [
  "--read-only",
  "--tmpfs", "/tmp:rw,exec,size=1g",
  "--tmpfs", "/home/builder:rw,exec,size=256m",
  "--memory", memory, "--memory-swap", memory,
  "--cpus", cpus,
  "--pids-limit", pids,
  "--cap-drop", "ALL",
  "--security-opt", "no-new-privileges",
];

function platformioIni(t: Extract<CompileInput["toolchain"], { kind: "platformio" }>): string {
  const lines = ["[env:build]", `platform = ${t.platform}`, `board = ${t.board}`];
  if (t.framework) lines.push(`framework = ${t.framework}`);
  if (t.libDeps.length) lines.push("lib_deps =", ...t.libDeps.map((l) => `  ${l}`));
  if (t.buildFlags.length) lines.push("build_flags =", ...t.buildFlags.map((f) => `  ${f}`));
  return `${lines.join("\n")}\n`;
}

async function volumeReady(volume: string, image: string): Promise<boolean> {
  const r = await run("docker", ["run", "--rm", "--network", "none", "--read-only", "--cap-drop", "ALL", "--entrypoint", "test", "-v", `${volume}:/toolchain:ro`, image, "-f", `/toolchain/${READY}`], 60_000);
  return r.code === 0;
}

/** Install the toolchain into its cache volume once. Serialised per volume across workers. */
async function ensureSetup(t: CompileInput["toolchain"], onPhase?: CompileInput["onPhase"]): Promise<{ volume: string | null; log: string; error?: string }> {
  // Native toolchains are preinstalled in their image: nothing to set up.
  if (t.kind === "native") return { volume: null, log: "" };
  const s = setupSpec(t);
  if (!s) return { volume: null, log: "" };
  const image = imageFor(t.kind);
  if (await volumeReady(s.key, image)) return { volume: s.key, log: `Using cached toolchain ${s.key}\n` };

  const redis = getRedis();
  const lockKey = `${env.QUEUE_PREFIX}:toolchain-lock:${s.key}`;
  const lockId = createHash("sha256").update(`${process.pid}-${Date.now()}-${Math.random()}`).digest("hex");
  const deadline = Date.now() + env.FIRMWARE_SETUP_TIMEOUT_MS;
  // Another worker may be installing the same toolchain: wait for it.
  while (!(await redis.set(lockKey, lockId, "PX", env.FIRMWARE_SETUP_TIMEOUT_MS + 60_000, "NX"))) {
    if (Date.now() > deadline) return { volume: null, log: "", error: "Timed out waiting for another build to install this toolchain" };
    await new Promise((r) => setTimeout(r, 3000));
    if (await volumeReady(s.key, image)) return { volume: s.key, log: `Using cached toolchain ${s.key}\n` };
  }
  try {
    if (await volumeReady(s.key, image)) return { volume: s.key, log: `Using cached toolchain ${s.key}\n` };
    await onPhase?.("setup", t.kind === "arduino-cli" ? `Installing ${t.platform} core (first build only)` : `Installing PlatformIO ${t.platform} (first build only)`);

    let log = "";
    const base = ["run", "--rm", ...sandbox("2g", "2", "1024"), "-v", `${s.key}:/toolchain:rw`];
    if (t.kind === "arduino-cli") {
      const urls = t.boardManagerUrls.length ? ["--additional-urls", t.boardManagerUrls.join(",")] : [];
      const core = t.platformVersion ? `${t.platform}@${t.platformVersion}` : t.platform;
      // Each step is one arduino-cli invocation (the image entrypoint), argv only.
      const steps: string[][] = [
        ["core", "update-index", ...urls],
        ["core", "install", core, ...urls],
        ...t.libraries.map((l) => ["lib", "install", l]),
      ];
      for (const args of steps) {
        log += `$ arduino-cli ${args.join(" ")}\n`;
        const r = await run("docker", [...base, image, ...args], env.FIRMWARE_SETUP_TIMEOUT_MS);
        log += `${r.out}\n`;
        if (r.code !== 0) return { volume: null, log, error: r.timedOut ? "Toolchain installation timed out" : "Toolchain installation failed. See the log." };
      }
    } else {
      // PlatformIO: a generated platformio.ini (no project code) and `pio pkg install`.
      const work = await mkdtemp(join(tmpdir(), "mk-setup-"));
      try {
        await writeFile(join(work, "platformio.ini"), platformioIni(t));
        await chmod(work, 0o755);
        log += `$ pio pkg install -e build\n${platformioIni(t)}\n`;
        const r = await run("docker", [...base, "-v", `${work}:/work/project:ro`, image, "pkg", "install", "-d", "/work/project", "-e", "build"], env.FIRMWARE_SETUP_TIMEOUT_MS);
        log += `${r.out}\n`;
        if (r.code !== 0) return { volume: null, log, error: r.timedOut ? "Toolchain installation timed out" : "Toolchain installation failed. See the log." };
      } finally {
        await rm(work, { recursive: true, force: true });
      }
    }
    const mark = await run("docker", [...base, "--entrypoint", "sh", image, "-c", `date -u > /toolchain/${READY}`], 60_000);
    if (mark.code !== 0) return { volume: null, log: log + mark.out, error: "Couldn't finalise the toolchain cache" };
    return { volume: s.key, log };
  } finally {
    if ((await redis.get(lockKey)) === lockId) await redis.del(lockKey);
  }
}

/** Drop download progress bars (\r-redrawn) and promotional banners from tool output. */
export function cleanLog(raw: string): string {
  return raw
    .split("\n")
    .map((l) => l.split("\r").pop() ?? "")
    .filter((l) => !/^\S.* [\d.]+ [KMG]i?B \/ [\d.]+ [KMG]i?B/.test(l))
    .filter((l) => !/If you like PlatformIO|star it on GitHub|follow us on LinkedIn|try PlatformIO IDE|^\*{20,}$/.test(l))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ---------------------------------------------------------------------------
// Verification against the real package registries
// ---------------------------------------------------------------------------

export type VerifyResult =
  | { ok: true; detail: string; log: string }
  | { ok: false; problem: string; suggestions: string[]; log: string };

/** Up to 5 alphanumeric search words from free text. */
const searchWords = (text: string) => [...new Set(text.split(/[^A-Za-z0-9]+/).filter((w) => w.length >= 3).map((w) => w.toLowerCase()))].slice(0, 5);

/** Rank candidate ids by how much they share with the hint (e.g. the MCU name). */
function rank(candidates: { id: string; label: string }[], hint: string, max = 60): string[] {
  const words = hint.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
  const score = (c: { id: string; label: string }) => {
    const s = `${c.id} ${c.label}`.toLowerCase();
    return words.reduce((n, w) => n + (s.includes(w) ? w.length : 0), 0);
  };
  return [...candidates].sort((a, b) => score(b) - score(a)).slice(0, max).map((c) => (c.label && c.label !== c.id ? `${c.id} (${c.label})` : c.id));
}

/**
 * Check a toolchain config for real: the core/platform exists and installs,
 * the board id exists, the native tools are installed. Failures come back
 * with concrete suggestions taken from the registries, so the agent (or the
 * user) can correct the config instead of guessing again. Successful
 * arduino-cli/platformio checks leave the toolchain cache installed.
 */
export async function verifyToolchain(t: FirmwareToolchain, hint: string): Promise<VerifyResult> {
  if (t.kind === "none") return { ok: true, detail: "No automated build for this hardware", log: "" };
  const unavailable = await toolchainUnavailable(t.kind);
  if (unavailable) return { ok: false, problem: unavailable, suggestions: [], log: "" };

  if (t.kind === "native") {
    const tools = await nativeTools();
    const missing = [...new Set(t.commands.map((c) => c[0]!))].filter((p) => !(p in tools));
    if (missing.length) {
      return { ok: false, problem: `Not installed in the native toolchain image: ${missing.join(", ")}`, suggestions: Object.keys(tools), log: "" };
    }
    return { ok: true, detail: `Tools available: ${[...new Set(t.commands.map((c) => c[0]!))].join(", ")}`, log: "" };
  }

  if (t.kind === "platformio") {
    // Install only the platform definition (no toolchain download) to read its boards.
    const name = t.platform.split("@")[0]!;
    const r = await run("docker", ["run", "--rm", ...sandbox("1g", "1", "256"), "--entrypoint", "sh", env.FIRMWARE_PLATFORMIO_IMAGE, "-c",
      // On failure, search the registry by each hint word (e.g. "8051", "AT89S52"); words are argv, never code.
      'export PLATFORMIO_CORE_DIR=/tmp/pio; pio pkg install -g -p "$1" --skip-dependencies >/dev/null 2>&1 || { echo NO_PLATFORM; shift 2; for w in "$@"; do pio pkg search "type:platform $w" 2>/dev/null; done; exit 0; }; pio boards --json-output "$2"',
      "sh", t.platform, name, ...searchWords(`${name} ${hint}`)], 600_000);
    const out = cleanLog(r.out);
    if (out.includes("NO_PLATFORM")) {
      const found = [...new Set([...out.matchAll(/^([a-z0-9_-]+)\/([a-z0-9_-]+)\s*$/gm)].map((m) => m[2]!))];
      return { ok: false, problem: `PlatformIO platform "${t.platform}" doesn't exist in the registry`, suggestions: found.length ? found : ["(search found nothing: try the vendor or chip family name)"], log: out };
    }
    let boards: { id: string; name: string; mcu?: string }[] = [];
    try {
      boards = JSON.parse(out.slice(out.indexOf("[")));
    } catch {
      return { ok: false, problem: "Couldn't read the platform's board list", suggestions: [], log: out };
    }
    if (!boards.some((b) => b.id === t.board)) {
      const ci = boards.find((b) => b.id.toLowerCase() === t.board.toLowerCase());
      return {
        ok: false,
        problem: ci ? `Board ids are case-sensitive: use "${ci.id}", not "${t.board}"` : `Board "${t.board}" isn't in platform ${name}`,
        suggestions: rank(boards.map((b) => ({ id: b.id, label: `${b.name}${b.mcu ? `, ${b.mcu}` : ""}` })), `${hint} ${t.board}`),
        log: "",
      };
    }
    const setup = await ensureSetup(t);
    if (setup.error) return { ok: false, problem: `${setup.error}: ${cleanLog(setup.log).split("\n").slice(-4).join(" ")}`, suggestions: [], log: cleanLog(setup.log) };
    return { ok: true, detail: `PlatformIO ${name}, board ${t.board}${t.framework ? `, framework ${t.framework}` : ""} installed`, log: cleanLog(setup.log) };
  }

  // arduino-cli: install the core (this is the real check that the URL and core exist), then the board.
  const setup = await ensureSetup(t);
  if (setup.error) {
    const log = cleanLog(setup.log);
    const urls = t.boardManagerUrls.length ? ["--additional-urls", t.boardManagerUrls.join(",")] : [];
    const s = await run("docker", ["run", "--rm", ...sandbox("1g", "1", "256"), "--entrypoint", "sh", env.FIRMWARE_ARDUINO_IMAGE, "-c",
      'export ARDUINO_DIRECTORIES_DATA=/tmp/d; arduino-cli core update-index "$@" >/dev/null 2>&1; arduino-cli core search "$0" --format json "$@"',
      t.platform.split(":")[1] ?? t.platform, ...urls], 300_000);
    let found: { id: string; label: string }[] = [];
    try {
      const j = JSON.parse(s.out.slice(s.out.indexOf("{"))) as { platforms?: { id: string; releases?: Record<string, { name?: string }> }[] };
      found = (j.platforms ?? []).map((p) => ({ id: p.id, label: Object.values(p.releases ?? {}).at(-1)?.name ?? "" }));
    } catch {
      /* no suggestions */
    }
    return { ok: false, problem: `Core ${t.platform} couldn't be installed: ${log.split("\n").filter((l) => /error|not found|invalid/i.test(l)).slice(-2).join(" ") || setup.error}`, suggestions: rank(found, hint), log };
  }
  const overlay = 'cp -rs /toolchain/data /tmp/data && export ARDUINO_DIRECTORIES_DATA=/tmp/data && arduino-cli board details -b "$1" >/dev/null 2>&1 && echo BOARD_OK || arduino-cli board listall --format json';
  const r = await run("docker", ["run", "--rm", "--network", "none", ...sandbox("1g", "1", "256"), "-v", `${setup.volume}:/toolchain:ro`, "--entrypoint", "sh", env.FIRMWARE_ARDUINO_IMAGE, "-c", overlay, "sh", t.fqbn], 120_000);
  if (!r.out.includes("BOARD_OK")) {
    let boards: { id: string; label: string }[] = [];
    try {
      const j = JSON.parse(r.out.slice(r.out.indexOf("{"))) as { boards?: { name: string; fqbn: string }[] };
      boards = (j.boards ?? []).filter((b) => b.fqbn.startsWith(`${t.platform}:`)).map((b) => ({ id: b.fqbn, label: b.name }));
    } catch {
      /* no suggestions */
    }
    return { ok: false, problem: `Board "${t.fqbn}" doesn't exist in core ${t.platform}`, suggestions: rank(boards, hint), log: cleanLog(setup.log) };
  }
  return { ok: true, detail: `Core ${t.platform} installed, board ${t.fqbn} found`, log: cleanLog(setup.log) };
}

// ---------------------------------------------------------------------------
// Compile
// ---------------------------------------------------------------------------

function parseSizes(log: string): CompileResult["sizes"] {
  const pick = (...res: RegExp[]) => {
    for (const re of res) {
      const m = log.match(re);
      if (m) return Number(m[1]);
    }
    return null;
  };
  const flash = pick(/Sketch uses (\d+) bytes/, /Flash:.*?\(used (\d+) bytes/);
  const ram = pick(/Global variables use (\d+) bytes/, /RAM:.*?\(used (\d+) bytes/);
  return flash != null || ram != null ? { flash, ram } : null;
}

/**
 * Which output is "the firmware". A drag-and-drop UF2 or a merged ESP image
 * (bootloader + partitions + app, flashed at 0) is complete on its own, so it
 * wins; AVR/STM32 hex comes next. Parts of an ESP image (bootloader,
 * partitions, boot_app0) are never the artifact.
 */
const ARTIFACT_PREFERENCE = [/\.uf2$/, /\.merged\.bin$/, /\.ino\.hex$/, /\.hex$/, /\.ihx$/, /(?<!\.bootloader|\.partitions|boot_app0)\.bin$/, /\.prg$/, /\.elf$/];

/** The file to keep from a build's outputs. */
export function pickArtifact(outputs: string[]): string | undefined {
  return ARTIFACT_PREFERENCE.map((re) => outputs.find((f) => re.test(f))).find(Boolean) ?? outputs[0];
}
export async function compileFirmware(input: CompileInput): Promise<CompileResult> {
  const started = Date.now();
  const t = input.toolchain;
  const unavailable = await toolchainUnavailable(t.kind);
  if (unavailable) return { ok: false, unavailable, log: unavailable, artifact: null, sizes: null, durationMs: 0 };

  const setup = await ensureSetup(t, input.onPhase);
  if (setup.error) return { ok: false, log: cleanLog(`${setup.log}\n${setup.error}`), artifact: null, sizes: null, durationMs: Date.now() - started };
  await input.onPhase?.("compile", "Compiling in sandbox (no network)");

  const work = await mkdtemp(join(tmpdir(), "mk-build-"));
  try {
    const srcRoot = join(work, "src");
    const outDir = join(work, "out");
    // Arduino needs <name>/<name>.ino; PlatformIO needs a project with src/; native gets the files as-is.
    const filesDir = t.kind === "arduino-cli" ? join(srcRoot, input.sourceName) : t.kind === "platformio" ? join(srcRoot, "src") : srcRoot;
    await mkdir(filesDir, { recursive: true });
    await mkdir(outDir, { recursive: true });
    for (const [name, content] of Object.entries(input.files)) {
      if (!SAFE_NAME.test(name) || name.split("/").includes("..")) throw new Error(`Unsafe file name: ${name}`);
      const dest = join(filesDir, name);
      await mkdir(dirname(dest), { recursive: true });
      await writeFile(dest, content, "utf8");
    }
    if (t.kind === "platformio") await writeFile(join(srcRoot, "platformio.ini"), platformioIni(t));
    if (t.kind === "native") await writeFile(join(work, "plan.json"), JSON.stringify({ commands: t.commands, artifacts: t.artifacts }));
    // The container user is unprivileged: sources readable, output writable.
    await chmod(work, 0o755);
    await chmod(outDir, 0o777);
    await run("chmod", ["-R", "a+rX", srcRoot], 10_000);

    const image = imageFor(t.kind);
    const args = ["run", "--rm", "--network", "none", ...sandbox("2g", "2", "512"),
      "-v", `${srcRoot}:/work/src:ro`, "-v", `${outDir}:/work/out:rw`];
    if (setup.volume) args.push("-v", `${setup.volume}:/toolchain:ro`);

    if (t.kind === "arduino-cli") {
      const urls = t.boardManagerUrls.length ? ["--additional-urls", t.boardManagerUrls.join(",")] : [];
      // Some cores modify files in their own platform folder during a build
      // (e.g. MiniCore chmods a script). The shared cache stays read-only, so
      // each build gets a scratch data dir: platform folders (small) are
      // copied, tool folders (large) are symlinked read-only. Arguments
      // reach arduino-cli as "$@", never interpolated into the script.
      const overlay = [
        "set -e",
        "cp -rs /toolchain/data /tmp/data",
        // Some cores also write next to the sketch (listings): build a scratch copy.
        "cp -r /work/src /tmp/src",
        'for d in /tmp/data/packages/*/hardware; do [ -d "$d" ] || continue; rm -rf "$d"; cp -a "/toolchain${d#/tmp}" "$d"; done',
        'ARDUINO_DIRECTORIES_DATA=/tmp/data exec arduino-cli "$@"',
      ].join("\n");
      args.push("--entrypoint", "sh", image, "-c", overlay, "sh",
        "compile", "--fqbn", t.fqbn, ...urls, "--output-dir", "/work/out", "--build-path", "/tmp/build", `/tmp/src/${input.sourceName}`);
    } else if (t.kind === "platformio") {
      // Build a writable copy: PlatformIO writes .pio/ inside the project.
      // PlatformIO writes lock/state files in its core dir and .pio/ in the
      // project: use a symlinked scratch core dir over the read-only cache.
      args.push("--entrypoint", "sh", image, "-c", [
        "set -e",
        "cp -rs /toolchain /tmp/pio",
        "cp -r /work/src /tmp/project",
        "cd /tmp/project",
        "PLATFORMIO_CORE_DIR=/tmp/pio pio run -e build",
        'for f in .pio/build/build/firmware.*; do cp "$f" /work/out/; done',
      ].join("\n"));
    } else {
      args.push("-v", `${join(work, "plan.json")}:/work/plan.json:ro`, image);
    }

    const r = await run("docker", args, env.FIRMWARE_COMPILE_TIMEOUT_MS);
    const log = cleanLog(`${setup.log}${r.timedOut ? `${r.out}\n\nCompilation timed out after ${env.FIRMWARE_COMPILE_TIMEOUT_MS / 1000}s.` : r.out}`);

    let artifact: CompileResult["artifact"] = null;
    if (r.code === 0) {
      const outputs = (await readdir(outDir)).filter((f) => !f.includes("with_bootloader"));
      const name = pickArtifact(outputs);
      if (name) artifact = { name, data: await readFile(join(outDir, name)) };
    }
    return { ok: r.code === 0 && !!artifact, log, artifact, sizes: parseSizes(log), durationMs: Date.now() - started };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
