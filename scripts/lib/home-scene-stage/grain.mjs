// 종이결 타일: 64×64 PNG, 먹색 점을 드문드문 찍은 알파 노이즈. 한 번 굽고 배경 패턴으로만 쓴다.
import zlib from "node:zlib";
import { mulberry } from "./geometry.mjs";

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};

export function grainDataUri(size = 64, seed = 3) {
  const rnd = mulberry(seed);
  const rows = [];
  for (let y = 0; y < size; y += 1) {
    const row = [0];
    for (let x = 0; x < size; x += 1) {
      const r = rnd();
      // 대부분 투명, 일부만 아주 옅은 점(섬유) — 알파 0~26
      const a = r > 0.86 ? Math.round(6 + rnd() * 20) : r > 0.6 ? 4 : 0;
      row.push(a);
    }
    rows.push(Buffer.from(row));
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 0; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0; // 8bit grayscale → 알파로 쓰려고 회색=알파
  const idat = zlib.deflateSync(Buffer.concat(rows), { level: 9 });
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
  return `data:image/png;base64,${png.toString("base64")}`;
}
