// The Fluxon Ridge connector seat page's layout (layouts.ts holds all four).
import { PLACE_ART_ALT } from "../../../components/art/keepers";
import { APPLY_HEADING, type SeatLayout } from "../layout-types";

export const SPACE_PEAK_CONNECTOR: SeatLayout = {
  hero: {
    art: "brand/springs",
    alt: PLACE_ART_ALT.springs,
    kicker: "Fluxon Ridge",
    pills: ["Colorado Springs", "Monument", "Fountain", "Woodland Park"],
    cta: "See how to apply",
  },
  sections: {
    what: {
      heading: "Know everyone under the peak",
      blocks: [
        {
          kind: "split",
          left: [
            {
              kind: "network",
              seat: "fluxon-ridge-connector",
              caption: "You link Fluxon Ridge founders to Photon Mountain and Plasma Prairie.",
            },
          ],
          right: [
            {
              kind: "tiles",
              tiles: [
                { icon: "calendar", label: "Go to startup events" },
                { icon: "handshake", label: "Greet and introduce" },
                { icon: "link", label: "Bridge the regions" },
                { icon: "coffee", label: "Coffee with helpers" },
                { icon: "chat", label: "Invite people in" },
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
              region: "fluxon-ridge",
              caption: "Fluxon Ridge, from Monument to Fountain and up Ute Pass to Woodland Park.",
            },
          ],
          right: [{ kind: "bars", facts: ["deloitte-hiring", "deloitte-skills"], caption: "Why volunteer work counts." }],
        },
      ],
    },
    apply: {
      heading: "Step through the doors",
      blocks: [{ kind: "steps" }, { kind: "courses" }, { kind: "apply", heading: APPLY_HEADING }],
    },
  },
};
