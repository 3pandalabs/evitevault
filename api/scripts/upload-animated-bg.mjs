// Uploads the curated animated-background clips to R2, one key per clip:
//
//   <staged dir>/<category>/<Name>.mp4  ->  templates/animated-bg/<category>/<slug>.mp4
//
// The slug is the filename lowercased (keys are case-sensitive and the code
// references lowercase slugs — see ANIMATED_BG_VARIANTS in plugins/r2.ts and
// web/src/lib/animatedBg.ts, which must list exactly these slugs).
//
//   node scripts/upload-animated-bg.mjs <staged dir>
//
// Reads R2_* from api/.env. Existing keys are overwritten — that is the point
// when replacing a clip.

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";

const stagedDir = process.argv[2];
if (!stagedDir) {
  console.error("Usage: node scripts/upload-animated-bg.mjs <staged dir>");
  process.exit(1);
}

// Minimal .env reader — no dependency, values have no quoting here.
const env = Object.fromEntries(
  readFileSync(new URL("../.env", import.meta.url), "utf8")
    .split("\n")
    .filter((l) => l.includes("=") && !l.startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]),
);

const s3 = new S3Client({
  region: "auto",
  endpoint: env.R2_ENDPOINT,
  credentials: {
    accessKeyId: env.R2_ACCESS_KEY_ID,
    secretAccessKey: env.R2_SECRET_ACCESS_KEY,
  },
});

let uploaded = 0;
for (const category of readdirSync(stagedDir)) {
  const catDir = join(stagedDir, category);
  if (!statSync(catDir).isDirectory()) continue;
  for (const file of readdirSync(catDir)) {
    if (!file.toLowerCase().endsWith(".mp4")) continue;
    const slug = file.slice(0, -4).toLowerCase();
    const key = `templates/animated-bg/${category}/${slug}.mp4`;
    const body = readFileSync(join(catDir, file));
    // Flaky home-network TLS resets are normal across 50 uploads — retry each
    // file a few times before giving up on the whole run.
    for (let attempt = 1; ; attempt++) {
      try {
        await s3.send(
          new PutObjectCommand({
            Bucket: env.R2_BUCKET,
            Key: key,
            Body: body,
            ContentType: "video/mp4",
          }),
        );
        break;
      } catch (err) {
        if (attempt >= 4) throw err;
        console.log(`  retry ${attempt} for ${key}: ${err.code ?? err.name}`);
        await new Promise((r) => setTimeout(r, 1500 * attempt));
      }
    }
    uploaded++;
    console.log(`${key}  (${Math.round(body.length / 1024)} KB)`);
  }
}
console.log(`\n${uploaded} clips uploaded.`);
