// Pure grading: one site's observations in, one grade per contract surface out.
//
//   present  a visitor gets the feature today
//   partial  a lesser form: off the nav, static, or on a stand-in page
//   missing  nothing answers
//
// "conforms" is stricter and is the Phase 1 target: every contract path answers,
// the main nav carries the contract label on a contract path, and the grade is present.
// The rules per kind are listed in sites/README.md; the samples are in test/grade.test.mjs.

const RANK = { missing: 0, partial: 1, present: 2 };

const is2xx = (n) => Number.isInteger(n) && n >= 200 && n < 300;

/**
 * A path answers with 2xx, or with a same-site redirect that lands on 2xx.
 * A redirect to the home page is a soft 404, and a redirect loop is no answer.
 */
export function answers(obs, path) {
  const hit = obs.paths?.[path];
  if (!hit) return false;
  if (is2xx(hit.status)) return true;
  const redirected = hit.status >= 300 && hit.status < 400;
  return redirected && !hit.external && !hit.loop && hit.landed !== "/" && is2xx(hit.final);
}

/** GET on the endpoint: 200, or 405 from a server that only takes POST. */
function endpointAnswers(obs, path) {
  const status = obs.paths?.[path]?.status;
  return is2xx(status) || status === 405;
}

const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

function pick(present, partial) {
  if (present) return "present";
  return partial ? "partial" : "missing";
}

function gradeSurface(surface, site, obs, endpoint) {
  const standIn = site.standIns?.[surface.id];
  const pathAnswers = surface.paths.some((p) => answers(obs, p));
  const standInAnswers = Boolean(standIn) && answers(obs, standIn);
  const navItems = (obs.home?.nav ?? []).filter((item) => same(item.label, surface.label));
  const inNav = navItems.length > 0;

  let grade;
  if (surface.kind === "tab") {
    grade = pick(pathAnswers && inNav, pathAnswers || standInAnswers);
  } else if (surface.kind === "map") {
    const live = surface.paths.some((p) => answers(obs, p) && obs.pages?.[p]?.liveMap);
    grade = pick(live, pathAnswers || standInAnswers);
  } else if (surface.kind === "community") {
    const slack = Boolean(obs.home?.slack);
    const group = Boolean(obs.home?.linkedinGroup);
    grade = pick(pathAnswers && slack && group, pathAnswers || slack || group);
  } else if (surface.kind === "search") {
    const filter = standInAnswers && Boolean(obs.pages?.[standIn]?.filter);
    grade = pick(pathAnswers || Boolean(obs.home?.siteSearch), filter);
  } else if (surface.kind === "connect") {
    const up = endpointAnswers(obs, endpoint);
    grade = pick(pathAnswers && up, pathAnswers || up);
  } else {
    throw new Error(`unknown surface kind "${surface.kind}" on "${surface.id}"`);
  }

  const conforms =
    grade === "present" &&
    surface.paths.every((p) => answers(obs, p)) &&
    navItems.some((item) => surface.paths.includes(item.href));
  return { grade, conforms };
}

/** One grade per surface for one site. */
export function gradeSite(contract, site, obs) {
  return Object.fromEntries(
    contract.surfaces.map((surface) => [surface.id, gradeSurface(surface, site, obs, contract.endpoint)]),
  );
}

/** Totals over a grid of { siteId: { surfaceId: { grade, conforms } } }. */
export function tally(grid) {
  const out = { present: 0, partial: 0, missing: 0, conforming: 0, cells: 0 };
  for (const site of Object.values(grid)) {
    for (const cell of Object.values(site)) {
      out[cell.grade] += 1;
      out.cells += 1;
      if (cell.conforms) out.conforming += 1;
    }
  }
  return out;
}

/** Cells that moved against the baseline a site file records. */
export function compare(site, result) {
  const below = [];
  const above = [];
  for (const [surface, baseline] of Object.entries(site.baseline?.grades ?? {})) {
    const now = result[surface]?.grade ?? "missing";
    if (RANK[now] < RANK[baseline]) below.push({ surface, baseline, now });
    if (RANK[now] > RANK[baseline]) above.push({ surface, baseline, now });
  }
  return { below, above };
}
