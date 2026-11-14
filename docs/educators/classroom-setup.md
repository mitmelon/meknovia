# Setting up a classroom

MEKNOVIA doesn't have classes or teacher accounts yet. Here is how to run a class on it **today**, and what to expect.

## Option A: one shared server (recommended)

Run MEKNOVIA on a school or lab computer (or a small server) following [Install and run](../getting-started/install.md) and [Deploying](../developers/deployment.md). Students open it in a browser.

Checklist:

1. **MongoDB and Redis** running, and both the web process and the **worker** running.
2. **HTTPS** if students use it over a network. Browsers only allow camera, microphone and USB (Web Serial) on `localhost` or HTTPS.
3. **Docker** on the server, with the three firmware images built, if students will compile code.
4. A set `SESSION_SECRET` and `ENCRYPTION_KEY`.
5. **Email** (`SMTP_URL`) if you want students to be able to reset their own passwords. Without it, you need to help them.
6. **Rate limits left on** (`RATE_LIMITS=on`). They protect a shared server from one student's runaway script.
7. A **reverse proxy** setting `TRUST_PROXY=true`, so limits and the security log see each student's real address.

## Accounts

Each student registers their own account (email and a password of at least 8 characters). Ask them to:

- choose a **display name** you're happy to see on shared work (never their email),
- set their **experience level**, so explanations fit,
- turn on **two-factor authentication** if the account matters (older students).

For younger students, use a class email address you control, and check your school's rules about accounts for minors.

## AI in class

AI is optional.

- **Server key:** you set one provider key on the server and everyone uses it. Cost and rate are yours. The built-in per-person limits (20 AI requests a minute, 300 an hour) stop one student using it all.
- **Their own keys:** older students can add their own in Settings. It overrides the server key for them only.
- **No AI:** everything except research, file generation, planning and the assistant works.

Decide your policy up front. Students should know that what they type and attach goes to the AI provider. See [Safety and privacy in class](safety-and-privacy.md).

## Hardware

- **Chrome, Edge or Brave** on a computer for USB (Web Serial). Chromebooks work. Tablets and phones generally don't.
- **Arduino Uno or Nano clones** are the most forgiving first boards: they upload from the browser with no extra software.
- **Cables.** The most common failure is a charge-only USB cable. Label good ones.
- **Parts kit.** Make the parts list the shopping list. Mark parts you already own.
- **No hardware at all?** The emulators and the *flow* view let a class do the early lessons on screen.

## Rules that work

1. **Every project declares its hazards**, even "none that I know of", before the first power-up.
2. **Low voltage only** in class (battery or USB). Nothing mains-powered.
3. **Power off to change wiring**, and show the multimeter continuity check for shorts before power.
4. **Photos on build steps.** They are what you assess.
5. **Write the expected result before testing.**
6. **Fork, don't copy.** Students who reuse a classmate's published design fork it, which records attribution.

## What to do about missing class features

| You'd like | Today |
|---|---|
| A roster and gradebook | keep your own; students send you their exported ZIP |
| To see a student's private project | the student exports a ZIP; you **import** it, read and edit your copy, **mark it in Review & feedback** and **export it back**. See [Hand in, mark, return](../guides/hand-in.md) |
| Group projects | one account owns the project; others fork and report, or work from the shared export |
| Assignments | give each student a starting project to **fork** from a published template of yours |

If you'd like these built, say so: they're candidates for the roadmap.

## Classes in MEKNOVIA

Open **Classes** in the left rail.

1. **Create a class.** It gets an 8-character join code. Only you see it. Share it with your students.
2. **Students join** with the code on their own Classes page.
3. **Students hand in** from a project's **Review & feedback** section by choosing the class. You receive a private copy, made exactly like importing a hand-in ZIP: everything re-validated, nothing marked verified, their project untouched.
4. **Mark the copy:** open it from the class page and use Review & feedback.
5. **Return feedback.** The review is copied into the student's own project, where they see it in Review & feedback. You can return again after changing the marks.

Removing a student keeps the work they already handed in. Classes don't replace ZIP hand-in: students and teachers on different MEKNOVIA installations still exchange ZIPs (see [Hand in, mark, return](../guides/hand-in.md)).
