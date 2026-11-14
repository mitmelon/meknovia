# Safety and privacy in class

## Safety

Read [Safety](../guides/safety.md) with your students. For a class:

- **Supervise** hands-on work. MEKNOVIA's safety notes are prompts, not supervision, and the tool can't see the bench.
- **Low voltage only** (batteries, USB). Don't allow mains-powered builds, charged capacitor banks, CRTs, or lithium cells outside a protected pack unless your setting and training allow it.
- Require the **Overview hazard declaration** before the first power-up.
- **Acknowledgement steps** are enforced by the tool, but make sure students read them rather than click through. Ask them to say the danger aloud.
- Make **eye protection** and **ventilation for soldering** a rule.
- **Tell students plainly** that AI output isn't certified advice, and that a green build or a clean simulation isn't a safety check.
- For anything that might affect health or a vehicle, the answer is no.

## What data MEKNOVIA holds about a student

| Held | Where | Notes |
|---|---|---|
| Email and a password hash | the server's database | passwords are hashed with Argon2id |
| Display name, country, currency, level, interests | profile | optional beyond display name |
| Their projects, files, records, uploads | the server | private to the student |
| Activity log (sign-ins, password and two-factor changes) | the server | with IP address and device name; kept about 13 months |
| Saved API keys (if they add any) | the server, encrypted | never shown again, never sent to the browser |
| Published snapshots | the server | only if the student chooses to publish |

You, running the server, can read the database. Tell students and parents that, and apply your institution's data rules.

## What leaves the server

- **To an AI provider**, only when AI features are used: the text of messages, relevant files, and any photos, PDFs, video frames or serial output the student attaches. The provider's own terms apply.
- **To Mouser**, only part search words, when a Mouser key is set.
- **To an SMTP server**, only account emails, if you set one up.
- Nothing else is sent to third parties. There are no analytics or advertising.

## Practical advice

- Decide whether to enable AI, and which provider, with your data protection lead.
- If students are minors, use class-managed email addresses and get any required consent.
- Remind students not to put personal data, faces or other people's information in uploads or camera clips.
- Publishing is a choice: remind students the **display name** and project text become visible to every signed-in member, and withdrawing doesn't delete copies already forked.
- There is **no moderation tooling** yet: no abuse reporting and no admin review. Decide who monitors discussions if you let students publish on a shared server, or ask students to keep work private.
- Back up the MongoDB database and the storage folder, and have a plan for a leaver's data: there is no self-service account deletion yet, so removing an account means removing its records from the database. Deleting a **project** (by its owner) removes it and its stored files.
