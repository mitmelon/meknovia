/** Intel HEX → a flat image. Every record's checksum is verified; anything odd is an error, never skipped. */
export interface HexImage {
  /** Lowest address with data. */
  start: number;
  data: Uint8Array;
}

export function parseIntelHex(text: string): HexImage {
  const bytes = new Map<number, number>();
  let upper = 0;
  let eof = false;
  const lines = text.split(/\r?\n/);
  for (const [n, raw] of lines.entries()) {
    const line = raw.trim();
    if (!line) continue;
    const where = `line ${n + 1}`;
    if (eof) throw new Error(`Data after the end-of-file record (${where})`);
    if (!/^:([0-9a-fA-F]{2})+$/.test(line)) throw new Error(`Not a valid Intel HEX line (${where})`);
    const b = Uint8Array.from(line.slice(1).match(/../g)!.map((h) => parseInt(h, 16)));
    const len = b[0]!;
    if (b.length !== len + 5) throw new Error(`Wrong record length (${where})`);
    if (b.reduce((a, v) => (a + v) & 0xff, 0) !== 0) throw new Error(`Checksum mismatch (${where})`);
    const addr = (b[1]! << 8) | b[2]!;
    const type = b[3]!;
    const data = b.subarray(4, 4 + len);
    if (type === 0x00) {
      data.forEach((v, i) => bytes.set(upper + ((addr + i) & 0xffff), v));
    } else if (type === 0x01) eof = true;
    else if (type === 0x02) upper = ((data[0]! << 8) | data[1]!) * 16;
    else if (type === 0x04) upper = ((data[0]! << 8) | data[1]!) * 65536;
    else if (type !== 0x03 && type !== 0x05) throw new Error(`Unknown record type ${type} (${where})`);
  }
  if (!eof) throw new Error("The file has no end-of-file record, so it may be cut short");
  if (bytes.size === 0) throw new Error("The file contains no program data");
  const addrs = [...bytes.keys()];
  const start = Math.min(...addrs);
  const end = Math.max(...addrs) + 1;
  // Gaps are erased flash.
  const out = new Uint8Array(end - start).fill(0xff);
  for (const [a, v] of bytes) out[a - start] = v;
  return { start, data: out };
}
