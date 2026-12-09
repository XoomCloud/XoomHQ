import { mkdir, readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = new URL("../../../", import.meta.url);
const path = (name: string) => fileURLToPath(new URL(name, root));
const sources = "packages/ui-tokens/assets/app-icons";
const desktopOnly = process.argv.includes("--desktop-only");

const icons = (await readdir(path(sources)))
  .filter((file) => file.endsWith(".png"))
  .map((file) => ({ id: file.slice(0, -4), square: path(`${sources}/${file}`) }));

const macDockSize = 512;
const cornerRadius = (size: number) => Math.round(size * 0.22);

async function roundedPlate(square: string, size: number) {
  const mask = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${cornerRadius(size)}" fill="white"/></svg>`,
  );
  return sharp(square)
    .resize(size, size)
    .composite([{ input: mask, blend: "dest-in" }])
    .png({ palette: true, quality: 93, dither: 0.65 })
    .toBuffer();
}

async function macIcon(square: string, size: number) {
  // Match the Dock's inset and soft shadow at each export size.
  const inset = Math.round((size * 50) / macDockSize);
  const plateSize = size - 2 * inset;
  const plate = await roundedPlate(square, plateSize);
  const shadow = await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect x="${inset}" y="${inset + (size * 6) / macDockSize}" width="${plateSize}" height="${plateSize}" rx="${cornerRadius(plateSize)}" fill="black" fill-opacity="0.45"/></svg>`,
    ),
  )
    .blur((size * 8) / macDockSize)
    .png()
    .toBuffer();
  return sharp(shadow)
    .composite([{ input: plate, top: inset, left: inset }])
    .png({ palette: true, quality: 93, dither: 0.65 })
    .toBuffer();
}

async function windowsAppIcon(square: string) {
  const sizes = [16, 32, 64, 128, 256];
  const images = await Promise.all(sizes.map((size) => roundedPlate(square, size)));
  const headerSize = 6;
  const entrySize = 16;
  const directory = Buffer.alloc(headerSize + entrySize * images.length);
  directory.writeUInt16LE(1, 2); // ICO image type.
  directory.writeUInt16LE(images.length, 4);
  let imageOffset = directory.length;
  images.forEach((png, index) => {
    const entry = headerSize + entrySize * index;
    const dimension = sizes[index] % 256; // ICO records 256 pixels as zero.
    directory.writeUInt8(dimension, entry);
    directory.writeUInt8(dimension, entry + 1);
    directory.writeUInt16LE(1, entry + 4); // One color plane.
    directory.writeUInt16LE(32, entry + 6);
    directory.writeUInt32LE(png.length, entry + 8);
    directory.writeUInt32LE(imageOffset, entry + 12);
    imageOffset += png.length;
  });
  return Buffer.concat([directory, ...images]);
}

for (const dir of [
  "apps/desktop/assets/app-icons",
  "apps/mobile/assets/app-icons",
  "apps/web/public/app-icons",
]) {
  await mkdir(path(dir), { recursive: true });
}
for (const { id, square } of icons) {
  const mac = await macIcon(square, macDockSize);
  const windows = await roundedPlate(square, 256);
  await writeFile(path(`apps/desktop/assets/app-icons/${id}-macos.png`), mac);
  await writeFile(path(`apps/desktop/assets/app-icons/${id}.png`), windows);
  // iOS applies its own mask. Leave the existing iOS resources alone in a desktop-only build.
  if (!desktopOnly) {
    const mobileSquare = id === "default" ? path("apps/mobile/assets/icon.png") : square;
    await sharp(mobileSquare)
      .resize(180)
      .png()
      .toFile(path(`apps/mobile/assets/app-icons/${id}.png`));
  }
  await sharp(await roundedPlate(square, 128))
    .webp({ quality: 88 })
    .toFile(path(`apps/web/public/app-icons/${id}.webp`));

  if (id === "default") {
    await writeFile(path("apps/desktop/assets/icon-macos.png"), await macIcon(square, 1024));
    await writeFile(path("apps/desktop/assets/icon.ico"), await windowsAppIcon(square));
    await sharp(square)
      .resize(1024)
      .png({ palette: true, quality: 93, dither: 0.65 })
      .toFile(path("apps/desktop/assets/icon.png"));
  }
}
