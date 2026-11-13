import { describe, expect, it } from "vitest";
import { parseFileProposal } from "../../src/client/components/Markdown.js";
import { chunkForSpeech, speakableText, splitSentences } from "../../src/client/features/assistant/useVoice.js";
import { downmix, encodeWav, rms, trimSilence } from "../../src/client/features/assistant/audio.js";
import { wavInfo } from "../../src/server/modules/voice/voice.service.js";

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

describe("speech chunking for provider voices", () => {
  it("groups sentences into bounded requests without losing text", () => {
    const sentences = splitSentences("One. Two is a little longer. Three goes here. Four ends it.");
    const chunks = chunkForSpeech(sentences, 30);
    expect(chunks.every((c) => c.length <= 60)).toBe(true);
    expect(chunks.join(" ")).toBe(sentences.join(" "));
    expect(chunkForSpeech([`${"word ".repeat(300)}end.`], 100).every((c) => c.length <= 200)).toBe(true);
  });
});

describe("recorded audio → WAV for the providers", () => {
  const tone = (seconds: number, rate: number, amp: number) => Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => amp * Math.sin((2 * Math.PI * 440 * i) / rate));

  it("encodes 16-bit mono PCM that the server accepts", () => {
    const wav = Buffer.from(encodeWav(tone(1.25, 16_000, 0.5), 16_000));
    expect(wavInfo(wav)).toMatchObject({ seconds: 1.25, sampleRate: 16_000, channels: 1 });
    expect(wav.readInt16LE(44 + 2 * 20)).not.toBe(0); // samples are really there
  });

  it("clamps out-of-range samples instead of wrapping", () => {
    const wav = Buffer.from(encodeWav(Float32Array.from([2, -2]), 16_000));
    expect([wav.readInt16LE(44), wav.readInt16LE(46)]).toEqual([32767, -32768]);
  });

  it("trims leading and trailing silence but keeps padding around speech", () => {
    const rate = 16_000;
    const samples = new Float32Array(rate * 4);
    samples.set(tone(1, rate, 0.4), rate * 2); // speech from 2.0 s to 3.0 s
    const trimmed = trimSilence(samples, rate, { padMs: 300 });
    expect(trimmed.length / rate).toBeGreaterThan(1.5);
    expect(trimmed.length / rate).toBeLessThan(1.8);
    expect(trimSilence(new Float32Array(rate * 2), rate).length).toBe(0);
  });

  it("downmixes channels and measures level", () => {
    expect(Array.from(downmix([Float32Array.from([1, 0]), Float32Array.from([0, 1])]))).toEqual([0.5, 0.5]);
    expect(rms(Float32Array.from([0.5, -0.5, 0.5, -0.5]))).toBeCloseTo(0.5);
  });
});
