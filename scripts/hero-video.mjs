// Trim and encode the marketing site's hero video from the raw recording made by
// tests/e2e/browser/site-video.spec.ts (E2E_SITE_VIDEO=1). Writes apps/web/public/site/hero.mp4
// and a poster frame (hero-poster.jpg). Needs ffmpeg with libx264. (VP9 came out larger than H.264 for this screen recording, so only MP4 ships.)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const plates = join(root, "tests", "e2e", ".plates");
const out = join(root, "apps", "web", "public", "site");
const { start, end } = JSON.parse(readFileSync(join(plates, "hero-video.json"), "utf8"));
const raw = join(plates, "hero-raw.webm");
const SPEED = 1.5;
const vf = `setpts=PTS/${SPEED},scale=1280:-2:flags=lanczos,fps=30`;
const cut = ["-ss", String(start), "-to", String(end), "-i", raw, "-an"];
const ff = (args) => execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...args], { stdio: "inherit" });

ff([...cut, "-vf", vf, "-c:v", "libx264", "-preset", "slow", "-crf", "27", "-pix_fmt", "yuv420p", "-movflags", "+faststart", join(out, "hero.mp4")]);
// Poster: the finished campaign in Ads Manager, the last frame of the cut.
ff(["-sseof", "-0.5", "-i", join(out, "hero.mp4"), "-frames:v", "1", "-q:v", "4", join(out, "hero-poster.jpg")]);
console.log("hero video written to", out);
