import { Buffer } from "node:buffer";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

// Use Expo's installed image toolchain without adding a runtime dependency.
const require = createRequire(import.meta.url);
const expoRequire = createRequire(require.resolve("expo/package.json"));
const sharp = expoRequire("sharp");
const folder = new URL("../assets/", import.meta.url);
const asset = (name) => fileURLToPath(new URL(name, folder));
// Vector sources: green mark (light surfaces), white mark (green surfaces), app tile.
const artwork = asset("brand/schulehub-mark.svg");
const reverse = asset("brand/schulehub-reverse.svg");
const tileArt = asset("brand/schulehub-tile.svg");
const paper = "#0B5E3B";
const transparent = { r: 0, g: 0, b: 0, alpha: 0 };

// Add margins after resizing so the artwork stays within Android's mask area.
async function tile(size, symbolWidth, background, source = tileArt) {
  const mark = await sharp(source, { density: 300 })
    .resize({ width: symbolWidth })
    .png()
    .toBuffer();
  return sharp({
    create: { width: size, height: size, channels: 4, background },
  })
    .composite([{ input: mark, gravity: "centre" }])
    .png()
    .toBuffer();
}

await sharp(artwork, { density: 300 })
  .trim()
  .resize({ width: 512 })
  .png()
  .toFile(asset("schoolhub-mark.png"));
const icon = await tile(1024, 700, paper, reverse);
await sharp(icon).removeAlpha().toFile(asset("icon.png"));
await sharp(await tile(1024, 600, transparent, reverse)).toFile(
  asset("adaptive-foreground.png"),
);
await sharp({
  create: { width: 1024, height: 1024, channels: 3, background: paper },
})
  .png()
  .toFile(asset("adaptive-background.png"));
// AnimatedSplash assembles the mark from separate layers on one square canvas.
// The native splash underneath stays blank so the strokes can sweep in.
const markSvg = await readFile(artwork, "utf8");
const [, outline] = markSvg.match(/ d="([^"]+)"/);
const [dot] = markSvg.match(/<circle[^>]*\/>/);
const [top, bottom] = outline.split("Z").filter(Boolean);
const layer = (name, body) =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">${body}</svg>`,
    ),
  )
    .png()
    .toFile(asset(name));
await layer("splash-top.png", `<path fill="#0B5E3B" d="${top}Z"/>`);
await layer("splash-bottom.png", `<path fill="#0B5E3B" d="${bottom}Z"/>`);
await layer("splash-dot.png", dot);
await layer(
  "splash-glow.png",
  `<defs><radialGradient id="g"><stop offset="0" stop-color="#F4B400" stop-opacity="0.55"/><stop offset="1" stop-color="#F4B400" stop-opacity="0"/></radialGradient></defs><circle cx="256" cy="256" r="256" fill="url(#g)"/>`,
);
await layer("splash.png", "");
const favicon = await tile(64, 64, transparent);
await writeFile(asset("favicon.png"), favicon);

const webPublic = new URL("../../web/public/", import.meta.url);
await writeFile(new URL("schoolhub-favicon.png", webPublic), favicon);
await sharp(await tile(256, 256, transparent))
  .webp({ quality: 92 })
  .toFile(fileURLToPath(new URL("schoolhub.webp", webPublic)));

const desktopIcons = new URL("../../desktop/src-tauri/icons/", import.meta.url);
const sizes = [256, 128, 64, 48, 32, 24, 16];
const frames = await Promise.all(
  sizes.map((size) => tile(size, size, transparent)),
);
await writeFile(new URL("icon.png", desktopIcons), frames[0]);

// Windows ICO directory followed by the transparent PNG frames.
const directory = Buffer.alloc(6 + 16 * sizes.length);
directory.writeUInt16LE(1, 2);
directory.writeUInt16LE(sizes.length, 4);
let offset = directory.length;
for (const [index, size] of sizes.entries()) {
  const entry = 6 + index * 16;
  directory[entry] = directory[entry + 1] = size % 256;
  directory.writeUInt16LE(1, entry + 4);
  directory.writeUInt16LE(32, entry + 6);
  directory.writeUInt32LE(frames[index].length, entry + 8);
  directory.writeUInt32LE(offset, entry + 12);
  offset += frames[index].length;
}
await writeFile(
  new URL("icon.ico", desktopIcons),
  Buffer.concat([directory, ...frames]),
);
