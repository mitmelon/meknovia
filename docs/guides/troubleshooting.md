# Troubleshooting a problem

When something doesn't work, open **Troubleshooting** and report it. It is for faults at any stage: it won't compile, it won't power on, it behaves oddly.

![The troubleshooting section](../assets/screens/27-troubleshooting.webp)

## Report an issue

Give:

- the **stage** you're at ("wiring", "first power-up", "uploading"),
- a **description** of what you see, as exactly as you can,
- any **measurements** you took (name and value),
- for a build failure, the **compiler output**.

## Diagnose

**Diagnose** (needs an AI provider) uses your description, measurements and the project's files to propose:

- **Possible causes.**
- **Checks**, each with *how to do it* and a **safety note** where relevant, **ranked from safest and cheapest first**: look before you measure, measure before you replace.

Work through the checks yourself and write down the **result of each**. MEKNOVIA doesn't run them for you and doesn't mark a cause as confirmed. As results come in, ask again for new checks.

{% hint style="warning" %}
Never take a check that involves mains electricity, opening a charged supply, or a damaged lithium battery as an instruction to proceed. If a check's safety note says stop, stop. See [Safety](safety.md).
{% endhint %}

## Close it

Set the status to **open**, **diagnosing**, **resolved** or **unresolved**, and write down the **resolution** (what it was and what fixed it). Resolved issues stay in the project as a record of what you learned.

## Without an AI provider

You can still report issues, record check results and close them. You just don't get proposed causes and checks. Use the assistant or your own knowledge and write the checks yourself.
