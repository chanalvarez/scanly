// Builds a fake-camera video (.y4m) that shows one barcode or QR code, for Chrome's
// --use-file-for-fake-video-capture. Pure Node: sharp + qrcode, no ffmpeg needed.
import fs from "node:fs";
import QRCode from "qrcode";
import sharp from "sharp";

const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const G = ["0100111", "0110011", "0011011", "0100001", "0011101", "0111001", "0000101", "0010001", "0001001", "0010111"];
const R = ["1110010", "1100110", "1101100", "1000010", "1011100", "1001110", "1010000", "1000100", "1001000", "1110100"];
const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];

export function checkDigit(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i++) sum += Number(body[body.length - 1 - i]) * (i % 2 === 0 ? 3 : 1);
  return (10 - (sum % 10)) % 10;
}

function ean13Svg(code: string, module = 4, height = 170): string {
  const p = PARITY[Number(code[0])];
  let bits = "101";
  for (let i = 0; i < 6; i++) bits += (p[i] === "L" ? L : G)[Number(code[i + 1])];
  bits += "01010";
  for (let i = 7; i < 13; i++) bits += R[Number(code[i])];
  bits += "101";
  const quiet = 11 * module;
  const w = bits.length * module + quiet * 2;
  const rects = [...bits].map((b, i) => (b === "1" ? `<rect x="${quiet + i * module}" y="20" width="${module}" height="${height}" fill="#000"/>` : "")).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${height + 40}"><rect width="100%" height="100%" fill="#fff"/>${rects}</svg>`;
}

async function pngFor(kind: "qr" | "ean13", value: string): Promise<Buffer> {
  if (kind === "qr") return QRCode.toBuffer(value, { errorCorrectionLevel: "M", margin: 4, width: 200 });
  return sharp(Buffer.from(ean13Svg(value))).png().toBuffer();
}

/** Writes a 1280x960 y4m (5 identical frames; Chrome loops it) with the code centered on white. */
export async function writeY4m(file: string, kind: "qr" | "ean13", value: string) {
  const W = 1280;
  const H = 960;
  const code = await pngFor(kind, value);
  const gray = await sharp({ create: { width: W, height: H, channels: 3, background: "#fff" } })
    .composite([{ input: code, gravity: "center" }])
    .grayscale()
    .raw()
    .toBuffer();
  const u = Buffer.alloc((W / 2) * (H / 2), 128);
  const frame = Buffer.concat([Buffer.from("FRAME\n"), gray, u, u]);
  const header = Buffer.from(`YUV4MPEG2 W${W} H${H} F5:1 Ip A1:1 C420jpeg\n`);
  fs.writeFileSync(file, Buffer.concat([header, ...Array.from({ length: 5 }, () => frame)]));
}
