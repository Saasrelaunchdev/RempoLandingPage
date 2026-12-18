// The welcome video's poster for the thank-you page (/start/welcome): Sam smiling at the camera, no text, 1920x1080
// (the onboarding video script's "Poster" spec). Writes WebP copies at the widths the page's srcset asks for, from the
// edit's "Rempo - welcome video - poster.jpg" (or .png). The poster is the page's largest paint, so the phone gets a
// small one and a retina laptop a sharp one.
//   node tools/welcome-poster.mjs "<path to Rempo - welcome video - poster.jpg>"
import { execFileSync } from "node:child_process";
import { mkdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ffmpeg from "ffmpeg-static";

export const WIDTHS = [640, 800, 960, 1280, 1920];
const OUT = fileURLToPath(new URL("../media/welcome/", import.meta.url));
export const posterFile = (w) => `rempo-welcome-poster-${w}.webp`;

const src = process.argv[2];
if (!src) {
  console.error('Usage: node tools/welcome-poster.mjs "<path to the poster .jpg or .png>"');
  process.exit(1);
}
mkdirSync(OUT, { recursive: true });
for (const w of WIDTHS) {
  const out = OUT + posterFile(w);
  // Lanczos down to the width (the height follows, 16:9), then WebP at quality 80: no visible loss on a face, a third
  // of the JPEG's weight. -map_metadata -1 leaves the camera and editing metadata out.
  execFileSync(ffmpeg, ["-v", "error", "-y", "-i", src, "-vf", `scale=${w}:-2:flags=lanczos`, "-map_metadata", "-1",
    "-c:v", "libwebp", "-quality", "80", "-compression_level", "6", "-preset", "photo", out]);
  console.log(`media/welcome/${posterFile(w)}  ${Math.round(statSync(out).size / 1024)} KB`);
}
