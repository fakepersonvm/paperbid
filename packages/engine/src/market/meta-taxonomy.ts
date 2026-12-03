// OWNER: market team. A simulated slice of Meta's detailed targeting taxonomy and US geography.
//
// Names and paths follow how Ads Manager shows detailed targeting ("Interests > Fitness and wellness >
// Running"). Sizes are US estimated audience size ranges, approximations for the simulator (Meta
// does not publish them in bulk). Meta consolidated/removed many detailed targeting options in
// 2022 and again from January 2025 (sensitive topics, low-usage interests), so this catalog avoids
// options tied to health conditions, religion, politics, sexual orientation or ethnicity.
// https://www.facebook.com/business/help/182371508761821 (About detailed targeting), verified 2026-11.
//
// Platform teams: use META_TARGETING_CATALOG for the "Browse"/"Search" detailed targeting UI and
// pass selected ids to estimateMetaAudience().

import type { TargetingAffinity } from "./types.ts";

export type CatalogEntry = Omit<TargetingAffinity, "affinity">;

const M = 1_000_000;

function e(id: string, kind: CatalogEntry["kind"], path: string, lowerM: number, upperM: number): CatalogEntry {
  const name = path.split(" > ").at(-1)!;
  return { id, name, kind, path, sizeLower: Math.round(lowerM * M), sizeUpper: Math.round(upperM * M) };
}

export const META_TARGETING_CATALOG: CatalogEntry[] = [
  // Shopping and fashion
  e("6003346592982", "interest", "Interests > Shopping and fashion > Shopping > Online shopping", 205, 241),
  e("6100000000000", "interest", "Interests > Shopping and fashion > Shopping > Boutiques", 61.2, 72),
  e("6003101323798", "interest", "Interests > Shopping and fashion > Clothing", 152.4, 179.3),
  e("6003247790076", "interest", "Interests > Shopping and fashion > Fashion accessories", 98.1, 115.4),
  e("6100000007919", "interest", "Interests > Shopping and fashion > Clothing > Outerwear", 21.3, 25.1),
  e("6100000015838", "interest", "Interests > Shopping and fashion > Clothing > Sustainable fashion", 14.8, 17.4),
  e("6003019411581", "interest", "Interests > Shopping and fashion > Clothing > Streetwear", 33.6, 39.5),
  e("6003097878818", "interest", "Interests > Shopping and fashion > Shoes", 88.4, 104),
  e("6003382102566", "interest", "Interests > Shopping and fashion > Shopping > Coupons", 66.2, 77.9),
  e("6003220634758", "interest", "Interests > Shopping and fashion > Shopping > Discount stores", 58.9, 69.3),
  e("6003298790349", "interest", "Interests > Shopping and fashion > Clothing > Athleisure", 18.1, 21.3),
  // Fitness and wellness
  e("6003277229526", "interest", "Interests > Fitness and wellness > Physical fitness", 120.3, 141.5),
  e("6003648059946", "interest", "Interests > Fitness and wellness > Running", 46.7, 54.9),
  e("6003305411689", "interest", "Interests > Fitness and wellness > Yoga", 52.1, 61.3),
  e("6100000023757", "interest", "Interests > Fitness and wellness > Fitness and wellness", 161.2, 189.6),
  e("6003107699532", "interest", "Interests > Fitness and wellness > Marathon", 12.6, 14.8),
  e("6003574066134", "interest", "Interests > Fitness and wellness > Bodybuilding", 30.2, 35.5),
  e("6003384912200", "interest", "Interests > Fitness and wellness > Meditation", 32.7, 38.5),
  e("6003382102565", "interest", "Interests > Fitness and wellness > Nutrition", 74.5, 87.6),
  e("6003201218520", "interest", "Interests > Fitness and wellness > Dietary supplement", 26.4, 31.1),
  e("6003156093471", "interest", "Interests > Fitness and wellness > Personal training", 15.2, 17.9),
  e("6003107354532", "interest", "Interests > Fitness and wellness > Half marathon", 6.9, 8.1),
  e("6003289911338", "interest", "Interests > Fitness and wellness > Sleep", 22.1, 26),
  e("6003295028191", "interest", "Interests > Food and drink > Food > Organic food", 48.6, 57.2),
  e("6003139892773", "interest", "Interests > Food and drink > Food > Healthy diet", 41.3, 48.6),
  e("6003641846820", "interest", "Interests > Food and drink > Food > Veganism", 23.4, 27.5),
  // Food and drink
  e("6003318929546", "interest", "Interests > Food and drink > Restaurants", 132.6, 156),
  e("6003135347608", "interest", "Interests > Food and drink > Cuisine > Mexican cuisine", 52.8, 62.1),
  e("6003240742699", "interest", "Interests > Food and drink > Restaurants > Fast casual restaurants", 41.9, 49.3),
  e("6100000031676", "interest", "Interests > Food and drink > Food > Food delivery", 39.6, 46.6),
  e("6003668857118", "interest", "Interests > Food and drink > Beverages > Margarita", 9.8, 11.5),
  e("6003134986700", "interest", "Interests > Food and drink > Cooking", 109.1, 128.3),
  e("6003012431789", "interest", "Interests > Food and drink > Restaurants > Brunch", 18.2, 21.4),
  // Family and relationships / home
  e("6002991239659", "interest", "Interests > Family and relationships > Parenting", 79.2, 93.2),
  e("6003097878817", "interest", "Interests > Family and relationships > Motherhood", 47.3, 55.6),
  e("6003213624217", "interest", "Interests > Hobbies and activities > Home and garden > Home improvement", 89.7, 105.5),
  e("6003176101552", "interest", "Interests > Hobbies and activities > Home and garden > Do it yourself (DIY)", 64.1, 75.4),
  e("6003384912201", "interest", "Interests > Hobbies and activities > Home and garden > Interior design", 77.4, 91.1),
  e("6003234413249", "interest", "Interests > Hobbies and activities > Home and garden > Home appliances", 39.5, 46.5),
  e("6003397489183", "interest", "Interests > Hobbies and activities > Home and garden > House cleaning", 12.3, 14.5),
  e("6003020834693", "interest", "Interests > Hobbies and activities > Home and garden > Real estate", 58.6, 68.9),
  e("6100000039595", "interest", "Interests > Hobbies and activities > Home and garden > Homeownership", 28.1, 33),
  // Pets
  e("6003332344237", "interest", "Interests > Hobbies and activities > Pets > Dogs", 92.4, 108.7),
  e("6003289950219", "interest", "Interests > Hobbies and activities > Pets > Pet food", 17.9, 21.1),
  e("6003104538742", "interest", "Interests > Hobbies and activities > Pets > Puppies", 41.6, 48.9),
  e("6003139266462", "interest", "Interests > Hobbies and activities > Pets > Cats", 63.7, 74.9),
  e("6003152218837", "interest", "Interests > Hobbies and activities > Pets > Dog training", 10.4, 12.2),
  e("6003506288711", "interest", "Interests > Hobbies and activities > Pets > Veterinary medicine", 8.6, 10.1),
  // Business and industry
  e("6003279598823", "interest", "Interests > Business and industry > Small business", 61.3, 72.1),
  e("6003371567474", "interest", "Interests > Business and industry > Entrepreneurship", 78.5, 92.3),
  e("6003124468829", "interest", "Interests > Business and industry > Accounting", 21.1, 24.8),
  e("6100000047514", "interest", "Interests > Business and industry > Finance", 70.2, 82.6),
  e("6003231300453", "interest", "Interests > Business and industry > Software as a service", 7.4, 8.7),
  e("6003392512725", "interest", "Interests > Business and industry > Management > Chief financial officer", 3.1, 3.6),
  e("6003019351537", "interest", "Interests > Business and industry > Bookkeeping", 4.9, 5.8),
  e("6003244295567", "interest", "Interests > Business and industry > Online advertising", 23.5, 27.6),
  e("6003179505328", "interest", "Interests > Business and industry > Freelancing", 16.3, 19.2),
  e("6003020385311", "interest", "Interests > Business and industry > Copywriting", 4.2, 4.9),
  e("6003349175527", "interest", "Interests > Business and industry > Marketing", 64.4, 75.8),
  e("6003012497783", "interest", "Interests > Business and industry > Mortgage loans", 11.8, 13.9),
  e("6002839660079", "interest", "Interests > Business and industry > Personal finance", 33.2, 39.1),
  e("6003107902433", "interest", "Interests > Business and industry > Investment", 52.9, 62.2),
  // Education / hobbies
  e("6003384248807", "interest", "Interests > Education > Online learning", 39.7, 46.7),
  e("6003289906637", "interest", "Interests > Hobbies and activities > Arts and music > Writing", 37.1, 43.6),
  e("6100000055433", "interest", "Interests > Education > Distance learning", 15.6, 18.4),
  e("6003012325113", "interest", "Interests > Hobbies and activities > Travel > Adventure travel", 45.3, 53.3),
  e("6003402305840", "interest", "Interests > Hobbies and activities > Outdoor recreation > Hiking", 46.9, 55.2),
  e("6003349442622", "interest", "Interests > Hobbies and activities > Outdoor recreation > Camping", 41.2, 48.5),
  e("6100000063352", "interest", "Interests > Technology > Mobile apps", 58.3, 68.6),
  e("6003300187561", "interest", "Interests > Technology > Wearable technology", 21.7, 25.5),
  e("6003176678152", "interest", "Interests > Entertainment > Podcasts", 44.1, 51.9),
  // Behaviors
  e("6071631541183", "behavior", "Behaviors > Purchase behavior > Engaged shoppers", 98.6, 116),
  e("6002714895372", "behavior", "Behaviors > Travel > Frequent travelers", 35.4, 41.6),
  e("6100000071271", "behavior", "Behaviors > Mobile device user > All mobile devices by operating system > iOS devices", 112.7, 132.6),
  e("6004385895772", "behavior", "Behaviors > Mobile device user > All mobile devices by operating system > Android devices", 99.4, 116.9),
  e("6002714898572", "behavior", "Behaviors > Digital activities > Small business owners", 18.9, 22.2),
  e("6015235495383", "behavior", "Behaviors > Digital activities > Facebook Page admins", 42.6, 50.1),
  e("6004386044572", "behavior", "Behaviors > Digital activities > Technology early adopters", 30.6, 36),
  e("6100000079190", "behavior", "Behaviors > Expats > Lived in Mexico (formerly Expats - Mexico)", 6.3, 7.4),
  e("6091658540583", "behavior", "Behaviors > Digital activities > Console gamers", 29.7, 34.9),
  e("6003808923172", "behavior", "Behaviors > Anniversary > Anniversary within 61-90 days", 3.6, 4.2),
  e("6004385886572", "behavior", "Behaviors > Mobile device user > New smartphone and tablet users", 11.2, 13.2),
  // Demographics
  e("6003054185372", "demographic", "Demographics > Life events > Recently moved", 8.8, 10.4),
  e("6012631862383", "demographic", "Demographics > Life events > Newly engaged (6 months)", 2.4, 2.8),
  e("6002714398172", "demographic", "Demographics > Parents > Parents (All)", 66.9, 78.7),
  e("6023080302983", "demographic", "Demographics > Parents > Parents with toddlers (01-02 years)", 5.6, 6.6),
  e("6003064649070", "demographic", "Demographics > Work > Job titles > Office manager", 1.4, 1.65),
  e("6100000087109", "demographic", "Demographics > Work > Industries > Management", 12.9, 15.2),
  e("6012903140983", "demographic", "Demographics > Work > Industries > Business and finance", 9.7, 11.4),
  e("6262428209783", "demographic", "Demographics > Education > Education level > College grad", 74.2, 87.3),
  e("6002714398372", "demographic", "Demographics > Life events > New job", 6.1, 7.2),
];

const BY_ID = new Map(META_TARGETING_CATALOG.map((c) => [c.id, c]));
const BY_NAME = new Map(META_TARGETING_CATALOG.map((c) => [c.name.toLowerCase(), c]));

export function findTargeting(idOrName: string): CatalogEntry | undefined {
  return BY_ID.get(idOrName) ?? BY_NAME.get(idOrName.toLowerCase());
}

/** Search the catalog like the detailed targeting search box. */
export function searchTargeting(q: string, limit = 25): CatalogEntry[] {
  const s = q.trim().toLowerCase();
  if (!s) return META_TARGETING_CATALOG.slice(0, limit);
  return META_TARGETING_CATALOG.filter((c) => c.path.toLowerCase().includes(s))
    .sort((a, b) => Number(b.name.toLowerCase().startsWith(s)) - Number(a.name.toLowerCase().startsWith(s)) || b.sizeUpper - a.sizeUpper)
    .slice(0, limit);
}

/** Country-level reachable adults (18+) on Meta, approximate; cpmMult vs US. */
export const META_COUNTRIES: { code: string; name: string; adults: number; cpmMult: number }[] = [
  { code: "US", name: "United States", adults: 238_000_000, cpmMult: 1 },
  { code: "CA", name: "Canada", adults: 27_600_000, cpmMult: 0.78 },
  { code: "GB", name: "United Kingdom", adults: 44_100_000, cpmMult: 0.86 },
  { code: "AU", name: "Australia", adults: 17_900_000, cpmMult: 0.92 },
  { code: "MX", name: "Mexico", adults: 82_400_000, cpmMult: 0.22 },
];

// US states: approximate adults 18+ reachable on Meta (census 18+ x ~0.9 Meta reach).
const STATES: [string, string, number][] = [
  ["AL", "Alabama", 3.5], ["AK", "Alaska", 0.5], ["AZ", "Arizona", 5.2], ["AR", "Arkansas", 2.1], ["CA", "California", 27.4],
  ["CO", "Colorado", 4.1], ["CT", "Connecticut", 2.6], ["DE", "Delaware", 0.72], ["DC", "District of Columbia", 0.5], ["FL", "Florida", 16.5],
  ["GA", "Georgia", 7.6], ["HI", "Hawaii", 1], ["ID", "Idaho", 1.35], ["IL", "Illinois", 8.8], ["IN", "Indiana", 4.8],
  ["IA", "Iowa", 2.25], ["KS", "Kansas", 2], ["KY", "Kentucky", 3.15], ["LA", "Louisiana", 3.15], ["ME", "Maine", 1],
  ["MD", "Maryland", 4.3], ["MA", "Massachusetts", 5.1], ["MI", "Michigan", 7], ["MN", "Minnesota", 4], ["MS", "Mississippi", 2],
  ["MO", "Missouri", 4.3], ["MT", "Montana", 0.8], ["NE", "Nebraska", 1.35], ["NV", "Nevada", 2.25], ["NH", "New Hampshire", 1],
  ["NJ", "New Jersey", 6.6], ["NM", "New Mexico", 1.45], ["NY", "New York", 14], ["NC", "North Carolina", 7.7], ["ND", "North Dakota", 0.54],
  ["OH", "Ohio", 8.2], ["OK", "Oklahoma", 2.7], ["OR", "Oregon", 3.05], ["PA", "Pennsylvania", 9.3], ["RI", "Rhode Island", 0.8],
  ["SC", "South Carolina", 3.8], ["SD", "South Dakota", 0.63], ["TN", "Tennessee", 5], ["TX", "Texas", 20.6], ["UT", "Utah", 2.25],
  ["VT", "Vermont", 0.47], ["VA", "Virginia", 6.1], ["WA", "Washington", 5.6], ["WV", "West Virginia", 1.25], ["WI", "Wisconsin", 4.1],
  ["WY", "Wyoming", 0.4],
];

export const META_US_REGIONS = STATES.map(([code, name, m]) => ({ country: "US", key: `US-${code}`, name, adults: Math.round(m * M) }));

/** Metro areas used by local fictional brands: adults on Meta within ~25 miles of the center. */
export const META_US_METROS: { key: string; name: string; region: string; adults25mi: number; lat: number; lng: number }[] = [
  { key: "houston", name: "Houston, Texas", region: "US-TX", adults25mi: 4_100_000, lat: 29.76, lng: -95.37 },
  { key: "the_woodlands", name: "The Woodlands, Texas", region: "US-TX", adults25mi: 1_500_000, lat: 30.17, lng: -95.5 },
  { key: "austin", name: "Austin, Texas", region: "US-TX", adults25mi: 1_750_000, lat: 30.27, lng: -97.74 },
  { key: "phoenix", name: "Phoenix, Arizona", region: "US-AZ", adults25mi: 3_200_000, lat: 33.45, lng: -112.07 },
  { key: "charlotte", name: "Charlotte, North Carolina", region: "US-NC", adults25mi: 1_650_000, lat: 35.23, lng: -80.84 },
  { key: "denver", name: "Denver, Colorado", region: "US-CO", adults25mi: 2_300_000, lat: 39.74, lng: -104.99 },
  { key: "chicago", name: "Chicago, Illinois", region: "US-IL", adults25mi: 5_600_000, lat: 41.88, lng: -87.63 },
  { key: "new_york", name: "New York, New York", region: "US-NY", adults25mi: 11_800_000, lat: 40.71, lng: -74.01 },
  { key: "los_angeles", name: "Los Angeles, California", region: "US-CA", adults25mi: 9_400_000, lat: 34.05, lng: -118.24 },
  { key: "atlanta", name: "Atlanta, Georgia", region: "US-GA", adults25mi: 3_300_000, lat: 33.75, lng: -84.39 },
];
