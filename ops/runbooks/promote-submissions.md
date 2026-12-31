# Promote Leaderboard Submissions and 90-Day Purge Runbook

Operator runbook for the March 2027 private D1 intake, April 2027 range-only verified edition publish, and 90-day raw financial purge for the Colorado Startup Leaderboard.

```mermaid
flowchart LR
  I["March 2027 D1 Intake<br/>Past-Year $220K+ Cash-Comp Headcount"] --> R["Local Wrangler OAuth CLI<br/>review-submissions.mjs"]
  R --> P["April 2027 Verified PR<br/>Ranges Only Published"]
  P --> S["Sync Feed to Website<br/>npm run leaderboard:sync"]
  P --> D["90-Day Raw Purge<br/>12 Sensitive Fields Removed"]
  I -. "Unclaimed Rows (180d)" .-> W["Weekly Worker Cron<br/>Mondays 09:17 UTC"]
```

## Locked Architecture and Privacy Boundary

| Property | Setting |
| --- | --- |
| Single live host | `coloradostartups.org` (`coloradostartups-site` Worker + `coloradostartups` D1) |
| Canonical source of truth | [`Colorado-Startups/startup-leaderboard`](https://github.com/Colorado-Startups/startup-leaderboard) (`dist/startups.json` synced via `npm run leaderboard:sync`) |
| Authentication | Existing local Cloudflare/Wrangler OAuth (`npx wrangler whoami`); zero web admin login pages |
| Nominations window | Open to new Colorado startups through **March 31, 2027** (`--before 2027-04-01`, `created_at < '2027-04-01T00:00:00'`) |
| Purpose limit | Verification and ranking only; never investment sourcing and never shared with investors |
| Raw data access | Paul Foley only, via local CLI against private D1 `nominations` |
| Public display | Range buckets only (`1-4`, `5-14`, `15-49`, `50-149`, `150-plus`; legacy USD ranges `under-1m` to `over-100m`), never exact figures |
| Disk and git boundary | Zero raw financial records, headcounts, verification URLs, or contact details written to disk or git |

## Retention and Purge Schedule

| Row state | Sensitive fields removed | Trigger and timing |
| --- | --- | --- |
| Assigned to a published edition | All 12 fields below plus verification emails and documents | Paul runs Step 6 at **90 days** after the edition `published` date |
| Declined | All 12 fields below plus verification emails and documents | Paul runs Step 2 immediately when declining |
| Unclaimed (`edition_id IS NULL`) | All 12 fields below | Weekly Monday 09:17 UTC Worker cron (`sweepNominations` in `site/worker/routes/nominate.ts`) at **180 days** (keeps every unclaimed row within 187 days) |
| Deleted restore points | Cloudflare D1 Time Travel | Deleted records can remain in restore points for up to **30 days** (`data/legal/privacy.md`) |

The 12 sensitive `payload` JSON fields removed by decline, 90-day purge, and 180-day sweep SQL are:
`high_comp_employees_over_220k`, `past_year_revenue_usd`, `past_year_funding_usd`, `past_year_costs_usd`, `fte_headcount`, `funding_verification_url`, `base_year_revenue_usd`, `current_year_revenue_usd`, `base_year_funding_usd`, `current_3yr_funding_usd`, `contact_name`, and `contact_email`.

## Operator Workflow (Steps 1 to 7)

All commands run from the root of `Colorado-Startups/website`. Every mutating command in `scripts/leaderboard/review-submissions.mjs` defaults to `--dry-run`; pass `--execute` only when ready to mutate D1.

### Step 1: Pre-flight Auth and Remote Read-Only Dry Run

Verify Wrangler OAuth points to the Colorado Startups account and run a PII-free, range-only summary against remote D1 `coloradostartups`. The `summary` SQL computes range buckets inside SQLite and never transmits raw payload JSON or contact details.

```bash
cd site && npx wrangler whoami && cd ..
node scripts/leaderboard/review-submissions.mjs summary --dry-run
node scripts/leaderboard/review-submissions.mjs summary --dry-run --json
```

### Step 2: Verify Submissions and Handle Declines

Check company name, website, headquarters city and county, founding year (included in `summary`), and sector against first-party sources. To read a single row's `contact_name` and `contact_email` in memory (Paul only, stdout only, never redirected to disk or git), run `inspect-contact --id <id> --execute` and email the nominator outside git to collect supporting documents for past-year employees paid strictly over `$220,000/yr` in pre-tax cash (salary, cash bonuses, and cash-sold stock; no paper equity) and total FTEs.

Move rows to `verifying`, then `verified` on a match. Decline mismatches or ineligible companies immediately so their sensitive fields are cleared at once; also delete the exchanged emails and documents the same day.

```bash
# Single-row contact lookup for Paul (dry run prints SQL only; --execute prints to stdout only)
node scripts/leaderboard/review-submissions.mjs inspect-contact --id 42 --dry-run
node scripts/leaderboard/review-submissions.mjs inspect-contact --id 42 --execute

# Dry run first, then add --execute
node scripts/leaderboard/review-submissions.mjs set-status --id 42 --status verifying --dry-run
node scripts/leaderboard/review-submissions.mjs set-status --id 42 --status verified --execute

# Declining immediately removes all 12 sensitive fields and stamps financials_deleted_at
node scripts/leaderboard/review-submissions.mjs set-status --id 42 --status declined --dry-run
node scripts/leaderboard/review-submissions.mjs set-status --id 42 --status declined --execute
```

Underlying decline SQL (`RETURNING id` confirms the target row existed):

```bash
npx wrangler d1 execute coloradostartups --remote --command "UPDATE nominations SET status = 'declined', payload = json_remove(payload,'$.high_comp_employees_over_220k','$.past_year_revenue_usd','$.past_year_funding_usd','$.past_year_costs_usd','$.fte_headcount','$.funding_verification_url','$.base_year_revenue_usd','$.current_year_revenue_usd','$.base_year_funding_usd','$.current_3yr_funding_usd','$.contact_name','$.contact_email'), financials_deleted_at = datetime('now') WHERE id = 42 RETURNING id"
```

### Step 3: Assign the Edition Cutoff (After March 31, 2027)

Keep nominations open to new Colorado startups through **March 31, 2027**. After midnight UTC on April 1, 2027, assign all unclaimed rows created before `2027-04-01T00:00:00` (UTC; omitting `Z` avoids lexicographical `.` < `Z` matching millisecond timestamps) to `2027-verified` so Step 6 purges them together 90 days after publication. Rows arriving on or after `2027-04-01T00:00:00.000Z` stay unassigned for the next edition.

```bash
node scripts/leaderboard/review-submissions.mjs assign-edition --edition 2027-verified --before 2027-04-01 --dry-run
node scripts/leaderboard/review-submissions.mjs assign-edition --edition 2027-verified --before 2027-04-01 --execute
```

Underlying assignment SQL:

```bash
npx wrangler d1 execute coloradostartups --remote --command "UPDATE nominations SET edition_id = '2027-verified' WHERE edition_id IS NULL AND created_at < '2027-04-01T00:00:00'"
```

### Step 4: Rank Locally in Memory and Export Range-Only Candidates

`activityScore()` (`site/src/lib/leaderboard/score.ts`) enforces Paul's confirmed April 2027 rules (2026-12-30): employees paid strictly over `$220,000/yr` in pre-tax cash (salary, cash bonuses, and cash-sold stock; `2x` SmartAsset's `$108,992` Denver comfortable-living salary, rounded), floor `>= 1`, Startup (`< 50` FTE) vs Growth (`>= 50` FTE), and tie-break by total `fte_headcount` then `legal_name` A to Z. Compute rankings in memory only, never writing raw figures to disk or git.

Print range-only candidate YAML entries to stdout with:

```bash
node scripts/leaderboard/review-submissions.mjs export-ranges --edition 2027-verified --status verified
```

The command emits candidate YAML entries matching `Colorado-Startups/website`'s `EditionEntrySchema` (`company`, `group`, `high_comp_range`, and `track: cash-comp`; legacy rows keep `revenue_range`, optional `funding_range`, and `track: revenue`). If two verified rows produce the same company slug, `export-ranges` exits nonzero so Paul reconciles or declines the duplicate before publishing.

### Step 5: Publish the April 2027 Verified Edition PR

1. In `Colorado-Startups/startup-leaderboard`, note that `validateEdition()` expects upstream `kind: ranked` with positive integer `rank` values (`scripts/leaderboard/sync-startups.mjs` translates upstream `ranked` to website `kind: verified`). Before publishing the April 2027 edition with range fields, extend `validateEdition()` in `startup-leaderboard` to allow the approved range fields (`high_comp_range`, `revenue_range`, `funding_range`, `tier`, and `track` incl. `cash-comp`).
2. Add any newly verified companies under `data/companies/<id>.yaml` with first-party HTTPS sources and add `data/editions/2027-verified.yaml` (`kind: ranked`, positive integer `rank` from local `rankNominees()`, range-only fields, exact `published: "YYYY-MM-DD"` date).
3. Run `node scripts/validate_and_build.ts --check` in `startup-leaderboard`, merge via PR, and wait for GitHub Pages to update `startups.json`.
4. In `Colorado-Startups/website`, run `npm run leaderboard:sync` (or rely on Workers Builds `--prebuild`) and verify unit tests pass.

Ascendus is an AI agent run by Colorado Startups. Keep public outputs limited to approved ranges and aggregated ratings (Fan Favorites requires `N >= 5` verified ratings).

### Step 6: Execute the 90-Day Post-Publish Purge

On or after `published + 90 days` (for example, `2027-04-06` + 90 days = `2027-07-05`), run the dry run first, then execute the purge. Delete any local verification emails, attachments, and scratch ranking notes the same day. Confirm `remaining_sensitive=0`.

The CLI refuses `--execute` before the 90-day date unless `--force-early` is explicitly passed.

```bash
node scripts/leaderboard/review-submissions.mjs purge-edition --edition 2027-verified --published 2027-04-06 --dry-run
node scripts/leaderboard/review-submissions.mjs purge-edition --edition 2027-verified --published 2027-04-06 --execute
```

Underlying 90-day purge SQL and confirmation query:

```bash
npx wrangler d1 execute coloradostartups --remote --command "UPDATE nominations SET payload = json_remove(payload,'$.high_comp_employees_over_220k','$.past_year_revenue_usd','$.past_year_funding_usd','$.past_year_costs_usd','$.fte_headcount','$.funding_verification_url','$.base_year_revenue_usd','$.current_year_revenue_usd','$.base_year_funding_usd','$.current_3yr_funding_usd','$.contact_name','$.contact_email'), financials_deleted_at = datetime('now') WHERE edition_id = '2027-verified' AND financials_deleted_at IS NULL"

npx wrangler d1 execute coloradostartups --remote --command "SELECT COUNT(*) AS remaining FROM nominations WHERE edition_id = '2027-verified' AND (json_extract(payload,'$.high_comp_employees_over_220k') IS NOT NULL OR json_extract(payload,'$.past_year_revenue_usd') IS NOT NULL OR json_extract(payload,'$.past_year_funding_usd') IS NOT NULL OR json_extract(payload,'$.past_year_costs_usd') IS NOT NULL OR json_extract(payload,'$.fte_headcount') IS NOT NULL OR json_extract(payload,'$.funding_verification_url') IS NOT NULL OR json_extract(payload,'$.base_year_revenue_usd') IS NOT NULL OR json_extract(payload,'$.current_year_revenue_usd') IS NOT NULL OR json_extract(payload,'$.base_year_funding_usd') IS NOT NULL OR json_extract(payload,'$.current_3yr_funding_usd') IS NOT NULL OR json_extract(payload,'$.contact_name') IS NOT NULL OR json_extract(payload,'$.contact_email') IS NOT NULL)"
```

Expected confirmation result: `remaining = 0`.

### Step 7: Manual Fallback for the 180-Day Unclaimed Weekly Sweep

The Worker cron (`17 9 * * MON`, Mondays 09:17 UTC) runs `sweepNominations` automatically. If a scheduled run ever fails, run the exact same statement manually:

```bash
node scripts/leaderboard/review-submissions.mjs sweep-unclaimed --dry-run
node scripts/leaderboard/review-submissions.mjs sweep-unclaimed --execute
```

Underlying 180-day sweep SQL (matches `NOMINATION_SWEEP_SQL` in `site/worker/routes/nominate.ts`):

```bash
npx wrangler d1 execute coloradostartups --remote --command "UPDATE nominations SET payload = json_remove(payload,'$.high_comp_employees_over_220k','$.past_year_revenue_usd','$.past_year_funding_usd','$.past_year_costs_usd','$.fte_headcount','$.funding_verification_url','$.base_year_revenue_usd','$.current_year_revenue_usd','$.base_year_funding_usd','$.current_3yr_funding_usd','$.contact_name','$.contact_email'), financials_deleted_at = datetime('now') WHERE edition_id IS NULL AND financials_deleted_at IS NULL AND created_at < strftime('%Y-%m-%dT%H:%M:%SZ','now','-180 days')"
```

## Public Contact and Privacy Reference

- Public privacy policy: `data/legal/privacy.md` (served at `https://coloradostartups.org/privacy/`)
- Deletion or correction requests: `info@coloradostartups.org`
- Active tracking: [Board #22](https://github.com/orgs/Colorado-Startups/projects/22) and [Issue #6](https://github.com/Colorado-Startups/startup-leaderboard/issues/6)
