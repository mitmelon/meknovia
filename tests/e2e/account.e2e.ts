import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { startE2E, type E2E, type Member } from "./harness.js";

/** Download-your-data and delete-your-account in a real browser. */
let e: E2E;
let me: Member;

beforeAll(async () => {
  e = await startE2E();
  me = await e.member("Dee Leaver");
  await me.call("POST", "/projects", { title: "Old lamp", description: "A lamp.", type: "restoration" });
});
afterAll(async () => e?.stop());
afterEach(async (ctx) => {
  if (ctx.task.result?.state === "fail") await e.shot(me.page, "FAILED-account").catch(() => undefined);
});

describe("your data", () => {
  it("downloads everything, then deletes the account after the password and DELETE", async () => {
    const p = me.page;
    await p.goto(`${e.base}/app/settings/account`);
    const [download] = await Promise.all([p.waitForEvent("download"), p.getByRole("link", { name: "Download" }).click()]);
    expect(download.suggestedFilename()).toMatch(/^meknovia-account-\d{4}-\d{2}-\d{2}\.zip$/);

    await p.getByRole("button", { name: "Delete account…" }).click();
    await p.getByLabel("Password", { exact: true }).fill("wrong-password");
    await p.getByLabel("Type DELETE to confirm").fill("delete");
    expect(await p.getByRole("button", { name: "Delete everything" }).isDisabled()).toBe(true);
    await p.getByLabel("Type DELETE to confirm").fill("DELETE");
    await e.shot(p, "account-delete");
    await p.getByRole("button", { name: "Delete everything" }).click();
    await p.getByRole("alert").getByText("Password is incorrect").waitFor();

    await p.getByLabel("Password", { exact: true }).fill("testpass123");
    await p.getByRole("button", { name: "Delete everything" }).click();
    await p.waitForURL(`${e.base}/`);
    expect((await me.call("GET", "/auth/me")).status).toBe(401);
    expect(e.pageErrors).toEqual([]);
  });
});
