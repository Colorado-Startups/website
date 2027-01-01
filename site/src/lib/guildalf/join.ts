// "Join the Slack" in one place. WAYS_IN.slack opens the on-site onboarding
// page (/join/slack/), where visitors complete Turnstile and agree to the Code
// of Conduct, Terms and Privacy Policy to receive the rotating invite by email.
import { WAYS_IN } from "@cs/shared";

export const SLACK_JOIN = {
  href: WAYS_IN.slack,
  label: "Join the Slack",
  /** The note's element id. The hero renders it; other links on home reference it. */
  noteId: "slack-form-note",
  note: "Agree to the Code of Conduct on this site to get your Slack invite by email.",
} as const;
