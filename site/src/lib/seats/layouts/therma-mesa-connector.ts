// The Therma Mesa connector seat page's layout (layouts.ts holds all eight).
import { REGION_ART_ALT } from "../../../components/art/keepers";
import { APPLY_HEADING, type SeatLayout } from "../layout-types";

export const THERMA_CALDERA_CONNECTOR: SeatLayout = {
  hero: {
    art: "brand/therma-caldera",
    alt: REGION_ART_ALT["therma-mesa"],
    kicker: "Therma Mesa",
    pills: ["Durango", "Bayfield", "Ignacio"],
    cta: "See how to apply",
  },
  sections: {
    what: {
      heading: "Connect Southwest Colorado",
      blocks: [
        {
          kind: "split",
          left: [
            {
              kind: "network",
              seat: "therma-mesa-connector",
              caption: "You link Southwest Colorado founders to Zeolite Plateau and Photon Mountain.",
            },
          ],
          right: [
            {
              kind: "tiles",
              tiles: [
                { icon: "calendar", label: "Go to startup events" },
                { icon: "door", label: "Greet the newcomer first" },
                { icon: "link", label: "Bridge the regions" },
                { icon: "coffee", label: "Coffee with helpers" },
                { icon: "chat", label: "Invite people to the Slack" },
                { icon: "star", label: "Share local wins" },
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
              region: "therma-mesa",
              caption: "Therma Mesa: Durango, Bayfield and Ignacio.",
            },
          ],
          right: [
            {
              kind: "bars",
              facts: ["deloitte-leadership", "deloitte-resume"],
              caption: "How community leadership builds a career.",
            },
          ],
        },
      ],
    },
    apply: {
      heading: "Your way in",
      blocks: [{ kind: "steps" }, { kind: "courses" }, { kind: "apply", heading: APPLY_HEADING }],
    },
  },
};
