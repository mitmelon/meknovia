# MCP server and Kiro power

MEKNOVIA exposes its engineering checks to AI agents through the [Model Context Protocol](https://modelcontextprotocol.io). An agent can check a circuit, compile flowcharts or validate a project file with the **same code the app runs**, instead of guessing.

```bash
npm run mcp     # stdio server; stdout is the protocol, logs go to stderr
```

The server is `src/server/mcp/index.ts`. It calls the shared functions in `src/shared` and nothing else: no database, no network, no file access, no keys. Every tool is read-only.

| Tool | Input | Returns |
|---|---|---|
| `validate_project_file` | `path`, `content` | The same format check the API applies on save (circuit, assembly, price list, build config, build plan, flowcharts, module model, review). |
| `check_circuit` | circuit JSON | Wiring rule findings (shorts, missing series resistors, unpowered modules, motors on pins, dangling references). Rules, not simulation. |
| `wiring_steps` | circuit JSON, part id | Plain-language steps to connect one part: ground, then power, then signals. |
| `compile_flowcharts` | chart JSON texts | The Arduino sketch, or the reasons the charts don't compile. |
| `hardware_support` | chip name, optional artifact name | Browser upload protocols and the built-in emulator for that chip, or a plain "not supported". |
| `validate_plugin` | plugin JSON text | The Settings → Plugins install check, plus warnings: built-in type clashes, unpowered modules, missing datasheet links, missing license. |
| `list_parts` | | The circuit builder's built-in parts and pins. |

## In Kiro

The repository's `.kiro/settings/mcp.json` starts this server for the workspace. Two custom agents in `.kiro/agents/` use it:

- **hardware-reviewer** is read-only. It validates a project's files and reports wiring problems and steps in plain language.
- **meknovia-developer** builds MEKNOVIA itself under the steering docs. It validates any engineering file it writes and runs only the project's own checks.

Kiro starts the server when the workspace opens and keeps it running. After changing code in `src/shared` or `src/server/mcp`, reconnect it from **MCP Servers → meknovia** (or reopen the workspace), otherwise the agent keeps using the old code.

## As a Kiro power

`powers/meknovia-hardware` packages the server with a skill for reviewing hardware projects, for use in other workspaces:

1. Clone this repository and run `npm install`.
2. Set `MEKNOVIA_DIR` to the checkout's path.
3. In Kiro, open **Powers → Add Custom Power → Import power from a folder** and choose `powers/meknovia-hardware`.

## Other MCP clients

Any MCP client that can start a stdio server works. Use `npm` with the arguments `--prefix /path/to/meknovia run --silent mcp`.

Tests: `tests/unit/mcp.test.ts` calls every tool in memory and starts the server as a real stdio process.
