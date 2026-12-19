// The cold email page (/go, owner 2026-12-19): its words against the GTM's claim rules, and its checkout the same as
// /start's, so a change to one cannot leave the other behind. The page in a browser: tests/e2e/go.e2e.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lint } from "../../meta/tools/copy-lint.mjs";

const ROOT = new URL("../../", import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), "utf8");
const text = (s) => s.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "'").replace(/\s+/g, " ").trim();

// The one question the rules allow because its answer refuses it: "No. We control asking every customer..."
const REFUSED = "Will you guarantee more reviews or a higher ranking?";
// The decided offer line (owner, 2026-12-18): the one place prices may appear in the page's own words
const OFFER ="$149 a month for each location you have on Google. The one-time $297 setup fee is waived when you sign up on this page. Or pay $1,490 for the year, 10 months' price for 12.";

test("/go's words follow the claim rules: no promised reviews or rankings, no guarantee, no \"automatic\", prices only in the decided line", () => {
  const rules = JSON.parse(read("meta/rules/copy-rules.json"));
  const html = read("go/index.html");
  // The case studies and German Aquino's video are the landing page's own, rendered from the proof seed (checked by
  // tests/unit/proof.test.mjs); everything else on the page is checked here
  const body = html.replace(/<!--[^]*?-->/g, "").replace(/<(script|style|svg|noscript)\b[^]*?<\/\1>/g, "")
    .replace(/<section id="(results|testimonials)"[^]*?<\/section>/g, "");
  const strings = [{ key: "go.h1", text: text((/<h1[^>]*>([^]*?)<\/h1>/.exec(body) || [])[1] || "") }];
  for (const m of body.matchAll(/<(p|li|h2|h3|summary|span|a|dd|dt|figcaption|label|button|small|legend)\b[^>]*>([^]*?)<\/\1>/g)) {
    const t = text(m[2]);
    if (t) strings.push({ key: `go.${m[1]}`, text: t, allow: t === OFFER ? "the decided offer line (owner, 2026-12-18)"
      : t === REFUSED ? "the question its answer refuses, as on the landing page (\"No. ...\")" : undefined });
  }
  assert.ok(strings.some((s) => s.text === OFFER), "the cost answer is not the decided offer line");
  assert.equal(strings[0].text, "Every job asked for a review. Every review answered.");
  const { errors } = lint(strings, rules);
  assert.deepEqual(errors, []);
});

test("/go holds the same checkout as /start: the three steps, the consent wording and the notice, word for word", () => {
  const block = (html) => {
    const from = html.indexOf('<p class="st-banner" id="st-canceled"');
    const to = html.indexOf("</noscript>", from);
    assert.ok(from > 0 && to > from, "the checkout block is missing");
    return html.slice(from, to).replace(/\s+/g, " ");
  };
  assert.equal(block(read("go/index.html")), block(read("start/index.html")), "go/index.html's checkout differs from /start's: copy the block across");
  const go = read("go/index.html");
  assert.match(go, /<script type="module" src="\/start\/start\.mjs"><\/script>/, "/go no longer runs /start's script");
  assert.match(go, /<meta name="robots" content="noindex, nofollow">/, "/go can be indexed");
});
