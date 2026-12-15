import { describe, expect, it } from "vitest";

import { mp4MimeType, muxMp4, readMp4AacAudioSpecificConfig, type Mp4AacAudioTrackInput, type Mp4SampleInput } from "../timeline/webcodecs-mp4";

// ── 최소 박스 리더 (검증 전용) ────────────────────────────────────────

interface BoxInfo {
  type: string;
  start: number;
  size: number;
  bodyStart: number;
}

function readBoxes(bytes: Uint8Array, start: number, end: number): BoxInfo[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const boxes: BoxInfo[] = [];
  let offset = start;
  while (offset + 8 <= end) {
    const size = view.getUint32(offset);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    boxes.push({ type, start: offset, size, bodyStart: offset + 8 });
    offset += size;
  }
  return boxes;
}

function findChild(bytes: Uint8Array, parent: BoxInfo, type: string): BoxInfo {
  const found = readBoxes(bytes, parent.bodyStart, parent.start + parent.size).find((b) => b.type === type);
  if (!found) throw new Error(`box ${type} not found in ${parent.type}`);
  return found;
}

function u32At(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset);
}

const AVC_C = new Uint8Array([1, 0x64, 0, 0x28, 0xff, 0xe1, 0, 1, 0x67, 0x64, 0, 0x28, 1, 0, 1, 0x68]);

function sample(marker: number, timestampUs: number, durationUs: number, keyFrame: boolean): Mp4SampleInput {
  return { data: new Uint8Array([marker, marker, marker]), timestampUs, durationUs, keyFrame };
}

function threeSamples(): Mp4SampleInput[] {
  return [sample(1, 0, 100_000, true), sample(2, 100_000, 100_000, false), sample(3, 200_000, 100_000, false)];
}

describe("muxMp4 — 박스 구조", () => {
  it("ftyp → mdat → moov 순서이고 전체 크기가 박스 합과 같다", () => {
    const { bytes } = muxMp4({ width: 720, height: 960, codecPrivate: AVC_C, samples: threeSamples() });
    const top = readBoxes(bytes, 0, bytes.byteLength);
    expect(top.map((b) => b.type)).toEqual(["ftyp", "mdat", "moov"]);
    expect(top.reduce((sum, b) => sum + b.size, 0)).toBe(bytes.byteLength);
    const ftypBody = bytes.subarray(top[0]!.bodyStart, top[0]!.start + top[0]!.size);
    expect(String.fromCharCode(...ftypBody.subarray(0, 4))).toBe("isom");
  });

  it("stsz가 샘플 수·크기를 정확히 기록하고 stco가 첫 샘플을 가리킨다", () => {
    const samples = threeSamples();
    const { bytes } = muxMp4({ width: 720, height: 960, codecPrivate: AVC_C, samples });
    const top = readBoxes(bytes, 0, bytes.byteLength);
    const stbl = findChild(
      bytes,
      findChild(bytes, findChild(bytes, findChild(bytes, top[2]!, "trak"), "mdia"), "minf"),
      "stbl",
    );
    const stsz = findChild(bytes, stbl, "stsz");
    // fullbox(4) 뒤 sample_size(0=개별) · sample_count · 엔트리 순
    expect(u32At(bytes, stsz.bodyStart + 4)).toBe(0);
    expect(u32At(bytes, stsz.bodyStart + 8)).toBe(3);
    expect(u32At(bytes, stsz.bodyStart + 12)).toBe(3);
    expect(u32At(bytes, stsz.bodyStart + 16)).toBe(3);
    const stco = findChild(bytes, stbl, "stco");
    const chunkOffset = u32At(bytes, stco.bodyStart + 8);
    expect(bytes[chunkOffset]).toBe(1); // 첫 샘플의 마커 바이트
    expect(chunkOffset).toBe(top[0]!.size + 8); // ftyp + mdat 헤더
  });

  it("키프레임이 섞이면 stss가 키프레임 인덱스(1-base)를 기록하고, 전부 키프레임이면 생략한다", () => {
    const mixed = muxMp4({ width: 64, height: 64, codecPrivate: AVC_C, samples: threeSamples() });
    const topMixed = readBoxes(mixed.bytes, 0, mixed.bytes.byteLength);
    const stblMixed = findChild(
      mixed.bytes,
      findChild(mixed.bytes, findChild(mixed.bytes, findChild(mixed.bytes, topMixed[2]!, "trak"), "mdia"), "minf"),
      "stbl",
    );
    const stss = findChild(mixed.bytes, stblMixed, "stss");
    expect(u32At(mixed.bytes, stss.bodyStart + 4)).toBe(1);
    expect(u32At(mixed.bytes, stss.bodyStart + 8)).toBe(1);

    const allKey = muxMp4({
      width: 64,
      height: 64,
      codecPrivate: AVC_C,
      samples: [sample(1, 0, 100_000, true), sample(2, 100_000, 100_000, true)],
    });
    const topAll = readBoxes(allKey.bytes, 0, allKey.bytes.byteLength);
    const stblAll = findChild(
      allKey.bytes,
      findChild(allKey.bytes, findChild(allKey.bytes, findChild(allKey.bytes, topAll[2]!, "trak"), "mdia"), "minf"),
      "stbl",
    );
    const children = readBoxes(allKey.bytes, stblAll.bodyStart, stblAll.start + stblAll.size).map((b) => b.type);
    expect(children).not.toContain("stss");
    expect(children).toEqual(["stsd", "stts", "stsc", "stsz", "stco"]);
  });

  it("avcC 박스에 codecPrivate가 그대로 들어간다", () => {
    const { bytes } = muxMp4({ width: 64, height: 64, codecPrivate: AVC_C, samples: threeSamples() });
    const top = readBoxes(bytes, 0, bytes.byteLength);
    const stbl = findChild(
      bytes,
      findChild(bytes, findChild(bytes, findChild(bytes, top[2]!, "trak"), "mdia"), "minf"),
      "stbl",
    );
    const stsd = findChild(bytes, stbl, "stsd");
    // stsd 본문에서 "avcC" 타입 위치를 찾는다
    const typeBytes = [0x61, 0x76, 0x63, 0x43];
    let avcCBodyStart = -1;
    for (let i = stsd.bodyStart; i + 4 <= stsd.start + stsd.size; i += 1) {
      if (typeBytes.every((b, j) => bytes[i + j] === b)) {
        avcCBodyStart = i + 4;
        break;
      }
    }
    expect(avcCBodyStart).toBeGreaterThan(0);
    expect(bytes.subarray(avcCBodyStart, avcCBodyStart + AVC_C.byteLength)).toEqual(AVC_C);
  });

  it("stts 총합이 전체 길이와 같고 mvhd 길이는 ms 단위다", () => {
    const { bytes, durationUs } = muxMp4({ width: 64, height: 64, codecPrivate: AVC_C, samples: threeSamples() });
    expect(durationUs).toBe(300_000);
    const top = readBoxes(bytes, 0, bytes.byteLength);
    const mvhd = findChild(bytes, top[2]!, "mvhd");
    // fullbox(4) + created(4) + modified(4) 뒤 timescale, duration
    expect(u32At(bytes, mvhd.bodyStart + 12)).toBe(1000);
    expect(u32At(bytes, mvhd.bodyStart + 16)).toBe(300);
  });

  it("같은 입력이면 같은 바이트다 (결정적)", () => {
    const a = muxMp4({ width: 64, height: 64, codecPrivate: AVC_C, samples: threeSamples() });
    const b = muxMp4({ width: 64, height: 64, codecPrivate: AVC_C, samples: threeSamples() });
    expect(a.bytes).toEqual(b.bytes);
  });

  it("입력 순서가 섞여 있어도 타임스탬프 순으로 정렬된다", () => {
    const samples = threeSamples();
    const shuffled = [samples[2]!, samples[0]!, samples[1]!];
    const { bytes } = muxMp4({ width: 64, height: 64, codecPrivate: AVC_C, samples: shuffled });
    const top = readBoxes(bytes, 0, bytes.byteLength);
    const mdat = top[1]!;
    expect(bytes[mdat.bodyStart]).toBe(1); // 가장 이른 샘플이 먼저
  });

  it("샘플이 없거나 avcC가 없으면 던진다", () => {
    expect(() => muxMp4({ width: 64, height: 64, codecPrivate: AVC_C, samples: [] })).toThrow();
    expect(() =>
      muxMp4({ width: 64, height: 64, codecPrivate: new Uint8Array(0), samples: threeSamples() }),
    ).toThrow();
  });
});

describe("mp4MimeType", () => {
  it("코덱 문자열 유무로 표기가 갈린다", () => {
    expect(mp4MimeType()).toBe("video/mp4");
    expect(mp4MimeType("avc1.640028")).toBe('video/mp4; codecs="avc1.640028"');
  });
  it("AAC가 실제 트랙으로 들어갈 때에만 오디오 코덱을 함께 표기한다", () => {
    expect(mp4MimeType("avc1.640028", "mp4a.40.2")).toBe('video/mp4; codecs="avc1.640028,mp4a.40.2"');
  });
});

function aacTrack(): Mp4AacAudioTrackInput {
  return { codec: "aac", sampleRate: 48000, channels: 2, codecPrivate: new Uint8Array([0x11, 0x90]), encoderDelayFrames: 1024, sampleFrames: 47999, samples: Array.from({ length: 48 }, (_, index) => ({ data: new Uint8Array([0x21, index]) })) };
}
function audioBoxes(bytes: Uint8Array) {
  const moov = readBoxes(bytes, 0, bytes.length).find((entry) => entry.type === "moov"); if (!moov) throw new Error("moov missing");
  const track = readBoxes(bytes, moov.bodyStart, moov.start + moov.size).filter((entry) => entry.type === "trak")[1]; if (!track) throw new Error("audio track missing");
  const media = findChild(bytes, track, "mdia"); const table = findChild(bytes, findChild(bytes, media, "minf"), "stbl"); return { moov, track, media, table };
}
function readDescriptor(bytes: Uint8Array, at: number): { tag: number; body: number; end: number } {
  const tag = bytes[at]; if (tag === undefined) throw new Error("descriptor missing"); let size = 0; let index = at + 1;
  for (let count = 0; count < 4; count++) { const value = bytes[index++]; if (value === undefined) throw new Error("descriptor truncated"); size = size * 128 + (value & 127); if (!(value & 128)) return { tag, body: index, end: index + size }; }
  throw new Error("descriptor length overflow");
}

describe("AAC-LC MP4 초기화와 gapless 시간", () => {
  it("mp4a/esds에 실제 ASC·object type·SL descriptor를 기록한다", () => {
    const audio = aacTrack(); const { bytes, hasAudioTrack } = muxMp4({ width: 64, height: 64, codecPrivate: AVC_C, samples: [sample(1, 0, 1_000_000, true)], audioTrack: audio });
    expect(hasAudioTrack).toBe(true); const { table } = audioBoxes(bytes); const stsd = findChild(bytes, table, "stsd");
    const entry = readBoxes(bytes, stsd.bodyStart + 8, stsd.start + stsd.size)[0]; if (!entry) throw new Error("sample entry missing"); expect(entry.type).toBe("mp4a");
    const esds = readBoxes(bytes, entry.bodyStart + 28, entry.start + entry.size).find((part) => part.type === "esds"); if (!esds) throw new Error("esds missing");
    const es = readDescriptor(bytes, esds.bodyStart + 4); expect(es.tag).toBe(3);
    const decoder = readDescriptor(bytes, es.body + 3); expect(decoder.tag).toBe(4); expect(bytes[decoder.body]).toBe(0x40); expect(bytes[decoder.body + 1]).toBe(0x15);
    const asc = readDescriptor(bytes, decoder.body + 13); expect(asc.tag).toBe(5); expect(bytes.subarray(asc.body, asc.end)).toEqual(audio.codecPrivate);
    const sl = readDescriptor(bytes, decoder.end); expect(sl.tag).toBe(6); expect(bytes[sl.body]).toBe(2);
    const offset = u32At(bytes, findChild(bytes, table, "stco").bodyStart + 8); expect(bytes.subarray(offset, offset + 4)).toEqual(new Uint8Array([0x21, 0, 0x21, 1]));
  });
  it("movie clock·edit list·마지막 packet 길이로 앞 지연과 뒤 padding을 표본 단위로 제거한다", () => {
    const { bytes } = muxMp4({ width: 64, height: 64, codecPrivate: AVC_C, samples: [sample(1, 0, 1_000_000, true)], audioTrack: aacTrack() });
    const { moov, track, media, table } = audioBoxes(bytes); const mvhd = findChild(bytes, moov, "mvhd");
    expect(u32At(bytes, mvhd.bodyStart + 12)).toBe(48000); expect(u32At(bytes, mvhd.bodyStart + 16)).toBe(48000);
    const mdhd = findChild(bytes, media, "mdhd"); expect(u32At(bytes, mdhd.bodyStart + 12)).toBe(48000); expect(u32At(bytes, mdhd.bodyStart + 16)).toBe(49023);
    const edit = findChild(bytes, findChild(bytes, track, "edts"), "elst"); expect(u32At(bytes, edit.bodyStart + 4)).toBe(1); expect(u32At(bytes, edit.bodyStart + 8)).toBe(47999); expect(u32At(bytes, edit.bodyStart + 12)).toBe(1024);
    const stts = findChild(bytes, table, "stts"); expect(u32At(bytes, stts.bodyStart + 4)).toBe(2); expect(u32At(bytes, stts.bodyStart + 8)).toBe(47); expect(u32At(bytes, stts.bodyStart + 12)).toBe(1024); expect(u32At(bytes, stts.bodyStart + 16)).toBe(1); expect(u32At(bytes, stts.bodyStart + 20)).toBe(895);
  });
  it("ASC와 패킷 계약을 위반하면 AAC인 척 결과물을 만들지 않는다", () => {
    const request = { width: 64, height: 64, codecPrivate: AVC_C, samples: threeSamples() };
    expect(() => muxMp4({ ...request, audioTrack: { ...aacTrack(), sampleRate: 44100 } })).toThrow();
    expect(() => muxMp4({ ...request, audioTrack: { ...aacTrack(), encoderDelayFrames: -1 } })).toThrow();
    expect(() => muxMp4({ ...request, audioTrack: { ...aacTrack(), samples: aacTrack().samples.slice(1) } })).toThrow();
    expect(() => muxMp4({ ...request, audioTrack: { ...aacTrack(), samples: aacTrack().samples.map(() => ({ data: new Uint8Array([0xff, 0xf1]) })) } })).toThrow(/ADTS/);
  });
  it("기존 sowt 트랙과 기본 millisecond movie clock은 그대로 유지한다", () => {
    const pcm = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]); const { bytes, hasAudioTrack } = muxMp4({ width: 64, height: 64, codecPrivate: AVC_C, samples: threeSamples(), audioTrack: { pcmS16Le: pcm, sampleRate: 48000, channels: 2 } });
    expect(hasAudioTrack).toBe(true); const { moov, table } = audioBoxes(bytes); const stsd = findChild(bytes, table, "stsd"); const entry = readBoxes(bytes, stsd.bodyStart + 8, stsd.start + stsd.size)[0];
    expect(entry?.type).toBe("sowt"); expect(u32At(bytes, findChild(bytes, moov, "mvhd").bodyStart + 12)).toBe(1000);
    const offset = u32At(bytes, findChild(bytes, table, "stco").bodyStart + 8); expect(bytes.subarray(offset, offset + pcm.length)).toEqual(pcm);
  });
  it("일반 ASC와 SBR 미사용 확장을 읽고 HE-AAC·960프레임 설정은 거부한다", () => {
    expect(readMp4AacAudioSpecificConfig(new Uint8Array([0x11, 0x90]))).toEqual({ sampleRate: 48000, channels: 2 });
    expect(readMp4AacAudioSpecificConfig(new Uint8Array([0x11, 0x90, 0x56, 0xe5, 0]))).toEqual({ sampleRate: 48000, channels: 2 });
    expect(() => readMp4AacAudioSpecificConfig(new Uint8Array([0x11, 0x94]))).toThrow();
    expect(() => readMp4AacAudioSpecificConfig(new Uint8Array([0x2b, 0x90]))).toThrow();
  });
});
