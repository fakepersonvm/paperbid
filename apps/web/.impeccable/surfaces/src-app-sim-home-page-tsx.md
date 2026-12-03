---
version: 1
slug: "src-app-sim-home-page-tsx"
primary_target: "src/app/(sim)/home/page.tsx"
related_targets: ["src/app/(sim)/onboarding/page.tsx","src/app/(sim)/learn/page.tsx","src/app/(sim)/settings/page.tsx"]
---

# Simulator shell: onboarding, Home, Scenarios, Settings and the top bar

Mode: Operate. Audience: people learning paid media, plus experienced buyers testing ideas. Task: set up a business, see accounts and results, jump into the simulated platforms, pick a scenario.
Constraints: mimic the real ad platforms' structure, workflows and density; never their logos, brand colors, fonts or icon sets (legal pass). Meta and Google screens keep their own themes; this brief covers Paperbid's own screens only.

## Direction contract

THESIS: Paperbid's own screens read like an ad platform's business pages (Business Suite / account home), not a standalone product; the shell refuses the AI-dashboard look (graph paper, condensed display headlines, card grids, pill clouds, sparkle callouts).
OWN-WORLD: neutral gray page, white panels with hairline borders and a 1px shadow, the system face, 24px bold page titles, dense tables with right-aligned tabular numbers, one blue (#2f5fd0) for primary actions, links and the current step; green only for money and success; a light utility top bar.
STORY: A new visitor sets up a business in a numbered setup panel, lands on a business overview of ad accounts and results, then opens Ads Manager or Google Ads, or picks a scenario from a filterable table.
FIRST VIEWPORT: Onboarding: page title, then one white panel with a numbered step list on the left and the business list as rows on the right. Home: side navigation, business title, a plain next-step notice, the Ad accounts table.
FORM: seed: none (pinned). "it needs to more so mimic the actual ad platforms and less its own standalone platform"; owner chose "Business Suite style" for first open and a "Neutral, platform-like" top bar.
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
