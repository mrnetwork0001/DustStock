// Contact sheets from out/stills/f*.png: node scripts/sheets.mjs  -> out/sheet1.png ... (3 columns x 4 rows, frame order)
import { readdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
const ROOT = new URL("..", import.meta.url).pathname;
const dir = join(ROOT, "out/stills");
const files = readdirSync(dir).filter((f) => /^f\d+\.png$/.test(f)).sort((a, b) => parseInt(a.slice(1)) - parseInt(b.slice(1)));
const PER = 12;
for (let i = 0; i * PER < files.length; i++) {
  const part = files.slice(i * PER, (i + 1) * PER);
  const list = join(ROOT, ".cache", `sheet${i + 1}.txt`);
  writeFileSync(list, part.map((f) => `file '${join(dir, f)}'\nduration 1\n`).join(""));
  const out = join(ROOT, "out", `sheet${i + 1}.png`);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", list, "-vf", "scale=800:450,tile=3x4:padding=6:color=0x25342e", "-frames:v", "1", out]);
  console.log(out, part.map((f) => f.replace(".png", "")).join(" "));
}
