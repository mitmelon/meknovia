// Runs the Fastify server (watch mode) and the Vite client dev server together.
// Both operate on the same source tree and root node_modules. Ctrl+C stops both.
import { spawn } from "node:child_process";

const bin = (name) => `node_modules/.bin/${name}`;
const procs = [
  ["server", bin("tsx"), ["watch", "src/server/server.ts"]],
  ["client", bin("vite"), []],
];

const children = procs.map(([label, cmd, args]) => {
  const child = spawn(cmd, args, { stdio: ["inherit", "pipe", "pipe"], env: process.env });
  const prefix = (chunk) =>
    chunk.toString().split("\n").filter(Boolean).map((l) => `[${label}] ${l}`).join("\n") + "\n";
  child.stdout.on("data", (c) => process.stdout.write(prefix(c)));
  child.stderr.on("data", (c) => process.stderr.write(prefix(c)));
  child.on("exit", (code) => {
    console.log(`[${label}] exited with code ${code}`);
    shutdown(code ?? 0);
  });
  return child;
});

let stopping = false;
function shutdown(code) {
  if (stopping) return;
  stopping = true;
  for (const c of children) if (!c.killed) c.kill("SIGTERM");
  setTimeout(() => process.exit(code), 500);
}
process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
