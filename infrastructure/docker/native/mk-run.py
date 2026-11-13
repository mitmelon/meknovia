#!/usr/bin/env python3
"""MEKNOVIA native build runner.

Reads /work/plan.json:
  {"commands": [["sdcc", "-mmcs51", "main.c"], ...], "artifacts": ["main.ihx"]}
Copies /work/src (read-only) to /tmp/build, runs each command there as an
argv list (never through a shell), then copies the listed artifacts to
/work/out. `mk-run --probe` prints the available tools as JSON.
"""
import json
import os
import shutil
import subprocess
import sys

TOOLS = [
    "make", "srec_cat", "xxd",
    "sdcc", "sdas8051", "sdasz80", "sdasstm8", "sdaspdk14", "packihx", "makebin", "s51", "sz80",
    "cc65", "ca65", "ld65", "cl65", "xa",
    "gpasm", "gplink", "gpdasm",
    "avr-gcc", "avr-objcopy", "avr-size", "avr-as",
    "arm-none-eabi-gcc", "arm-none-eabi-objcopy", "arm-none-eabi-size", "arm-none-eabi-as",
    "nasm", "z80asm",
]


def probe():
    found = {}
    for t in TOOLS:
        path = shutil.which(t)
        if not path:
            continue
        version = ""
        for flag in ("--version", "-v", "-V"):
            try:
                r = subprocess.run([t, flag], capture_output=True, text=True, timeout=5)
                line = (r.stdout or r.stderr).strip().splitlines()
                if line:
                    version = line[0][:120]
                    break
            except Exception:
                pass
        found[t] = version
    print(json.dumps(found))


def safe_rel(p):
    return isinstance(p, str) and p and not p.startswith("/") and ".." not in p.split("/")


def main():
    if len(sys.argv) > 1 and sys.argv[1] == "--probe":
        return probe()
    with open("/work/plan.json") as f:
        plan = json.load(f)
    build = "/tmp/build"
    shutil.copytree("/work/src", build)
    for argv in plan["commands"]:
        if not isinstance(argv, list) or not argv or not all(isinstance(a, str) for a in argv):
            print(f"Invalid command: {argv!r}", flush=True)
            return 2
        print("$ " + " ".join(argv), flush=True)
        r = subprocess.run(argv, cwd=build)
        if r.returncode != 0:
            print(f"Command exited with {r.returncode}", flush=True)
            return r.returncode
    missing = []
    for a in plan.get("artifacts", []):
        if not safe_rel(a):
            print(f"Unsafe artifact path: {a!r}", flush=True)
            return 2
        src = os.path.join(build, a)
        if os.path.isfile(src):
            shutil.copy(src, os.path.join("/work/out", os.path.basename(a)))
        else:
            missing.append(a)
    if missing:
        print("Missing artifacts: " + ", ".join(missing), flush=True)
        return 3
    return 0


if __name__ == "__main__":
    sys.exit(main())
