import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { Page } from "playwright-core";
import { startE2E, type E2E, type Member } from "./harness.js";

/** Signed-out reading, following, notifications, an abuse report and a moderator hiding the work. */
let e: E2E;
let ada: Member, bo: Member, mod: Member;
let anon: Page;
let slug = "";

beforeAll(async () => {
  e = await startE2E();
  ada = await e.member("Ada Author");
  bo = await e.member("Bo Reader");
  mod = await e.member("Mo Moderator", undefined, "moderator@meknovia.test");
  anon = await e.anonymous();
  const pid = (await ada.call<{ id: string }>("POST", "/projects", { title: "Telegraph sounder", description: "An electromagnet clicks a lever.", type: "reconstruction" })).data.id;
  await ada.call("POST", `/projects/${pid}/files`, { path: "README.md", content: "# Telegraph sounder\n\nAn electromagnet pulls an iron lever that clicks against a stop, like a 19th-century sounder.\n" });
  const r = await ada.call<{ slug: string }>("POST", `/projects/${pid}/publish`, { title: "Telegraph sounder", summary: "An electromagnet clicks a lever, like an old sounder.", category: "historical-computing", license: "CC-BY-4.0", tags: [], rightsToShare: true });
  expect(r.status).toBeLessThan(300);
  slug = r.data.slug;
});
afterAll(async () => e?.stop());
afterEach(async (ctx) => {
  if (ctx.task.result?.state === "fail") {
    for (const [p, n] of [[anon, "anon"], [bo.page, "bo"], [mod.page, "mod"], [ada.page, "ada"]] as const) await e.shot(p, `FAILED-moderation-${n}`).catch(() => undefined);
  }
});

describe("community: open reading, following, reports, moderation", () => {
  it("anyone can read published work without an account", async () => {
    await anon.goto(`${e.base}/discover`);
    await anon.getByRole("link", { name: /Telegraph sounder/ }).click();
    await anon.getByRole("heading", { name: "Telegraph sounder", level: 1 }).waitFor();
    await anon.getByRole("link", { name: "Sign in to fork" }).waitFor();
    await anon.getByText("to join the discussion").waitFor();
    await e.shot(anon, "public-publication");
  });

  it("a member follows the author and reports the work; the author is notified", async () => {
    const p = bo.page;
    await p.goto(`${e.base}/app/discover/${slug}`);
    await p.getByRole("button", { name: "Follow Ada Author" }).click();
    await p.getByRole("button", { name: "Unfollow Ada Author" }).waitFor();
    await p.getByRole("button", { name: "Report this publication" }).click();
    const form = p.getByRole("form", { name: "Report this publication" });
    await form.getByLabel("Reason").selectOption("unsafe");
    await form.getByLabel("Details for the moderators").fill("The coil gets hot and there is no warning.");
    await form.getByRole("button", { name: "Send report" }).click();
    await p.getByText("The moderators will review it.").waitFor();

    await ada.page.goto(`${e.base}/app`);
    await ada.page.getByRole("button", { name: /Notifications: 1 unread/ }).click();
    await ada.page.getByRole("dialog", { name: "Notifications" }).getByText("Bo Reader started following you").waitFor();
    await e.shot(ada.page, "notifications");
  });

  it("the moderator hides it; it is gone for readers and the author is told why", async () => {
    const p = mod.page;
    await p.goto(`${e.base}/app`);
    await p.getByRole("link", { name: "Moderation" }).click();
    const card = p.getByLabel("Report about Telegraph sounder");
    await card.getByText("The coil gets hot and there is no warning.").waitFor();
    await card.getByLabel("Note to the author").fill("Add a heat warning, then report it again for review.");
    await e.shot(p, "moderation-queue");
    await card.getByRole("button", { name: "Hide publication" }).click();
    await p.getByText("No open reports").waitFor();

    await anon.goto(`${e.base}/discover/${slug}`);
    await anon.getByText("This project isn't available").waitFor();
    await ada.page.reload();
    await ada.page.getByRole("button", { name: /Notifications: \d unread/ }).click();
    await ada.page.getByRole("dialog", { name: "Notifications" }).getByText(/was hidden from the community/).click();
    await ada.page.getByText("hidden by the moderators: only you and they can see this").waitFor();
    expect(e.pageErrors).toEqual([]);
  });
});
