# Verify and share

MEKNOVIA has a small knowledge network: members can publish projects, discover and fork each other's work, and report whether a design worked when they built it. It is built on two rules: **your working project stays private**, and **trust is earned with evidence**.

![Verify and share](../assets/screens/50-verify-share.webp)

## Evidence levels

Every project has a level. It says how much of the project is backed by records, **not** how good it is.

| Level | Backed by |
|---|---|
| **Proposed** | Nothing yet: a design nobody has checked |
| **Simulated** | At least one simulation run recorded in [Testing](testing.md) |
| **Built** | Every build step done or skipped, with evidence (a photo or file) on at least one step |
| **Tested** | Built, plus a hands-on test with the outcome **pass** |
| **Reproduced** | A **different member**, who forked the published project, reports that it worked |

How it works:

- **Verify & share** shows which levels your records support right now and what is missing for the others.
- You can **record** a level up to what is supported. You can never record a higher one, and *Reproduced* can't be recorded by anyone: it only comes from someone else's report.
- A level **never changes by itself**. If your records stop supporting it, you're still shown the level you recorded, and you can lower it.
- When you publish, the level shown is clamped to what your records support at that moment.

## Publish

**Publishing** creates a **snapshot**: a copy of your project's text files, its buildability score, its hazards and its evidence level, taken at the moment you press the button. You choose a title, a short summary, a category, a licence and tags.

To publish you must:

1. Have a **display name** (Settings → Account). Work is published under that name, never your email.
2. Have a **README.md** in the project that actually explains it.
3. Confirm that you have **the right to share** the work under the licence you chose.
4. If hazards are declared, confirm you've **reviewed them**. They stay on the public page.

**Never shared:** your uploads, assistant conversations, test measurements, project history, API keys, your email. Only the project's text files go into the copy.

### Updating and withdrawing

- Your live project and the published copy are separate. Editing your project changes nothing public until you **publish a new version** (with a note about what changed). Older versions stay readable and forkable.
- **Withdraw** hides the publication from everyone but you. People who already forked it keep their copy. You can publish again later.

### Licences

You pick one. MEKNOVIA doesn't give legal advice; the choice and its consequences are yours.

| Licence | In short |
|---|---|
| CC BY 4.0 | reuse with credit |
| CC BY-SA 4.0 | reuse with credit; changes shared under the same licence |
| CC0 | no conditions |
| CERN OHL v2 permissive | open hardware, reuse with credit |
| CERN OHL v2 strongly reciprocal | open hardware, changes shared under the same licence |
| MIT | permissive, usually for code |
| GPL 3.0 | changes to code shared under the GPL |
| **View only** | people can read it here but **can't fork it** |

## Discover

**Discover** lists what members have published. Search by name, summary or tag; filter by category, licence and the minimum evidence level; sort by most recent or most verified. Only real, member-published work is listed: there are no sample entries.

![Discover](../assets/screens/51-discover.webp)

A project's page shows the README, the files in each version, hazards, the evidence level and its meaning, versions with their change notes, reports from builders, and the discussion.

![A published project](../assets/screens/52-publication.webp)

## Fork

**Fork** gives you your own **private** copy of a published version.

- The files arrive as *drafts* marked *forked*. **Nothing inherits the original's compiled, simulated or tested status.** Your fork starts at *Proposed*.
- Your project records where it came from: the title, author, version and licence, shown on the overview, and a file `docs/ATTRIBUTION.md` is added so attribution travels with exports. Keep it if you share your changes.
- Declared hazards come with the fork.
- Projects under a **view-only** licence can't be forked.

## Report whether it worked

If you built from a fork, you can post a **report** on the original: *I built it and it worked*, *It partly worked* or *I built it and it didn't work*, with notes on what you built and what happened. You need to have forked it, so a report comes from someone who worked from that version. The author can't report on their own work. One report per person; sending another replaces it.

One successful independent report makes the project **Reproduced**. Failed and partial reports stay visible next to it. They are as useful as the successes.

## Discussion

Members can comment on a publication. Comments are plain text. The person who wrote a comment, or the author of the publication, can remove it. Withdrawn publications no longer take comments.

## Community page

**Community** lists what you've shared and the projects you forked, with their lineage.

![Community](../assets/screens/53-community.webp)

## Not built yet

Reporting abuse and moderation tools, following creators, notifications, and reading shared work without signing in. Today only signed-in members can see the catalogue.

## Reading without an account

Published work is open to everyone at `/discover`. Anyone can read the README and files of the published version, the reports and the discussion. Forking, commenting, reporting and following need an account.

## Following and notifications

**Follow** an author from any of their publications, then use **Only people I follow** in Discover. The bell at the top of the app shows notifications:

- someone commented on, forked or reported building your work;
- someone followed you, or someone you follow published something new;
- a student handed in to your class, or your teacher returned feedback;
- a moderator decided on a report.

Notifications are kept for 90 days.

## Reporting a problem

**Report this publication** (at the bottom of a publication) or the flag on a comment sends it to the moderators with a reason: spam, dangerous instructions without proper warnings, someone else's work, abuse, or something else. Each person can report an item once.

Moderators are the accounts listed in the server's `MODERATOR_EMAILS` setting. They can:

- **hide** a publication, which takes it out of the community but keeps it for its author;
- **restore** a hidden publication;
- **remove** a comment;
- **dismiss** a report.

The author is told what was decided and why. Nothing is deleted by moderation.
