# Export

**Export** downloads everything about a project as a single ZIP, so your work isn't tied to the app.

![The export section](../assets/screens/28-export.webp)

## What is in the ZIP

```
<project-name>/
  DOSSIER.md             the summary: what exists, and how far each part has been checked
  files/                 every project file, with its path (README.md, bom/…, hardware/…, cad/…, firmware/…, build/…, docs/…)
  files/bom/price-list.csv   the parts list as a spreadsheet
  uploads/               your original uploads (and generated images, labelled)
```

The **dossier** lists every file with its revision, who wrote it (you, the agent, a template or a fork) and its verification label, every upload with whether it is original or AI-generated, and your build progress with evidence. It's written to say **what is generated, what is compiled, what is simulated and what is verified**, so whoever reads it isn't misled about the state of the design.

## Tips

- Export before a risky change, and before you delete a project.
- The ZIP is plain files. You can keep them in git, open them anywhere, and re-upload text files to a new project.
- Exporting never changes your project.
