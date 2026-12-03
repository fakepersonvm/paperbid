# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Primary: people learning paid media. Beginners and junior media buyers who want hands-on reps in Meta Ads and Google Ads without spending a client's or their own money, and who learn by making the classic mistakes (editing an ad set until it never exits learning, a $5 budget against a $40 CPA) and seeing why they happened.

Secondary (confirmed in the README, not the lead audience for the landing page): teachers and agencies who give a class or new hires the same scenario on the same seed; developers and AI agents who need a safe, deterministic ad account through the REST API, CLI or MCP server.

## Product Purpose

Paperbid is a free, open-source paper-trading simulator for paid media. Users build campaigns in a simulated Meta Ads workspace and a simulated Google Ads account, fast-forward time, and watch learning phases, auctions, budget pacing, attribution lag, ad review, disapprovals, Q4 CPM spikes and platform glitches play out. Nothing touches a real ad account and nothing costs real money. Success: a learner gets the reps that normally cost real budget, and understands why results happened.

## Positioning

A simulator, not a course or a sandbox screenshot: the market reacts (seasonality, competitors, policy review, chaos), the world is deterministic (same seed plus same actions gives the same results, so classes can compare), and it can be driven by people or by AI agents through the same engine. It runs entirely in the browser (hosted) or on the user's machine (`npx paperbid`), with no account and no server the user depends on.

## Operating Context

- Hosted web app: everything runs in the visitor's browser; workspaces live in the browser's storage.
- Local: `npx paperbid serve` (web app), `paperbid` CLI, `paperbid mcp` for Claude and other MCP clients; data in `~/.paperbid`.
- Guided scenarios with goals and grading; fictional brands with real-feeling economics; optional bring-your-own-business with the user's own DataForSEO key.

## Capabilities and Constraints

- Simulates Meta Ads and Google Ads workflows and terminology; it is not affiliated with Meta or Google, never uses their logos or brand marks, and is not a replica of either platform. Every surface that names them must make that clear.
- Paper money only. No real spend, no real ad accounts, no payments.
- Open source under the GNU AGPL-3.0 (copyright Brayden Cruz); free; the Paperbid name is a trademark.
- No user accounts, no analytics, no third-party scripts. Do not add tracking.
- Legal pages required: privacy policy, terms of service, platform and no-real-money disclaimers.

## Brand Commitments

- Name: Paperbid (renamed from Paidsim, December 2026). Tagline in use: "Paper trading for paid media."
- Creator credit: "Built by Brayden Cruz", linking to his LinkedIn (URL pending; kept in one constant). The site should also show his expertise as a calling card for consulting, using only facts he approves.
- Fictional brands, names and data only in any imagery or demo. Never real client data.

## Evidence on Hand

- README screenshots in `docs/images/` (simulated Meta Ads Manager, Google Ads overview, sim bar, scenario). These predate the rename and the de-branding of the platform sections and must be regenerated before use.
- No testimonials, user counts, press, or customer logos exist. Do not fabricate any.
- Creator facts beyond name and LinkedIn are pending approval; do not publish unapproved biography, numbers or client names.

## Product Principles

1. Realism of behavior over realism of pixels: teach how the platforms work, never copy how they look.
2. Mistakes are the curriculum: the simulator never makes things easier than reality.
3. Safe by construction: paper money, fictional data, nothing leaves the user's machine unless they choose.
4. Same world for everyone: determinism makes learning comparable and shareable.
5. Open: free, AGPL-3.0, drivable by people and agents alike.
