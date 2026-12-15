import assert from "node:assert/strict";
import test from "node:test";

import {
  AI_TELL_PHRASES,
  ROLE_LIMITS,
  auditCopy,
  auditHtmlCopy,
  buildCopyBrief,
  tightenCopy,
} from "../src/copy/index.ts";

test("auditCopy rewards clear, concise human prose with high humanScore and pass", () => {
  const report = auditCopy(
    "Browse 115 Colorado startups filtered by corridor, funding stage, and sector.",
    "subhead",
  );
  assert.equal(report.passed, true);
  assert.ok(report.humanScore >= 95, `expected >= 95, got ${report.humanScore}`);
  assert.equal(report.issues.length, 0);
});

test("auditCopy catches AI tells, em dashes, spaced en dashes, and role word/char overruns", () => {
  const sloppy =
    "In today's fast-paced landscape, discover how we leverage cutting-edge synergy \u2014 built to seamlessly empower 42 startups \u2013 while elevating your holistic growth across every single Colorado founder journey right now.";
  const report = auditCopy(sloppy, "hero");
  assert.equal(report.passed, false);
  const rules = new Set(report.issues.map((i) => i.rule));
  assert.ok(rules.has("ai-tell"));
  assert.ok(rules.has("em-dash"));
  assert.ok(rules.has("spaced-en-dash"));
  assert.ok(rules.has("role-word-budget"));

  const tooLongMeta = auditCopy("word ".repeat(20) + "a".repeat(120), "meta");
  assert.equal(tooLongMeta.passed, false);
  assert.ok(tooLongMeta.issues.some((i) => i.rule === "role-char-budget"));
  assert.ok(AI_TELL_PHRASES.length >= 20);
  assert.equal(ROLE_LIMITS.cta.maxWords, 4);
});

test("tightenCopy removes dashes, filler openers, and wordy phrases while preserving numbers and URLs", () => {
  const draft =
    "In today's fast-paced ecosystem, we utilize a wide variety of tools \u2014 14 hubs \u2013 in order to leverage $250k in credits at https://coloradostartups.org/credits/.";
  const res = tightenCopy(draft, "section");
  assert.equal(res.afterAudit.passed, true);
  assert.ok(res.afterAudit.humanScore > res.beforeAudit.humanScore);
  assert.ok(!res.tightened.includes("\u2014"));
  assert.ok(!res.tightened.includes(" \u2013 "));
  assert.ok(res.tightened.includes("14"));
  assert.ok(res.tightened.includes("$250k"));
  const tightenedUrls = res.tightened.match(/https?:\/\/[^\s]+/g) ?? [];
  assert.ok(tightenedUrls.some((u) => {
    const parsed = new URL(u.replace(/[.,;!?]+$/, ""));
    return parsed.origin === "https://coloradostartups.org" && parsed.pathname === "/credits/";
  }));
  assert.deepEqual(res.preservedNumbers, ["14", "$250k"]);
});

test("auditHtmlCopy strips scripts/styles/code and checks visible copy blocks", () => {
  const html = `
    <html>
      <script>const bad = "leverage synergy \u2014";</script>
      <style>/* unlock */</style>
      <body>
        <h1>Colorado Mentors Directory</h1>
        <p>Compare 28 Colorado mentors by hours logged and verified community impact.</p>
      </body>
    </html>
  `;
  const cleanReport = auditHtmlCopy(html);
  assert.equal(cleanReport.passed, true);
  assert.ok(cleanReport.humanScore >= 95);

  const dirtyHtml = `<h1>We leverage synergy to unlock growth</h1><p>This seamless hub works daily.</p>`;
  const dirtyReport = auditHtmlCopy(dirtyHtml);
  assert.equal(dirtyReport.passed, false);
  assert.ok(dirtyReport.issues.some((i) => i.rule === "ai-tell"));
});

test("buildCopyBrief produces a visual-first structured brief with role budgets and facts checklist", () => {
  const brief = buildCopyBrief({
    pageTitle: "Colorado Mentors",
    role: "subhead",
    audience: "first-time Colorado founders",
    singleMove: "Compare mentors by past-year hours mentored and community impact rating",
    facts: ["6 regions covered", "1 to 5 Karma rating", "Updated from public sources"],
    proofLine: "Every record links a first-party HTTPS source",
  });
  assert.equal(brief.maxWords, 22);
  assert.equal(brief.factsChecklist.length, 3);
  assert.ok(brief.template.includes("Colorado Mentors:"));
  assert.ok(brief.rules.some((r) => r.includes("zero em dashes")));
});

test("tightenCopy and auditCopy keep URLs verbatim and preserve opener numbers", () => {
  const cleanUrlText = "Read https://coloradostartups.org/unlock-credits/ and https://example.com/elevate.";
  assert.equal(auditCopy(cleanUrlText, "section").issues.some((i) => i.rule === "ai-tell"), false);

  const urlDraft =
    "Welcome to our https://coloradostartups.org/unlock-credits/ guide and https://example.com/elevate-docs/.";
  const urlAudit = auditCopy(urlDraft, "section");
  assert.ok(urlAudit.issues.every((i) => i.match?.toLowerCase() === "welcome to our"));

  const tightened = tightenCopy(urlDraft, "section");
  assert.ok(tightened.tightened.startsWith("https://coloradostartups.org/unlock-credits/"));
  const matchedUrls = tightened.tightened.match(/https?:\/\/[^\s]+/g) ?? [];
  assert.ok(matchedUrls.some((u) => {
    const parsed = new URL(u.replace(/[.,;!?]+$/, ""));
    return parsed.origin === "https://example.com" && parsed.pathname === "/elevate-docs/";
  }));

  const yearDraft = "In today's fast-paced market, 2026 cohorts track 14 startups.";
  const yearRes = tightenCopy(yearDraft, "section");
  assert.ok(yearRes.tightened.includes("2026"));
  assert.ok(yearRes.tightened.includes("14"));

  const boundaryDraft = "See https://example.com/docs\u2014unlock the next lesson.";
  assert.equal(auditCopy(boundaryDraft, "section").issues.some((i) => i.rule === "ai-tell"), true);
  const boundaryRes = tightenCopy(boundaryDraft, "section");
  assert.ok(boundaryRes.tightened.includes("https://example.com/docs, open"));

  const multiOpener = tightenCopy(
    "In today's fast-paced venture capital market, 14 startups raised funding.",
    "section",
  );
  assert.equal(multiOpener.tightened, "14 startups raised funding.");

  const noComma = tightenCopy("In today's fast-paced world we utilize tools.", "section");
  assert.equal(noComma.tightened, "We use tools.");

  const listNoCommaWorld = tightenCopy("In today's fast-paced world we build, test, and ship.", "section");
  assert.equal(listNoCommaWorld.tightened, "We build, test, and ship.");

  const listNoCommaMarket = tightenCopy("In today's fast-paced tech market we build, test, and ship.", "section");
  assert.equal(listNoCommaMarket.tightened, "We build, test, and ship.");

  const listNoCommaEco = tightenCopy("In today's fast-paced ecosystem we plan, build, and launch.", "section");
  assert.equal(listNoCommaEco.tightened, "We plan, build, and launch.");

  const commaUnlisted = tightenCopy("In today's fast-paced business, we deliver in 24 hours.", "section");
  assert.equal(commaUnlisted.tightened, "We deliver in 24 hours.");

  const commaQualifier = tightenCopy("In today's fast-paced world of online retail, we deliver in 24 hours.", "section");
  assert.equal(commaQualifier.tightened, "We deliver in 24 hours.");

  const commaQualifierNum = tightenCopy("In today's fast-paced market of 500, we help founders.", "section");
  assert.ok(commaQualifierNum.tightened.includes("500"));
  assert.deepEqual(commaQualifierNum.preservedNumbers, ["500"]);

  const nonCommaPrep = tightenCopy("In today's fast-paced world for founders we build tools.", "section");
  assert.equal(nonCommaPrep.tightened, "For founders we build tools.");

  const unlistedMultiSubject = tightenCopy("In today's fast-paced tech business builders plan, build, and ship.", "section");
  assert.equal(unlistedMultiSubject.tightened, "Tech business builders plan, build, and ship.");

  const yearPreserved = tightenCopy("In today's fast-paced 2026 grant cycle, we help founders.", "section");
  assert.ok(yearPreserved.tightened.includes("2026"));
  assert.deepEqual(yearPreserved.preservedNumbers, ["2026"]);

  const ofQualifierNoComma = tightenCopy(
    "In today's fast-paced world of modern digital marketing we help founders.",
    "section",
  );
  assert.equal(ofQualifierNoComma.tightened, "We help founders.");

  const threeWordSetting = tightenCopy(
    "In today's fast-paced technology consulting business, we help founders.",
    "section",
  );
  assert.equal(threeWordSetting.tightened, "We help founders.");
});

test("auditHtmlCopy catches HTML dash entities, strips HTML comments, and avoids double-decoding &amp;", () => {
  const dashEntity = auditHtmlCopy("<p>Hello &mdash; world</p>");
  assert.equal(dashEntity.passed, false);
  assert.ok(dashEntity.issues.some((i) => i.rule === "em-dash"));

  const commentedOut = auditHtmlCopy("<!-- <p>leverage synergy</p> --><p>Clean human copy for founders.</p>");
  assert.equal(commentedOut.passed, true);
  assert.equal(commentedOut.humanScore, 100);

  const scriptCommentBait = auditHtmlCopy(
    '<p>Find a mentor.</p><script>const marker = "<!--";</script><p>Unlock startup credits.</p><!-- Footer --><p>Meet an advisor.</p>',
  );
  assert.equal(scriptCommentBait.passed, false);
  assert.ok(scriptCommentBait.issues.some((i) => i.rule === "ai-tell"));

  const selfClosingSvg = auditHtmlCopy("<p>Find grants.</p><svg/><p>Unlock growth.</p>");
  assert.equal(selfClosingSvg.passed, false);
  assert.ok(selfClosingSvg.issues.some((i) => i.rule === "ai-tell"));

  const omittedHeadClose = auditHtmlCopy("<html><head><title>Test</title><body><p>Unlock growth today.</p></body></html>");
  assert.equal(omittedHeadClose.passed, false);
  assert.ok(omittedHeadClose.issues.some((i) => i.rule === "ai-tell"));

  const bangRun = tightenCopy("See https://coloradostartups.org/credits/!!!!! now.", "section");
  assert.equal(bangRun.afterAudit.passed, true);

  const encodedLiteral = auditHtmlCopy("<p>Use &amp;lt;div&amp;gt; tags carefully in HTML demos.</p>");
  assert.equal(encodedLiteral.passed, true);

  const buttonAndSubhead = auditHtmlCopy(
    '<h1>Find mentors</h1><p>Explore <a href="/about" data-role="button">Colorado startup mentor hubs across the state</a>.</p><button>Show all mentors in my Colorado startup region</button><h3>Unlock</h3><a class=btn href="/apply">See all mentors near you</a>',
  );
  assert.equal(buttonAndSubhead.passed, false);
  assert.ok(buttonAndSubhead.issues.some((i) => i.rule === "role-word-budget"));
  assert.ok(buttonAndSubhead.issues.some((i) => i.rule === "ai-tell"));

  const dataAttrNotCta = auditHtmlCopy('<a href="/go" data-class="btn">Browse all 115 Colorado startups now</a>');
  assert.equal(dataAttrNotCta.issues.some((i) => i.rule === "role-word-budget"), false);

  const leftoverDiv = auditHtmlCopy("<h3>Find mentors</h3><div>Unlock grant funding.</div>");
  assert.equal(leftoverDiv.passed, false);
  assert.ok(leftoverDiv.issues.some((i) => i.rule === "ai-tell"));

  const nestedCta = auditHtmlCopy('<p>Ready? <a class="btn" href="/apply">Apply now</a></p>');
  assert.equal(nestedCta.passed, true);
  assert.equal(nestedCta.words, 3);

  const captionNestedP = auditHtmlCopy(
    "<figcaption><p>Twenty one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen.</p></figcaption>",
  );
  assert.equal(captionNestedP.passed, false);
  assert.ok(captionNestedP.issues.some((i) => i.rule === "role-word-budget"));

  const crossCtaAiTell = auditHtmlCopy('<p>Discover <a class="btn" href="/apply">how to apply</a>.</p>');
  assert.equal(crossCtaAiTell.passed, false);
  assert.ok(crossCtaAiTell.issues.some((i) => i.rule === "ai-tell"));

  const titleIgnored = auditHtmlCopy("<html><head><title>Unlock grant funding</title></head><body><h1>Find grants</h1></body></html>");
  assert.equal(titleIgnored.passed, true);

  const separateLabels = auditHtmlCopy(
    Array.from({ length: 12 }, (_, i) => `<label>Metric ${i + 1} Status</label>`).join(""),
  );
  assert.equal(separateLabels.passed, true);

  const inlineSpanAiTell = auditHtmlCopy("<div>Discover <span>how</span> to apply today.</div>");
  assert.equal(inlineSpanAiTell.passed, false);
  assert.ok(inlineSpanAiTell.issues.some((i) => i.rule === "ai-tell"));

  const scriptBodyBait = auditHtmlCopy(
    '<html><head><script>const x = "<body>clean</body>";</script></head><body><h1>Unlock growth</h1></body></html>',
  );
  assert.equal(scriptBodyBait.passed, false);
  assert.ok(scriptBodyBait.issues.some((i) => i.rule === "ai-tell"));

  const seamlessAdverb = tightenCopy("We seamlessly connect Colorado founders at https://coloradostartups.org/.", "subhead");
  assert.ok(seamlessAdverb.tightened.includes("smoothly connect"));
  const seamlessUrls = seamlessAdverb.tightened.match(/https?:\/\/[^\s]+/g) ?? [];
  assert.ok(seamlessUrls.some((u) => {
    const parsed = new URL(u.replace(/[.,;!?]+$/, ""));
    return parsed.origin === "https://coloradostartups.org" && parsed.pathname === "/";
  }));

  const quotedAttrComment = auditHtmlCopy('<p>Find mentors.</p><button data-example="<!--">Unlock funding</button>');
  assert.equal(quotedAttrComment.passed, false);
  assert.ok(quotedAttrComment.issues.some((i) => i.rule === "ai-tell"));

  const metaBodyBait = auditHtmlCopy(
    '<html><head><meta name="description" content="<body>Find funding</body>"></head><body><h1>Unlock growth</h1></body></html>',
  );
  assert.equal(metaBodyBait.passed, false);
  assert.ok(metaBodyBait.issues.some((i) => i.rule === "ai-tell"));

  const implicitHtml5Body = auditHtmlCopy(
    "<!doctype html><head><title>Grants</title><h1>Unlock grants today</h1>",
  );
  assert.equal(implicitHtml5Body.passed, false);
  assert.ok(implicitHtml5Body.issues.some((i) => i.rule === "ai-tell"));

  const metaQuotedGtOmittedBody = auditHtmlCopy(
    '<head><meta name="description" content="Grants > Unlock grants today"></head><p>Apply by Friday.</p>',
  );
  assert.equal(metaQuotedGtOmittedBody.passed, true);

  const bodyQuotedGtAttr = auditHtmlCopy('<p data-label="a > b">Apply by Friday.</p>');
  assert.equal(bodyQuotedGtAttr.passed, true);
  assert.equal(bodyQuotedGtAttr.words, 3);

  const nestedTemplateInHead = auditHtmlCopy(
    '<head><template id="card"><template id="badge"><span>New</span></template><h1>Unlock grants today</h1></template></head><p>Apply by Friday.</p>',
  );
  assert.equal(nestedTemplateInHead.passed, true);

  const codeComparison = auditHtmlCopy(
    "<p>Apply by Friday.</p><pre>1 < 2</pre><h1>Unlock grants today.</h1>",
  );
  assert.equal(codeComparison.passed, false);
  assert.ok(codeComparison.issues.some((i) => i.rule === "ai-tell"));

  const bodyComparison = auditHtmlCopy("<p>1 < 2 is true. <span>Apply by Friday.</span></p>");
  assert.equal(bodyComparison.passed, true);

  const svgSelfClosingStyle = auditHtmlCopy(
    "<p>Apply by Friday.</p><svg><style/></svg><h1>Unlock grants today.</h1>",
  );
  assert.equal(svgSelfClosingStyle.passed, false);
  assert.ok(svgSelfClosingStyle.issues.some((i) => i.rule === "ai-tell"));

  const templateTextarea = auditHtmlCopy(
    "<p>Apply by Friday.</p><template><textarea><template></textarea></template><h1>Unlock grants today.</h1>",
  );
  assert.equal(templateTextarea.passed, false);
  assert.ok(templateTextarea.issues.some((i) => i.rule === "ai-tell"));

  const quotedBodyAttr = auditHtmlCopy(
    '<p data-label="a > Unlock">Apply by Friday.</p><button data-label="a > b c d e f">Go</button><div data-label="x > Unlock">Read more.</div>',
  );
  assert.equal(quotedBodyAttr.passed, true);
  assert.equal(quotedBodyAttr.words, 6);

  const unfinishedAttrTagExample = auditHtmlCopy(
    '<div data-example="<button type"><button>Browse all Colorado startup mentors today</button></div>',
  );
  assert.equal(unfinishedAttrTagExample.passed, false);
  assert.ok(unfinishedAttrTagExample.issues.some((i) => i.rule === "role-word-budget"));

  const unfinishedLeftoverBoundary = auditHtmlCopy(
    '<span data-example="<div class"></span><div>Discover</div><div>how to apply</div>',
  );
  assert.equal(unfinishedLeftoverBoundary.passed, true);

  const completeTagInAttr = auditHtmlCopy(
    '<div data-label="<p>Unlock</p>">Apply by Friday.</div>',
  );
  assert.equal(completeTagInAttr.passed, true);

  const nonVoidTextareaSlash = auditHtmlCopy(
    "<p>Apply by Friday.</p><template><textarea/><template></textarea></template><h1>Unlock grants today.</h1>",
  );
  assert.equal(nonVoidTextareaSlash.passed, false);
  assert.ok(nonVoidTextareaSlash.issues.some((i) => i.rule === "ai-tell"));

  const svgInsideForeignObject = auditHtmlCopy(
    "<p>Apply by Friday.</p><template><svg><foreignObject><svg><style/></svg></foreignObject></template><h1>Unlock grants today.</h1>",
  );
  assert.equal(svgInsideForeignObject.passed, false);
  assert.ok(svgInsideForeignObject.issues.some((i) => i.rule === "ai-tell"));

  const textareaLiteralPre = auditHtmlCopy(
    "<p>Apply by Friday.</p><textarea><pre/></textarea><h1>Unlock grants today.</h1>",
  );
  assert.equal(textareaLiteralPre.passed, false);
  assert.ok(textareaLiteralPre.issues.some((i) => i.rule === "ai-tell"));

  const textareaSlashEnd = auditHtmlCopy(
    "<textarea>draft</textarea/><script>unlock</script><p>Apply by Friday.</p><h1>One</h1>",
  );
  assert.equal(textareaSlashEnd.passed, true);

  const textareaAttrEnd = auditHtmlCopy(
    "<textarea>draft</textarea data-x=\"1\"><script>unlock</script><p>Apply by Friday.</p><h1>One</h1>",
  );
  assert.equal(textareaAttrEnd.passed, true);

  const textareaGtAttrEnd = auditHtmlCopy(
    "<textarea>draft</textarea data-x=\">\"><script>unlock</script><p>Apply by Friday.</p><h1>One</h1>",
  );
  assert.equal(textareaGtAttrEnd.passed, true);

  const titleSlashEnd = auditHtmlCopy(
    "<title>Page</title/><h1>Unlock grants today.</h1>",
  );
  assert.equal(titleSlashEnd.passed, false);
  assert.ok(titleSlashEnd.issues.some((i) => i.rule === "ai-tell"));

  const templateNestedTextarea = auditHtmlCopy(
    "<template><textarea>x</textarea/><template></template></template><h1>Unlock grants today.</h1>",
  );
  assert.equal(templateNestedTextarea.passed, false);
  assert.ok(templateNestedTextarea.issues.some((i) => i.rule === "ai-tell"));

  const afterBodySlash = auditHtmlCopy(
    "<body><p>Apply by Friday.</p></body/><h1>Unlock grants today.</h1>",
  );
  assert.equal(afterBodySlash.passed, false);
  assert.ok(afterBodySlash.issues.some((i) => i.rule === "ai-tell"));

  const bodySelfClose = auditHtmlCopy(
    "<body/><p>Apply by Friday.</p><h1>Unlock grants today.</h1>",
  );
  assert.equal(bodySelfClose.passed, false);
  assert.ok(bodySelfClose.issues.some((i) => i.rule === "ai-tell"));

  const afterBodyHtmlEnd = auditHtmlCopy(
    "<body><p>Apply by Friday.</p></body><!-- trailing -->   </html><h1>Unlock grants today.</h1>",
  );
  assert.equal(afterBodyHtmlEnd.passed, false);
  assert.ok(afterBodyHtmlEnd.issues.some((i) => i.rule === "ai-tell"));
});
