# Overturned: the Forge app

This folder is the source of the Overturned Forge app for Jira Service Management. The [repository README](../README.md) explains what it does; [TESTING.md](../TESTING.md) has the install link and a 5 minute path.

## Layout

| Path | What it is |
|---|---|
| `manifest.yml` | Forge modules: Jira pages and issue panel, event and scheduled triggers, queues, the Rovo agent, skills and actions, and the `rovo:mcp` module |
| `src/engine/` | The deterministic re-decision engine and the decline-note guard. The same code is published as one file in `downloads/overturned-engine.js` and runs in the public sandbox |
| `src/reversals/` | Detecting reversals (event trigger and hourly sweep) |
| `src/ai/` | The Forge LLM rule proposer, behind a $1.00 per site per day cap |
| `src/batches/` | Building batches, approval, reopening requests and posting portal comments |
| `src/rovo/` | Rovo agent actions, also served as MCP tools |
| `src/setup/`, `src/seed/` | Desk mapping and the sample service project |
| `src/health/`, `src/privacy/`, `src/platform/` | Health page, personal data reporting, Jira and storage helpers |
| `src/resolvers/`, `src/services/` | Custom UI resolvers |
| `ui/` | Custom UI in React and TypeScript with Atlaskit |
| `skills/` | The two SKILL.md files for third-party agents |
| `scripts/` | Scripts that build the sample desks and run the measurements |

## Build and deploy your own copy

You need Node 22 or later and the [Forge CLI](https://developer.atlassian.com/platform/forge/set-up-forge/).

```
npm install
cd ui && npm install && npm run build && cd ..
forge register
forge deploy
forge install
```

`forge register` gives the app your own id in `manifest.yml`.

## License

MIT. See [LICENSE](../LICENSE).
