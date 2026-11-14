# Hand in, mark, return (import and export)

Projects move between people as a **ZIP file**. A student exports their project and gives it to a lecturer; the lecturer imports it, reviews it, and exports it back; the student attaches the feedback to their own project. The same mechanism works for sharing a project with a friend, moving to another computer, or keeping a backup.

![Review and feedback](../assets/screens/review.webp)

## Export

On any project, **Export** (or the download button in the header, or **Review & feedback → Download ZIP**) gives you one ZIP containing:

- every project file,
- your uploads,
- a dossier that states what is generated, compiled, simulated or verified,
- `meknovia-export.json`, a list of what's inside with a checksum for each file, which is what lets another MEKNOVIA import it.

## Import

On the **Projects** page, press **Import** and choose a ZIP that MEKNOVIA exported.

What happens:

- A **new private project** is created in *your* account. Nothing is changed in the sender's project.
- Files arrive as **drafts** marked *imported*. Uploads go through the usual checks (type by content, size).
- The overview says who exported it and when.
- **The sender's evidence level is not carried over.** The project starts at *Proposed*, because evidence has to be shown again in your copy.
- Every file is **checked again** as if you'd typed it in. A file that doesn't match its format is skipped, and you're told which and why. Files whose content differs from what the export recorded (edited outside MEKNOVIA) are listed.
- ZIPs that aren't MEKNOVIA exports, that are damaged, or that would expand to more than 150 MB are refused.

## Mark and give feedback

Open **Review & feedback** in the imported project.

1. **Start reviewing.** This creates `review/feedback.json` inside the project.
2. Fill in your name and role, a **mark** (score out of a total, and a grade), a **summary** for the student, and optionally **criteria** with their own scores and comments. *Total the criteria* adds them up for you.
3. Add **comments**. A comment can be about the whole project or tied to a **file and line**; the student can jump to that file from the comment.
4. Set the status to **Returned to the student** when you're done, and **Save**.

You can also edit the student's files in your copy if you want to show a correction. They stay in your copy; only the review goes back unless you send the whole ZIP.

## Return it

**Download ZIP** from the review page and send it to the student. The review travels inside it.

## Receive the feedback

The student opens their **own** project, goes to **Review & feedback**, and uses **Attach feedback from a ZIP**. Only the review is taken from the ZIP: their files are not touched. They see the mark, the summary, the criteria and every comment, and can tick comments as **resolved** as they fix them. The Overview shows the mark and how many comments are still open.

If the student prefers, they can instead import the returned ZIP as a new project (it contains the review too).

## Good to know

- **Marks and comments are plain text** that the reviewer typed. They aren't signed, so a review shows who it *says* it's from, not proof of who wrote it. If provenance matters (formal assessment), keep your own record of what you received and from whom.
- The **history** of every file is kept inside each person's own copy, so a lecturer can see how the work evolved only through what's in the ZIP: the current files plus the dossier. Revision history isn't exported.
- You can attach a review to any project you own, not only one you imported.
- Imports and attached reviews appear in the project's **history** timeline.

## Limits

| | |
|---|---|
| ZIP size | 60 MB |
| Entries in a ZIP | 900 |
| Expanded size | 150 MB |
| Uploads imported | the first 40 |
| Project files | 500 |

See also: [Educators](../educators/README.md), [Assessing student work](../educators/assessment.md), [Export](export.md).
