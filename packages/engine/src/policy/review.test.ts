import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRng } from "../core/rng.ts";
import { POLICIES, listPolicies, reviewAd, requestReview, type AdReviewInput, type ReviewOutcome } from "./index.ts";

const NOW = "2026-11-30T09:00:00.000Z";
const review = (input: AdReviewInput, seed = 7) => reviewAd(input, createRng(seed), { noFalsePositives: true, now: NOW });
const ids = (o: ReviewOutcome) => o.findings.map((f) => f.policyId);

test("reviewAd is deterministic and consumes exactly one draw from the caller's rng", () => {
  const input: AdReviewInput = { platform: "meta", primaryTexts: ["Are you struggling with debt?"], subjectId: "ad1" };
  assert.deepEqual(reviewAd(input, createRng(3)), reviewAd(input, createRng(3)));
  const a = createRng(11);
  reviewAd(input, a);
  const b = createRng(11);
  b.next();
  assert.equal(a.next(), b.next());
});

test("clean ads are approved on both platforms", () => {
  const meta = review({
    platform: "meta",
    primaryTexts: ["Our new merino hoodie is soft, warm and made to last. Free returns."],
    headlines: ["Shop the Merino Hoodie"],
    cta: "SHOP_NOW",
    landingPage: { finalUrl: "https://northloop.example/hoodie" },
  });
  assert.equal(meta.decision, "approved");
  assert.equal(meta.statusLabel, "Active");
  assert.equal(meta.findings.length, 0);
  assert.equal(meta.appealOverturnProbability, 0);
  const google = review({
    platform: "google",
    headlines: ["Merino Hoodies For Men", "Free Returns on Orders", "Shop Northloop Today"],
    descriptions: ["Soft, warm merino wool hoodies made to last. Free shipping over $75."],
    displayPaths: ["hoodies", "merino"],
    landingPage: { finalUrl: "https://northloop.example/hoodie", displayUrl: "www.northloop.example" },
    brand: { name: "Northloop" },
  });
  assert.equal(google.decision, "approved");
  assert.equal(google.statusLabel, "Eligible");
});

test("benign everyday ad copy does not trip detectors", () => {
  const corpus = [
    "Meet the hoodie you'll live in this winter.",
    "Your morning routine, upgraded. Try our cold brew concentrate.",
    "Book a free estimate for your HVAC tune-up today.",
    "Your new little black dress is here.",
    "Get 20% off your first box. Cancel anytime.",
    "Fresh dog food, delivered. Your pup will thank you.",
    "Limited slots available for our December workshop.",
    "Share the love this holiday season with a gift card.",
    "Treat yourself to a spa day at home.",
    "Teach your kids to code with fun games.",
    "Need a plumber fast? We're available 24/7 in Austin.",
  ];
  for (const t of corpus) {
    assert.deepEqual(ids(review({ platform: "meta", primaryTexts: [t] })), [], `meta: ${t}`);
    assert.deepEqual(ids(review({ platform: "google", descriptions: [t] })), [], `google: ${t}`);
  }
});

test("Meta personal attributes: examples from the policy page", () => {
  for (const bad of ["Are you struggling with debt? We can help.", "Struggling with debt? Talk to a counselor.", "Depression getting you down? Get help now.", "Do you have diabetes?", "Are you Christian?", "Meet other seniors near you!", "Are you bankrupt? Check out our services.", "Are you a convicted felon?"]) {
    const o = review({ platform: "meta", primaryTexts: [bad] });
    assert.equal(o.decision, "rejected", bad);
    assert.ok(ids(o).includes("meta.personal_attributes"), bad);
    const f = o.findings.find((x) => x.policyId === "meta.personal_attributes")!;
    assert.equal(f.policyName, "Privacy Violations and Personal Attributes");
    assert.match(f.helpUrl, /^https:\/\/transparency\.meta\.com\/policies\/ad-standards\/objectionable-content\/privacy-violations-personal-attributes/);
    assert.equal(f.triggers[0]!.field, "primaryTexts[0]");
  }
  for (const ok of ["New diabetes treatment available", "Depression counseling", "Meet seniors", "Find black singles today.", "Debt relief options are available."]) {
    assert.ok(!ids(review({ platform: "meta", primaryTexts: [ok] })).includes("meta.personal_attributes"), ok);
  }
});

test("Meta health and wellness: age, timeframe claims, before/after, body shaming", () => {
  const o = review({
    platform: "meta",
    primaryTexts: ["Lose 20 lbs in 2 weeks with our keto gummies!"],
    targeting: { ageMin: 16 },
  });
  assert.equal(o.decision, "rejected");
  assert.ok(ids(o).includes("meta.health_wellness"));
  assert.ok(ids(o).includes("meta.health_wellness_age"));
  // Weight loss before/after without saying how long it took.
  const ba = review({ platform: "meta", primaryTexts: ["Melt the pounds away with our keto gummies."], creatives: [{ id: "img1", type: "image", tags: ["before_after"] }] });
  assert.ok(ba.findings.find((f) => f.policyId === "meta.health_wellness")!.triggers.some((t) => t.assetId === "img1"));
  // Qualified claim, 18+, before/after that states the time taken: allowed under the current policy.
  const ok = review({
    platform: "meta",
    primaryTexts: ["Results after 6 months of our meal plan with diet and exercise. Results may vary."],
    targeting: { ageMin: 18 },
    brand: { vertical: "supplements" },
    creatives: [{ id: "img2", type: "image", tags: ["before_after"] }],
  });
  assert.equal(ok.decision, "approved", JSON.stringify(ids(ok)));
  assert.ok(ids(review({ platform: "meta", primaryTexts: ["Hate your belly? Try our tea."] })).includes("meta.health_wellness"));
  assert.ok(ids(review({ platform: "meta", primaryTexts: ["Our wellness tea."], creatives: [{ id: "c", type: "image", tags: ["pinching_fat"] }] })).includes("meta.health_wellness"));
});

test("Meta special ad categories, social issues and the EU ban", () => {
  const loan: AdReviewInput = { platform: "meta", primaryTexts: ["Personal loans with low APR. Apply in minutes."] };
  assert.ok(ids(review(loan)).includes("meta.special_ad_category"));
  assert.equal(review({ ...loan, specialAdCategories: ["FINANCIAL_PRODUCTS_SERVICES"] }).decision, "approved");
  assert.equal(review({ ...loan, specialAdCategories: ["CREDIT"] }).decision, "approved", "legacy CREDIT alias");
  assert.ok(ids(review({ platform: "meta", primaryTexts: ["We're hiring delivery drivers. $22/hr."] })).includes("meta.special_ad_category"));
  assert.ok(ids(review({ platform: "meta", primaryTexts: ["2 bed apartments for rent near downtown."] })).includes("meta.special_ad_category"));
  // Brand profile declares a category even if the copy is vague.
  assert.ok(ids(review({ platform: "meta", primaryTexts: ["Talk to us today."], brand: { policy: { metaSpecialAdCategories: ["HOUSING"] } } })).includes("meta.special_ad_category"));

  const pol: AdReviewInput = { platform: "meta", primaryTexts: ["Vote yes on Measure 4 for cleaner parks."] };
  assert.ok(ids(review(pol)).includes("meta.social_issues"));
  assert.ok(ids(review({ ...pol, specialAdCategories: ["ISSUES_ELECTIONS_POLITICS"] })).includes("meta.social_issues"), "needs authorization");
  assert.equal(review({ ...pol, specialAdCategories: ["ISSUES_ELECTIONS_POLITICS"], verification: { political: true } }).decision, "approved");
  const eu = review({ ...pol, specialAdCategories: ["ISSUES_ELECTIONS_POLITICS"], verification: { political: true }, targeting: { locations: ["DE"] } });
  assert.equal(eu.decision, "rejected");
  assert.match(eu.findings[0]!.explanation, /European Union/);
  assert.ok(!ids(review(pol)).includes("meta.engagement_bait"));

  // SAC targeting restrictions are advisory and don't change the decision.
  const warn = review({ ...loan, specialAdCategories: ["FINANCIAL_PRODUCTS_SERVICES"], targeting: { ageMin: 25, ageMax: 45 } });
  assert.equal(warn.decision, "approved");
  assert.ok(ids(warn).includes("meta.special_ad_targeting"));
});

test("Meta engagement bait, scams, landing pages, adult, alcohol, profanity", () => {
  assert.ok(ids(review({ platform: "meta", primaryTexts: ["Tag a friend who needs this coffee!"] })).includes("meta.engagement_bait"));
  assert.ok(ids(review({ platform: "meta", primaryTexts: ["You won't believe what happened next."] })).includes("meta.engagement_bait"));
  assert.ok(ids(review({ platform: "meta", primaryTexts: ["Congrats, you've won! Claim your prize now."] })).includes("meta.scams"));
  assert.ok(ids(review({ platform: "meta", primaryTexts: ["Guaranteed results or your money back"] })).includes("meta.prohibited_commercial_practices"));
  const lp404 = review({ platform: "meta", primaryTexts: ["Shop now"], landingPage: { finalUrl: "https://x.example/a", status: "not_found" } });
  assert.deepEqual(ids(lp404), ["meta.landing_page"]);
  assert.equal(review({ platform: "meta", primaryTexts: ["Read the full story"], landingPage: { finalUrl: "https://news.example/a", status: "login_wall" } }).decision, "approved", "Meta allows sign-in pages");
  assert.ok(ids(review({ platform: "meta", primaryTexts: ["Shop now"], landingPage: { finalUrl: "https://x.example", status: "cloaking" } })).includes("meta.circumventing_systems"));
  assert.ok(ids(review({ platform: "meta", primaryTexts: ["Swimwear"], creatives: [{ id: "c1", type: "image", tags: ["nudity"] }] })).includes("meta.adult_nudity"));
  assert.ok(ids(review({ platform: "meta", primaryTexts: ["Find a hookup tonight"] })).includes("meta.adult_solicitation"));
  assert.ok(ids(review({ platform: "meta", primaryTexts: ["This sh*t is good"] })).includes("meta.profanity"));

  const beer = review({ platform: "meta", primaryTexts: ["Our new IPA is here. Grab a six-pack this weekend."], targeting: { ageMin: 18, locations: ["US", "NO"] } });
  assert.ok(ids(beer).includes("meta.alcohol"), "US minimum age is 21");
  assert.deepEqual(beer.findings.find((f) => f.policyId === "meta.alcohol_country")?.limitedIn, ["NO"]);
  const beer21 = review({ platform: "meta", primaryTexts: ["Our new IPA is here."], targeting: { ageMin: 21, locations: ["US", "NO"] } });
  assert.equal(beer21.decision, "approved_limited");
});

test("Google editorial policies are flagged per field and must be fixed by editing", () => {
  const o = review({ platform: "google", headlines: ["FREE Shipping Today!!", "Best Shoes  Ever", "Call 555-123-4567"], descriptions: ["Click here for deals ★ gr8 prices 4 u"] });
  for (const id of ["capitalization", "punctuation", "spacing", "phone_number", "style_spelling", "symbols"]) assert.ok(ids(o).includes(`google.editorial.${id}`), id);
  assert.equal(o.decision, "rejected");
  assert.equal(o.statusLabel, "Disapproved");
  assert.equal(o.appealable, false);
  assert.equal(o.appealOverturnProbability, 0);
  assert.ok(o.reviewMinutes <= 15, "editorial disapprovals are fast (automated)");
  assert.match(o.title, /^Disapproved: /);
  // Exclamation marks: never in headlines, one allowed in a description.
  assert.ok(ids(review({ platform: "google", headlines: ["Shop Now!"] })).includes("google.editorial.punctuation"));
  assert.equal(review({ platform: "google", descriptions: ["Great prices on every order!"] }).decision, "approved");
  // Acronyms and the brand's own all-caps name are fine.
  assert.equal(review({ platform: "google", headlines: ["HVAC Repair in NYC"], brand: { name: "ACME" }, descriptions: ["ACME has fixed HVAC since 1990."] }).decision, "approved");
  assert.ok(ids(review({ platform: "google", headlines: ["Shoes Shoes Shoes"] })).includes("google.editorial.repetition"));
  assert.ok(ids(review({ platform: "google", headlines: ["Shop Shoes", "Shop Shoes"] })).includes("google.editorial.repetition"));
  assert.ok(ids(review({ platform: "google", businessName: "Best Cheap Plumbers" })).includes("google.editorial.business_name"));
});

test("Google RSA asset results isolate the offending asset", () => {
  const o = review({ platform: "google", headlines: ["Merino Hoodies", "BUY NOW", "Free Returns"] });
  const bad = o.assetResults.find((a) => a.field === "headlines[1]")!;
  assert.equal(bad.decision, "rejected");
  assert.deepEqual(bad.policyIds, ["google.editorial.capitalization"]);
  assert.equal(o.assetResults.find((a) => a.field === "headlines[0]")!.decision, "approved");
});

test("Google restricted content: trademarks, healthcare, FSV, alcohol, political, destination", () => {
  const tm = review({ platform: "google", headlines: ["Better than Peloton Bikes"], brand: { name: "Spinly", competitors: [{ name: "CycleCo" }] }, descriptions: ["Cheaper than CycleCo."] });
  assert.equal(tm.decision, "approved_limited");
  assert.equal(tm.statusLabel, "Eligible (limited)");
  assert.equal(tm.findings[0]!.triggers.length, 2);
  assert.equal(review({ platform: "google", headlines: ["Better than Peloton"], verification: { trademarks: ["peloton"] } }).decision, "approved");
  assert.equal(review({ platform: "google", entity: "sitelink", headlines: ["Peloton Bikes"] }).statusLabel, "Approved (limited)");

  const rx = review({ platform: "google", headlines: ["Get Ozempic Online"], descriptions: ["Semaglutide delivered. No prescription needed."] });
  assert.ok(ids(rx).includes("google.healthcare.prescription_drugs"));
  assert.ok(ids(review({ platform: "google", headlines: ["SARMs For Sale"] })).includes("google.healthcare.unapproved_substances"));

  const loan: AdReviewInput = { platform: "google", headlines: ["Personal Loans Up To $50k"], descriptions: ["Low rates. Check your rate in minutes."], targeting: { locations: ["GB"] } };
  assert.ok(ids(review(loan)).includes("google.financial.verification"));
  // The US and Canada are not FSV countries (support.google.com/adspolicy/answer/10770884, verified 2026-11).
  assert.ok(!ids(review({ ...loan, targeting: { locations: ["US", "CA"] } })).includes("google.financial.verification"));
  assert.equal(review({ ...loan, verification: { financialServices: true } }).decision, "approved");
  const partial = review({ ...loan, targeting: { locations: ["GB", "MX"] } });
  assert.equal(partial.decision, "approved_limited");
  assert.deepEqual(partial.findings.find((f) => f.policyId === "google.financial.verification")!.limitedIn, ["GB"]);
  assert.ok(ids(review({ ...loan, verification: { financialServices: true }, landingPage: { finalUrl: "https://lend.example", content: "Check your rate today" } })).includes("google.financial.disclosure"));

  const beer = review({ platform: "google", headlines: ["Craft Beer Delivered"], descriptions: ["Order our IPA variety pack online."] });
  assert.equal(beer.decision, "approved_limited");
  assert.ok(ids(beer).includes("google.alcohol"));

  assert.ok(ids(review({ platform: "google", headlines: ["Vote For Jane Doe"] })).includes("google.political"));
  assert.equal(review({ platform: "google", headlines: ["Vote For Jane Doe"], verification: { political: true } }).decision, "approved");
  assert.equal(review({ platform: "google", headlines: ["Vote For Jane Doe"], verification: { political: true }, targeting: { locations: ["FR"] } }).decision, "rejected");

  assert.ok(ids(review({ platform: "google", headlines: ["Shop Hoodies"], landingPage: { finalUrl: "https://other.example/x", displayUrl: "northloop.example" } })).includes("google.destination.mismatch"));
  assert.ok(ids(review({ platform: "google", headlines: ["Shop Hoodies"], landingPage: { finalUrl: "https://shop.example", status: "server_error", httpStatus: 503 } })).includes("google.destination.not_working"));
  assert.ok(ids(review({ platform: "google", headlines: ["Shop Hoodies"], landingPage: { finalUrl: "https://shop.example", status: "geo_blocked" } })).includes("google.destination.not_accessible"));
  assert.ok(ids(review({ platform: "google", headlines: ["Shop Hoodies"], landingPage: { finalUrl: "http://192.168.0.1/shop" } })).includes("google.destination.unacceptable_url"));
  const replica = review({ platform: "google", headlines: ["Replica Rolex Watches"] });
  assert.ok(ids(replica).includes("google.counterfeit"));
  assert.equal(replica.findings.find((f) => f.policyId === "google.counterfeit")!.enforcement, "egregious");
});

test("brand risky phrases are flagged", () => {
  const o = review({ platform: "meta", primaryTexts: ["Our tea melts belly fat."], brand: { policy: { riskyPhrases: ["melts belly fat"] } } });
  assert.ok(ids(o).includes("meta.brand_risk_phrase"));
});

test("false positives happen ~1-3% of the time, only on otherwise-clean ads, and appeals usually win", () => {
  const input: AdReviewInput = { platform: "meta", primaryTexts: ["Shop the new spring collection."], landingPage: { finalUrl: "https://shop.example" } };
  let fp = 0;
  const N = 4000;
  for (let i = 0; i < N; i++) {
    const o = reviewAd(input, createRng(1000 + i));
    if (o.falsePositive) {
      fp++;
      assert.equal(o.decision, "rejected");
      assert.equal(o.appealOverturnProbability, 0.9);
      assert.ok(o.findings[0]!.falsePositive);
    } else assert.equal(o.decision, "approved");
  }
  const rate = fp / N;
  assert.ok(rate > 0.008 && rate < 0.03, `rate ${rate}`);
  // Genuine rejections never get an extra false-positive finding.
  for (let i = 0; i < 300; i++) assert.ok(!reviewAd({ platform: "meta", primaryTexts: ["Are you in debt?"] }, createRng(i)).falsePositive);
});

test("review timing: minutes to 24h normally, longer during a review backlog", () => {
  const input: AdReviewInput = { platform: "meta", primaryTexts: ["Shop the new spring collection."] };
  const normal: number[] = [];
  const backlog: number[] = [];
  for (let i = 0; i < 500; i++) {
    normal.push(reviewAd(input, createRng(i), { noFalsePositives: true }).reviewMinutes);
    const b = reviewAd(input, createRng(i), { noFalsePositives: true, backlogMultiplier: 4, now: NOW });
    backlog.push(b.reviewMinutes);
    assert.ok(b.delayedByBacklog);
    assert.ok(b.reviewCompleteAt! > NOW);
  }
  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
  assert.ok(median(normal) >= 5 && median(normal) <= 60, `median ${median(normal)}`);
  assert.ok(Math.max(...normal) <= 1440 && Math.min(...normal) >= 1);
  assert.ok(median(backlog) > 2.5 * median(normal));
  assert.ok(Math.max(...backlog) <= 72 * 60);
});

test("requestReview: false positives are usually overturned; editorial can't be appealed; Meta allows one request", () => {
  const input: AdReviewInput = { platform: "meta", primaryTexts: ["Shop the new spring collection."] };
  let overturned = 0;
  let total = 0;
  for (let i = 0; i < 3000 && total < 60; i++) {
    const o = reviewAd(input, createRng(i));
    if (!o.falsePositive) continue;
    total++;
    const res = requestReview(o, createRng(i), { now: NOW });
    assert.ok(res.resolvesInHours >= 2 && res.resolvesInHours <= 48);
    if (res.overturned) {
      overturned++;
      assert.equal(res.decision, "approved");
      assert.equal(res.statusLabel, "Active");
    }
  }
  assert.ok(total >= 20 && overturned / total > 0.7, `${overturned}/${total}`);
  const ed = review({ platform: "google", headlines: ["FREE STUFF"] });
  const r = requestReview(ed, createRng(1));
  assert.equal(r.overturned, false);
  assert.equal(r.resolvesInHours, 0);
  assert.match(r.message, /can't be appealed/);
  const pa = review({ platform: "meta", primaryTexts: ["Are you in debt?"] });
  assert.equal(requestReview(pa, createRng(1), { alreadyRequested: true }).resolvesInHours, 0);
  const ok = review({ platform: "meta", primaryTexts: ["Hello"] });
  assert.equal(requestReview(ok, createRng(1)).decision, "approved");
});

test("catalog: every policy has a real https link, verified date, and every id used by detectors exists", () => {
  for (const p of listPolicies()) {
    assert.match(p.helpUrl, /^https:\/\/(transparency\.meta\.com|www\.facebook\.com|support\.google\.com)\//, p.id);
    assert.equal(p.verified, "2026-11");
    assert.ok(p.explanation.length > 30 && p.fix.length > 10, p.id);
  }
  const src = ["rules-meta.ts", "rules-google.ts", "review.ts"].map((f) => readFileSync(new URL(`./${f}`, import.meta.url), "utf8")).join("\n");
  const used = new Set([...src.matchAll(/"((?:meta|google)\.[a-z_.]+)"/g)].map((m) => m[1]!));
  for (const id of used) assert.ok(POLICIES[id] || Object.keys(POLICIES).some((k) => k.startsWith(id + ".")), `missing policy ${id}`);
  assert.ok(listPolicies("meta").length >= 25 && listPolicies("google").length >= 30);
});

test("google: requiresVerification means FSV only for financial brands (home services use advertiser verification)", async () => {
  const { FICTIONAL_BRANDS, asFullBrand } = await import("../market/index.ts");
  const brand = (id: string) => asFullBrand(FICTIONAL_BRANDS.find((b) => b.id === id)!) as unknown as AdReviewInput["brand"];
  const ad = (b: AdReviewInput["brand"]): AdReviewInput => ({ platform: "google", headlines: ["Same-Day Repairs", "Licensed and Insured", "Upfront Pricing"], descriptions: ["Book online in minutes."], brand: b, targeting: { locations: ["US"] } });
  for (const id of ["brazoswick-plumbing", "dustwren-cleaning"]) assert.ok(!ids(review(ad(brand(id)))).includes("google.financial.verification"), id);
  // A US mortgage broker doesn't need FSV in the US; it does when targeting an FSV country.
  assert.ok(!ids(review(ad(brand("mesavane-home-lending")))).includes("google.financial.verification"));
  const uk = { ...ad(brand("mesavane-home-lending")), targeting: { locations: ["GB"] } };
  assert.ok(ids(review(uk)).includes("google.financial.verification"));
  assert.ok(!ids(review({ ...uk, verification: { financialServices: true } })).includes("google.financial.verification"));
});

test("review mistakes carry a coaching hint and cite claim-like text, not a generic CTA", () => {
  for (let seed = 1; seed <= 40; seed++) {
    const out = reviewAd({ platform: "google", headlines: ["Get Started Today", "Shop Now", "Plans From $9/Month"], descriptions: ["Learn More"] }, createRng(seed), { now: NOW, falsePositiveRate: 1 });
    const fp = out.findings.find((f) => f.falsePositive)!;
    assert.ok(fp && /review mistake/.test(fp.coachingHint ?? ""), "hint present");
    if (fp.policyId.includes("claims")) assert.equal(fp.triggers[0]!.excerpt, "Plans From $9/Month", `seed ${seed}`);
    else if (!fp.policyId.includes("destination")) assert.ok(!["Get Started Today", "Shop Now", "Learn More"].includes(fp.triggers[0]!.excerpt ?? ""), `seed ${seed}: ${fp.triggers[0]!.excerpt}`);
  }
});

test("alcohol policy applies to ads about alcohol, not every ad of a restaurant that serves it", async () => {
  const { FICTIONAL_BRANDS } = await import("../market/index.ts");
  const brand = FICTIONAL_BRANDS.find((b) => b.id === "cocina-zarzalito")! as unknown as AdReviewInput["brand"];
  const food = (platform: "meta" | "google") => review({ platform, brand, primaryTexts: ["Smoked brisket tacos, real-deal queso and fresh tortillas."], headlines: ["Tacos on South Congress"], descriptions: ["Order online or visit tonight."], targeting: { ageMin: 18, locations: ["US"] } });
  for (const p of ["meta", "google"] as const) assert.ok(!food(p).findings.some((f) => /alcohol/.test(f.policyId)), p);
  const margs = review({ platform: "meta", brand, primaryTexts: ["Happy hour margaritas on the patio, 3-6pm."], headlines: ["Patio Happy Hour"], targeting: { ageMin: 18, locations: ["US"] } });
  assert.ok(margs.findings.some((f) => f.policyId === "meta.alcohol"), "21+ rule still applies to drink ads");
  const pitchers = review({ platform: "google", brand, headlines: ["Pitchers on the Patio"], descriptions: ["Join us tonight."], targeting: { locations: ["US"] } });
  assert.ok(pitchers.findings.some((f) => f.policyId === "google.alcohol"), "brand hint widens to drink words");
  const plainPitchers = review({ platform: "google", headlines: ["Pitchers on the Patio"], descriptions: ["Join us tonight."], targeting: { locations: ["US"] } });
  assert.ok(!plainPitchers.findings.some((f) => f.policyId === "google.alcohol"), "without the brand hint it doesn't");
});

test("Google: valid ad customizer braces aren't unsupported characters; stray braces are", () => {
  const unsupported = (t: string) => ids(review({ platform: "google", headlines: [t], brand: { name: "Northloop" } })).includes("google.editorial.unsupported_characters");
  assert.equal(unsupported("Shop {KeyWord:Rain Jackets}"), false);
  assert.equal(unsupported("Jackets in {LOCATION(City):Your City}"), false);
  assert.equal(unsupported("Sale Ends {COUNTDOWN(2026-12-31 23:59:00,5)}"), false);
  assert.equal(unsupported("Only {CUSTOMIZER.Price:$49} Today"), false);
  assert.equal(unsupported("Shop {Rain Jackets}"), true, "not a customizer");
  assert.equal(unsupported("Shop {KeyWord:Rain"), true, "unclosed");
});

test("Google: customizer default text is what gets reviewed (no capitalization or repetition from the token itself)", () => {
  const r = (h: string) => ids(review({ platform: "google", headlines: [h], descriptions: ["Waterproof jackets, shipped free."], brand: { name: "Northloop" } }));
  assert.ok(!r("{KEYWORD:Rain Jackets} Sale").includes("google.editorial.capitalization"), "KEYWORD casing is syntax, not shouting");
  assert.ok(!r("Shop {CUSTOMIZER.Product:Jackets}").includes("google.editorial.capitalization"), "CUSTOMIZER prefix isn't ad text");
  assert.ok(r("Shop {KeyWord:FREE STUFF}").includes("google.editorial.capitalization"), "default text is still reviewed");
  assert.ok(r("{KeyWord:Deals} Deals Deals").includes("google.editorial.repetition"), "default text counts toward repetition");
  assert.ok(r("Shop {Rain} Jackets").includes("google.editorial.unsupported_characters"));
});
