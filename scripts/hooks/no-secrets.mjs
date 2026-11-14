#!/usr/bin/env node
/**
 * Kiro PreToolUse hook: stops a `git commit` or `git add` that would put a
 * secret into history. Reads the hook's JSON from stdin, and exits 2 (block,
 * with the reason on stderr) if the staged changes contain a .env file or
 * something shaped like an API key. Anything it can't parse is allowed.
 */
import { execFileSync } from "node:child_process";

let input = "";
for await (const chunk of process.stdin) input += chunk;
let command = "";
try {
  const data = JSON.parse(input);
  command = String(data?.tool_input?.command ?? data?.toolInput?.command ?? data?.input?.command ?? "");
} catch {
  process.exit(0);
}
if (!/\bgit\s+(commit|add|push)\b/.test(command)) process.exit(0);

const git = (...args) => {
  try {
    return execFileSync("git", args, { encoding: "utf8", maxBuffer: 50 * 1024 * 1024 });
  } catch {
    return "";
  }
};
const names = git("diff", "--cached", "--name-only").split("\n").filter(Boolean);
const bad = names.filter((n) => /(^|\/)\.env($|\.(?!example$))/.test(n) || /\.(pem|key|p12)$/.test(n));
const patch = git("diff", "--cached", "-U0", "--no-color");
const KEY = /(?:AIza[0-9A-Za-z_-]{35}|sk-[A-Za-z0-9]{32,}|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|xox[baprs]-[A-Za-z0-9-]{20,})/;
const leaks = patch.split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++") && KEY.test(l));
if (bad.length || leaks.length) {
  console.error(`Blocked: staged changes look like they contain secrets.${bad.length ? ` Files: ${bad.join(", ")}.` : ""}${leaks.length ? ` ${leaks.length} line(s) match an API-key pattern.` : ""} Unstage them (git restore --staged <file>) and keep secrets in .env, which is ignored.`);
  process.exit(2);
}
process.exit(0);
