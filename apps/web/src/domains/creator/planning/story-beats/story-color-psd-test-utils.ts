/** Independent PSD v1/RGB8 merged-plane checks for tests and the browser harness only.
 * Adobe Image Data Section uses planar channels; 8-bit transparent merged RGB is
 * white-matted by ag-psd. This is not the straight-alpha, lossless layer bitmap.
 */
interface Pixels { readonly width: number; readonly height: number; readonly data: Uint8Array | Uint8ClampedArray }
function check(value: boolean, message: string): asserts value { if (!value) throw new Error(`PSD merged proof: ${message}`); }

export function verifyStoryColorPsdMergedPreview(bytes: Uint8Array, source: Pixels) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  check(bytes.length >= 26, "truncated header");
  check(bytes[0] === 56 && bytes[1] === 66 && bytes[2] === 80 && bytes[3] === 83 && view.getUint16(4) === 1, "expected PSD v1");
  const channels = view.getUint16(12), height = view.getUint32(14), width = view.getUint32(18);
  check((channels === 3 || channels === 4) && view.getUint16(22) === 8 && view.getUint16(24) === 3, "expected RGB8 with three or four channels");
  check(width === source.width && height === source.height && width > 0 && height > 0 && width <= 8192 && height <= 8192 && width * height <= 4_194_304 && source.data.length === width * height * 4, "source geometry differs");
  let offset = 26, layerSectionStart = 0, layerSectionEnd = 0;
  for (let section = 0; section < 3; section++) {
    check(offset + 4 <= bytes.length, "missing section length");
    const end = offset + 4 + view.getUint32(offset);
    check(end >= offset + 4 && end <= bytes.length, "section exceeds file");
    if (section === 2) { layerSectionStart = offset + 4; layerSectionEnd = end; }
    offset = end;
  }
  check(layerSectionStart + 6 <= layerSectionEnd, "missing layer information");
  const layerInfoLength = view.getUint32(layerSectionStart), layerCount = view.getInt16(layerSectionStart + 4);
  check(layerInfoLength >= 2 && layerSectionStart + 4 + layerInfoLength <= layerSectionEnd && layerCount !== 0, "invalid layer information length or count");
  const hasAlpha = source.data.some((value, index) => index % 4 === 3 && value !== 255);
  check(channels === (hasAlpha ? 4 : 3) && (layerCount < 0) === hasAlpha, "merged transparency header differs");
  check(offset + 2 <= bytes.length, "missing compression");
  const compression = view.getUint16(offset); offset += 2;
  check(compression === 0 || compression === 1, "unsupported merged compression");
  const data = new Uint8Array(width * height * 4);
  for (let at = 3; at < data.length; at += 4) data[at] = 255;
  if (compression === 0) {
    check(offset + channels * width * height === bytes.length, "raw planes have missing or extra bytes");
    for (let channel = 0; channel < channels; channel++) for (let pixel = 0; pixel < width * height; pixel++) data[pixel * 4 + channel] = bytes[offset++];
  } else {
    const rowCount = channels * height;
    check(offset + rowCount * 2 <= bytes.length, "truncated row table");
    const rows = Array.from({ length: rowCount }, (_, row) => view.getUint16(offset + row * 2)); offset += rowCount * 2;
    check(offset + rows.reduce((sum, length) => sum + length, 0) === bytes.length, "RLE planes have missing or extra bytes");
    for (let row = 0; row < rowCount; row++) {
      const end = offset + rows[row], channel = Math.floor(row / height), y = row % height; let x = 0;
      while (offset < end) {
        const control = bytes[offset++];
        if (control === 128) continue;
        const count = control < 128 ? control + 1 : 257 - control;
        check(x + count <= width && offset + (control < 128 ? count : 1) <= end, "PackBits packet exceeds its row");
        if (control < 128) for (let i = 0; i < count; i++) data[(y * width + x++) * 4 + channel] = bytes[offset++];
        else { const value = bytes[offset++]; for (let i = 0; i < count; i++) data[(y * width + x++) * 4 + channel] = value; }
      }
      check(offset === end && x === width, "PackBits row is incomplete");
    }
  }
  for (let at = 0; at < data.length; at += 4) {
    const alpha = source.data[at + 3];
    check(data[at + 3] === alpha, `alpha differs at pixel ${at / 4}`);
    for (let channel = 0; channel < 3; channel++) {
      const expected = alpha > 0 && alpha < 255 ? Math.floor(source.data[at + channel] * (alpha / 255) + 255 * (1 - alpha / 255)) : source.data[at + channel];
      check(data[at + channel] === expected, `stored white-matte RGB differs at pixel ${at / 4}, channel ${channel}`);
    }
  }
  return { width, height, channels, compression, data, representation: "PSD RGB8 white matte; original alpha preserved" as const };
}
