// OWNER: meta-spec. Simulated detailed targeting taxonomy and location catalog.
//
// The real taxonomy has thousands of entries and changes often (Meta removed/consolidated many
// options in 2022, 2025 and 2026). This is a curated, representative subset with realistic paths
// (Interests > Shopping and fashion > ...), using the same top-level categories as Ads Manager's
// "Browse" view. Audience sizes are SIMULATED (US, monthly active people), rounded like Meta's
// ranges. Verified category structure 2026-11 against Ads Manager "Browse" + Marketing API
// Targeting Search (type=adinterest/adTargetingCategory)
// https://developers.facebook.com/docs/marketing-api/audiences/reference/targeting-search
import { META_TARGETING_CATALOG } from "../../market/meta-taxonomy.ts";

export type DetailedTargetingType = "interests" | "behaviors" | "demographics";

export interface DetailedTargetingOption {
  id: string; // 13-digit like real ids, e.g. "6003107902433"
  name: string;
  type: DetailedTargetingType;
  path: string[];
  /** Simulated US audience size (people). */
  sizeUS: number;
  /** Approved for special ad categories (housing/employment/financial). */
  allowedInSpecialAdCategories?: boolean;
  /** Affinity to brand verticals (market/types.ts Brand.vertical); delivery uses it for relevance. */
  verticals?: string[];
}

const o = (id: string, name: string, type: DetailedTargetingType, path: string[], sizeUS: number, verticals: string[] = [], allowedInSpecialAdCategories = false): DetailedTargetingOption => ({
  id, name, type, path, sizeUS, verticals, allowedInSpecialAdCategories,
});

export const DETAILED_TARGETING_OPTIONS: DetailedTargetingOption[] = [
  // Interests > Business and industry
  o("6003402305839", "Business", "interests", ["Interests", "Business and industry"], 128_000_000, ["b2b", "finance"], true),
  o("6003371567474", "Entrepreneurship", "interests", ["Interests", "Business and industry"], 71_000_000, ["b2b", "finance", "education"], true),
  o("6003279598823", "Small business", "interests", ["Interests", "Business and industry"], 64_000_000, ["b2b", "finance", "home_services"], true),
  o("6003127206524", "Digital marketing", "interests", ["Interests", "Business and industry", "Advertising"], 39_000_000, ["b2b", "saas"], true),
  o("6003020834693", "Real estate", "interests", ["Interests", "Business and industry"], 58_000_000, ["real_estate", "finance"], true),
  o("6002839660079", "Personal finance", "interests", ["Interests", "Business and industry", "Banking"], 44_000_000, ["finance"], true),
  o("6003107902433", "Investment", "interests", ["Interests", "Business and industry", "Banking"], 49_000_000, ["finance"], true),
  o("6003384248805", "Software", "interests", ["Interests", "Technology", "Computers"], 52_000_000, ["saas", "b2b"], true),
  o("6003139266461", "Construction", "interests", ["Interests", "Business and industry"], 37_000_000, ["home_services"], true),
  o("6003012317397", "Nursing", "interests", ["Interests", "Business and industry"], 21_000_000, ["health", "education"], true),
  // Interests > Entertainment
  o("6003349442621", "Movies", "interests", ["Interests", "Entertainment"], 190_000_000, ["entertainment"]),
  o("6003020834694", "Music", "interests", ["Interests", "Entertainment"], 205_000_000, ["entertainment"]),
  o("6003940339466", "Video games", "interests", ["Interests", "Entertainment", "Games"], 120_000_000, ["gaming", "entertainment"]),
  o("6003012461997", "Live events", "interests", ["Interests", "Entertainment"], 74_000_000, ["entertainment", "travel"]),
  o("6003176678152", "Podcasts", "interests", ["Interests", "Entertainment"], 41_000_000, ["entertainment", "education"]),
  o("6003247790075", "Reading", "interests", ["Interests", "Entertainment"], 110_000_000, ["education"]),
  // Interests > Family and relationships
  o("6002991239659", "Parenting", "interests", ["Interests", "Family and relationships"], 92_000_000, ["kids", "home", "health"]),
  o("6003097878817", "Motherhood", "interests", ["Interests", "Family and relationships"], 61_000_000, ["kids", "beauty", "home"]),
  o("6003101323797", "Weddings", "interests", ["Interests", "Family and relationships"], 48_000_000, ["jewelry", "fashion", "events"]),
  o("6003346592981", "Dating", "interests", ["Interests", "Family and relationships"], 39_000_000, ["apps"]),
  // Interests > Fitness and wellness
  o("6003277229526", "Physical fitness", "interests", ["Interests", "Fitness and wellness"], 140_000_000, ["fitness", "supplements", "apparel"]),
  o("6003305411689", "Yoga", "interests", ["Interests", "Fitness and wellness"], 66_000_000, ["fitness", "apparel", "wellness"]),
  o("6003648059946", "Running", "interests", ["Interests", "Fitness and wellness"], 58_000_000, ["fitness", "apparel"]),
  o("6003382102565", "Nutrition", "interests", ["Interests", "Fitness and wellness"], 77_000_000, ["supplements", "food", "wellness"]),
  o("6003195554098", "Weight training", "interests", ["Interests", "Fitness and wellness"], 47_000_000, ["fitness", "supplements"]),
  o("6003384912200", "Meditation", "interests", ["Interests", "Fitness and wellness"], 38_000_000, ["wellness", "apps"]),
  o("6003659420716", "Dieting", "interests", ["Interests", "Fitness and wellness"], 52_000_000, ["supplements", "food", "wellness"]),
  // Interests > Food and drink
  o("6003134986700", "Cooking", "interests", ["Interests", "Food and drink"], 150_000_000, ["food", "home"]),
  o("6003030029655", "Coffee", "interests", ["Interests", "Food and drink", "Beverages"], 96_000_000, ["food", "beverage"]),
  o("6003012317398", "Tea", "interests", ["Interests", "Food and drink", "Beverages"], 54_000_000, ["food", "beverage", "wellness"]),
  o("6003295028191", "Organic food", "interests", ["Interests", "Food and drink"], 46_000_000, ["food", "wellness", "supplements"]),
  o("6003318929546", "Restaurants", "interests", ["Interests", "Food and drink"], 125_000_000, ["restaurant", "local"]),
  o("6003641846820", "Veganism", "interests", ["Interests", "Food and drink"], 27_000_000, ["food", "beauty", "wellness"]),
  o("6003436950259", "Wine", "interests", ["Interests", "Food and drink", "Alcoholic beverages"], 63_000_000, ["beverage"]),
  o("6003146718552", "Baking", "interests", ["Interests", "Food and drink"], 58_000_000, ["food", "home"]),
  // Interests > Hobbies and activities
  o("6003384248806", "Gardening", "interests", ["Interests", "Hobbies and activities", "Home and garden"], 79_000_000, ["home", "garden"]),
  o("6003176101552", "Do it yourself (DIY)", "interests", ["Interests", "Hobbies and activities", "Home and garden"], 68_000_000, ["home", "home_services", "tools"]),
  o("6003213624217", "Home improvement", "interests", ["Interests", "Hobbies and activities", "Home and garden"], 61_000_000, ["home", "home_services", "tools", "real_estate"]),
  o("6003384912201", "Interior design", "interests", ["Interests", "Hobbies and activities", "Home and garden"], 72_000_000, ["home", "furniture"]),
  o("6003252179711", "Pets", "interests", ["Interests", "Hobbies and activities", "Pets"], 135_000_000, ["pets"]),
  o("6003332344237", "Dogs", "interests", ["Interests", "Hobbies and activities", "Pets"], 112_000_000, ["pets"]),
  o("6003139266462", "Cats", "interests", ["Interests", "Hobbies and activities", "Pets"], 74_000_000, ["pets"]),
  o("6003107902434", "Aquariums", "interests", ["Interests", "Hobbies and activities", "Pets"], 12_000_000, ["pets"]),
  o("6003012461998", "Photography", "interests", ["Interests", "Hobbies and activities", "Arts and music"], 96_000_000, ["electronics", "education"]),
  o("6003020834695", "Crafts", "interests", ["Interests", "Hobbies and activities", "Arts and music"], 64_000_000, ["home", "kids"]),
  o("6003371567475", "3D printing", "interests", ["Interests", "Hobbies and activities"], 9_000_000, ["electronics", "tools"]),
  o("6003349442622", "Camping", "interests", ["Interests", "Hobbies and activities", "Outdoor recreation"], 59_000_000, ["outdoor", "travel"]),
  o("6003402305840", "Hiking", "interests", ["Interests", "Hobbies and activities", "Outdoor recreation"], 66_000_000, ["outdoor", "apparel", "travel"]),
  o("6003279598824", "Fishing", "interests", ["Interests", "Hobbies and activities", "Outdoor recreation"], 52_000_000, ["outdoor"]),
  o("6003012317399", "Grilling", "interests", ["Interests", "Food and drink"], 33_000_000, ["food", "outdoor", "home"]),
  o("6003020834696", "Travel", "interests", ["Interests", "Hobbies and activities", "Travel"], 220_000_000, ["travel"], true),
  o("6003127206525", "Beaches", "interests", ["Interests", "Hobbies and activities", "Travel"], 96_000_000, ["travel"]),
  o("6003940339467", "Air travel", "interests", ["Interests", "Hobbies and activities", "Travel"], 72_000_000, ["travel"]),
  // Interests > Shopping and fashion
  o("6003346592982", "Online shopping", "interests", ["Interests", "Shopping and fashion", "Shopping"], 210_000_000, ["ecommerce", "fashion", "beauty"]),
  o("6003247790076", "Fashion accessories", "interests", ["Interests", "Shopping and fashion"], 88_000_000, ["fashion", "jewelry"]),
  o("6003176678153", "Jewelry", "interests", ["Interests", "Shopping and fashion", "Fashion accessories"], 66_000_000, ["jewelry", "fashion"]),
  o("6003101323798", "Clothing", "interests", ["Interests", "Shopping and fashion"], 160_000_000, ["fashion", "apparel"]),
  o("6003097878818", "Shoes", "interests", ["Interests", "Shopping and fashion", "Clothing"], 98_000_000, ["fashion", "apparel"]),
  o("6002991239660", "Beauty", "interests", ["Interests", "Shopping and fashion"], 145_000_000, ["beauty"]),
  o("6003277229527", "Cosmetics", "interests", ["Interests", "Shopping and fashion", "Beauty"], 99_000_000, ["beauty"]),
  o("6003305411690", "Skin care", "interests", ["Interests", "Shopping and fashion", "Beauty"], 81_000_000, ["beauty", "wellness"]),
  o("6003648059947", "Luxury goods", "interests", ["Interests", "Shopping and fashion"], 51_000_000, ["jewelry", "fashion"]),
  o("6003382102566", "Coupons", "interests", ["Interests", "Shopping and fashion", "Shopping"], 61_000_000, ["ecommerce", "food"]),
  o("6003195554099", "Toys", "interests", ["Interests", "Shopping and fashion"], 57_000_000, ["kids"]),
  // Interests > Sports and outdoors
  o("6003384912202", "American football", "interests", ["Interests", "Sports and outdoors", "Sports"], 82_000_000, ["sports", "entertainment"]),
  o("6003659420717", "Basketball", "interests", ["Interests", "Sports and outdoors", "Sports"], 79_000_000, ["sports", "apparel"]),
  o("6003134986701", "Golf", "interests", ["Interests", "Sports and outdoors", "Sports"], 34_000_000, ["sports", "apparel", "travel"]),
  o("6003030029656", "Soccer", "interests", ["Interests", "Sports and outdoors", "Sports"], 71_000_000, ["sports"]),
  o("6003012317400", "Cycling", "interests", ["Interests", "Sports and outdoors"], 39_000_000, ["sports", "fitness", "outdoor"]),
  // Interests > Technology
  o("6003295028192", "Consumer electronics", "interests", ["Interests", "Technology"], 118_000_000, ["electronics"], true),
  o("6003318929547", "Smartphones", "interests", ["Interests", "Technology", "Consumer electronics"], 132_000_000, ["electronics", "apps"]),
  o("6003641846821", "Computers", "interests", ["Interests", "Technology"], 106_000_000, ["electronics", "saas"], true),
  o("6003436950260", "Artificial intelligence", "interests", ["Interests", "Technology"], 34_000_000, ["saas", "b2b", "education"], true),
  o("6003146718553", "Cybersecurity", "interests", ["Interests", "Technology"], 14_000_000, ["saas", "b2b"], true),
  // Interests > Education
  o("6003384248807", "Online learning", "interests", ["Interests", "Education"], 44_000_000, ["education", "saas"], true),
  o("6003176101553", "Higher education", "interests", ["Interests", "Education"], 62_000_000, ["education"], true),
  // Interests > Vehicles
  o("6003213624218", "Cars", "interests", ["Interests", "Hobbies and activities", "Vehicles"], 104_000_000, ["auto"]),
  o("6003252179712", "Electric vehicles", "interests", ["Interests", "Hobbies and activities", "Vehicles"], 23_000_000, ["auto", "electronics"]),
  // Behaviors
  o("6071631541183", "Engaged shoppers", "behaviors", ["Behaviors", "Purchase behavior"], 120_000_000, ["ecommerce", "fashion", "beauty", "home"]),
  o("6002714895372", "Frequent travelers", "behaviors", ["Behaviors", "Travel"], 55_000_000, ["travel"]),
  o("6008261969983", "Returned from travels 1 week ago", "behaviors", ["Behaviors", "Travel"], 6_000_000, ["travel"]),
  o("6002714898572", "Small business owners", "behaviors", ["Behaviors", "Digital activities"], 34_000_000, ["b2b", "saas", "finance"]),
  o("6015235495383", "Facebook Page admins", "behaviors", ["Behaviors", "Digital activities"], 41_000_000, ["b2b", "saas"]),
  o("6004386044572", "Technology early adopters", "behaviors", ["Behaviors", "Consumer classification"], 22_000_000, ["electronics", "apps", "saas"]),
  o("6017253486583", "Facebook access (mobile): smartphones and tablets", "behaviors", ["Behaviors", "Mobile device user"], 230_000_000, []),
  o("6004385886572", "New smartphone and tablet users", "behaviors", ["Behaviors", "Mobile device user"], 18_000_000, ["electronics", "apps"]),
  o("6091658540583", "Console gamers", "behaviors", ["Behaviors", "Digital activities"], 31_000_000, ["gaming"]),
  o("6203619967383", "Lived in United States (formerly Expats)", "behaviors", ["Behaviors", "Expats"], 9_000_000, ["travel"]),
  // Demographics
  o("6002714398172", "Parents (All)", "demographics", ["Demographics", "Parents"], 98_000_000, ["kids", "home"]),
  o("6023005458383", "New parents (0-12 months)", "demographics", ["Demographics", "Parents"], 6_000_000, ["kids", "home", "wellness"]),
  o("6023080302983", "Parents with toddlers (01-02 years)", "demographics", ["Demographics", "Parents"], 9_000_000, ["kids"]),
  o("6012631862383", "Newly engaged (6 months)", "demographics", ["Demographics", "Relationship", "Life events"], 4_000_000, ["jewelry", "events"]),
  o("6003054185372", "Recently moved", "demographics", ["Demographics", "Life events"], 11_000_000, ["home", "furniture", "home_services"]),
  o("6017476616183", "College grads", "demographics", ["Demographics", "Education"], 79_000_000, ["education"]),
  o("6008888954983", "Homeowners", "demographics", ["Demographics", "Home"], 85_000_000, ["home", "home_services", "garden"]),
  o("6262428231783", "Job title: Managers", "demographics", ["Demographics", "Work", "Job titles"], 16_000_000, ["b2b", "saas"]),
  o("6262428248783", "Industry: Health care and medical services", "demographics", ["Demographics", "Work", "Industries"], 13_000_000, ["health"]),
  o("6011390261383", "Upcoming birthday", "demographics", ["Demographics", "Life events", "Birthday"], 12_000_000, ["gifts", "food", "jewelry"]),
];

// Market taxonomy bridge (integration): every brand's interests/behaviors come from the market
// team's META_TARGETING_CATALOG. Options missing here are appended (same id, name and path) so a
// brand's own interests are valid targeting; ids for options already listed under another id
// resolve through DETAILED_TARGETING_ALIASES.
const KIND_TO_TYPE: Record<string, DetailedTargetingType> = { interest: "interests", behavior: "behaviors", demographic: "demographics" };
const SPEC_BY_NAME = new Map(DETAILED_TARGETING_OPTIONS.map((x) => [x.name.toLowerCase(), x]));
const SPEC_IDS = new Set(DETAILED_TARGETING_OPTIONS.map((x) => x.id));
/** Market catalog id -> spec option id, for options listed under different ids. */
export const DETAILED_TARGETING_ALIASES: Record<string, string> = {};
for (const m of META_TARGETING_CATALOG) {
  if (SPEC_IDS.has(m.id)) continue;
  const same = SPEC_BY_NAME.get(m.name.toLowerCase());
  if (same) {
    DETAILED_TARGETING_ALIASES[m.id] = same.id;
    continue;
  }
  const path = m.path.split(" > ");
  DETAILED_TARGETING_OPTIONS.push(o(m.id, m.name, KIND_TO_TYPE[m.kind] ?? "interests", path.slice(0, -1).length ? path.slice(0, -1) : [path[0]!], Math.round((m.sizeLower + m.sizeUpper) / 2)));
  SPEC_IDS.add(m.id);
}

/** Look up a detailed targeting option by id (accepts market taxonomy ids via aliases). */
export function findDetailedTargetingOption(id: string): DetailedTargetingOption | undefined {
  const real = DETAILED_TARGETING_ALIASES[id] ?? id;
  return DETAILED_TARGETING_OPTIONS.find((x) => x.id === real);
}

export interface MetaLocationOption {
  key: string; // "US", "US-TX", "city:2420379"
  name: string;
  type: "country" | "region" | "city" | "zip" | "dma";
  countryCode: string;
  /** Simulated population of Meta users (monthly active people). */
  population: number;
  /** For cities: lat/lng used for radius targeting. */
  lat?: number;
  lng?: number;
  /** Simulated CPM index vs the US average (1 = US average). */
  cpmIndex: number;
  /** EU member state (DSA beneficiary/payer, political ads restriction). */
  eu?: boolean;
}

const c = (key: string, name: string, population: number, cpmIndex: number, eu = false): MetaLocationOption => ({ key, name, type: "country", countryCode: key, population, cpmIndex, eu });

export const COUNTRIES: MetaLocationOption[] = [
  c("US", "United States", 260_000_000, 1),
  c("CA", "Canada", 31_000_000, 0.82),
  c("GB", "United Kingdom", 50_000_000, 0.78),
  c("AU", "Australia", 20_000_000, 0.86),
  c("NZ", "New Zealand", 3_800_000, 0.7),
  c("IE", "Ireland", 3_900_000, 0.66, true),
  c("DE", "Germany", 38_000_000, 0.62, true),
  c("FR", "France", 40_000_000, 0.55, true),
  c("ES", "Spain", 30_000_000, 0.42, true),
  c("IT", "Italy", 35_000_000, 0.4, true),
  c("NL", "Netherlands", 11_000_000, 0.6, true),
  c("SE", "Sweden", 7_500_000, 0.58, true),
  c("PL", "Poland", 22_000_000, 0.25, true),
  c("CH", "Switzerland", 5_500_000, 0.75),
  c("MX", "Mexico", 92_000_000, 0.18),
  c("BR", "Brazil", 140_000_000, 0.16),
  c("AR", "Argentina", 30_000_000, 0.12),
  c("CO", "Colombia", 38_000_000, 0.1),
  c("IN", "India", 380_000_000, 0.06),
  c("PH", "Philippines", 88_000_000, 0.07),
  c("ID", "Indonesia", 120_000_000, 0.07),
  c("JP", "Japan", 26_000_000, 0.7),
  c("KR", "South Korea", 14_000_000, 0.6),
  c("SG", "Singapore", 4_800_000, 0.62),
  c("AE", "United Arab Emirates", 9_000_000, 0.5),
  c("ZA", "South Africa", 27_000_000, 0.18),
  c("NG", "Nigeria", 40_000_000, 0.05),
];

const US_STATES: Array<[string, string, number]> = [
  ["AL", "Alabama", 3.6], ["AK", "Alaska", 0.5], ["AZ", "Arizona", 5.3], ["AR", "Arkansas", 2.2], ["CA", "California", 29.5],
  ["CO", "Colorado", 4.4], ["CT", "Connecticut", 2.7], ["DE", "Delaware", 0.7], ["FL", "Florida", 16.5], ["GA", "Georgia", 8.1],
  ["HI", "Hawaii", 1.0], ["ID", "Idaho", 1.4], ["IL", "Illinois", 9.4], ["IN", "Indiana", 4.9], ["IA", "Iowa", 2.3],
  ["KS", "Kansas", 2.1], ["KY", "Kentucky", 3.3], ["LA", "Louisiana", 3.4], ["ME", "Maine", 1.0], ["MD", "Maryland", 4.6],
  ["MA", "Massachusetts", 5.3], ["MI", "Michigan", 7.4], ["MN", "Minnesota", 4.2], ["MS", "Mississippi", 2.1], ["MO", "Missouri", 4.5],
  ["MT", "Montana", 0.8], ["NE", "Nebraska", 1.4], ["NV", "Nevada", 2.4], ["NH", "New Hampshire", 1.0], ["NJ", "New Jersey", 6.9],
  ["NM", "New Mexico", 1.5], ["NY", "New York", 14.8], ["NC", "North Carolina", 8.1], ["ND", "North Dakota", 0.5], ["OH", "Ohio", 8.6],
  ["OK", "Oklahoma", 2.9], ["OR", "Oregon", 3.2], ["PA", "Pennsylvania", 9.6], ["RI", "Rhode Island", 0.8], ["SC", "South Carolina", 4.0],
  ["SD", "South Dakota", 0.6], ["TN", "Tennessee", 5.3], ["TX", "Texas", 22.8], ["UT", "Utah", 2.5], ["VT", "Vermont", 0.4],
  ["VA", "Virginia", 6.4], ["WA", "Washington", 5.9], ["WV", "West Virginia", 1.3], ["WI", "Wisconsin", 4.4], ["WY", "Wyoming", 0.4],
  ["DC", "District of Columbia", 0.6],
];

export const US_REGIONS: MetaLocationOption[] = US_STATES.map(([code, name, millions]) => ({
  key: `US-${code}`,
  name,
  type: "region",
  countryCode: "US",
  population: Math.round(millions * 1_000_000),
  cpmIndex: ["CA", "NY", "MA", "WA", "DC", "NJ", "CT"].includes(code) ? 1.15 : ["MS", "WV", "AR", "AL", "KY"].includes(code) ? 0.85 : 1,
}));

const city = (id: string, name: string, region: string, population: number, lat: number, lng: number, cpmIndex = 1.05): MetaLocationOption => ({
  key: `city:${id}`, name: `${name}, ${region}`, type: "city", countryCode: "US", population, lat, lng, cpmIndex,
});

export const US_CITIES: MetaLocationOption[] = [
  city("2490299", "New York", "New York", 6_800_000, 40.7128, -74.006, 1.3),
  city("2420379", "Los Angeles", "California", 3_100_000, 34.0522, -118.2437, 1.25),
  city("2438866", "Chicago", "Illinois", 2_200_000, 41.8781, -87.6298, 1.15),
  city("2424766", "Houston", "Texas", 1_900_000, 29.7604, -95.3698, 1.05),
  city("2471217", "Phoenix", "Arizona", 1_300_000, 33.4484, -112.074),
  city("2471390", "Philadelphia", "Pennsylvania", 1_250_000, 39.9526, -75.1652, 1.1),
  city("2487796", "San Antonio", "Texas", 1_150_000, 29.4241, -98.4936, 0.98),
  city("2487889", "San Diego", "California", 1_100_000, 32.7157, -117.1611, 1.15),
  city("2388929", "Dallas", "Texas", 1_050_000, 32.7767, -96.797, 1.08),
  city("2357536", "Austin", "Texas", 800_000, 30.2672, -97.7431, 1.12),
  city("2428344", "Jacksonville", "Florida", 700_000, 30.3322, -81.6557, 0.97),
  city("2487956", "San Francisco", "California", 700_000, 37.7749, -122.4194, 1.4),
  city("2383660", "Columbus", "Ohio", 720_000, 39.9612, -82.9988, 0.98),
  city("2378426", "Charlotte", "North Carolina", 700_000, 35.2271, -80.8431, 1.0),
  city("2490383", "Seattle", "Washington", 600_000, 47.6062, -122.3321, 1.25),
  city("2391279", "Denver", "Colorado", 580_000, 39.7392, -104.9903, 1.1),
  city("2514815", "Washington", "District of Columbia", 550_000, 38.9072, -77.0369, 1.3),
  city("2367105", "Boston", "Massachusetts", 530_000, 42.3601, -71.0589, 1.3),
  city("2457170", "Nashville", "Tennessee", 560_000, 36.1627, -86.7816, 1.02),
  city("2436704", "Las Vegas", "Nevada", 520_000, 36.1699, -115.1398, 1.0),
  city("2475687", "Portland", "Oregon", 500_000, 45.5152, -122.6784, 1.08),
  city("2450022", "Miami", "Florida", 380_000, 25.7617, -80.1918, 1.2),
  city("2357024", "Atlanta", "Georgia", 420_000, 33.749, -84.388, 1.12),
  city("2452078", "Minneapolis", "Minnesota", 360_000, 44.9778, -93.265, 1.05),
  city("2391585", "Detroit", "Michigan", 480_000, 42.3314, -83.0458, 0.95),
  city("2513974", "The Woodlands", "Texas", 90_000, 30.1658, -95.4613, 1.05),
  city("2512381", "Tomball", "Texas", 25_000, 30.0972, -95.6161, 1.0),
  city("2466256", "Orlando", "Florida", 260_000, 28.5383, -81.3792, 1.02),
  city("2442047", "Kansas City", "Missouri", 400_000, 39.0997, -94.5786, 0.97),
  city("2477058", "Raleigh", "North Carolina", 380_000, 35.7796, -78.6382, 1.0),
];

export const ALL_LOCATIONS: MetaLocationOption[] = [...COUNTRIES, ...US_REGIONS, ...US_CITIES];

export const META_LANGUAGES = [
  { key: 6, name: "English (US)" }, { key: 24, name: "English (UK)" }, { key: 1001, name: "English (All)" },
  { key: 23, name: "Spanish" }, { key: 7, name: "Spanish (Spain)" }, { key: 9, name: "French (France)" },
  { key: 5, name: "German" }, { key: 10, name: "Italian" }, { key: 16, name: "Portuguese (Brazil)" },
  { key: 31, name: "Portuguese (Portugal)" }, { key: 11, name: "Japanese" }, { key: 12, name: "Korean" },
  { key: 1002, name: "Chinese (All)" }, { key: 46, name: "Vietnamese" }, { key: 28, name: "Arabic" },
  { key: 41, name: "Hindi" }, { key: 44, name: "Tagalog" }, { key: 14, name: "Dutch" },
] as const;
