// The Graviton Upland connector seat page's layout (layouts.ts holds all eight).
import { REGION_ART_ALT } from "../../../components/art/keepers";
import { APPLICATIONS, APPLY_HEADING, type SeatLayout } from "../layout-types";

export const AERO_PLATEAU_CONNECTOR: SeatLayout = {
  hero: {
    art: "brand/graviton-upland",
    alt: REGION_ART_ALT["graviton-upland"],
    kicker: "Graviton Upland",
    pills: ["Centennial", "Lone Tree", "Greenwood Village"],
    cta: "See how to apply",
  },
  sections: {
    what: {
      heading: "Bridge the south corridor",
      blocks: [
        {
          kind: "split",
          left: [
            {
              kind: "network",
              seat: "graviton-upland-connector",
              caption: "You link Graviton Upland founders to Neuron Basin and Fluxon Ridge.",
            },
          ],
          right: [
            {
              kind: "tiles",
              tiles: [
                { icon: "calendar", label: "Show up at startup events" },
                { icon: "handshake", label: "Greet and introduce" },
                { icon: "link", label: "Bridge the regions" },
                { icon: "coffee", label: "Coffee with helpers" },
                { icon: "chat", label: "Invite people in" },
                { icon: "clock", label: "Follow up on every intro" },
              ],
            },
          ],
        },
        { kind: "bring", heading: "What you bring" },
      ],
    },
    why: {
      heading: "Built into your career",
      blocks: [
        { kind: "perks" },
        {
          kind: "split",
          left: [
            {
              kind: "map",
              region: "graviton-upland",
              caption: "Graviton Upland: Centennial, Lone Tree and Greenwood Village.",
            },
          ],
          right: [{ kind: "bars", facts: APPLICATIONS, caption: "Each new business needs people to meet. You make the intros." }],
        },
      ],
    },
    apply: {
      heading: "Step through the doors",
      blocks: [{ kind: "steps" }, { kind: "courses" }, { kind: "apply", heading: APPLY_HEADING }],
    },
  },
};
