import type { Image } from "image-js";

/** JPEG의 첫 EXIF 방향 태그만 경계 안에서 읽는다. 개인정보·내장 썸네일 메타데이터는 파생본에 옮기지 않는다. */
export function jpegOrientation(bytes: Buffer): number {
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    while (bytes[offset] === 0xff) offset += 1;
    const marker = bytes[offset++];
    if (marker === 0xda || marker === 0xd9 || marker === undefined) break;
    if (marker === 0x01) continue;
    if (offset + 2 > bytes.length) break;
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) break;
    if (marker === 0xe1 && length >= 16 && bytes.toString("ascii", offset + 2, offset + 8) === "Exif\0\0") {
      const view = new DataView(bytes.buffer, bytes.byteOffset + offset + 8, length - 8);
      const byteOrder = view.getUint16(0);
      if (byteOrder !== 0x4949 && byteOrder !== 0x4d4d) return 1;
      const little = byteOrder === 0x4949;
      if (view.getUint16(2, little) !== 42) return 1;
      const directory = view.getUint32(4, little);
      if (directory < 8 || directory + 2 > view.byteLength) return 1;
      const count = view.getUint16(directory, little);
      if (count > 1024 || directory + 2 + count * 12 > view.byteLength) return 1;
      for (let index = 0; index < count; index += 1) {
        const entry = directory + 2 + index * 12;
        if (view.getUint16(entry, little) !== 0x0112) continue;
        const orientation = view.getUint16(entry + 8, little);
        return view.getUint16(entry + 2, little) === 3 && view.getUint32(entry + 4, little) === 1
          && orientation >= 1 && orientation <= 8 ? orientation : 1;
      }
      return 1;
    }
    offset += length;
  }
  return 1;
}

export function orientJpeg(image: Image, orientation: number): Image {
  switch (orientation) {
    case 2: return image.flip({ axis: "horizontal" });
    case 3: return image.rotate(180);
    case 4: return image.flip({ axis: "vertical" });
    case 5: return image.rotate(90).flip({ axis: "horizontal" });
    case 6: return image.rotate(90);
    case 7: return image.rotate(90).flip({ axis: "vertical" });
    case 8: return image.rotate(270);
    default: return image;
  }
}

