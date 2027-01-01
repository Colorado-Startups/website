# The colorado-startups plugin

Colorado Startups inside Claude Code: startup resources, events, regions and Leaderboard companies for founders building in Colorado.

## Install

Run these two commands in your shell:

```sh
claude plugin marketplace add Colorado-Startups/website
claude plugin install colorado-startups@colorado-startups
```

Inside a session, `/plugin marketplace add Colorado-Startups/website` does the same as the first.

## What it adds

| Part | What it does | File |
| --- | --- | --- |
| MCP server `coloradostartups` | Connects to https://coloradostartups.org/mcp. Read-only, free with a Colorado Startups account (OAuth 2.1) | [`.mcp.json`](.mcp.json) |
| Skill `colorado-startups` | Tells Claude which tool to call for which founder question, the limits and how to cite | [`skills/colorado-startups/SKILL.md`](skills/colorado-startups/SKILL.md) |

## For claude.ai

| Where | What |
| --- | --- |
| Download | https://coloradostartups.org/downloads/colorado-startups-skill.zip: a `colorado-startups/` folder with `SKILL.md` inside |
| Upload | In claude.ai, add it as a skill |
| Built by | [`site/src/pages/downloads/colorado-startups-skill.zip.ts`](../../site/src/pages/downloads/colorado-startups-skill.zip.ts), when the site builds |

The skill needs the MCP server, so add https://coloradostartups.org/mcp as a connector too.

## License

| What | License |
| --- | --- |
| This plugin | CC0 1.0, like the rest of the repo ([`LICENSE`](../../LICENSE)) |
| The data the server returns | CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/). Credit to Colorado Startups (https://coloradostartups.org/data/) is welcome, not required |
