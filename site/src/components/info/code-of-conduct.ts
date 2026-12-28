// The Code of Conduct, as data, so the page and its tests read one copy.
// Owner: L13.
//
// Source: expanded for all Colorado Startups spaces (W-LEGAL-1, 2026-12-28).
// Core anti-harassment, protected-traits, reporting, and repair ladder align
// with root CODE_OF_CONDUCT.md (Contributor Covenant 3.0, CC BY-SA 4.0).
// The six replacement rules from the LinkedIn project's W1-page-kit/
// website-changes.md item 9 ("Find Talent" through "No Cold Pitches") keep
// their exact wording verbatim, and `promotion-and-limits` keeps its exact
// three rules for /community/ and test/unit/l1/hall.test.ts.

interface ConductRule {
  title: string;
  body: string[];
}

export interface ConductGroup {
  id: string;
  heading: string;
  rules: ConductRule[];
}

export interface ConductHighlight {
  label: string;
  summary: string;
}

export interface ConductSpace {
  space: string;
  covers: string;
  applies: string;
}

export interface ConductLadderRung {
  rung: string;
  event: string;
  consequence: string;
  repair: string;
}

export interface ConductReportingStep {
  step: string;
  title: string;
  detail: string;
}

export const CONDUCT_UPDATED = "2026-12-28";

export const CONDUCT_INTRO =
  "Colorado Startups has grown from a handful of entrepreneurs into a community of Startupers across Colorado. " +
  "These guidelines apply across coloradostartups.org, community accounts, the opt-in /directory/, leaderboards and Karma ratings, Steward Claims, Slack, the LinkedIn Group, Colympus and the Founders Guild, GitHub repositories and Discussions, and our online or in-person events. " +
  "Please read them before participating.";

export const CONDUCT_HIGHLIGHTS: ConductHighlight[] = [
  {
    label: "All spaces",
    summary: "One shared standard across the website, Slack, LinkedIn Group, Colympus, GitHub, and events.",
  },
  {
    label: "Inclusive pledge",
    summary: "Aligned with Contributor Covenant 3.0 so every good-faith participant feels welcome and safe.",
  },
  {
    label: "One-thread promotion",
    summary: "Self-promotion and hiring belong in designated weekly threads. No investment offers or cold pitches.",
  },
  {
    label: "Private human review",
    summary: "A person reads every report and handles enforcement privately with a focus on repairing harm.",
  },
];

export const CONDUCT_SPACES: ConductSpace[] = [
  {
    space: "Website and accounts",
    covers: "coloradostartups.org, community member profiles, Resource suggestions, Get featured, and /ask/",
    applies: "Respectful submissions, privacy rules, anti-scraping, and AI/bot etiquette",
  },
  {
    space: "Opt-in /directory/",
    covers: "Member-controlled profiles visible only after verification and opt-in",
    applies: "No scraping, contact harvesting, cold sales pitches, or sharing private details",
  },
  {
    space: "Leaderboards, Karma, and Steward Claims",
    covers: "All 7 directories, community Karma ratings, nominations, and Steward Certification claims",
    applies: "Good-faith personal ratings only, no brigading, no false claims or impersonation",
  },
  {
    space: "Slack and LinkedIn Group",
    covers: "Public channels, weekly threads, comments, and direct messages between members",
    applies: "All posting rules, weekly promotion threads, no investment offers, no cold pitches",
  },
  {
    space: "Colympus and Founders Guild",
    covers: "Desktop app guild spaces, peer rooms, and regional Guild halls",
    applies: "Confidentiality, respectful peer feedback, and Founder Guild acceptance norms",
  },
  {
    space: "GitHub repos and Discussions",
    covers: "Issues, pull requests, code reviews, and Discussions under Colorado-Startups",
    applies: "Contributor Covenant 3.0 standards, source credit, and AI disclosure norms",
  },
  {
    space: "Events and official representation",
    covers: "Online or in-person community gatherings and representing Colorado Startups publicly",
    applies: "Safe, harassment-free conduct and respecting explicit personal boundaries",
  },
];

export const CONDUCT_GROUPS: ConductGroup[] = [
  {
    id: "how-we-treat-each-other",
    heading: "How we treat each other",
    rules: [
      {
        title: "Engage Initially",
        body: [
          "The more you engage, the more you will get from this group. First, invite your friends to the social groups: the more, the merrier. The more you react, comment, and post, the more likely you are to create connections.",
        ],
      },
      {
        title: "Focus on Startups in Colorado",
        body: ["Posts should be about building and supporting the next generation of companies here in Colorado."],
      },
      {
        title: "Be Kind and Courteous",
        body: [
          "This community is a welcoming environment; we're all on the startup roller coaster together. Let's treat everyone with respect. Degrading comments will not be tolerated. Healthy debates are natural, but kindness is required.",
          "Any form of harassment witnessed or reported will not be tolerated and result in removal from the community.",
        ],
      },
    ],
  },
  {
    id: "what-to-post",
    heading: "What to post",
    rules: [
      {
        title: "Promote Events",
        body: ["Posts about events in the community (#events) that bring entrepreneurs together are encouraged."],
      },
      {
        title: "Request Help",
        body: ["Posts asking for help, a recommendation, or a resource for building your company are encouraged."],
      },
      {
        title: "Offer Help",
        body: ["Posts offering help or resources are strongly encouraged."],
      },
      {
        title: "Find Mentors",
        body: ["Posts looking for mentors or offering mentorship are strongly encouraged."],
      },
      {
        title: "Find Talent",
        body: [
          "Startups hiring in Colorado are welcome to share open roles in each group's designated weekly thread. In the LinkedIn Group, that is the Wednesday Asks and Offers thread.",
        ],
      },
      {
        title: "Create Polls",
        body: ["Posts with polls for idea validation, market research, and general feedback are encouraged."],
      },
      {
        title: "Celebrate Wins",
        body: [
          "Posts about celebrations and major PR stories are encouraged, and so is any press that gives Colorado positive exposure. In the LinkedIn Group, wins go in the Friday Colorado Wins thread.",
        ],
      },
    ],
  },
  {
    id: "promotion-and-limits",
    heading: "Promotion and limits",
    rules: [
      {
        title: "Promote in One Place",
        body: [
          "Service providers and product builders matter to this community. Self-promotion goes only in each group's designated weekly thread. That covers your own company, product, service or open job. It also covers Product Hunt launches and rewards crowdfunding (Kickstarter, Indiegogo). In the LinkedIn Group, the thread is Wednesday Asks and Offers.",
        ],
      },
      {
        title: "No Investment Offers",
        body: [
          "Investment solicitation is never allowed. Don't pitch a fund, SPV, syndicate or open round. Equity crowdfunding (Wefunder, Republic, StartEngine and similar) counts as an investment offer. A closed raise can be shared as a win, with no link to invest.",
        ],
      },
      {
        title: "No Cold Pitches",
        body: ["Don't use the groups to message members with sales pitches. If it happens to you, tell an admin."],
      },
    ],
  },
  {
    id: "platform-privacy-and-ai",
    heading: "Platform, privacy, and AI etiquette",
    rules: [
      {
        title: "Respect Privacy and No Scraping",
        body: [
          "Do not scrape /directory/ or member profiles, harvest contact lists, or share someone else's personal, private, or confidential information without explicit permission.",
        ],
      },
      {
        title: "Honest Ratings and Steward Claims",
        body: [
          "Submit good-faith Karma ratings from one personal account. Do not brigade, astroturf, create duplicate accounts, impersonate an organization, or file false Steward Claims.",
        ],
      },
      {
        title: "AI and Bot Etiquette",
        body: [
          "Disclose AI-assisted or automated contributions where they appear and verify AI output before posting. Do not spam community spaces, bypass rate limits, or misuse Hero Agents.",
        ],
      },
    ],
  },
];

export const CONDUCT_PLEDGE =
  "We pledge to make our community welcoming, safe, and equitable for all, respecting the dignity, rights, and contributions of everyone regardless of race, ethnicity, caste, color, age, physical characteristics, neurodiversity, disability, sex or gender, gender identity or expression, sexual orientation, language, philosophy or religion, national or social origin, socio-economic position, level of education, or other status.";

export const CONDUCT_ENCOURAGED_BEHAVIORS: string[] = [
  "Respecting the purpose of our community, our activities, and our ways of gathering.",
  "Engaging kindly and honestly with others.",
  "Respecting different viewpoints and experiences.",
  "Taking responsibility for our actions and contributions.",
  "Gracefully giving and accepting constructive feedback.",
  "Committing to repairing harm when it occurs.",
  "Sustaining the well-being of the Colorado startup community.",
];

export const CONDUCT_RESTRICTED_BEHAVIORS: ConductRule[] = [
  {
    title: "Harassment",
    body: ["Violating explicitly expressed boundaries or engaging in unnecessary personal attention after a clear request to stop."],
  },
  {
    title: "Character attacks",
    body: ["Making insulting, demeaning, or pejorative comments directed at a community member or group of people."],
  },
  {
    title: "Stereotyping or discrimination",
    body: ["Characterizing anyone's personality or behavior on the basis of immutable identities or traits."],
  },
  {
    title: "Sexualization",
    body: ["Behaving in a way that is inappropriately intimate for the context or purpose of the community."],
  },
  {
    title: "Violating confidentiality",
    body: ["Sharing or acting on someone's personal or private information without their permission."],
  },
  {
    title: "Endangerment",
    body: ["Causing, encouraging, or threatening violence or other harm toward any person or group."],
  },
  {
    title: "Misleading identity",
    body: ["Impersonating someone else for any reason, or pretending to be someone else to evade enforcement actions."],
  },
  {
    title: "Failing to credit sources",
    body: ["Not properly crediting the sources of content you contribute, or presenting restricted content irresponsibly."],
  },
];

export const CONDUCT_ENFORCEMENT_LADDER: ConductLadderRung[] = [
  {
    rung: "1. Warning",
    event: "A violation involving a single incident or series of minor incidents.",
    consequence: "A private, written warning from the Community Moderators.",
    repair: "Private written apology, acknowledgment of responsibility, and clarification of expectations.",
  },
  {
    rung: "2. Temporarily Limited Activities",
    event: "A repeated violation after a warning, or the first instance of a more serious violation.",
    consequence: "A private written warning with a time-limited cooldown in specific channels or interactions.",
    repair: "Apology, reflection during the cooldown, and thoughtful re-entry after the period ends.",
  },
  {
    rung: "3. Temporary Suspension",
    event: "A pattern of repeated violations after warnings, or a single serious violation.",
    consequence: "Temporary removal with a private written notice stating conditions for return.",
    repair: "Respecting the spirit of the suspension, meeting return conditions, and thoughtful reintegration.",
  },
  {
    rung: "4. Permanent Ban",
    event: "Repeated unresolved violations or a violation so severe that safety cannot be maintained.",
    consequence: "Access to all community spaces, tools, and communication channels is removed.",
    repair: "No repair is possible in cases of this severity.",
  },
];

export const CONDUCT_REPORTING_STEPS: ConductReportingStep[] = [
  {
    step: "1",
    title: "Send a private report",
    detail: "Tell a group admin or moderator, or email info@coloradostartups.org with links or screenshots. Your identity stays private.",
  },
  {
    step: "2",
    title: "Human review",
    detail: "Human Community Moderators investigate promptly by reviewing messages, logs, and relevant context.",
  },
  {
    step: "3",
    title: "Resolution and repair",
    detail: "Enforcement happens privately with the involved parties, using the ladder above based on impact and severity.",
  },
];
