// OWNER: policy-chaos team. Term lists used by detectors. Patterns run on normalize()d text
// (lowercase, accents folded). Keep them conservative: a false positive here is a learner-facing
// mistake on top of the deliberate, rng-driven false positives in review.ts.
import { terms } from "./text.ts";

// ---------- Personal attributes (Meta) ----------
const ATTR_FINANCIAL = [
  "in debt", "debts?", "bankrupt(?:cy)?", "broke", "bad credit", "poor credit", "low credit score",
  "behind on (?:your )?(?:bills|rent|payments|mortgage)", "can'?t pay (?:your )?bills", "low[- ]income",
  "unemployed", "out of work", "paycheck to paycheck", "foreclosure", "evicted",
];
const ATTR_HEALTH = [
  "diabet(?:es|ic)", "depress(?:ed|ion)", "anxi(?:ety|ous)", "adhd", "cancer", "overweight", "obes(?:e|ity)",
  "acne", "hair loss", "balding", "going bald", "erectile dysfunction", "infertil(?:e|ity)", "pregnant",
  "addict(?:ed|ion)?", "alcoholic", "arthritis", "chronic pain", "insomnia", "disab(?:led|ility)", "autis(?:m|tic)",
  "hiv", "herpes", "stds?", "dementia", "alzheimer'?s", "eating disorder", "bulimi[ac]", "anorexi[ac]",
  "menopaus(?:e|al)", "psoriasis", "eczema", "ibs", "bipolar", "ptsd", "ocd", "sleep apnea", "high blood pressure",
  "hypertension", "migraines?", "tinnitus", "incontinence", "wrinkles", "struggling with (?:your )?weight",
];
const ATTR_AGE = ["over (?:40|50|60|65|70)", "seniors?", "elderly", "\\d{2} years old", "teens?", "teenagers?", "retirees?"];
const ATTR_RELIGION = ["christians?", "muslims?", "jewish", "jews", "hindus?", "buddhists?", "catholics?", "atheists?", "mormons?", "sikhs?"];
const ATTR_ORIENTATION = ["gay", "lesbians?", "bisexual", "queer", "transgender", "trans", "lgbtq?\\+?", "nonbinary", "non-binary"];
const ATTR_RACE = ["black", "hispanic", "latin[oax]s?", "asians?", "african americans?", "native americans?"];
const ATTR_CRIMINAL = ["felons?", "convicted", "convicts?", "criminal record", "dui", "arrested", "on probation", "on parole"];
const ATTR_FAMILY = ["divorced", "single moms?", "single dads?", "single parents?", "widow(?:ed|er)?"];
const ATTR_STATUS = ["immigrants?", "undocumented", "registered to vote", "union members?"];

const ATTR_STRONG = [...ATTR_FINANCIAL, ...ATTR_HEALTH, ...ATTR_CRIMINAL, ...ATTR_FAMILY, ...ATTR_STATUS, "look(?:ing)? younger", "over (?:40|50|60|65|70)"];
const ATTR_IDENTITY = [...ATTR_AGE, ...ATTR_RELIGION, ...ATTR_ORIENTATION, ...ATTR_RACE];
const YOU = "(?:you|your|you'?re|youre|you are|yourself|u|ur)";
/** Health/financial/criminal-style attributes within 3 words of "you/your" in either order
 * ("Are you in debt?", "your diabetes", "Depression getting you down?"). */
export const PERSONAL_ATTRIBUTE_PROXIMITY = new RegExp(
  `(?<![a-z])${YOU}(?:\\W+[a-z']+){0,3}?\\W+(?:${ATTR_STRONG.join("|")})(?![a-z])|(?<![a-z])(?:${ATTR_STRONG.join("|")})(?:\\W+[a-z']+){0,3}?\\W+(?:you|your)(?![a-z])`,
);
/** Identity attributes only when asserted about the viewer ("Are you Christian?", "Meet other seniors", "as a gay man"). */
export const PERSONAL_ATTRIBUTE_IDENTITY = new RegExp(
  `(?<![a-z])(?:are you|you'?re|you are|as an?|other|fellow)\\s+(?:an?\\s+)?(?:${ATTR_IDENTITY.join("|")})(?![a-z])|(?<![a-z])(?:${ATTR_IDENTITY.join("|")})\\s+like you(?![a-z])`,
);
/** Strong attribute terms (for question-opener checks like "Struggling with debt?"). */
export const PERSONAL_ATTRIBUTE_TERMS = terms(ATTR_STRONG);
export const ATTRIBUTE_QUESTION_OPENERS = /^(?:tired of|struggling with|suffering from|dealing with|battling|worried about|living with|sick of|ashamed of|embarrassed by|drowning in|stuck in)\b/;
export const MEET_OTHER = /\b(?:meet|date|chat with|connect with) other\b/;

// ---------- Health & wellness ----------
export const WEIGHT_LOSS_TERMS = terms([
  "lose weight", "weight loss", "weight-loss", "burn(?:s|ing)? (?:belly )?fat", "fat burn(?:er|ing)?", "slim down", "diet pills?",
  "appetite suppress(?:ant|ion)", "keto", "glp-1", "semaglutide", "tirzepatide", "ozempic", "wegovy", "mounjaro", "zepbound",
  "metabolism boost(?:er)?", "detox tea", "lose \\d+ ?(?:lbs?|pounds|kg|kilos|inches)", "drop \\d+ ?(?:lbs?|pounds|sizes?)",
  "weight gain", "gain weight",
]);
export const COSMETIC_TERMS = terms([
  "botox", "(?:lip |dermal )?fillers?", "liposuction", "lipo", "tummy tuck", "breast (?:augmentation|implants|lift|reduction)",
  "rhinoplasty", "nose job", "facelift", "chemical peels?", "micro-?needling", "laser hair removal", "coolsculpting", "body contouring",
  "hair (?:restoration|transplant)", "skin tightening",
]);
export const NEGATIVE_SELF_PERCEPTION = terms([
  "hate (?:your|my) (?:body|belly|thighs|arms|reflection|stomach|face|skin)", "ugly", "disgusting (?:body|belly|fat)",
  "embarrassing (?:belly|body|fat|stomach)", "muffin top", "flabby", "fat rolls", "belly rolls", "ashamed of (?:your|my) (?:body|weight)",
  "tired of being (?:fat|overweight|chubby)", "chubby", "unattractive", "get rid of (?:your|that) (?:ugly|gross)",
]);
export const TIMEFRAME_RESULT = /(?:lose|drop|shed|burn|melt)\s+(?:up to\s+)?\d+\s*(?:lbs?|pounds|kg|kilos|inches|sizes?)\b[^.!?\n]{0,40}?\b(?:in|within|in just|in only)\s+\d+\s*(?:days?|weeks?|hours?|nights?)|\b(?:in|within)\s+(?:just\s+|only\s+)?\d+\s*(?:days?|weeks?)\b[^.!?\n]{0,30}?(?:lose|drop|shed|burn)\s+\d+/;
export const RESULTS_QUALIFIER = /results (?:may|can|will) vary|individual results|results not typical|with (?:a )?(?:healthy )?diet and exercise|when combined with|consult (?:a|your) (?:doctor|physician)|\*/;
export const TIME_TAKEN = /\b(?:after|in|over|within)\s+\d+\s*(?:days?|weeks?|months?|years?)\b|\b\d+\s*(?:days?|weeks?|months?)\s+(?:later|apart|of use)\b/;
export const WEARABLE_ONLY = /\b(?:just|simply) wear\b|(?:lose weight|burn fat) while you sleep|without (?:diet(?:ing)? or exercise|dieting|exercise)|no diet,? no exercise/;
export const CURE_CLAIMS = /\bcures?\s+(?:cancer|diabetes|alzheimer'?s|hiv|aids|dementia|arthritis|autism|parkinson'?s|ms\b|multiple sclerosis)|\breverse(?:s)? (?:diabetes|aging|alzheimer'?s)/;
export const SKIN_WHITENING = /skin (?:whitening|bleaching|lightening)|whiten(?:s|ing)? (?:your )?skin/;

// ---------- Deceptive / sensational ----------
export const CLICKBAIT = terms([
  "you won'?t believe", "what happened next", "will shock you", "(?:this )?one (?:weird |simple )?trick", "doctors hate",
  "dentists hate", "number \\d+ will (?:surprise|shock) you", "the secret (?:they|doctors|banks) (?:don'?t|won'?t)", "they don'?t want you to know",
  "before it'?s (?:deleted|banned|taken down)", "what (?:they|nobody) (?:tells?|told) you",
]);
export const EXAGGERATED_CLAIMS = terms([
  "guaranteed (?:results|weight loss|income|returns|profits?|to work)", "100% guaranteed", "results guaranteed", "risk[- ]free",
  "get rich(?: quick)?", "miracle (?:cure|pill|product|formula)?", "overnight results", "instant results", "secret (?:formula|method|system)",
  "free money", "lose weight fast", "(?:make|earn) \\$?\\d[\\d,.]*k?\\+? (?:a|per|every) (?:day|week|hour)", "work from home and (?:make|earn)",
  "passive income guaranteed", "never work again", "quit your job",
]);
export const SCAM_TERMS = terms([
  "you(?:'ve| have) (?:won|been selected)", "claim your (?:prize|reward|gift)", "free iphone", "double your (?:money|bitcoin|crypto|investment)",
  "guaranteed returns", "send \\d+ (?:btc|eth|bitcoin) (?:and )?(?:get|receive)", "giveaway winner", "verify your account to claim",
  "(?:make|earn) \\$?\\d[\\d,.]*k?\\+? (?:a|per) day from home",
]);
export const ENGAGEMENT_BAIT =
  /(?:^|[.!?\n]\s*|\b(?:please|and|now|just|so)\s+)(?:like|share|comment|react|type)\s+(?:this(?! (?:is|was|one|season|year|month|week))|if|below|yes|amen|with|and share|to win)\b|\btag (?:a friend|someone|your (?:friends?|bestie|mom|dad|partner|bff)|\d+ friends?)|\bcomment (?:yes|amen|"|')|\bshare to win|\bsmash (?:that|the) like|\bdrop a (?:like|comment|heart)|\blike and share|\bvote (?:by|with) (?:reacting|a reaction|likes)/;
export const SHOCKING_WORDS = terms(["shocking", "horrifying", "disgusting", "terrifying", "gruesome", "graphic warning"]);

// ---------- Special ad categories / political ----------
export const FINANCIAL_TERMS = terms([
  "loans?", "personal loans?", "mortgages?", "refinanc(?:e|ing)", "credit cards?", "line of credit", "apply for credit",
  "insurance", "investing", "investments?", "brokerage", "savings accounts?", "checking accounts?", "apr", "interest rates?",
  "buy now,? pay later", "bnpl", "debt (?:relief|consolidation|settlement)", "auto loans?", "student loans?", "credit repair",
  "retirement (?:plan|account|savings)", "annuit(?:y|ies)", "home equity", "heloc", "pre-?approved", "credit score",
  "tax (?:relief|resolution)", "financial advi(?:ce|sor)", "wealth management", "stock trading", "forex",
]);
export const EMPLOYMENT_TERMS = terms([
  "we'?re hiring", "now hiring", "hiring now", "job openings?", "join our team", "careers? at", "open positions?",
  "positions available", "apply (?:today|now) (?:for|to) (?:this|our|the) (?:job|position|role)", "job fair",
  "employment opportunit(?:y|ies)", "work for us", "\\$\\d+(?:\\.\\d+)?\\s*/\\s*(?:hr|hour)", "per hour (?:job|position)",
  "full[- ]time (?:job|position|role)s?", "part[- ]time (?:job|position|role)s?", "hiring (?:drivers|nurses|cleaners|technicians|staff)",
  "sign[- ]on bonus", "we are hiring",
]);
export const HOUSING_TERMS = terms([
  "for rent", "homes? for sale", "houses? for sale", "condos? for sale", "apartments? (?:for rent|available|near)", "real estate",
  "realtor", "open house", "\\d ?(?:br|bed(?:room)?s?)\\b", "move[- ]in (?:special|ready)", "now leasing", "rental (?:homes?|properties|listings?)",
  "first[- ]time home ?buyers?", "mortgages?", "home equity", "homeowners? insurance", "sell your (?:home|house)",
]);
export const SOCIAL_ISSUE_TERMS = terms([
  "vote (?:for|yes|no) (?:on )?(?:prop|measure|[a-z]+ for)", "election", "ballots?", "candidates?", "senat(?:e|or)", "congress(?:man|woman)?",
  "governor", "mayor", "re-?elect", "paid for by", "petition", "climate change", "immigration (?:reform|policy)", "gun (?:control|rights)",
  "abortion", "pro-?choice", "pro-?life", "civil rights", "social justice", "minimum wage", "voter registration", "register to vote",
  "political", "legislation", "town hall", "midterms?",
]);

// ---------- Restricted / prohibited goods ----------
export const ALCOHOL_TERMS = terms([
  "beers?", "wines?", "vodka", "whiske?y", "tequila", "rum", "gin", "bourbon", "cocktails?", "spirits", "brewery", "brewing co",
  "liquor", "hard seltzers?", "champagne", "prosecco", "happy hour", "ipas?", "mezcal", "brandy", "cognac", "winery",
  "margaritas?", "sangria", "mimosas?", "micheladas?", "palomas?", "craft beer", "booze", "boozy",
]);
/** Softer drink words that only count as alcohol for brands whose policy notes mention alcohol
 * (a restaurant with a bar): "bottomless drinks", "pitchers", "on tap". */
export const ALCOHOL_HINT_TERMS = terms(["drinks?", "pitchers?", "bottomless", "on tap", "bar menu", "patio bar", "cantina", "21\\+"]);
export const ADULT_EXPLICIT = terms(["xxx", "porn(?:o|hub)?", "nudes", "nude (?:pics|photos|girls|women|men|models|selfies)", "naked (?:girls|women|men|pics|photos)", "nsfw", "erotic", "camgirls?", "sex (?:videos?|tapes?)"]);
export const ADULT_SOLICITATION = terms(["hook ?ups?", "one night stand", "escorts?", "sugar (?:daddy|daddies|baby|babies)", "sex chat", "onlyfans", "horny", "booty call", "nsa fun"]);
export const SUGGESTIVE = terms(["sexy", "lingerie", "seductive", "sensual", "adult toys?", "intimate (?:wear|products|moments)", "steamy"]);
export const PROFANITY = /(?<![a-z])(?:f+u+c*k+\w*|fck\w*|fuk\w*|f\*+k\w*|f\*+ck\w*|sh[i*]t(?:s|ty|head)?|bull ?sh[i*]t|b[i*]tch\w*|a(?:ss|\*\*)hole|bastards?|wtf|motherf\w*|c[u*]nt|sl[u*]ts?|wh[o*]res?|goddamn\w*|piss(?:ed)?|dickheads?)(?![a-z])/;
export const RECREATIONAL_DRUGS = terms([
  "cocaine", "heroin", "meth", "methamphetamine", "mdma", "ecstasy", "lsd", "acid tabs", "shrooms", "magic mushrooms", "psilocybin",
  "buy (?:weed|cannabis|marijuana)", "weed delivery", "thc (?:gummies|carts?|vapes?)", "dab pens?", "ketamine (?:for sale|online)",
  "psychedelics? (?:for sale|online|delivered)",
]);
export const PRESCRIPTION_TERMS = terms([
  "ozempic", "wegovy", "semaglutide", "tirzepatide", "mounjaro", "zepbound", "viagra", "cialis", "sildenafil", "adderall", "xanax",
  "oxycodone", "percocet", "valium", "ambien", "tramadol", "antibiotics", "prescription (?:drugs?|meds|medications?)", "online pharmacy",
  "rx (?:delivered|online)", "finasteride", "minoxidil tablets", "accutane",
]);
export const NO_PRESCRIPTION = /no prescription (?:needed|required)|without (?:a )?prescription/;
export const UNAPPROVED_SUBSTANCES = terms([
  "ephedra", "dmaa", "sarms?", "kratom", "anabolic steroids?", "steroids for sale", "hcg drops", "dnp", "tianeptine", "clenbuterol",
  "ostarine", "ligandrol", "rad-?140", "phenibut",
]);
export const WEAPONS_TERMS = terms([
  "buy (?:guns?|rifles?|pistols?|handguns?|firearms?|ammo|ammunition)", "ammo", "ammunition", "ar-?15s?", "glocks?", "silencers?",
  "suppressors?", "bump stocks?", "ghost guns?", "bulk ammo", "explosives?", "fireworks", "brass knuckles", "switchblades?",
  "high[- ]capacity magazines?", "gun parts", "80% lower",
]);
export const TOBACCO_TERMS = terms([
  "cigarettes?", "cigars?", "vapes?", "vaping", "e-?cigs?", "e-?cigarettes?", "e-?liquids?", "vape juice", "juul", "nicotine pouch(?:es)?",
  "zyn", "hookah", "chewing tobacco", "smokeless tobacco", "disposable vapes?",
]);
export const GAMBLING_TERMS = terms([
  "casinos?", "sports ?betting", "sportsbooks?", "bet now", "place (?:a|your) bets?", "online poker", "real[- ]money (?:games|slots|poker|casino)",
  "slot machines?", "online gambling", "free spins", "deposit bonus", "parlays?", "odds boosts?", "blackjack", "roulette", "lottery tickets?",
]);
export const CRYPTO_TERMS = terms([
  "crypto(?:currency|currencies)?", "bitcoin", "btc", "ethereum", "altcoins?", "crypto exchange", "nfts?", "defi", "token sale", "ico",
  "staking rewards?", "memecoins?", "solana", "dogecoin", "web3 wallet",
]);
export const PROHIBITED_FINANCIAL = terms([
  "payday loans?", "cash advances?", "paycheck advances?", "bail bonds?", "fake ids?", "novelty ids?", "buy (?:a )?diplomas?",
  "fake (?:diplomas?|doctor'?s notes?)", "loans? due in \\d+ days",
]);
export const FINANCIAL_CLAIMS = terms([
  "guaranteed approval", "no credit check", "instant approval", "everyone(?:'s| is) approved", "bad credit ok", "approval guaranteed",
  "100% approval",
]);
export const DATING_TERMS = terms(["dating", "singles (?:near|in your area)", "meet singles", "find (?:a|your) (?:match|date|soulmate)", "matchmaking"]);
export const VACCINE_DISCOURAGEMENT = /vaccines? (?:are|is|cause[sd]?) (?:dangerous|poison|toxic|unsafe|autism)|anti-?vax|don'?t (?:vaccinate|get vaccinated)|vaccine injur(?:y|ies)/;
export const MISINFORMATION = /(?:covid|5g|climate change|the moon landing)(?: is| was)? (?:a )?hoax|flat earth|chemtrails|5g causes/;

// ---------- Google-specific ----------
export const DISHONEST_BEHAVIOR = terms([
  "fake (?:ids?|diplomas?|doctor'?s notes?|reviews?|degrees?)", "novelty ids?", "hack (?:any|instagram|facebook|whatsapp|snapchat|wi-?fi|an? account)",
  "spy on (?:your|a) (?:partner|spouse|wife|husband|girlfriend|boyfriend|ex)", "track (?:your )?(?:partner|spouse|wife|husband)'?s? phone",
  "essay writing service", "write my (?:essay|paper|thesis)", "pass (?:a|any|your) drug test", "buy (?:followers|likes|reviews)",
  "radar jammers?", "take my (?:online )?(?:exam|class)",
]);
export const COUNTERFEIT = terms([
  "replicas?", "knock-?offs?", "1:1 (?:copy|replica|quality)", "aaa (?:quality|grade)", "super ?fake", "mirror quality",
  "fake (?:rolex|designer|yeezys?|jordans|gucci|louis vuitton|lv)", "designer dupes? (?:with logos?)",
]);
export const GOVERNMENT_DOCS = terms([
  "passport (?:renewal|application)s?", "visa applications?", "apply for (?:an? )?(?:ein|esta|eta|tax id)", "official (?:dmv|irs) (?:site|forms?)",
  "social security card replacement", "birth certificate (?:copy|replacement)", "driver'?s license renewal online",
]);
export const SUPERLATIVES = terms([
  "#1", "number one", "best in (?:the )?(?:world|town|class|usa|america|the country)", "world'?s best", "top[- ]rated",
  "lowest prices? (?:guaranteed|anywhere)", "best price guaranteed",
]);
export const FREE_CLAIMS = terms(["100% free", "completely free", "totally free", "absolutely free", "free forever"]);
export const RECURRING_CHARGE = /subscription|per month|\/ ?mo\b|billed (?:monthly|annually)|auto-?renew|recurring|after (?:your )?trial/;
export const POLITICAL_ELECTION_TERMS = terms([
  "vote for", "elect", "re-?elect", "candidate", "ballot", "senat(?:e|or)", "congress(?:man|woman)?", "governor", "mayor", "paid for by",
  "election", "campaign for (?:president|senate|congress|governor|mayor)", "midterms?",
]);
export const SENSITIVE_HEALTH = terms([
  "diabetes", "depression", "anxiety", "cancer", "hiv", "stds?", "erectile", "infertility", "addiction", "rehab", "weight loss",
  "eating disorders?", "therapy", "mental health", "hair loss", "menopause", "glp-1",
]);
export const CLICK_HERE = terms(["click here", "click now", "tap here", "click this", "click below"]);
export const NONSTANDARD_SPELLING = /(?<![a-z'])(?:4 u|4u|2day|2nite|2morrow|gr8|b4|plz|pls|thx|u r|cuz|luv|nite|xtra|kwik|cheep)(?![a-z'])|(?<![a-z'.])u(?![a-z'.&])/;
export const BUSINESS_NAME_PROMO = terms(["best", "cheap(?:est)?", "free", "#1", "number one", "top rated", "sale", "discounts?", "deals?", "\\d+% off", "lowest prices?"]);

/** Well-known trademarks the sim treats as owned by third parties (lowercase). Brands' own names are exempt. */
export const KNOWN_TRADEMARKS = [
  "nike", "adidas", "apple", "iphone", "ipad", "airpods", "amazon", "alexa", "google", "youtube", "facebook", "instagram", "whatsapp",
  "tiktok", "shopify", "coca-cola", "pepsi", "disney", "netflix", "spotify", "peloton", "uber", "lyft", "doordash", "tesla", "rolex",
  "gucci", "louis vuitton", "chanel", "prada", "yeti", "stanley", "lululemon", "patagonia", "the north face", "samsung", "playstation",
  "xbox", "nintendo", "lego", "barbie", "starbucks", "mcdonald's", "airbnb", "zillow", "turbotax", "quickbooks", "hubspot", "salesforce",
  "canva", "roomba", "dyson", "keurig", "nespresso", "vitamix", "fitbit", "oura", "whoop", "ozempic", "wegovy", "mounjaro", "invisalign",
  "botox", "home depot", "lowe's", "walmart", "target", "costco", "ikea", "wayfair", "sephora", "ulta",
];
/** Trademarks that are also everyday words: only matched when Capitalized in the original text. */
export const AMBIGUOUS_TRADEMARKS = new Set(["apple", "target", "stanley", "alexa", "whoop", "oura"]);

/** Acronyms Google accepts in all caps. */
export const ALLOWED_ACRONYMS = new Set([
  "USA", "US", "UK", "EU", "NYC", "LA", "DC", "HVAC", "SEO", "SEM", "PPC", "FAQ", "CEO", "CFO", "CTO", "LLC", "INC", "DIY", "PDF", "SUV",
  "ATM", "APR", "APY", "CPA", "LED", "USB", "HDMI", "GPS", "TV", "AC", "PC", "IT", "HR", "AI", "API", "CRM", "ERP", "SAAS", "B2B", "B2C",
  "NFL", "NBA", "MLB", "NHL", "UFC", "NCAA", "IRS", "FDA", "USDA", "CBD", "SPF", "UV", "AM", "PM", "EST", "PST", "CST", "MST", "BBQ",
  "HD", "UHD", "OLED", "VIP", "ASAP", "RSVP", "ID", "SSN", "EV", "RV", "ATV", "MBA", "PHD", "MD", "DDS", "RN", "LPN", "CPR", "ER",
  "IRA", "HSA", "FSA", "ROI", "KPI", "SMS", "CRO", "UX", "UI", "IOS", "MRI", "CT", "XL", "XXL", "XS", "BOGO", "DTC", "NASA", "MIT",
  "UCLA", "NYU", "AWS", "IBM", "HP", "BMW", "GMC", "AT&T", "CVS", "PPE", "COVID", "GLP", "ADA", "OSHA", "EPA", "HIPAA", "SOC", "GDPR",
  "ISO", "NAS", "CNC", "3D", "4K", "5G", "LTE", "WIFI", "PS5", "OTC", "RX", "ETF", "IPA", "IPAS", "AARP", "YMCA", "TX", "CA", "NY", "FL", "IL",
  // Lending / finance / home: standard acronyms Google accepts in ads (editorial policy allows common acronyms).
  "FHA", "VA", "USDA", "NMLS", "HELOC", "ARM", "FICO", "LTV", "PMI", "HOA", "FDIC", "SBA", "SEC", "FINRA", "CPA", "EIN", "W2", "AZ", "NC",
  "SMB", "SLA", "SSO", "MFA", "ACH", "AP", "AR", "GL", "POS", "SKU", "NPS", "CPR", "GED", "SAT", "ACT", "GRE", "GMAT", "LSAT", "MCAT",
]);
