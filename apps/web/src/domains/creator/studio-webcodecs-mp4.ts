/**
 * Studio WebCodecs — 순수 TypeScript MP4(ISO BMFF) muxer.
 *
 * WebCodecs VideoEncoder가 뱉은 H.264(avc) 청크와 선택적 16-bit PCM 오디오(`sowt`)를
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

export interface MuxMp4Request {
  readonly width: number;
  readonly height: number;
  /** AVCDecoderConfigurationRecord 원본 바이트. */
  readonly codecPrivate: Uint8Array;
  readonly samples: readonly Mp4SampleInput[];
  /** 미디어 타임스케일(초당 틱). 기본 1_000_000 — µs 타임스탬프를 정확히 담는다. */
  readonly timescale?: number;
  /** 선택적 멀티플렉싱 오디오 트랙. 미지정이면 기존과 동일한 비디오 단일 트랙을 생성한다. */
  readonly audioTrack?: Mp4PcmAudioTrackInput | null;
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

function buildMvhd(durationMs: number, nextTrackId = 2): ByteBuilder {
  const body = new ByteBuilder();
  body.u32(0); // creation_time — 결정성 위해 0
  body.u32(0); // modification_time
  body.u32(MOVIE_TIMESCALE);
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

// ── 본체 ──────────────────────────────────────────────────────────────

function buildFtyp(): ByteBuilder {
  const body = new ByteBuilder();
  body.ascii("isom");
  body.u32(0x200);
  body.ascii("isom").ascii("iso2").ascii("avc1").ascii("mp41");
  return box("ftyp", body);
}

/**
 * H.264 샘플들과 선택적 PCM 오디오 트랙을 MP4 파일 바이트로 조립한다.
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
  const audioBytesPerFrame = rawAudio ? rawAudio.channels * 2 : 0;
  const audioSampleFrames =
    rawAudio && audioBytesPerFrame > 0
      ? Math.floor(rawAudio.pcmS16Le.byteLength / audioBytesPerFrame)
      : 0;
  const hasAudioTrack = Boolean(rawAudio && audioSampleFrames > 0);
  const trimmedAudioBytes =
    hasAudioTrack && rawAudio
      ? rawAudio.pcmS16Le.subarray(0, audioSampleFrames * audioBytesPerFrame)
      : null;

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
  trakBody.push(buildTkhd(1, request.width, request.height, durationMs, 0).build());
  trakBody.push(mdia.build());
  const videoTrak = box("trak", trakBody);

  const moovBody = new ByteBuilder();
  moovBody.push(buildMvhd(durationMs, hasAudioTrack ? 3 : 2).build());
  moovBody.push(videoTrak.build());
  if (hasAudioTrack && rawAudio) {
    const audioChunkOffset = videoChunkOffset + totalVideoBytes;
    moovBody.push(buildAudioTrak(rawAudio, audioSampleFrames, audioChunkOffset).build());
  }
  const moov = box("moov", moovBody);

  const mdatBody = new ByteBuilder();
  for (const sample of samples) mdatBody.push(sample.data);
  if (trimmedAudioBytes) mdatBody.push(trimmedAudioBytes);
  const mdat = box("mdat", mdatBody);

  const file = new ByteBuilder();
  file.push(ftyp.build());
  file.push(mdat.build());
  file.push(moov.build());

  return { bytes: file.build(), sampleCount: samples.length, durationUs, hasAudioTrack };
}

/** 결과 MIME — 코덱 문자열이 있으면 함께 표기한다. */
export function mp4MimeType(codecString?: string): string {
  return codecString ? `video/mp4; codecs="${codecString}"` : "video/mp4";
}
