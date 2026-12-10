# Roadmap

The live site is [coloradostartups.org](https://coloradostartups.org). Ideas start in [Discussions](https://github.com/Colorado-Startups/website/discussions/categories/ideas); an accepted idea becomes an issue labeled `idea: accepted`.

```mermaid
%%{init: {"theme":"base","themeVariables":{"primaryColor":"#EBF5FE","primaryTextColor":"#001970","primaryBorderColor":"#001970","lineColor":"#001970","textColor":"#001970"}}}%%
flowchart LR
  I["Idea<br/>Discussions"] --> A["Accepted<br/>Project board #13"]
  A --> P["Pull request<br/>checks and AI review"]
  P --> S["main<br/>staging"]
  S --> L["production<br/>coloradostartups.org"]
```

| Area | Lives in | Good first places to help |
| --- | --- | --- |
| Startup Resources (the Ecosystem Canvas) | `data/resources/`, `site/src/pages/ecosystem-canvas/` | A missing Colorado resource, a broken link |
| Events | `data/events/`, `site/src/pages/event-calendar.astro` | Calendar display and filters |
| Regions | `data/regions/`, `site/src/pages/regions/` | Region pages for Photon Mountain, Space Peak, Fusion Canyon, Genome Basin, Aero Plateau and Therma Mesa |
| Planning | [Project board #13](https://github.com/orgs/Colorado-Startups/projects/13) | Prioritized features and roadmap (`P0` to `P3`) |
| Architecture | [Website Wiki](https://github.com/Colorado-Startups/website/wiki) | System map, MCP keepers, and KPIs |
| Accessibility and speed | `site/src/`, `site/e2e/` | Anything axe or a phone finds |

Issues labeled [`good first issue`](https://github.com/Colorado-Startups/website/labels/good%20first%20issue) and [`help wanted`](https://github.com/Colorado-Startups/website/labels/help%20wanted) are ready to pick up.
