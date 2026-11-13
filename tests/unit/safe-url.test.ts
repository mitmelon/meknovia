import { describe, expect, it, vi } from "vitest";

// Resolve names without touching the network.
vi.mock("node:dns/promises", () => ({
  lookup: async (host: string) => {
    const table: Record<string, string[]> = {
      "api.example.com": ["93.184.216.34"],
      "internal.example.com": ["10.1.2.3"],
      "mixed.example.com": ["93.184.216.34", "127.0.0.1"],
      localhost: ["127.0.0.1", "::1"],
    };
    if (!table[host]) throw new Error("ENOTFOUND");
    return table[host]!.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));
  },
}));

import { assertSafeProviderUrl, isPrivateIp, UnsafeUrlError } from "../../src/server/utils/safe-url.js";

describe("isPrivateIp", () => {
  it("flags loopback, private, link-local (cloud metadata), CGNAT and reserved addresses", () => {
    for (const ip of ["127.0.0.1", "10.0.0.5", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "198.18.0.1"]) {
      expect(isPrivateIp(ip), ip).toBe(true);
    }
    for (const ip of ["::1", "::", "fc00::1", "fd12:3456::1", "fe80::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1", "64:ff9b::a00:1"]) {
      expect(isPrivateIp(ip), ip).toBe(true);
    }
  });

  it("allows public addresses", () => {
    for (const ip of ["93.184.216.34", "8.8.8.8", "172.32.0.1", "172.15.255.255", "2606:4700:4700::1111", "::ffff:8.8.8.8"]) {
      expect(isPrivateIp(ip), ip).toBe(false);
    }
  });
});

describe("assertSafeProviderUrl", () => {
  it("accepts https URLs on public hosts", async () => {
    await expect(assertSafeProviderUrl("https://api.example.com/v1")).resolves.toBeUndefined();
    await expect(assertSafeProviderUrl("https://93.184.216.34:8443/v1")).resolves.toBeUndefined();
  });

  it("rejects internal targets however they are written", async () => {
    const bad = [
      "http://api.example.com/v1", // not https
      "https://127.0.0.1/v1",
      "https://localhost/v1",
      "https://[::1]/v1",
      "https://169.254.169.254/latest/meta-data",
      "https://internal.example.com/v1", // name resolving to 10.x
      "https://mixed.example.com/v1", // one bad address is enough
      "https://user:pass@api.example.com/v1",
      "https://does-not-exist.example/v1",
      "ftp://api.example.com",
      "not a url",
    ];
    for (const url of bad) await expect(assertSafeProviderUrl(url), url).rejects.toBeInstanceOf(UnsafeUrlError);
  });
});
