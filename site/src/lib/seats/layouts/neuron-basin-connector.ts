// The Neuron Basin connector seat page's layout (layouts.ts holds all eight).
import { REGION_ART_ALT } from "../../../components/art/keepers";
import { APPLY_HEADING, WEAK_TIES, type SeatLayout } from "../layout-types";

export const GENOME_BASIN_CONNECTOR: SeatLayout = {
  hero: {
    art: "brand/genome-basin",
    alt: REGION_ART_ALT["neuron-basin"],
    kicker: "Neuron Basin",
    pills: ["Aurora", "Glendale", "Cherry Hills Village"],
    cta: "See how to apply",
  },
  sections: {
    what: {
      heading: "Link the basin together",
      blocks: [
        {
          kind: "split",
          left: [
            {
              kind: "network",
              seat: "neuron-basin-connector",
              caption: "Link Neuron Basin to nearby regions.",
            },
          ],
          right: [
            {
              kind: "tiles",
              tiles: [
                { icon: "calendar", label: "Attend events" },
                { icon: "door", label: "Greet newcomers" },
                { icon: "link", label: "Bridge regions" },
                { icon: "coffee", label: "Coffee chats" },
                { icon: "chat", label: "Invite to Slack" },
                { icon: "star", label: "Share wins" },
              ],
            },
          ],
        },
        { kind: "bring", heading: "What you bring" },
      ],
    },
    why: {
      heading: "What you carry home",
      blocks: [
        { kind: "perks" },
        {
          kind: "split",
          left: [
            {
              kind: "map",
              region: "neuron-basin",
              caption: "Aurora, Glendale and Cherry Hills Village.",
            },
          ],
          right: [{ kind: "bars", facts: WEAK_TIES, caption: "How often contacts led to new work." }],
        },
      ],
    },
    apply: {
      heading: "Your way in",
      blocks: [{ kind: "steps" }, { kind: "courses" }, { kind: "apply", heading: APPLY_HEADING }],
    },
  },
};
