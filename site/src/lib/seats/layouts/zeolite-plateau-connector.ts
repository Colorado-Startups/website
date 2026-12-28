// The Zeolite Plateau connector seat page's layout (layouts.ts holds all eight).
import { REGION_ART_ALT } from "../../../components/art/keepers";
import { APPLY_HEADING, type SeatLayout } from "../layout-types";

export const HELIOS_MESA_CONNECTOR: SeatLayout = {
  hero: {
    art: "brand/zeolite-plateau",
    alt: REGION_ART_ALT["zeolite-plateau"],
    kicker: "Zeolite Plateau",
    pills: ["Grand Junction", "Fruita", "Palisade"],
    cta: "See how to apply",
  },
  sections: {
    what: {
      heading: "Connect the Western Slope",
      blocks: [
        {
          kind: "split",
          left: [
            {
              kind: "network",
              seat: "zeolite-plateau-connector",
              caption: "You link Grand Valley founders to Therma Mesa and Photon Mountain.",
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
              region: "zeolite-plateau",
              caption: "Zeolite Plateau: Grand Junction, Fruita and Palisade.",
            },
          ],
          right: [
            {
              kind: "bars",
              facts: ["co-volunteer-rate", "us-volunteer-rate"],
              caption: "Colorado shows up for its communities.",
            },
          ],
        },
      ],
    },
    apply: {
      heading: "Step through the doors",
      blocks: [{ kind: "steps" }, { kind: "courses" }, { kind: "apply", heading: APPLY_HEADING }],
    },
  },
};
