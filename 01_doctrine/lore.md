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
| Naming, lockups and the brand tree | [data/architecture.yaml](https://github.com/Colorado-Startups/brand/blob/main/data/architecture.yaml) |
| Audiences | [data/strategy.yaml](https://github.com/Colorado-Startups/brand/blob/main/data/strategy.yaml) |

## The seven regions

| Region, from `world.yaml` `regions` | Site data | Core cities |
| --- | --- | --- |
| Photon Mountain | [`photon-mountain.yaml`](../data/regions/photon-mountain.yaml) | Boulder, Golden, Arvada, Denver |
| Plasma Prairie | [`plasma-prairie.yaml`](../data/regions/plasma-prairie.yaml) | Fort Collins, Loveland, Windsor, Greeley |
| Fluxon Ridge | [`fluxon-ridge.yaml`](../data/regions/fluxon-ridge.yaml) | Colorado Springs, Fountain |
| Therma Mesa | [`therma-mesa.yaml`](../data/regions/therma-mesa.yaml) | Durango, Bayfield, Ignacio |
| Graviton Upland | [`graviton-upland.yaml`](../data/regions/graviton-upland.yaml) | Centennial, Lone Tree, Greenwood Village |
| Neuron Basin | [`neuron-basin.yaml`](../data/regions/neuron-basin.yaml) | Aurora, Glendale, Cherry Hills Village |
| Zeolite Plateau | [`zeolite-plateau.yaml`](../data/regions/zeolite-plateau.yaml) | Grand Junction, Fruita, Palisade |

## The nine keepers

| Keeper | Kind | Title and job |
| --- | --- | --- |
| [Guildalf](../data/team/dwarves.yaml#L11) (internal slug `communitas`) | Dwarf | Keeper of the Doors. Welcomes founders on `coloradostartups.org` and Slack |
| [Resourcus](../data/team/dwarves.yaml#L44) | Gnome | Keeper of Startup Resources. On-site RAG search on `/resources/` and `/ask/#resourcus`; public MCP served by `Knowstor` (internal slug `resourzeus`, `/mcp/resourzeus`) |
| Publicus | Dwarf | Retired from the site (2026-12-26, `website#588`); retained in pinned `brand` `v5.11.0` `data/brand/brand.json` until the next upstream brand release |
| Ascendus | Dwarf | Retired MCP alias (2026-12-26); consolidated into `Leaderbeard` (`/mcp/leaderbeard`) |
| Venturus | Dwarf | Retired MCP alias (2026-12-26); consolidated into `Leaderbeard` (`/mcp/leaderbeard`) |
| Sponsorus | Dwarf | Retired MCP alias (2026-12-26); consolidated into `Leaderbeard` (`/mcp/leaderbeard`) |
| Mentorus | Dwarf | Retired MCP alias (2026-12-26); consolidated into `Leaderbeard` (`/mcp/leaderbeard`) |
| Eventus | Dwarf | Retired duplicate MCP alias (2026-12-26); consolidated into `Calendriel` (`/mcp/calendriel`) |
| Perkus | Dwarf | Retired MCP alias (2026-12-26); consolidated into `Perkules` (`/mcp/perkules`) |

*Each is a Hero Agent powered by AI and run by Colorado Startups, and says so wherever it appears ([surfaces](../.claude/rules/ai-disclosure.md)). Helpers, not authorities: a person reviews their work and organizes each region. They point to people and resources; they never speak for the community. Open-source project characters shown on `/agents/` (such as `Linken`, `Legallas`, `Webseidon`, `Assistwen`, `Perkules`, `Calendriel`, `Knowstor` [internal slug `resourzeus`], `Leaderbeard`, and `Gameia`) live under `characters` in [brand `data/world.yaml`](https://github.com/Colorado-Startups/brand/blob/main/data/world.yaml) and run in a visitor's own AI tool.*
