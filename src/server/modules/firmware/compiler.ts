import { spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { env } from "../../config/env.js";

export interface CompileInput {
  fqbn: string;
  /** Files relative to the sketch directory, e.g. { "main.ino": "...", "pins.h": "..." }. */
  files: Record<string, string>;
  sketchName: string;
}

export interface CompileResult {
  ok: boolean;
  unavailable?: string;
  log: string;
  hex: Buffer | null;
  sizes: { flash: number | null; ram: number | null } | null;
  durationMs: number;
}

const MAX_LOG = 64 * 1024;
const SAFE_NAME = /^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)*$/;

function run(cmd: string, args: string[], timeoutMs: number): Promise<{ code: number | null; out: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    // No shell: args are passed as an array, so file names can't inject commands.
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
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

/** Does the compiler image exist locally? */
export async function compilerAvailable(): Promise<string | null> {
  const r = await run("docker", ["image", "inspect", "--format", "{{.Id}}", env.FIRMWARE_COMPILER_IMAGE], 15_000);
  if (r.code === 0) return null;
  if (/not found|No such image/i.test(r.out)) {
    return `Compiler image ${env.FIRMWARE_COMPILER_IMAGE} is not built. Run: docker build -t ${env.FIRMWARE_COMPILER_IMAGE} infrastructure/docker/arduino-cli`;
  }
  return `Docker is not available to the worker (${r.out.trim().slice(0, 200) || "unknown error"})`;
}

/**
 * Compile an Arduino sketch inside a throwaway container:
 * no network, read-only root, sources mounted read-only, CPU/memory/PID
 * limits, all capabilities dropped, no environment from this process, and
 * a hard timeout. Only the output directory is writable.
 */
export async function compileSketch(input: CompileInput): Promise<CompileResult> {
  const started = Date.now();
  const unavailable = await compilerAvailable();
  if (unavailable) return { ok: false, unavailable, log: unavailable, hex: null, sizes: null, durationMs: 0 };

  const work = await mkdtemp(join(tmpdir(), "mk-build-"));
  try {
    const sketchDir = join(work, "src", input.sketchName);
    const outDir = join(work, "out");
    await mkdir(sketchDir, { recursive: true });
    await mkdir(outDir, { recursive: true });
    for (const [name, content] of Object.entries(input.files)) {
      if (!SAFE_NAME.test(name) || name.split("/").includes("..")) throw new Error(`Unsafe file name: ${name}`);
      const dest = join(sketchDir, name);
      await mkdir(dirname(dest), { recursive: true });
      await writeFile(dest, content, "utf8");
    }
    // The container runs as an unprivileged uid; let it read sources and write output.
    await chmod(work, 0o777);
    await chmod(join(work, "src"), 0o755);
    await chmod(outDir, 0o777);

    const args = [
      "run", "--rm",
      "--network", "none",
      "--read-only",
      "--tmpfs", "/tmp:rw,exec,size=512m",
      "--tmpfs", "/home/builder:rw,size=64m",
      "--memory", "1g", "--memory-swap", "1g",
      "--cpus", "1",
      "--pids-limit", "256",
      "--cap-drop", "ALL",
      "--security-opt", "no-new-privileges",
      "-e", "ARDUINO_DIRECTORIES_DOWNLOADS=/tmp/downloads",
      "-v", `${join(work, "src")}:/work/src:ro`,
      "-v", `${outDir}:/work/out:rw`,
      env.FIRMWARE_COMPILER_IMAGE,
      "compile", "--fqbn", input.fqbn, "--output-dir", "/work/out", "--build-path", "/tmp/build",
      `/work/src/${input.sketchName}`,
    ];
    const r = await run("docker", args, env.FIRMWARE_COMPILE_TIMEOUT_MS);
    const log = r.timedOut ? `${r.out}\n\nCompilation timed out after ${env.FIRMWARE_COMPILE_TIMEOUT_MS / 1000}s.` : r.out;

    const flash = log.match(/Sketch uses (\d+) bytes/);
    const ram = log.match(/Global variables use (\d+) bytes/);
    const sizes = flash || ram ? { flash: flash ? Number(flash[1]) : null, ram: ram ? Number(ram[1]) : null } : null;

    let hex: Buffer | null = null;
    if (r.code === 0) {
      const outputs = await readdir(outDir);
      const name = outputs.find((f) => f.endsWith(".ino.hex") && !f.includes("with_bootloader")) ?? outputs.find((f) => f.endsWith(".bin"));
      if (name) hex = await readFile(join(outDir, name));
    }
    return { ok: r.code === 0 && !!hex, log: log.trim(), hex, sizes, durationMs: Date.now() - started };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
