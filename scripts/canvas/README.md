# scripts/canvas

Tools that check resource links and keep the Resourcus corpus in step with [`data/resources/`](../../data/resources/). Owner: L3. Everything here runs on a person's machine. Nothing here runs in a Worker or in CI with credentials.

| Script | What it does | Network |
| --- | --- | --- |
| [`check-links.mjs`](check-links.mjs) | Checks suggested links, or every record's link with `--records`, and lists what needs a look; changes no file | Status checks only |
| [`sync-from-resources.mjs`](sync-from-resources.mjs) | Syncs canonical records from `Colorado-Startups/resources` (live Pages feed or `--from-dir`) into `data/resources/` in canonical YAML order; `--check` fails on drift | GET to `colorado-startups.github.io` unless `--from-dir` |
| [`sync-corpus.mjs`](sync-corpus.mjs) | Uploads one markdown document per active resource to the AI Search instance's built-in storage, upserts by content hash and deletes orphans | Only without `--dry-run`, with Paul's token |
| [`lib/`](lib/) | The pieces the scripts use; unit-tested in [`site/test/unit/l3/`](../../site/test/unit/l3/) | |

## The Canvas importer is retired

The import that turned the Ecosystem Canvas Google Doc into `data/resources/` is gone (decision 92). The records it wrote stay. Change a record by hand, in a pull request. The canvas review in the private archive is edited by hand too.

On 2026-11-02, 108 of the 608 records in `data/resources/` still carry a template line (`grep -rl "Listed in the Ecosystem Canvas" data/resources`).

## Sync the Resourcus corpus

```mermaid
flowchart LR
  D["data/resources/<br/>active records"] --> S["sync-corpus.mjs<br/>one markdown doc each"]
  S --> A["AI Search built-in storage<br/>upsert by content hash"]
  S -.-> O["Orphans deleted"]
```

See the header of [`sync-corpus.mjs`](sync-corpus.mjs). A dry run needs no credentials:

```bash
node scripts/canvas/sync-corpus.mjs resourcus-staging --dry-run
```

Every sync checks a local monthly ingestion ledger (`--ledger`, default `~/.cache/coloradostartups/ai-search-ingestion.json`, override via `AI_SEARCH_INGESTION_LEDGER`) against the AI Search free ceilings: 4,500,000 tokens/month (`--token-cap`, strictly below 5,000,000) and 4,000,000,000 bytes per instance (`--storage-cap`, strictly below 10,000,000,000 bytes). Each upload's conservative token estimate (2 UTF-8 bytes per token) is recorded before the upload request runs, and the script exits with code `4` before writing if either cap would be exceeded.
