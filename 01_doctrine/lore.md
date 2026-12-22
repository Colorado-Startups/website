# Lore: the world on this site

*Brand owns the world, and wins wherever this file differs ([brand decision 6](https://github.com/Colorado-Startups/brand/blob/main/decisions.md), "One home"). This file maps it onto the site: the seven regions and the nine keepers. Colorado Startups is its real places. [`dwarves.yaml`](../data/team/dwarves.yaml) holds the welcome-desk keeper personas (including `Guildalf`, internal slug `communitas`, unified under [brand decision 134](https://github.com/Colorado-Startups/brand/blob/main/decisions.md)), and [brand `data/world.yaml`](https://github.com/Colorado-Startups/brand/blob/main/data/world.yaml) lists all nine keepers ([brand decision 142](https://github.com/Colorado-Startups/brand/blob/main/decisions.md)). The art side and the site rules: [`art/DIRECTION.md`](../art/DIRECTION.md).*

```mermaid
flowchart LR
  W("Brand world.yaml") --> O("7 Regions: data/regions")
  V("Brand voice, words, architecture") --> N("Names and plain labels")
  K("Brand keepers + dwarves.yaml") --> P("9 Keepers")
```

## Owned by brand

| Topic | Brand source |
| --- | --- |
| Places, peoples, creatures and machines: towns, regions, real places, keepers, project characters | [data/world.yaml](https://github.com/Colorado-Startups/brand/blob/main/data/world.yaml) |
| Voice, tone, keeper voices, vocabulary | [data/voice.yaml](https://github.com/Colorado-Startups/brand/blob/main/data/voice.yaml) |
| Banned words and AI tells | [data/words.yaml](https://github.com/Colorado-Startups/brand/blob/main/data/words.yaml) |
| Naming, lockups and the brand tree | [data/architecture.yaml](https://github.com/Colorado-Startups/brand/blob/main/data/architecture.yaml) |
| Audiences | [data/strategy.yaml](https://github.com/Colorado-Startups/brand/blob/main/data/strategy.yaml) |

## The seven regions

| Region, from `world.yaml` `regions` | Site data | Core cities |
| --- | --- | --- |
| Photon Mountain | [`photon-mountain.yaml`](../data/regions/photon-mountain.yaml) | Boulder, Golden, Arvada, Denver |
| Fusion Canyon | [`fusion-canyon.yaml`](../data/regions/fusion-canyon.yaml) | Fort Collins, Loveland, Windsor, Greeley |
| Space Peak | [`space-peak.yaml`](../data/regions/space-peak.yaml) | Colorado Springs, Fountain |
| Therma Caldera | [`therma-caldera.yaml`](../data/regions/therma-caldera.yaml) | Durango, Bayfield, Ignacio |
| Aero Plateau | [`aero-plateau.yaml`](../data/regions/aero-plateau.yaml) | Centennial, Lone Tree, Greenwood Village |
| Genome Basin | [`genome-basin.yaml`](../data/regions/genome-basin.yaml) | Aurora, Glendale, Cherry Hills Village |
| Helios Mesa | [`helios-mesa.yaml`](../data/regions/helios-mesa.yaml) | Grand Junction, Fruita, Palisade |

## The nine keepers

| Keeper | Kind | Title and job |
| --- | --- | --- |
| [Guildalf](../data/team/dwarves.yaml#L12) (internal slug `communitas`) | Dwarf | Keeper of the Doors. Welcomes founders on `coloradostartups.org` and Slack |
| [Resourcus](../data/team/dwarves.yaml#L46) | Gnome | Keeper of Startup Resources. Answers from Startup Resources on `/resources/` and `/mcp/resourcus` |
| [Publicus](../data/team/dwarves.yaml#L77) | Dwarf | Herald of Colorado Startups. Drafts news for people to review and publish |
| Ascendus | Dwarf | Keeper of the Startup Leaderboard. Read-only answers on `/leaderboard/` and `/mcp/ascendus` |
| Venturus | Dwarf | Keeper of the Investor Leaderboard. Read-only answers on `/investors/` and `/mcp/venturus` |
| Sponsorus | Dwarf | Keeper of the Sponsor Leaderboard. Read-only answers on `/mcp/sponsorus` |
| Mentorus | Dwarf | Keeper of the Mentor Leaderboard. Read-only answers on `/mentors/` and `/mcp/mentorus` |
| Eventus | Dwarf | Keeper of the Calendar. Read-only answers on `/events/` and `/mcp/eventus` |
| Perkus | Dwarf | Keeper of the Vault. Read-only answers on `/perks/` and `/mcp/perkus` |

*Each is an AI agent run by Colorado Startups, and says so wherever it appears ([surfaces](../.claude/rules/ai-disclosure.md)). Helpers, not authorities: a person reviews their work and organizes each region. They point to people and resources; they never speak for the community or moderate. Open-source project characters shown on `/agents/` (such as `Linken`, `Legallas`, `Webseidon`, `Assistwen`, `Perkules`, `Calendriel`, `Resourzeus`, `Leaderbeard`, and `Gameia`) live under `characters` in [brand `data/world.yaml`](https://github.com/Colorado-Startups/brand/blob/main/data/world.yaml) and run in a visitor's own AI tool.*
