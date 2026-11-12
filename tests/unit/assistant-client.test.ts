import { describe, expect, it } from "vitest";
import { parseFileProposal } from "../../src/client/components/Markdown.js";
import { speakableText, splitSentences } from "../../src/client/features/assistant/useVoice.js";

describe("assistant file proposals", () => {
  it("reads the target path from the first line and strips it", () => {
    expect(parseFileProposal("// file: firmware/main/main.ino\nvoid setup() {}\nvoid loop() {}")).toEqual({
      path: "firmware/main/main.ino",
      content: "void setup() {}\nvoid loop() {}",
    });
    expect(parseFileProposal("# file: docs/notes.md\nhello")?.path).toBe("docs/notes.md");
  });

  it("ignores code without a marker and rejects unsafe paths", () => {
    expect(parseFileProposal("void setup() {}")).toBeNull();
    expect(parseFileProposal("// file: ../../etc/passwd\nx")).toBeNull();
    expect(parseFileProposal("// file: /abs/path.ino\nx")).toBeNull();
    expect(parseFileProposal("// file: a b.ino\nx")).toBeNull();
  });
});

describe("speech helpers", () => {
  it("doesn't read code blocks or markdown syntax aloud", () => {
    const t = speakableText("## Wiring\nConnect **D13** to the `LED`.\n```cpp\nvoid loop(){}\n```\nSee [docs](https://example.com).");
    expect(t).not.toContain("void loop");
    expect(t).not.toMatch(/[*#`]/);
    expect(t).toContain("code block shown on screen");
    expect(t).toContain("See docs.");
  });

  it("splits into sentences so speech can be interrupted and resumed", () => {
    expect(splitSentences("First step. Second step! Is it on? trailing")).toEqual(["First step.", "Second step!", "Is it on?", "trailing"]);
  });
});
