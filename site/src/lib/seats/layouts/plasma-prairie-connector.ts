// The Plasma Prairie connector seat page's layout (layouts.ts holds all four).
import { PLACE_ART_ALT } from "../../../components/art/keepers";
import { APPLY_HEADING, WEAK_TIES, type SeatLayout } from "../layout-types";

export const FUSION_CANYON_CONNECTOR: SeatLayout = {
  hero: {
    art: "brand/fortcollins",
    alt: PLACE_ART_ALT.fortcollins,
    kicker: "Plasma Prairie",
    pills: ["Fort Collins", "Loveland", "Windsor", "Greeley"],
    cta: "See how to apply",
  },
  sections: {
    what: {
      heading: "The first friendly face",
      blocks: [
        {
          kind: "split",
          left: [
            {
              kind: "network",
              seat: "plasma-prairie-connector",
              caption: "Link Northern Colorado to other regions.",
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
          left: [{ kind: "map", region: "plasma-prairie", caption: "Fort Collins, Loveland, Windsor and Greeley." }],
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
