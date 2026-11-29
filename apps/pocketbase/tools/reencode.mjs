import { readFile, writeFile } from "node:fs/promises";
import sharp from "sharp";

const input = process.argv[2];
const output = process.argv[3];
if (!input || !output) {
  process.stderr.write("usage: reencode.mjs <input> <output>\n");
  process.exit(2);
}

const source = await readFile(input);
const encoded = await sharp(source, { failOn: "error", unlimited: false })
  .rotate()
  .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
  .jpeg({ quality: 80, mozjpeg: true })
  .toBuffer();

await writeFile(output, encoded);
