/**
 * Studio WebCodecs — 순수 TypeScript MP4(ISO BMFF) muxer.
 *
 * WebCodecs VideoEncoder가 뱉은 H.264(avc) 청크와 선택적 PCM(`sowt`) 또는 AAC 오디오를
 * 재생 가능한 단일 파일 MP4로 조립한다. studio-webcodecs-webm과 같은 원칙을 따른다:
 *  · 외부 의존성 없음 — 박스 구조를 직접 쓴다.
 *  · 결정적 — 생성/수정 시각을 0으로 고정해 같은 입력이면 같은 바이트가 나온다.
 *  · 비디오 트랙(#1) + 선택적 오디오 트랙(#2), 단일 mdat, moov는 mdat 뒤.
 */

/** muxer에 넣는 인코딩 완료 비디오 샘플 1개. */
export interface Mp4SampleInput {
  readonly data: Uint8Array;
  /** 표시 시작 시각(µs). 단조 증가해야 한다. */
  readonly timestampUs: number;
  /** 표시 길이(µs). 0이면 앞 샘플 간격으로 추정한다. */
  readonly durationUs: number;
  readonly keyFrame: boolean;
}

/** 선택적 16-bit Little-Endian Linear PCM 오디오 트랙 입력(`sowt`). */
export interface Mp4PcmAudioTrackInput {
  readonly pcmS16Le: Uint8Array;
  readonly sampleRate: number;
  readonly channels: 1 | 2;
}

/** ADTS 헤더가 없는 AAC-LC access unit이다. 실제 AudioSpecificConfig가 별도로 필요하다. */
export interface Mp4AacSampleInput { readonly data: Uint8Array }
export interface Mp4AacAudioTrackInput {
  readonly codec: "aac";
  readonly sampleRate: number;
  readonly channels: 1 | 2;
  readonly codecPrivate: Uint8Array;
  readonly samples: readonly Mp4AacSampleInput[];
  /** 인코더가 실제로 보고한 priming 표본 수다. 플랫폼별 추정값을 넣지 않는다. */
  readonly encoderDelayFrames: number;
  readonly sampleFrames: number;
}
export type Mp4AudioTrackInput = Mp4PcmAudioTrackInput | Mp4AacAudioTrackInput;

export function isMp4AacAudioTrack(audio: Mp4AudioTrackInput): audio is Mp4AacAudioTrackInput {
  return "codec" in audio && audio.codec === "aac";
}

/** MPEG-4 AAC-LC, 1024 표본/패킷, 모노·스테레오의 실제 ASC만 받는다. */
export function readMp4AacAudioSpecificConfig(bytes: Uint8Array): { sampleRate: number; channels: 1 | 2 } {
  if (bytes.length < 2 || bytes.length > 64) throw new Error("AAC AudioSpecificConfig 길이가 올바르지 않아요.");
  let offset = 0;
  const read = (count: number): number => {
    if (offset + count > bytes.length * 8) throw new Error("AAC 초기화 정보가 잘렸어요.");
    let value = 0;
    for (let i = 0; i < count; i++, offset++) value = value * 2 + (((bytes[Math.floor(offset / 8)] ?? 0) >> (7 - offset % 8)) & 1);
    return value;
  };
  if (read(5) !== 2) throw new Error("이 MP4 경로는 AAC-LC 오디오만 지원해요.");
  const rateIndex = read(4); const rates = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
  const sampleRate = rateIndex === 15 ? read(24) : rates[rateIndex]; const channels = read(4);
  if (!sampleRate || sampleRate < 8000 || sampleRate > 48000 || (channels !== 1 && channels !== 2) || read(3) !== 0) throw new Error("AAC 표본율·채널·프레임 길이를 지원하지 않아요.");
  // 일부 인코더는 AAC-LC ASC 뒤에 SBR 미사용을 나타내는 sync extension을 붙인다.
  if (bytes.length * 8 - offset >= 16) {
    const extension = read(11);
    if (extension !== 0 && (extension !== 0x2b7 || read(5) !== 5 || read(1) !== 0)) throw new Error("AAC 확장 코덱 설정을 지원하지 않아요.");
  }
  while (offset < bytes.length * 8) if (read(1) !== 0) throw new Error("알 수 없는 AAC 확장 설정이 있어요.");
  return { sampleRate, channels };
}

export interface MuxMp4Request {
  readonly width: number;
  readonly height: number;
  /** AVCDecoderConfigurationRecord 원본 바이트. */
  readonly codecPrivate: Uint8Array;
  readonly samples: readonly Mp4SampleInput[];
  /** 미디어 타임스케일(초당 틱). 기본 1_000_000 — µs 타임스탬프를 정확히 담는다. */
  readonly timescale?: number;
  /** 선택적 멀티플렉싱 오디오 트랙. 미지정이면 기존과 동일한 비디오 단일 트랙을 생성한다. */
  readonly audioTrack?: Mp4AudioTrackInput | null;
}

export interface MuxMp4Result {
  readonly bytes: Uint8Array;
  readonly sampleCount: number;
  readonly durationUs: number;
  readonly hasAudioTrack: boolean;
}

const DEFAULT_TIMESCALE = 1_000_000;
const MOVIE_TIMESCALE = 1000;

// ── 바이트 빌더 ───────────────────────────────────────────────────────

class ByteBuilder {
  private parts: Uint8Array[] = [];
  private length = 0;

  push(bytes: Uint8Array): this {
    this.parts.push(bytes);
    this.length += bytes.byteLength;
    return this;
  }

  u8(value: number): this {
    return this.push(new Uint8Array([value & 0xff]));
  }

  u16(value: number): this {
    const buffer = new Uint8Array(2);
    new DataView(buffer.buffer).setUint16(0, value & 0xffff);
    return this.push(buffer);
  }

  u32(value: number): this {
    const buffer = new Uint8Array(4);
    new DataView(buffer.buffer).setUint32(0, value >>> 0);
    return this.push(buffer);
  }

  fixed16(value: number): this {
    return this.u32(Math.round(value * 65_536) >>> 0);
  }

  ascii(text: string): this {
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i) & 0x7f;
    return this.push(bytes);
  }

  zeros(count: number): this {
    return this.push(new Uint8Array(count));
  }

  get byteLength(): number {
    return this.length;
  }

  build(): Uint8Array {
    const out = new Uint8Array(this.length);
    let offset = 0;
    for (const part of this.parts) {
      out.set(part, offset);
      offset += part.byteLength;
    }
    return out;
  }
}

function box(type: string, body: ByteBuilder): ByteBuilder {
  const out = new ByteBuilder();
  out.u32(body.byteLength + 8);
  out.ascii(type);
  out.push(body.build());
  return out;
}

function fullBox(type: string, version: number, flags: number, body: ByteBuilder): ByteBuilder {
  const inner = new ByteBuilder();
  inner.u8(version);
  inner.u8((flags >> 16) & 0xff).u8((flags >> 8) & 0xff).u8(flags & 0xff);
  inner.push(body.build());
  return box(type, inner);
}

// ── 샘플 테이블 계산 ──────────────────────────────────────────────────

interface SampleTiming {
  readonly deltaTicks: number;
  readonly durationUs: number;
}

function computeSampleTimings(samples: readonly Mp4SampleInput[], timescale: number): SampleTiming[] {
  const timings: SampleTiming[] = [];
  for (let i = 0; i < samples.length; i += 1) {
    const sample = samples[i]!;
    let durationUs = sample.durationUs;
    if (!(durationUs > 0)) {
      const next = samples[i + 1];
      if (next) durationUs = next.timestampUs - sample.timestampUs;
      else if (i > 0) durationUs = timings[i - 1]!.durationUs;
      else durationUs = Math.round(1_000_000 / 30);
    }
    if (!(durationUs > 0)) durationUs = 1;
    timings.push({
      durationUs,
      deltaTicks: Math.max(1, Math.round((durationUs * timescale) / 1_000_000)),
    });
  }
  return timings;
}

function buildSttsBody(timings: readonly SampleTiming[]): ByteBuilder {
  const runs: { count: number; delta: number }[] = [];
  for (const timing of timings) {
    const last = runs[runs.length - 1];
    if (last && last.delta === timing.deltaTicks) last.count += 1;
    else runs.push({ count: 1, delta: timing.deltaTicks });
  }
  const body = new ByteBuilder();
  body.u32(runs.length);
  for (const run of runs) {
    body.u32(run.count);
    body.u32(run.delta);
  }
  return body;
}

// ── 트랙 박스들 ───────────────────────────────────────────────────────

const IDENTITY_MATRIX = [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000] as const;

function writeMatrix(body: ByteBuilder): void {
  for (const value of IDENTITY_MATRIX) body.u32(value);
}

function buildMvhd(durationMs: number, nextTrackId = 2, timescale = MOVIE_TIMESCALE): ByteBuilder {
  const body = new ByteBuilder();
  body.u32(0); // creation_time — 결정성 위해 0
  body.u32(0); // modification_time
  body.u32(timescale);
  body.u32(durationMs);
  body.u32(0x00010000); // rate 1.0
  body.u16(0x0100); // volume 1.0
  body.u16(0); // reserved
  body.zeros(8); // reserved
  writeMatrix(body);
  body.zeros(24); // pre_defined
  body.u32(nextTrackId); // next_track_ID
  return fullBox("mvhd", 0, 0, body);
}

function buildTkhd(
  trackId: number,
  width: number,
  height: number,
  durationMs: number,
  volumeFixed88 = 0,
): ByteBuilder {
  const body = new ByteBuilder();
  body.u32(0); // creation_time
  body.u32(0); // modification_time
  body.u32(trackId); // track_ID
  body.u32(0); // reserved
  body.u32(durationMs);
  body.zeros(8); // reserved
  body.u16(0); // layer
  body.u16(0); // alternate_group
  body.u16(volumeFixed88); // 비디오 0, 오디오 0x0100
  body.u16(0); // reserved
  writeMatrix(body);
  body.fixed16(width);
  body.fixed16(height);
  return fullBox("tkhd", 0, 0x7, body);
}

function buildMdhd(timescale: number, durationTicks: number): ByteBuilder {
  const body = new ByteBuilder();
  body.u32(0);
  body.u32(0);
  body.u32(timescale);
  body.u32(durationTicks);
  body.u16(0x55c4); // language 'und'
  body.u16(0);
  return fullBox("mdhd", 0, 0, body);
}

function buildHdlr(handlerType: "vide" | "soun", handlerName: string): ByteBuilder {
  const body = new ByteBuilder();
  body.u32(0);
  body.ascii(handlerType);
  body.zeros(12);
  body.ascii(handlerName);
  body.u8(0);
  return fullBox("hdlr", 0, 0, body);
}

function buildVmhd(): ByteBuilder {
  const body = new ByteBuilder();
  body.u16(0);
  body.u16(0).u16(0).u16(0);
  return fullBox("vmhd", 0, 1, body);
}

function buildSmhd(): ByteBuilder {
  const body = new ByteBuilder();
  body.u16(0); // balance 0.0
  body.u16(0); // reserved
  return fullBox("smhd", 0, 0, body);
}

function buildDinf(): ByteBuilder {
  const url = fullBox("url ", 0, 1, new ByteBuilder());
  const drefBody = new ByteBuilder();
  drefBody.u32(1);
  drefBody.push(url.build());
  const dref = fullBox("dref", 0, 0, drefBody);
  const body = new ByteBuilder();
  body.push(dref.build());
  return box("dinf", body);
}

function buildAvc1Entry(width: number, height: number, codecPrivate: Uint8Array): ByteBuilder {
  const avcC = box("avcC", new ByteBuilder().push(codecPrivate));
  const body = new ByteBuilder();
  body.zeros(6);
  body.u16(1);
  body.zeros(16);
  body.u16(width);
  body.u16(height);
  body.u32(0x00480000);
  body.u32(0x00480000);
  body.u32(0);
  body.u16(1);
  body.u8(0);
  body.zeros(31);
  body.u16(0x0018);
  body.u16(0xffff);
  body.push(avcC.build());

  const entry = new ByteBuilder();
  entry.u32(body.byteLength + 8);
  entry.ascii("avc1");
  entry.push(body.build());
  return entry;
}

function buildSowtAudioEntry(sampleRate: number, channels: 1 | 2): ByteBuilder {
  const body = new ByteBuilder();
  body.zeros(6); // reserved
  body.u16(1); // data_reference_index
  body.zeros(8); // version(0) + revision(0) + vendor(0)
  body.u16(channels);
  body.u16(16); // sampleSize (16-bit signed LE PCM)
  body.u16(0); // compressionId
  body.u16(0); // packetSize
  body.fixed16(sampleRate);

  const entry = new ByteBuilder();
  entry.u32(body.byteLength + 8);
  entry.ascii("sowt");
  entry.push(body.build());
  return entry;
}

function buildStbl(
  width: number,
  height: number,
  codecPrivate: Uint8Array,
  samples: readonly Mp4SampleInput[],
  timings: readonly SampleTiming[],
  chunkOffset: number,
): ByteBuilder {
  const stsdBody = new ByteBuilder();
  stsdBody.u32(1);
  stsdBody.push(buildAvc1Entry(width, height, codecPrivate).build());
  const stsd = fullBox("stsd", 0, 0, stsdBody);

  const stts = fullBox("stts", 0, 0, buildSttsBody(timings));

  const stscBody = new ByteBuilder();
  stscBody.u32(1);
  stscBody.u32(1);
  stscBody.u32(samples.length);
  stscBody.u32(1);
  const stsc = fullBox("stsc", 0, 0, stscBody);

  const stszBody = new ByteBuilder();
  stszBody.u32(0);
  stszBody.u32(samples.length);
  for (const sample of samples) stszBody.u32(sample.data.byteLength);
  const stsz = fullBox("stsz", 0, 0, stszBody);

  const stcoBody = new ByteBuilder();
  stcoBody.u32(1);
  stcoBody.u32(chunkOffset);
  const stco = fullBox("stco", 0, 0, stcoBody);

  const body = new ByteBuilder();
  body.push(stsd.build());
  body.push(stts.build());
  if (samples.some((sample) => !sample.keyFrame)) {
    const stssBody = new ByteBuilder();
    const keyIndices = samples
      .map((sample, index) => (sample.keyFrame ? index + 1 : 0))
      .filter((index) => index > 0);
    stssBody.u32(keyIndices.length);
    for (const index of keyIndices) stssBody.u32(index);
    body.push(fullBox("stss", 0, 0, stssBody).build());
  }
  body.push(stsc.build());
  body.push(stsz.build());
  body.push(stco.build());
  return box("stbl", body);
}

function buildAudioTrak(
  audio: Mp4PcmAudioTrackInput,
  audioSampleFrames: number,
  audioChunkOffset: number,
): ByteBuilder {
  const sampleRate = Math.max(8000, Math.floor(audio.sampleRate));
  const bytesPerFrame = audio.channels * 2;
  const audioDurationMs = Math.max(1, Math.round((audioSampleFrames / sampleRate) * 1000));

  const stsdBody = new ByteBuilder();
  stsdBody.u32(1);
  stsdBody.push(buildSowtAudioEntry(sampleRate, audio.channels).build());
  const stsd = fullBox("stsd", 0, 0, stsdBody);

  const sttsBody = new ByteBuilder();
  sttsBody.u32(1);
  sttsBody.u32(audioSampleFrames);
  sttsBody.u32(1);
  const stts = fullBox("stts", 0, 0, sttsBody);

  const stscBody = new ByteBuilder();
  stscBody.u32(1);
  stscBody.u32(1);
  stscBody.u32(audioSampleFrames);
  stscBody.u32(1);
  const stsc = fullBox("stsc", 0, 0, stscBody);

  const stszBody = new ByteBuilder();
  stszBody.u32(bytesPerFrame);
  stszBody.u32(audioSampleFrames);
  const stsz = fullBox("stsz", 0, 0, stszBody);

  const stcoBody = new ByteBuilder();
  stcoBody.u32(1);
  stcoBody.u32(audioChunkOffset);
  const stco = fullBox("stco", 0, 0, stcoBody);

  const stblBody = new ByteBuilder();
  stblBody.push(stsd.build());
  stblBody.push(stts.build());
  stblBody.push(stsc.build());
  stblBody.push(stsz.build());
  stblBody.push(stco.build());
  const stbl = box("stbl", stblBody);

  const minfBody = new ByteBuilder();
  minfBody.push(buildSmhd().build());
  minfBody.push(buildDinf().build());
  minfBody.push(stbl.build());
  const minf = box("minf", minfBody);

  const mdiaBody = new ByteBuilder();
  mdiaBody.push(buildMdhd(sampleRate, audioSampleFrames).build());
  mdiaBody.push(buildHdlr("soun", "SoundHandler").build());
  mdiaBody.push(minf.build());
  const mdia = box("mdia", mdiaBody);

  const trakBody = new ByteBuilder();
  trakBody.push(buildTkhd(2, 0, 0, audioDurationMs, 0x0100).build());
  trakBody.push(mdia.build());
  return box("trak", trakBody);
}

function descriptor(tag: number, payload: ByteBuilder): ByteBuilder {
  const lengthBytes: number[] = []; let length = payload.byteLength;
  do { lengthBytes.unshift(length & 127); length = Math.floor(length / 128); } while (length > 0);
  const out = new ByteBuilder().u8(tag);
  for (let i = 0; i < lengthBytes.length; i++) out.u8((lengthBytes[i] ?? 0) | (i < lengthBytes.length - 1 ? 128 : 0));
  return out.push(payload.build());
}

export function validateMp4AacAudioTrack(audio: Mp4AacAudioTrackInput): void {
  const config = readMp4AacAudioSpecificConfig(audio.codecPrivate);
  if (config.sampleRate !== audio.sampleRate || config.channels !== audio.channels || !Number.isSafeInteger(audio.encoderDelayFrames) || audio.encoderDelayFrames < 0 || audio.encoderDelayFrames > 4096 || !Number.isSafeInteger(audio.sampleFrames) || audio.sampleFrames < 1 || audio.sampleFrames > audio.sampleRate * 240) throw new Error("AAC 트랙의 초기화 정보·길이·지연이 맞지 않아요.");
  const required = audio.encoderDelayFrames + audio.sampleFrames;
  if (audio.samples.length !== Math.ceil(required / 1024)) throw new Error("AAC 패킷 수가 priming과 실제 오디오 길이에 맞지 않아요.");
  let bytes = 0;
  for (const sample of audio.samples) {
    if (!sample.data.byteLength || (sample.data[0] === 255 && ((sample.data[1] ?? 0) & 246) === 240)) throw new Error("MP4 AAC에는 비어 있지 않은 raw AAC 패킷이 필요해요. ADTS는 지원하지 않아요.");
    bytes += sample.data.byteLength;
  }
  if (bytes > 16 * 1024 * 1024) throw new Error("압축 AAC 오디오는 16MiB 이하여야 해요.");
}

function buildAacAudioEntry(audio: Mp4AacAudioTrackInput): ByteBuilder {
  const bytes = audio.samples.reduce((sum, sample) => sum + sample.data.byteLength, 0);
  const bitrate = Math.min(0xffffffff, Math.ceil(bytes * 8 * audio.sampleRate / audio.sampleFrames));
  const decoder = new ByteBuilder().u8(0x40).u8(0x15).u8(0).u8(0).u8(0).u32(bitrate).u32(bitrate);
  decoder.push(descriptor(5, new ByteBuilder().push(audio.codecPrivate)).build());
  const es = new ByteBuilder().u16(2).u8(0).push(descriptor(4, decoder).build()).push(descriptor(6, new ByteBuilder().u8(2)).build());
  const body = new ByteBuilder().zeros(6).u16(1).zeros(8).u16(audio.channels).u16(16).u16(0).u16(0).fixed16(audio.sampleRate);
  body.push(fullBox("esds", 0, 0, descriptor(3, es)).build());
  return box("mp4a", body);
}

/** elst는 priming을 제거하고, 마지막 stts delta는 패킷 뒤 padding을 표본 단위로 잘라낸다. */
function buildAacAudioTrak(audio: Mp4AacAudioTrackInput, audioChunkOffset: number): ByteBuilder {
  const required = audio.encoderDelayFrames + audio.sampleFrames;
  const timings = audio.samples.map((_sample, index): SampleTiming => ({ deltaTicks: Math.min(1024, required - index * 1024), durationUs: 0 }));
  const stsd = fullBox("stsd", 0, 0, new ByteBuilder().u32(1).push(buildAacAudioEntry(audio).build()));
  const stsc = fullBox("stsc", 0, 0, new ByteBuilder().u32(1).u32(1).u32(audio.samples.length).u32(1));
  const sizes = new ByteBuilder().u32(0).u32(audio.samples.length); for (const sample of audio.samples) sizes.u32(sample.data.byteLength);
  const stco = fullBox("stco", 0, 0, new ByteBuilder().u32(1).u32(audioChunkOffset));
  const stbl = box("stbl", new ByteBuilder().push(stsd.build()).push(fullBox("stts", 0, 0, buildSttsBody(timings)).build()).push(stsc.build()).push(fullBox("stsz", 0, 0, sizes).build()).push(stco.build()));
  const minf = box("minf", new ByteBuilder().push(buildSmhd().build()).push(buildDinf().build()).push(stbl.build()));
  const mdia = box("mdia", new ByteBuilder().push(buildMdhd(audio.sampleRate, required).build()).push(buildHdlr("soun", "SoundHandler").build()).push(minf.build()));
  const edit = fullBox("elst", 0, 0, new ByteBuilder().u32(1).u32(audio.sampleFrames).u32(audio.encoderDelayFrames).u16(1).u16(0));
  return box("trak", new ByteBuilder().push(buildTkhd(2, 0, 0, audio.sampleFrames, 0x0100).build()).push(box("edts", new ByteBuilder().push(edit.build())).build()).push(mdia.build()));
}

// ── 본체 ──────────────────────────────────────────────────────────────

function buildFtyp(): ByteBuilder {
  const body = new ByteBuilder();
  body.ascii("isom");
  body.u32(0x200);
  body.ascii("isom").ascii("iso2").ascii("avc1").ascii("mp41");
  return box("ftyp", body);
}

/**
 * H.264 샘플들과 선택적 PCM/AAC 오디오 트랙을 MP4 파일 바이트로 조립한다.
 */
export function muxMp4(request: MuxMp4Request): MuxMp4Result {
  const timescale =
    request.timescale && request.timescale > 0 ? Math.floor(request.timescale) : DEFAULT_TIMESCALE;
  const samples = [...request.samples].sort((a, b) => a.timestampUs - b.timestampUs);
  if (samples.length === 0) throw new Error("MP4로 만들 샘플이 없어요.");
  if (request.codecPrivate.byteLength === 0) throw new Error("MP4에 필요한 avcC 코덱 정보가 없어요.");
  if (!(request.width > 0) || !(request.height > 0)) throw new Error("MP4 프레임 크기가 올바르지 않아요.");

  const timings = computeSampleTimings(samples, timescale);
  const durationUs = timings.reduce((sum, timing) => sum + timing.durationUs, 0);
  const durationTicks = timings.reduce((sum, timing) => sum + timing.deltaTicks, 0);
  const durationMs = Math.round(durationUs / 1000);

  const ftyp = buildFtyp();
  const videoChunkOffset = ftyp.byteLength + 8; // ftyp + mdat 헤더
  const totalVideoBytes = samples.reduce((sum, s) => sum + s.data.byteLength, 0);

  const rawAudio = request.audioTrack;
  const aacAudio = rawAudio && isMp4AacAudioTrack(rawAudio) ? rawAudio : null;
  if (aacAudio) validateMp4AacAudioTrack(aacAudio);
  const pcmAudio = rawAudio && !isMp4AacAudioTrack(rawAudio) ? rawAudio : null;
  const audioBytesPerFrame = pcmAudio ? pcmAudio.channels * 2 : 0;
  const audioSampleFrames =
    pcmAudio && audioBytesPerFrame > 0
      ? Math.floor(pcmAudio.pcmS16Le.byteLength / audioBytesPerFrame)
      : 0;
  const hasAudioTrack = Boolean(aacAudio || (pcmAudio && audioSampleFrames > 0));
  const trimmedAudioBytes =
    hasAudioTrack && pcmAudio
      ? pcmAudio.pcmS16Le.subarray(0, audioSampleFrames * audioBytesPerFrame)
      : null;
  // AAC 편집 목록이 정수 표본을 표현하도록 movie clock도 오디오 표본율로 맞춘다.
  const movieTimescale = aacAudio?.sampleRate ?? MOVIE_TIMESCALE;
  const videoMovieTicks = aacAudio ? Math.round(durationUs * movieTimescale / 1_000_000) : durationMs;
  const movieTicks = aacAudio ? Math.max(videoMovieTicks, aacAudio.sampleFrames) : durationMs;

  const stbl = buildStbl(
    request.width,
    request.height,
    request.codecPrivate,
    samples,
    timings,
    videoChunkOffset,
  );
  const minfBody = new ByteBuilder();
  minfBody.push(buildVmhd().build());
  minfBody.push(buildDinf().build());
  minfBody.push(stbl.build());
  const minf = box("minf", minfBody);

  const mdiaBody = new ByteBuilder();
  mdiaBody.push(buildMdhd(timescale, durationTicks).build());
  mdiaBody.push(buildHdlr("vide", "VideoHandler").build());
  mdiaBody.push(minf.build());
  const mdia = box("mdia", mdiaBody);

  const trakBody = new ByteBuilder();
  trakBody.push(buildTkhd(1, request.width, request.height, videoMovieTicks, 0).build());
  trakBody.push(mdia.build());
  const videoTrak = box("trak", trakBody);

  const moovBody = new ByteBuilder();
  moovBody.push(buildMvhd(movieTicks, hasAudioTrack ? 3 : 2, movieTimescale).build());
  moovBody.push(videoTrak.build());
  if (aacAudio) {
    moovBody.push(buildAacAudioTrak(aacAudio, videoChunkOffset + totalVideoBytes).build());
  } else if (hasAudioTrack && pcmAudio) {
    const audioChunkOffset = videoChunkOffset + totalVideoBytes;
    moovBody.push(buildAudioTrak(pcmAudio, audioSampleFrames, audioChunkOffset).build());
  }
  const moov = box("moov", moovBody);

  const mdatBody = new ByteBuilder();
  for (const sample of samples) mdatBody.push(sample.data);
  if (aacAudio) for (const sample of aacAudio.samples) mdatBody.push(sample.data);
  if (trimmedAudioBytes) mdatBody.push(trimmedAudioBytes);
  const mdat = box("mdat", mdatBody);

  const file = new ByteBuilder();
  file.push(ftyp.build());
  file.push(mdat.build());
  file.push(moov.build());

  return { bytes: file.build(), sampleCount: samples.length, durationUs, hasAudioTrack };
}

/** 결과 MIME — 코덱 문자열이 있으면 함께 표기한다. */
export function mp4MimeType(codecString?: string, audioCodec?: "mp4a.40.2"): string {
  const codecs = [codecString, audioCodec].filter(Boolean).join(",");
  return codecs ? `video/mp4; codecs="${codecs}"` : "video/mp4";
}
