// MP4(ISO BMFF) 상자를 Node 만으로 읽는다: 맨 위 상자 차례, moov 안의 mvhd 길이, 트랙별 hdlr 종류.
// WebP 머리(RIFF····WEBP)도 함께 본다. ffprobe 없이 CI 에서 돈다.

function readBoxes(buffer, start, end) {
  const boxes = [];
  let offset = start;
  while (offset + 8 <= end) {
    let size = buffer.readUInt32BE(offset);
    const type = buffer.toString("latin1", offset + 4, offset + 8);
    let header = 8;
    if (size === 1) {
      if (offset + 16 > end) break;
      size = Number(buffer.readBigUInt64BE(offset + 8));
      header = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < header || offset + size > end) break;
    boxes.push({ type, start: offset, size, bodyStart: offset + header, end: offset + size });
    offset += size;
  }
  return boxes;
}

function child(buffer, box, type) {
  return readBoxes(buffer, box.bodyStart, box.end).find((entry) => entry.type === type) ?? null;
}

/** mvhd 의 길이(초). 버전 0·1 모두. */
function movieDuration(buffer, mvhd) {
  const version = buffer.readUInt8(mvhd.bodyStart);
  if (version === 1) {
    const timescale = buffer.readUInt32BE(mvhd.bodyStart + 20);
    const duration = Number(buffer.readBigUInt64BE(mvhd.bodyStart + 24));
    return timescale > 0 ? duration / timescale : NaN;
  }
  const timescale = buffer.readUInt32BE(mvhd.bodyStart + 12);
  const duration = buffer.readUInt32BE(mvhd.bodyStart + 16);
  return timescale > 0 ? duration / timescale : NaN;
}

/**
 * @returns {{ topLevel: string[], brand: string|null, moovBeforeMdat: boolean, durationSec: number, handlers: string[] }}
 */
export function inspectMp4(buffer) {
  const top = readBoxes(buffer, 0, buffer.length);
  const types = top.map((box) => box.type);
  const ftyp = top.find((box) => box.type === "ftyp");
  const moov = top.find((box) => box.type === "moov");
  const moovIndex = types.indexOf("moov");
  const mdatIndex = types.indexOf("mdat");
  const mvhd = moov ? child(buffer, moov, "mvhd") : null;
  const handlers = [];
  if (moov) {
    for (const trak of readBoxes(buffer, moov.bodyStart, moov.end).filter((box) => box.type === "trak")) {
      const mdia = child(buffer, trak, "mdia");
      const hdlr = mdia ? child(buffer, mdia, "hdlr") : null;
      if (hdlr) handlers.push(buffer.toString("latin1", hdlr.bodyStart + 8, hdlr.bodyStart + 12));
    }
  }
  return {
    topLevel: types,
    brand: ftyp ? buffer.toString("latin1", ftyp.bodyStart, ftyp.bodyStart + 4) : null,
    moovBeforeMdat: moovIndex >= 0 && mdatIndex >= 0 && moovIndex < mdatIndex,
    durationSec: mvhd ? movieDuration(buffer, mvhd) : NaN,
    handlers,
  };
}

export function isWebp(buffer) {
  return buffer.length >= 12 && buffer.toString("latin1", 0, 4) === "RIFF" && buffer.toString("latin1", 8, 12) === "WEBP";
}
