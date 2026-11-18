---
name: author-plugin
description: Write a MEKNOVIA data plugin (circuit parts and chip profiles) from a datasheet, validate it with MEKNOVIA's own checker, and prove each part in a test circuit.
---
# Author a MEKNOVIA plugin

A MEKNOVIA plugin is a JSON file (`meknovia.plugin/1`) that adds circuit parts and chip profiles. Nothing in it runs.

1. Get the pinout from the datasheet the user provides. Never guess pins, voltages or functions; ask for the datasheet instead.
2. Call `list_parts` and choose part types that don't clash with built-in ones (prefix them, e.g. `acme-tmp36`).
3. Write `plugins/<id>.json` with `format`, `id` (reverse-domain), `name`, `version` (semver), `description`, `author`, `license` and `provides.parts` / `provides.chips`. Name supply pins VCC/5V/3V3 and ground pins GND. Link each chip's datasheet with an https URL.
4. Call `validate_plugin` on the file. Fix every error; fix or explain every warning.
5. For each part, build a small `meknovia.circuit/1` document wiring it to an Arduino Uno, then call `check_circuit` and `wiring_steps`. Show the user the wiring steps.
6. To use it: MEKNOVIA → Settings → Plugins → Choose file.
