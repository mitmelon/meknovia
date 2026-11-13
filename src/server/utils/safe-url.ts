import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { env } from "../config/env.js";

/**
 * Users can point a provider at their own endpoint (e.g. an OpenAI-compatible
 * server). The server makes those requests, so the address must not reach
 * internal services (cloud metadata, databases, Redis, the host itself).
 * Rules: https only, no embedded credentials, and every address the host
 * resolves to must be public. Operators running a local model server can set
 * ALLOW_PRIVATE_PROVIDER_URLS=true to lift this.
 */

const V4_BLOCKS: [number, number][] = [
  [0x00000000, 8], [0x0a000000, 8], [0x64400000, 10], [0x7f000000, 8], [0xa9fe0000, 16],
  [0xac100000, 12], [0xc0000000, 24], [0xc0000200, 24], [0xc0a80000, 16], [0xc6120000, 15],
  [0xc6336400, 24], [0xcb007100, 24], [0xe0000000, 4], [0xf0000000, 4],
];

function v4ToInt(ip: string): number | null {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return ((p[0]! << 24) | (p[1]! << 16) | (p[2]! << 8) | p[3]!) >>> 0;
}

/** True for loopback, private, link-local, multicast, reserved and unspecified addresses (v4 and v6). */
export function isPrivateIp(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) {
    const n = v4ToInt(ip);
    if (n == null) return true;
    return V4_BLOCKS.some(([base, bits]) => (n >>> (32 - bits)) === (base >>> (32 - bits)));
  }
  if (v === 6) {
    const lower = ip.toLowerCase();
    const mapped = lower.match(/^(?:0*:)*:?ffff:(\d+\.\d+\.\d+\.\d+)$/) ?? lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIp(mapped[1]!);
    const first = parseInt(lower.split(":")[0] || "0", 16);
    return (
      lower === "::" || lower === "::1" ||
      (first & 0xfe00) === 0xfc00 || // unique local fc00::/7
      (first & 0xffc0) === 0xfe80 || // link-local fe80::/10
      (first & 0xff00) === 0xff00 || // multicast
      lower.startsWith("64:ff9b:") || // NAT64 can embed private v4 addresses
      lower.startsWith("2001:db8") // documentation
    );
  }
  return true; // not an IP at all: treat as unsafe
}

export class UnsafeUrlError extends Error {}

/** Throws UnsafeUrlError (with a user-facing message) unless the URL is safe to call from the server. */
export async function assertSafeProviderUrl(raw: string): Promise<void> {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new UnsafeUrlError("Not a valid URL");
  }
  if (u.username || u.password) throw new UnsafeUrlError("The URL must not contain a username or password");
  if (env.ALLOW_PRIVATE_PROVIDER_URLS) {
    if (u.protocol !== "https:" && u.protocol !== "http:") throw new UnsafeUrlError("Use an http(s) URL");
    return;
  }
  if (u.protocol !== "https:") throw new UnsafeUrlError("Use an https:// URL");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (!host) throw new UnsafeUrlError("The URL has no host");
  let addresses: string[];
  if (isIP(host)) addresses = [host];
  else {
    try {
      addresses = (await lookup(host, { all: true })).map((a) => a.address);
    } catch {
      throw new UnsafeUrlError(`Couldn't resolve ${host}`);
    }
  }
  if (!addresses.length || addresses.some(isPrivateIp)) {
    throw new UnsafeUrlError("That address points at a private or internal network, which isn't allowed");
  }
}
