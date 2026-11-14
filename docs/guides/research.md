# Research

**Research** studies your idea or your old device and writes a report with references. It runs in the background: you can leave the page and come back.

## What it needs

- An **AI provider** (server-wide or your own key in Settings). Without one, creating a project makes an outline for you to fill in by hand. Nothing is generated.
- Optionally, **uploads**. Photos and PDFs you added are examined as evidence by providers that can read images and documents.

## What you get

- A **report** covering what it is, who developed it, historical background, how it worked, its original architecture, known implementations, the documents that exist, **what information is missing**, known limitations and a **proposed approach**.
- **References** (sources), with the claims marked unverified until a source is confirmed.
- A **revision number** each time you run it again, so you can compare runs.

{% hint style="warning" %}
A model's research is a starting point. Check the references yourself. MEKNOVIA labels what is generated and never presents invented sources, datasheets or history as fact. If a source can't be confirmed, treat the claim as a lead, not a finding.
{% endhint %}

## Working with it

1. Open **Research** and press the run button. Progress appears under **Activity** in the bottom panel.
2. Read the **Report** and **References** tabs.
3. Correct your project description (Overview) if the research reveals a misunderstanding, then run it again.
4. Carry findings into the spec (`README.md`) by editing it. The agent reads the research when it plans the build and writes firmware, so keep it reasonable.

## If it fails

A failed run says why (for example *no AI provider configured*, or the provider rejected the request). Provider errors are shown plainly and the rest of the app keeps working. See [Troubleshooting and FAQ](../reference/troubleshooting.md).
