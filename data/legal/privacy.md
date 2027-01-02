---
title: Privacy Policy
updated: 2026-12-28
summary: What Colorado Startups collects on this website and in Colympus, who helps us run it, how long we keep it, your Colorado and US privacy rights, and how to delete your information.
status: approved
---

<!-- Approved at Gate B on 2026-10-18 (decision 71). The 2026-10-22 changes are PRs #82 and #98, each approved in the orchestrator's merge review. The 2026-11-02 change is PR #438, approved in the same way. The 2026-11-16 changes are the P5a PR (#92), the F1 PR (#98), the P3a PR, the M1b PR and the W8 PR, each for the orchestrator's merge review. The 2026-12-07 changes are the website#181 PR and the Linken App rename (#189), each for its merge review. -->

Colorado Startups, Ltd. runs this website for a community of entrepreneurs building companies in Colorado, and for the wider startup community around them. This page says what we collect, why, and what you can ask us to do with it.

## The short version

- We collect only what you type into a form or ask Resourcus, plus a few automatic safety and analytics checks listed below.
- We do not sell or rent your information, and we do not use advertising trackers.
- Our site visit analytics set zero cookies, and Global Privacy Control (GPC) turns off anonymous click counts automatically.
- You can unsubscribe from any email in one click, download or delete your account data anytime, and revoke connected AI apps yourself.
- In the Colympus desktop app, local Ollama stays on your device. Optional cloud AI prompts go straight to your chosen provider after consent, with zero telemetry.

## What we collect, and why

Here is a plain-English map of every community feature, how long we keep data, and how to control it. Open any detailed record below for the full legal and technical breakdown.

| Flow or feature | What we store | IP stored? | Retention window | How to delete or control |
| --- | --- | --- | --- | --- |
| Community accounts & preferences | Email, profile, salted password hash, consent timestamps & version, opt-ins, quests | No | Until you delete your account (expired sessions purged weekly) | [Settings](/account/#settings) & [Privacy](/account/#privacy) |
| Passkeys, 2FA & backup codes | Passkey public key info, encrypted 2FA secret, hashed backup codes | No | Until removed or account deleted (challenges purged weekly) | [Security](/account/#security) |
| Connected AI apps & pairing codes | Scoped app permissions, hashed pairing codes & local tokens | No | Revoked/expired grants purged weekly past 30 days (max 37 days) | [AI apps](/account/#ai-apps) |
| Short-lived member sign-in passes | Temporary 5-minute signed pass for companion services (`leaderbeard`, `perkules`, `guildalf`) | No | Never stored in our database (expires in 300 seconds) | Sign out or delete account |
| Community Karma ratings (7 targets) | Target, scores, weighted score, optional note, salted anonymous rater hash, member link | No | Active until updated; kept anonymously if you delete your account | [info@coloradostartups.org](mailto:info@coloradostartups.org) |
| Opt-in `/directory/` & profile claims | Public visibility choice, Steward quiz score, claim details, text-only LinkedIn URL | No | Until switched private, unclaimed, or account deleted | [Claims](/account/#claims) |
| Leaderboard nominations (6 queues) | Figures, company/org info, city/county, name, email, attestation | No | 90 days post-edition or 180 days unclaimed (max 187 days) | [info@coloradostartups.org](mailto:info@coloradostartups.org) |
| Event submissions | Title, dates, location, text-only URL, organizer, region, optional private notes & email | No | Published listings stay until end; private notes/email and non-published/ended rows purged at 90 days (max 97 days) | [info@coloradostartups.org](mailto:info@coloradostartups.org) |
| Slack onboarding (`/join/slack/`) | Name, verified email, text-only LinkedIn, region, role, consent log | No | 90 days (weekly purge, max 97 days) | [info@coloradostartups.org](mailto:info@coloradostartups.org) |
| Founders Guild waitlist | Name, email, company, founder confirmation, optional URL/stage | No | 365 days (weekly purge, max 372 days) | [info@coloradostartups.org](mailto:info@coloradostartups.org) |
| Seat applications | Seat, name, email, location, answers, text-only badge/LinkedIn URLs | No | Cleared on decision or 180 days (max 187 days) | [info@coloradostartups.org](mailto:info@coloradostartups.org) |
| Get featured (`/get-featured/`) | Name, email, role, company, city, line, optional LinkedIn, 2 consents | No | 180 days (weekly purge, max 187 days) | [info@coloradostartups.org](mailto:info@coloradostartups.org) |
| Resourcus Q&A (`/ask/`) | Question, answer, random session ID | No | 90 days (weekly purge) | Avoid putting personal data |
| Resource suggestions | Name, text-only URL, stage, city, note, optional email | No | Email deleted upon accept/decline | [info@coloradostartups.org](mailto:info@coloradostartups.org) |
| Checkout records (when active) | Stripe Checkout session ID, test flag, timestamp | No | 365 days (weekly purge, max 372 days) | [info@coloradostartups.org](mailto:info@coloradostartups.org) |
| Browser security reports | Broken rule, blocked site/type, page path, repeat count | No | 90 days after last seen (weekly purge) | No personal data stored |
| Messages to us | Email conversation history | No | Deleted past 12 months at our periodic review | [info@coloradostartups.org](mailto:info@coloradostartups.org) |

Deleted records in Cloudflare D1 can stay in Cloudflare's restore points of our database for up to 30 days (Cloudflare's D1 Time Travel documentation, read 2026-10-18).

<details class="legal-details">
<summary>Full record details: Accounts, passkeys, AI apps, directory, and profile claims</summary>

**Community member accounts.** When you create an account or join through our unified community onboarding (`/api/community/join`), we store your email address, optional profile details (display name, company, role, region, bio, website URL, and LinkedIn URL), consent timestamps and version, source channel, communication preferences, and completed quests in Cloudflare D1, with no IP address. This registry is separate from the Founders Guild waitlist.

- Creating an account via `/api/auth/signup` or finishing sign-up via `/api/auth/oauth/complete` requires explicit agreement to our Code of Conduct, Terms of Use, and Privacy Policy. We store the consent timestamps and wording version in D1.
- If you set a password, we store only a salted, peppered PBKDF2-SHA256 hash (`100,000` iterations). We never store plaintext passwords.
- Verification, magic sign-in, password reset, and session tokens are stored only as one-way SHA-256 hashes. A weekly job deletes expired member sessions.
- If you sign in or link an external provider (such as Hugging Face, Apple, GitHub, Claude, ChatGPT, Google, Microsoft, X, CivitAI, Discord, GitLab, Kaggle, LinkedIn, Slack, or ORCID), we store only your provider name, provider user ID, optional username, email address and verification flag, optional preferred AI desktop app ID (`ai_client_id`), and timestamps in `member_oauth_identities`. We discard provider access and refresh tokens immediately after verifying your identity and never store them. Short-lived signed `HttpOnly` cookies (`cs_oauth_state` and `cs_oauth_pending`, 10-minute lifetime) protect the sign-in flow against cross-site attacks.
- Profile links (`website_url` and `linkedin_url`) are stored as text and never fetched by our server.
- When you opt in to the newsletter, we sync your contact to Resend Contacts only after your email address is verified (`email_verified_at` is set), when our free-tier cap allows (`950` synced contacts), and your email hash is not suppressed. Requesting a Slack invite also requires a signed-in, email-verified community account. Above the cap, we defer sync locally without sending an external request.
- When you opt out of newsletter emails, we append a one-way SHA-256 hash of your email address to our append-only suppression ledger (`email_suppressions`) so future imports or sign-ups do not re-enable emails without verified consent. Re-opting in requires a verified email address.
- You can export your account data (without password, token, or internal rater hashes) or delete your account at any time. Deleting your account removes your member record, sessions, tokens, preferences, sources, quests, OAuth links, passkeys, TOTP factors, recovery codes, AI app connections, certifications, claims, and claim edit requests. It unlinks your `member_id` on `fan_ratings` (`ON DELETE SET NULL`, see below) and preserves an existing suppression hash if you opted out or requested suppression.
- Deleted account records can stay in Cloudflare's restore points of our database for up to 30 days (Cloudflare's D1 Time Travel documentation, read 2026-10-18).

**Passkeys, TOTP MFA, and recovery codes.** Optional stronger sign-in factors live in Cloudflare D1 with no IP address and are strictly separate from `founders_waitlist`.

- **WebAuthn Level 3 passkeys (`member_passkeys`).** When you register a passkey, we store the credential ID, COSE algorithm (post-quantum `ML-DSA` algorithms with `EdDSA`/`ES256` fallback), public key, signature counter, optional AAGUID, transports, backup flags, optional nickname, and timestamps. Biometrics and private keys stay on your device or password manager and never reach our server. Short-lived hashed challenges (`member_webauthn_challenges`, 5-minute lifetime) are purged by our weekly job.
- **TOTP authenticator (`member_totp_factors`).** We store your TOTP seed only inside an `ML-KEM-768` + `AES-256-GCM` encrypted envelope bound to your member ID, along with algorithm, digit count, period, verification time, and last used time step. The plaintext seed and setup URI are shown once during enrollment and never stored in plaintext or logged.
- **Single-use recovery codes (`member_recovery_codes`).** Backup codes are stored exclusively as one-way hashes with a consumed timestamp.
- **MFA step-up cookie.** During password sign-in on an MFA-protected account, we set a short-lived signed `HttpOnly` cookie (`cs_mfa_pending`, 5-minute lifetime, scoped to `/api/auth/`).
- **Export and deletion.** Account export includes passkey metadata (without `public_key_cose` or `sign_count`), TOTP status metadata (without `encrypted_secret`), and the count of remaining recovery codes. Deleting your account cascade-deletes all passkeys, challenges, TOTP factors, and recovery codes.

**OAuth 2.1 AI app connections and pairing codes.** Connecting to `/mcp`, Hero Agent MCP servers, or A2A `/mcp/message:send` requires a free Colorado Startups account via OAuth 2.1 or a pairing code. Public web pages, 14 CC0 `/data/*.json` files, `/llms.txt`, and `/llms-full.txt` stay open without login. If you choose to pair a supported AI desktop or CLI application in `/account/#ai-apps` or via `/oauth/authorize/`, we store scoped grant metadata in Cloudflare D1 (`ai_oauth_clients`, `ai_oauth_auth_codes`, `ai_pairing_codes`, and `ai_client_grants`) with no IP address and no third-party OAuth access or refresh tokens.

- Authorization codes (5-minute lifetime), single-use pairing codes (10-minute default lifetime), local access tokens (1-hour lifetime), and local refresh tokens (30-day lifetime) are stored exclusively as SHA-256 digests.
- Our weekly job purges expired or consumed authorization and pairing codes and removes grants that have been revoked or expired for more than 30 days (no revoked or expired grant stays longer than 37 days, our commitment).
- You can inspect and revoke connected AI apps at any time in `/account/#ai-apps`. Account export includes your grant metadata (without token hashes), and deleting your account cascade-deletes your grants, authorization codes, and pairing codes.

**ML-DSA-65 verified-member tokens.** When an email-verified member interacts with trusted companion services (`leaderbeard`, `perkules`, and `guildalf`), our Worker issues a short-lived, stateless, audience-scoped assertion header (`X-Colorado-Startups-Verified-Session`, 300-second lifetime) signed with post-quantum `ML-DSA-65` (with legacy `HMAC-SHA256` transition support). These tokens confirm verified membership and requested scopes, are never stored in D1, and use public verification keys served at `/.well-known/jwks.json`.

**Opt-in Startupers Directory (`/directory/`).** All community member accounts, including records imported from existing email, Slack, Meetup, or Luma lists, default to `private` visibility and are hidden from the directory. A member appears on `/directory/` only after verifying their email address and explicitly setting Profile Visibility to `community` in Account Settings.

- Only signed-in, email-verified members can query `/api/directory`. Guests see a static teaser with zero personal data.
- The directory never returns raw email addresses, password hashes, or Resend contact IDs.
- Members can switch back to `private` or delete their account at any time in Account Settings.

**Profile claims and Steward Certification (`/account/#claims`).** To claim a Startuper, Startup, Investor (firm or individual angel), Mentor (program or individual mentor), Sponsor, or Economic Development & SBDC profile, an email-verified member completes the 5-question Steward Certification (stored in `member_certifications` with version, score, and attestation timestamp) and submits a claim stored in Cloudflare D1 (`profile_claims`).

- Tier 1 instant verification applies only to a member's own Startuper profile or a listed organization whose official website domain matches the member's verified non-consumer work email.
- Tier 2 manual review (individual angels, individual mentors, unlisted organizations, or consumer email domains) requires a text-only `https://linkedin.com/...` URL. Our server never fetches or previews submitted URLs.
- Competing claims on already-verified profiles open as `disputed` without overwriting the existing steward, and notification emails contain only the directory type, target slug, and D1 record ID (no personal email, name, or LinkedIn URL).
- Members can request edits or unclaim any profile at any time. All claim records are included in self-service account export (`/api/account/export`).

</details>

<details class="legal-details">
<summary>Full record details: Karma ratings, newsletter, and leaderboard nominations</summary>

**Fan and Karma ratings.** Submitting Karma ratings requires a signed-in, email-verified community account. We store ratings across all 7 targets (`startup`, `investor`, `angel-investor`, `sponsor`, `mentor`, `economic-development`, and `contributor`) in Cloudflare D1 (`fan_ratings`) with the edition, target type and ID, criterion scores, weighted score, optional short note, salted SHA-256 `rater_hash`, and `member_id`, with no IP address.

- One-time legacy rating verification tokens (`fan_rating_tokens`) are stored only as hashes with expiration timestamps.
- Your active ratings are included in self-service account export (`/api/account/export`), without `rater_hash` or internal `member_id`.
- **Account deletion (`ON DELETE SET NULL`).** When you delete your community account, our database clears the `member_id` foreign key on `fan_ratings` (`ON DELETE SET NULL`) rather than deleting the row. The de-identified aggregate rating record (`rater_hash`, scores, and any optional note) stays to preserve leaderboard accuracy. Avoid putting personal information in rating notes; to request removal of a historical rating or note, email `info@coloradostartups.org`.

**The Startupers newsletter.** Subscribing to Startupers requires a signed-in, email-verified Colorado Startups Community account (via `/newsletter/`, Gameia's quest on `/`, or `/account/#preferences`). We save your opt-in in your account preferences in Cloudflare D1 and sync your verified email address to Resend Contacts only after email verification and under our free-tier cap (`950` contacts). We use it only to send Startupers and occasional news from Colorado Startups, and every email includes a one-click unsubscribe link.

**Leaderboard nominations.** The nomination form collects the company's name, website, HQ city and county, and founding year. It also asks whether the company is private, independent and for-profit, its sector, its reporting year, its past-year count of employees paid over $220,000 in pre-tax cash (salary, bonuses, and cash proceeds from stock sold that year), and its full-time-equivalent headcount. From you, it collects your name and email, your consent to publish and your signed attestation. We store nominations in our database on Cloudflare (D1), and we do not store your IP address with them.

How we use what you send:

- We use nomination data only to verify and rank companies for the Leaderboard.
- We never use it for investment sourcing, and we never share it with investors.
- Only Paul Foley, Founder and President of Colorado Startups, can see it.
- When an edition is assembled, we email you to ask for documents that verify the figures.
- We delete the compensation headcount, any legacy financial figures, and full-time headcount 90 days after the edition they feed is published.
- On the same day, we delete your name and email from the nomination, and the emails we exchanged about it, including your documents (our commitment).
- If we decline your nomination, we delete the figures, your name and your email when we decide (our commitment).
- If your nomination is still waiting for an edition when it is 180 days old, a weekly job deletes the figures, your name and your email (our commitment). No nomination waiting for an edition keeps its figures, name or email longer than 187 days (our commitment).
- Deleted nomination details can stay in Cloudflare's restore points of our database for up to 30 days (Cloudflare's D1 Time Travel documentation, read 2026-10-18).
- If the company is listed, we may publish its name, website, sector, HQ city and a compensation headcount range, as you agreed on the form.
- We take the HQ city from the company's own website or press coverage, not from the form. We use the county you give only to check that the company is headquartered in Colorado, and the Leaderboard does not show it.
- We store the HQ city you give with the nomination. The notice email Paul gets about a new nomination shows the city and county. We use the city, with the county, to check that the company is headquartered in Colorado. The form also uses the city to fill in the county.
- A listing also shows facts we find in public sources, such as the founding year, with a link to each source.
- The Leaderboard shows compensation headcount as a range, never an exact figure.

**Investor, sponsor, and mentor nominations.** Private intake forms at `/investors/nominate/`, `/sponsor-leaderboard/nominate/`, and `/mentors/nominate/` store submitted organization details, reported capital, sponsored dollars, or mentored hours, optional verification links (stored as text and never fetched), your name, email, consent, and attestation in Cloudflare D1 (`investor_nominations`, `sponsor_nominations`, and `mentor_nominations`) with no IP address.

- Notice emails omit financial figures, hour counts, and contact details.
- Raw figures and contact details are deleted 90 days after the edition they feed is published, or cleared by a weekly job once an unclaimed submission is 180 days old (no unclaimed submission keeps raw figures or contact details longer than 187 days, our commitment).
- Public leaderboards show ranges and aggregates only.

**Economic Development & SBDC nominations (`/economic-development/nominate/`).** Private impact nominations collect the organization name, website, city, county, reporting year, past-year capital and grants facilitated, optional businesses assisted and jobs supported counts, plus your name, email, consent, and attestation. Like our other leaderboards, nominations live in Cloudflare D1 with no IP address, raw intake details purge 90 days after publication (or 180 days if unclaimed, maximum 187 days before the weekly sweep), and public rankings publish ranges and aggregates only.

**Angel Investors nominations (`/angel-investors/nominate/`).** Private personal capital nominations collect the angel investor's name, website, HQ city and county, reporting year, past-year personal capital invested in Colorado startups, optional Colorado checks count, plus your name, email, Colorado-only attestation, consent to publish, and signed attestation. Nominations live in Cloudflare D1 with no IP address, raw intake figures and contact details purge 90 days after the edition they feed is published (or 180 days if unclaimed, maximum 187 days before the weekly sweep), and public rankings publish ranges and aggregates only. The public Angel Investors directory lists only publicly self-disclosed individual angel investors sourced from first-party public pages, and listed individuals have self-claim (Tier 2 manual review), edit, and opt-out removal rights via `/account/#claims` or `info@coloradostartups.org`.

</details>

<details class="legal-details">
<summary>Full record details: Events, Slack onboarding, waitlist, applications, Q&amp;A, checkout, and messages</summary>

**Event submissions.** The public event submission endpoint (`/api/event-submit`) collects the event title, start and optional end dates, location, optional event URL (stored as text and never fetched), organizer name, Colorado region, optional private notes, and optional submitter email in Cloudflare D1 (`event_submissions`) with no IP address. Valid submissions pass automated safety checks and publish immediately to `/event-calendar/`, `/calendar.ics`, `/data/events.json`, `/api/events`, and event tools on `/mcp` and `/mcp/calendriel`. Public outputs and notice emails omit both `submitter_email` and `notes`. A weekly job clears `submitter_email` and `notes` on every row 90 days after submission and deletes non-published or ended rows past 90 days (no private notes, submitter email, or expired row stays longer than 97 days, our commitment). Future or ongoing published event listings remain live until their effective end (using a 2-hour default when no end time is provided), up to 366 days ahead plus duration and the weekly sweep.

**Resource suggestions.** The suggest form on the Ecosystem Canvas collects the resource's name and a link to its website. It also takes, if you choose, the stage it helps most, its city, a note on what it does for founders, and your email. We store suggestions in our database on Cloudflare (D1), and we do not store your IP address with them.

- A person reviews every suggestion before it goes into the Canvas.
- We keep your suggestion, and your email if you give one, only to review this suggestion.
- We use your email only to ask a follow-up question about this suggestion.
- Your email is kept in one place, the suggestion record, and we delete it from there once we accept or decline the suggestion.
- The site never visits the link you send.

**Applications.** The seat application form (`/get-involved/apply/`) collects the seat you choose, your name, your email and where you are based. It also collects why you are excited about the seat, and a verification link for each completed LinkedIn Learning, Hugging Face, or Microsoft Learn credential the seat needs. If you choose, it takes your LinkedIn profile and anything else you want us to know. We store applications in our database on Cloudflare (D1), and we do not store your IP address with them.

- We use your application only to consider you for the seat you chose.
- Paul Foley reads every application. We never share it outside Colorado Startups.
- We contact you about this seat only, as you agreed on the form.
- The site stores your links as text and never visits them. Paul opens your badge links himself to check them.
- Once Paul decides, we delete your name, contact details and answers. We keep only the seat, the dates and the outcome.
- If we have not decided within 180 days, a weekly job declines the application and deletes it the same way. No applicant's name, contact details or answers stay in our database longer than 187 days (our commitment). The seat, the dates and the outcome stay, as for a decided application.
- Cloudflare keeps restore points of our database for 30 days (Cloudflare's D1 Time Travel documentation, read 2026-10-18). A deleted application can stay in those restore points for up to 30 days after we delete it.
- Each application sends Paul a short notice email with the seat and a record number, never your details. That email stays in his inbox.
- If the form sends you back with an error, your browser keeps your answers in this tab's session storage so you can fix and resend them. They never leave your browser, and they clear when you close the tab or your application goes through.
- If you take the seat, we name you on the Team page only with your agreement.

**Questions to Resourcus.** Resourcus is a Hero Agent powered by AI that answers questions about Colorado startup resources. We keep each question, its answer and a random session identifier for 90 days, so we can check answers and improve the directory, and then we delete them. We do not store your IP address with them. Please do not put personal details in a question.

**Joining our Slack.** The onboarding form (`/join/slack/`) collects your first and last name, your verified account email, your LinkedIn profile, where you are based and what best describes you. It requires a signed-in, email-verified Colorado Startups Community account. It needs your city or region if you are based in Colorado. Optional fields cover how you heard about us and subscribing to the Startupers newsletter (saved to your account preferences). It requires checkboxes agreeing to our Code of Conduct, Terms of Use and Privacy Policy, plus Cloudflare Turnstile verification. We store your record and signed consent (timestamp and wording version) in Cloudflare D1, with no IP address.

- After you sign in with a verified account, pass Turnstile and check all three required agreements, we email the rotating Slack invite link to your verified account email using Resend. The invite link is kept as a server secret and never placed in public web pages.
- We do not sell or share your answers. The site stores your LinkedIn link as text and never visits it.
- Each onboarding sends Paul a notice email with your answers and consent timestamp (never the invite URL). That email stays in his inbox. You can ask us to delete it, as under "Delete or correct" below.
- We add you to the Startupers newsletter in Resend only if you tick the optional checkbox on your verified account.
- A weekly job deletes each request 90 days after you send it, whether or not an invite was sent. No request stays in our database longer than 97 days (our commitment).
- Deleted requests can stay in Cloudflare's restore points of our database for up to 30 days (Cloudflare's D1 Time Travel documentation, read 2026-10-18).
- To have your record deleted sooner, write to info@coloradostartups.org.

**Joining the founders forum waitlist.** The waitlist form on the founders forum page (`/founders/`) collects your first and last name, your email and your company's name. It also collects your confirmation that you are a founder or cofounder of a company in Colorado. If you choose, it takes your company's website and its stage. We store entries in our database on Cloudflare (D1), and we do not store your IP address with them.

- We use your entry only to email you once when the forum opens, and then to check that you are a founder. Joining the waitlist does not admit you to the forum.
- Paul Foley reads the waitlist. We do not sell or share it, and it never leaves Colorado Startups.
- The site stores your company's website as text and never visits it.
- A new entry sends no notification email and does not subscribe you to the newsletter. Subscribing to Startupers requires a verified Colorado Startups Community account.
- One email address holds one entry. If you join again while you are on the list, we keep your first entry.
- A weekly job deletes each entry 365 days after you join, whether or not the forum has opened (our commitment). No entry stays in our database longer than 372 days (our commitment). If the forum has not opened by then, join again.
- Deleted entries can stay in Cloudflare's restore points of our database for up to 30 days (Cloudflare's D1 Time Travel documentation, read 2026-10-18).
- To have your entry deleted or corrected sooner, write to info@coloradostartups.org.

**Asking to be featured.** The "Get featured" form (`/get-featured/`) collects your first and last name, your email and your role. It collects your company's name and website, your city or region in Colorado, and one line on what you are building. If you choose, it takes your LinkedIn profile. It also records two confirmations. The first is that you are a founder or cofounder of the company. The second is that we may show your name, role, company, company website, city and that line on our website. It also covers your LinkedIn link, if you give one. We store the time you gave them and which version of their wording you agreed to. The form saves nothing without both. We store requests in our database on Cloudflare (D1), and we do not store your IP address with them.

- We use your request only to decide whether to feature you, and your email only to reply. Sending it does not mean we will feature you.
- Paul Foley reads every request. We do not sell or share it, and it never leaves Colorado Startups.
- Nothing you send is public until a person decides to feature you. Then we show only your name, role, company, city and your line, with a link to your company's website, and to your LinkedIn profile if you gave it. We never show your email.
- The site stores your company's website and your LinkedIn link as text and never visits them.
- Each request sends Paul one email with your answers, so he can decide and reply. That email stays in his inbox. You can ask us to delete it, as under "Delete or correct" below.
- A weekly job deletes each request 180 days after you send it, whether or not we featured you. No request stays in our database longer than 187 days (our commitment). If we feature you, your card stays on our website until you ask us to remove it.
- Deleted requests can stay in Cloudflare's restore points of our database for up to 30 days (Cloudflare's D1 Time Travel documentation, read 2026-10-18).
- To be removed from our website, or to have your request deleted sooner, write to info@coloradostartups.org.

**Buying from us.** No download is currently listed for sale on this site. If we sell one, Stripe runs checkout as the seller of record (Stripe Managed Payments). Stripe collects your payment details, your email and your billing address under its own privacy policy, and we never see your card. When a checkout is paid, Stripe tells our server, and we store the checkout's ID, whether it was a test, and when it happened. We store these in our database on Cloudflare (D1), with no name, email or IP address.

- Your download page asks Stripe which product your checkout bought, so it can show the right files. We keep nothing it learns.
- Each download link works for 10 minutes. We keep no download record of our own.
- Cloudflare's request logs below hold each visit to the download page and each download for up to 7 days. Each entry has your IP address, and its web address carries the checkout ID.
- A weekly job deletes each checkout record 365 days after you buy. No record stays in our database longer than 372 days (our commitment). After that, write to us for a new download.
- Deleted records can stay in Cloudflare's restore points of our database for up to 30 days (Cloudflare's D1 Time Travel documentation, read 2026-10-18).

**Guildalf in our Slack.** Guildalf is a Hero Agent powered by AI in the Colorado Startups Slack. It sends one welcome message when you join, and it reads only messages that mention it. When it passes a question to Resourcus, it replaces your Slack user ID with a one-way code first. Slack's own privacy policy covers your Slack account.

**Messages to us.** When you write to info@coloradostartups.org, we keep the conversation so we can reply and follow up. At our monthly check, we delete each conversation whose last message is more than 12 months old (our commitment). The nomination, suggestion and application forms also email Paul a short notice of each new entry. A notice names the company, resource or seat and gives a record number. It never includes your name or contact details.

</details>

## What happens automatically

### Cookies and browser signals

| Cookie or signal | Purpose | Lifetime | Attributes / behavior |
| --- | --- | --- | --- |
| `cs_session` | Keeps your community account signed in | Up to 30 days | `HttpOnly`, `Secure`, `SameSite=Lax`; cleared on sign-out or delete |
| `cs_logged_in` | Lightweight `1` UI hint so visitors browsing signed out make zero auth calls | Up to 30 days | `Secure`, `SameSite=Lax`; cleared on sign-out or delete |
| `cs_oauth_state` | Protects third-party sign-in handshakes against cross-site attacks | 10 minutes | `HttpOnly`, `Secure`, `/api/auth/oauth/` (`SameSite=None` for Apple) |
| `cs_oauth_pending` | Finishes sign-up when a provider omits a verified email | 10 minutes | `HttpOnly`, `Secure`, `SameSite=Lax`, `/api/auth/oauth/` |
| `cs_mfa_pending` | Short step-up state awaiting your 2FA or backup code | 5 minutes | `HttpOnly`, `Secure`, `SameSite=Lax`, `/api/auth/` |
| `sessionStorage` drafts | Keeps form inputs in your current tab after a form error | Tab only | Never leaves your browser; clears when tab closes or succeeds |
| `GPC` / `DNT` headers | Global Privacy Control and Do Not Track opt-out signals | Per request | Automatically disables all anonymous click events |

<details class="legal-details">
<summary>Full technical details: Bot checks, server logs, security reports, analytics, and MCP events</summary>

- **Bot protection.** Our forms and the Resourcus question box use Cloudflare Turnstile to check that a person, not a bot, is using them. Turnstile receives your IP address from your browser when the check runs, and from us when we confirm the result. Cloudflare uses it to tell people from bots and to improve its bot detection, not to identify, profile or target you (Cloudflare's Turnstile Privacy Addendum, read 2026-10-22).
- **Abuse limits.** We use your IP address for a short time to limit how often a form can be sent from one connection. We do not store it with anything you send.
- **Request logs.** Cloudflare logs each request that reaches our server code, with its headers, which include your IP address, and the approximate location Cloudflare matches to that address. That code runs for every address under `/api/`, which carries our forms, Resourcus questions, click events and security reports. It also runs for `/mcp`, where AI clients search our open data, and for `/download/`, where a buyer gets what they paid for, for `/calendar.ics` and `/data/events.json`, which include newly published community events, and `/.well-known/jwks.json`, where companion services fetch our public signing keys, plus `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server`, where MCP clients discover OAuth 2.1 metadata, and `/.well-known/mcp/server-card.json`, where MCP clients discover our server card, plus requests for MP4 video clips (`/_astro/*.mp4` and `/art/brand/*.mp4`) so mobile Safari can play them with byte ranges. It also runs for some requests to addresses where no page or file exists. Requests for our pages and files skip it and are not in these logs. The web address in a download entry carries the checkout ID. We use these logs only to find and fix errors, and Cloudflare keeps them for up to 7 days (Cloudflare's Workers Logs documentation, read 2026-10-22).
- **Security reports.** If your browser blocks something on our pages for security reasons, it may send us a report of what was blocked and on which page. We keep only the rule that was broken, the site or type of content it blocked, and the path of our page. We count repeats of the same report instead of storing each one. These records live in our database on Cloudflare (D1), with no IP address, and we use them to fix our site. A weekly job deletes each type of report that no browser has sent in the last 90 days (our commitment).
- **Analytics.** We use Cloudflare Web Analytics, which counts visits without cookies and without tracking you across other sites.
- **Strictly necessary auth cookies.** When you sign in to a community member account, we set two strictly necessary first-party cookies for up to 30 days: `cs_session` (an `HttpOnly`, `Secure`, `SameSite=Lax` random session token) and `cs_logged_in` (a non-sensitive `1` presence hint for the interface). Both clear immediately when you sign out or delete your account. Our site analytics remain cookieless.
- **Click events.** Some buttons, such as a join button, can record a click as an anonymous event. When they do, we use these counts only to see which parts of the site help people.
  - An event holds a name from a fixed list and up to two short labels, such as which page the button is on. It never holds free text, an email address, a web address or anything you typed.
  - Using the same fixed allow-list and limits, we also count anonymous section scroll visibility (once a section stays in view), repeated-click or dead-click UI friction signals, and anonymous quest or sign-up step milestones.
  - Your browser sends the event to our own server, which passes it on to PostHog, a product analytics service. Server-verified quest and sign-up milestones are sent directly from our server.
  - Our server sets no cookie. It does not store your IP address with the event, and it does not send your IP address to PostHog.
  - PostHog gets only a random-looking id in place of you. The id changes each day, and PostHog cannot trace it back to you.
  - If your browser sends Global Privacy Control or Do Not Track, the site sends no click events at all.
  - PostHog keeps events for one year on its free plan, which we use, and may delete them at any time after that (PostHog's events retention documentation, read 2026-11-16).
  - The request that carries an event is in Cloudflare's request logs above, like every request to `/api/`.
- **MCP usage events.** When an AI client connects (`initialize`) or calls a tool, resource, prompt, or A2A search on `/mcp`, `/mcp/*`, or `/mcp/message:send`, our server forwards an anonymous usage event (`mcp_call`) to PostHog.
  - Each event holds only the server name, MCP method, allow-listed tool/prompt/resource identifier (`other` when unrecognized), coarse client category (`other` when unrecognized), `auth_mode` (`anonymous` or `oauth21`), `protocol_version`, optional `legacy_alias` flag, allow-listed enum filter slugs (such as region, type, kind, stage, or area), HTTP status, outcome/error code, and duration.
  - Automated directory liveness probes and list calls (`tools/list`, `resources/list`, `prompts/list`, `ping`, and notifications) are excluded.
  - Search terms, prompts, personal data, cookies, raw User-Agent headers, location, and IP addresses are never stored or sent to PostHog. We use the same daily rotating anonymous hash (`$process_person_profile: false`, `$geoip_disable: true`) as click events above.
- **The event calendar.** Our events page shows a Google Calendar. Google provides it and may collect information when it loads, under Google's privacy policy.

</details>

## Colympus desktop app

Download the Colympus app free ($0) on macOS, Windows, or Linux to join the Colorado Startups Founders Guild and unlock 10 open-source Hero Agents. Local models stay on your device, optional cloud prompts go directly to your chosen provider only after consent, and the app includes zero telemetry.

<details class="legal-details">
<summary>Full Colympus desktop app privacy &amp; billing details</summary>

- **Optional BYOK cloud AI providers.** For live cloud inference, you can bring your own API key (BYOK) for **Anthropic**, **OpenAI**, **Google Gemini**, or **OpenRouter**. You do not need any cloud key to join the Colorado Startups Founders Guild or use local Ollama.
- **Explicit consent and what leaves your device.** No prompt leaves your device for a cloud provider until you check consent for that provider. After you opt in, Colympus sends your prompt, active conversation history, and teammate instructions directly to that provider over HTTPS. Requests use no HTTP redirects and pass through no Colorado Startups relay server. Your chosen provider handles those requests under its own privacy policy and API terms.
- **Local Ollama loopback (`127.0.0.1`).** When you choose local Ollama, Colympus connects only to your loopback server on `127.0.0.1` (`localhost`). Prompts and replies stay on your device.
- **Write-only OS Keychain and Credential Locker custody.** Colympus saves optional cloud API keys write-only in your native secret store. On macOS it uses Keychain, on Windows it uses Credential Locker, and on Linux it uses your system keyring. The app UI cannot read saved keys back, and Colorado Startups never sees or receives your keys.
- **Local app state.** Non-secret preferences stay locally on your device. That includes validated HTTPS MCP URLs, per-provider consent flags, model picks, drafts, and quest progress. Colympus does not send them to Colorado Startups.
- **OS app-store billing.** Optional teammate unlocks, the Full Team Pack, and `Restore Purchases` use the Apple App Store (StoreKit) or Microsoft Store. Those stores process payment and billing details under their own terms. Colorado Startups never collects or stores your payment card.
- **Zero telemetry.** Colympus includes zero third-party analytics SDKs, zero advertising trackers, zero crash-reporting telemetry, and zero background tracking.

</details>

## Who helps us run the site

| Service | What it does for us |
|---|---|
| Cloudflare | Hosts the website, runs our forms and our database, protects forms from bots, counts visits, and runs the AI models behind Resourcus (Workers AI) |
| Resend | Sends automated Slack invite emails, holds the Startupers newsletter subscriber list and sends the newsletter |
| Slack | Hosts our community workspace, where Guildalf runs |
| Google | Our email (Google Workspace) and the embedded event calendar |
| PostHog | Counts the anonymous click events and anonymous MCP usage events our server passes on |
| Stripe | Runs checkout if we sell a download, as the seller of record |
| External OAuth/OIDC providers | Verifies optional third-party sign-in or linking (Hugging Face, Apple, GitHub, Claude, ChatGPT, Google, Microsoft, X, CivitAI, Discord, GitLab, Kaggle, LinkedIn, Slack, ORCID); provider tokens are discarded immediately |
| Apple App Store & Microsoft Store | Processes optional desktop app purchases, billing, and purchase restoration for Colympus |
| Optional Colympus BYOK AI providers | Anthropic, OpenAI, Google Gemini, or OpenRouter, contacted directly from your device only after explicit opt-in consent |

Each of these services handles information under its own privacy policy. We do not share your information with anyone else unless the law requires it.

## Your choices

- **Unsubscribe.** Every newsletter has an unsubscribe link at the bottom. One click takes you off the list.
- **Delete or correct.** Email [info@coloradostartups.org](mailto:info@coloradostartups.org) and tell us what you would like changed or deleted. We will answer within 30 days (our commitment).
- **Ask what we hold.** Email the same address, and we will tell you what we have about you.

### Colorado Privacy Act and US state privacy rights

Whether or not Colorado Startups, Ltd. meets statutory thresholds under the Colorado Privacy Act (CPA) or other US state privacy laws, we extend the following core rights to Colorado residents and all community members:

- **Confirm and access.** Ask whether we process personal data about you and receive a copy (or download it instantly via `/api/account/export`).
- **Correct.** Update inaccurate profile fields yourself in Account Settings or email [info@coloradostartups.org](mailto:info@coloradostartups.org).
- **Delete.** Delete your account directly in `/account/#privacy` or email [info@coloradostartups.org](mailto:info@coloradostartups.org) (see the Karma ratings and 30-day D1 restore-point notes above).
- **Data portability.** Download your account records in structured JSON format.
- **Opt out of sale, targeted advertising, and profiling.** We do not sell personal data, run targeted advertising, or perform legal/consequential profiling. Sending Global Privacy Control (`GPC`) or Do Not Track (`DNT`) automatically disables all anonymous click events.
- **Non-discrimination.** We will never discriminate against you for exercising your privacy rights.
- **Right to appeal.** If we decline a privacy request, you may appeal within 45 days by emailing [info@coloradostartups.org](mailto:info@coloradostartups.org) with the subject line `Privacy Appeal`. We will respond in writing with our reasoning within 45 days. If you remain unsatisfied, you may contact the Colorado Attorney General at [coag.gov](https://coag.gov/).

### Children's privacy and minimum age

Colorado Startups is built for adults and startup participants ages 13 and older. We do not knowingly collect personal information from children under 13 under the Children's Online Privacy Protection Act (COPPA). If you believe a child under 13 has submitted personal information to us, email [info@coloradostartups.org](mailto:info@coloradostartups.org) and we will delete it promptly.

### Security and US processing

Colorado Startups, Ltd. is based in Denver, Colorado, and processes information in the United States and across Cloudflare's global edge network using modern encryption in transit and at rest.

<details class="legal-details">
<summary>Technical encryption &amp; cryptographic details</summary>

We protect data in transit using HTTPS/TLS, hash passwords with salted and peppered `PBKDF2-SHA256` (`100,000` iterations), store auth tokens, sessions, pairing codes, and recovery codes solely as one-way digests, encrypt TOTP secrets inside `ML-KEM-768` + `AES-256-GCM` envelopes, and sign short-lived verified-member assertions with post-quantum `ML-DSA-65`.

</details>

## Changes to this policy

When we change this policy in a way that matters, we update the date at the top of this page and tell newsletter subscribers in our next email.

**December 28, 2026.** We redesigned this policy in two layers: a calm, visual plain-English overview at the top, and complete legal and technical record details inside collapsible drawers (plus an expand-all toggle for auditors and printing). We documented all live account, passkey, two-factor authentication, connected AI app, Karma rating, nomination, and event submission flows, along with Colorado Privacy Act and US state rights, children's privacy, security details, service providers, and synchronized consent versions on sign-up.

<details class="legal-details">
<summary>Previous policy updates (October to December 2026)</summary>

**December 26, 2026.** We now require a signed-in, email-verified Colorado Startups Community account to request a Slack invite (`/join/slack/`, Gameia's quest on `/`) or subscribe to the Startupers newsletter (`/newsletter/`, `/account/#preferences`). Newsletter Resend contact sync waits until email verification, and we removed the standalone newsletter checkbox from the Founders Guild waitlist (`/founders/`).

**December 25, 2026.** We added Angel Investors nominations (`/angel-investors/nominate/`, Decision 27): private personal capital figures and contact details live in Cloudflare D1 with no IP address, purge 90 days after publication (or 180 days if unclaimed, maximum 187 days before the weekly sweep), and publish ranges and aggregates only. Public directory listings cover publicly self-disclosed individual angel investors only, with self-claim (Tier 2 manual review), edit, and opt-out removal rights.

**December 24, 2026.** We added the opt-in Startupers Directory (`/directory/` and `/api/directory`), unified profile claiming and Steward Certification (`/account/#claims`, `profile_claims`, and `member_certifications`) across all six directories and leaderboards, and Economic Development & SBDC private impact nominations (`/economic-development/nominate/`). All imported and new accounts default to `private` visibility with zero exposed raw emails.

**December 23, 2026.** We added the unified community member account backend: what accounts store in D1 (separate from the Founders Guild waitlist), salted and peppered PBKDF2-SHA256 password hashing, one-way hashed tokens and sessions, a weekly purge of expired member sessions, the append-only SHA-256 email suppression ledger, the 950-contact free-tier Resend sync guard, self-service export and deletion, and two strictly necessary auth cookies (`cs_session` and `cs_logged_in`). Site analytics remain cookieless.

**December 24, 2026.** We added optional OAuth 2.0 and OpenID Connect sign-in and account linking across featured providers (Hugging Face, Apple, GitHub), supported AI desktop app providers (Claude, ChatGPT, Google, Microsoft, X), and AI communities (CivitAI, Discord, GitLab, Kaggle, LinkedIn, Slack, ORCID). We store only the provider link metadata in `member_oauth_identities`, never store provider access or refresh tokens, use short-lived `cs_oauth_state` and `cs_oauth_pending` cookies during the handshake, include linked provider metadata in account exports, and delete linked identities when you delete your account.

**December 21, 2026.** We replaced the Slack Google Form with automated onboarding on `/join/slack/`. It uses Cloudflare Turnstile and requires Code of Conduct, Terms of Use and Privacy Policy consent logged in D1 (timestamp and version, no IP). Invites go out by email via Resend. We switched the Startupers newsletter from Kit double opt-in to Resend Contacts single opt-in. We also added an optional unchecked newsletter checkbox to `/join/slack/` and `/founders/`. The service table now names Resend and removes Google Forms. We also aligned Startup and Investor nominations to single past-year figures.

**December 19, 2026.** We added the Colympus desktop app section. It names the four optional cloud BYOK AI providers (Anthropic, OpenAI, Google Gemini, and OpenRouter). It covers what leaves the device after explicit consent, local Ollama loopback (`127.0.0.1`), write-only OS Keychain and Windows Credential Locker custody, OS app-store billing, and zero telemetry.

**December 15, 2026.** We said no download is currently listed for sale and removed the obsolete Linux download example. The retention promises are unchanged.

**December 7, 2026.** We added buying from us: Stripe runs checkout as the seller of record, and our server keeps only each paid checkout's ID, mode and time. A weekly job deletes each record 365 days after the purchase. We added Stripe to the services that help run the site, and the download page to the requests that reach our server code.

**November 16, 2026.** We added the join request form for our Slack on this site: what it collects, who reads it, and the email Paul gets for each request. A weekly job deletes each request 90 days after it arrives. We also added the founders forum waitlist: what it collects, that it sends no email per entry, and that a weekly job deletes each entry 365 days after you join. We also added the "Get featured" form: what it collects, the two confirmations it records, and what becomes public, only with your agreement. We added the email Paul gets for each request, and that a weekly job deletes each request 180 days after it arrives. The policy now also describes click events, which some buttons can record, and what an event holds. It says an event reaches PostHog through our own server, with a daily id and no IP address. Browsers sending Global Privacy Control or Do Not Track send none. We said how long PostHog keeps events, and added PostHog to the services that help run the site.

**November 2, 2026.** The nomination form now asks for the company's HQ city and its founding year. We added that we store the city with the nomination, show it in Paul's notice email and use it to check the HQ.

**October 22, 2026.** We named the Google Form that starts joining our Slack. We added how long we keep a nominator's name and email, messages to info@coloradostartups.org and security reports. A weekly job now deletes the details of unclaimed nominations and old security reports, instead of a person once a month. We added the request logs Cloudflare keeps for our server code, which include your IP address. We added that Cloudflare Turnstile receives your IP address. We also made clear that the Leaderboard shows a company's HQ city from public sources, never the county from the form.

</details>

## Contact

Colorado Startups, Ltd.\
951 20th Street, Unit 2194\
Denver, CO 80201

[info@coloradostartups.org](mailto:info@coloradostartups.org)
