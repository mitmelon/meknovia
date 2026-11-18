# Plugins

Put the MEKNOVIA data plugins you are writing here, one `meknovia.plugin/1` JSON file each. Install them in the app from **Settings → Plugins**.

- Format and rules: [docs/developers/plugins.md](../docs/developers/plugins.md)
- A complete example: [examples/plugins/acme.sensor-pack.json](../examples/plugins/acme.sensor-pack.json)
- Check a file: `npm run plugin:check -- plugins/<file>.json`

In Kiro, pick the **plugin-author** agent and give it the datasheet. It writes the file here, validates it and proves each part in a test circuit.
