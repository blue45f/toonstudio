/** 정해진 길이의 검증 WebM에서 트랙과 프레임 시각을 읽는다. */
function readWebm(bytes: Uint8Array) {
  const vint = (at: number, marker: boolean) => {
    const first = bytes[at];
    if (first === undefined || first === 0) throw new Error("WebM 길이 헤더가 잘렸어요.");
    let width = 1;
    while (width <= 8 && !(first & (0x80 >> (width - 1)))) width += 1;
    if (width > 8 || at + width > bytes.length) throw new Error("WebM 정수 길이가 올바르지 않아요.");
    let value = marker ? first : first & ((0x80 >> (width - 1)) - 1);
    for (let index = 1; index < width; index += 1) value = value * 256 + (bytes[at + index] ?? 0);
    return { value, width };
  };
  const elements = (start: number, end: number) => {
    const found = [];
    for (let offset = start; offset < end;) {
      const id = vint(offset, true);
      const size = vint(offset + id.width, false);
      const body = offset + id.width + size.width;
      const next = body + size.value;
      if (!Number.isSafeInteger(next) || next > end || next <= offset) throw new Error("WebM 구획 범위가 올바르지 않아요.");
      found.push({ id: id.value, start: body, end: next });
      offset = next;
    }
    return found;
  };
  type Element = ReturnType<typeof elements>[number];
  const children = (element: Element) => elements(element.start, element.end);
  const required = (entries: Element[], id: number) => {
    const entry = entries.find((item) => item.id === id);
    if (!entry) throw new Error(`WebM 요소 0x${id.toString(16)}가 없어요.`);
    return entry;
  };
  const payload = (element: Element) => bytes.subarray(element.start, element.end);
  const uint = (element: Element) => payload(element).reduce((value, byte) => value * 256 + byte, 0);
  const segment = children(required(elements(0, bytes.length), 0x18538067));
  const tracks = children(required(segment, 0x1654ae6b)).filter((item) => item.id === 0xae).map(children);
  const types = tracks.map((track) => uint(required(track, 0x83)));
  return { vint, children, required, payload, uint, segment, tracks, types };
}

export function trackTypes(bytes: Uint8Array): number[] {
  return readWebm(bytes).types;
}

export function sampleFrameTimestamps(timestamps: readonly number[], times: readonly number[], durationSec: number): number[] {
  if (timestamps[0] !== 0 || timestamps.some((time, index) => index > 0 && time <= timestamps[index - 1]!)) {
    throw new Error("출력 WebM의 프레임 시각 순서가 올바르지 않아요.");
  }
  return times.map((time) => {
    if (!(time >= 0 && time < durationSec)) throw new Error(`마스크 판독 시각 ${time}초가 영상 밖이에요.`);
    return timestamps.findLast((timestamp) => timestamp <= Math.round(time * 1_000_000))!;
  });
}

export async function inspectMaskFrames<T extends object>(bytes: Uint8Array, times: readonly number[], durationSec: number, measure: (frame: VideoFrame, time: number) => T) {
  const { vint, children, required, payload, uint, segment, tracks, types } = readWebm(bytes);
  const track = tracks[0];
  if (!track || types.length !== 1 || types[0] !== 1) throw new Error("출력 마스크는 영상 트랙 하나여야 해요.");
  const trackNumber = uint(required(track, 0xd7));
  const codecId = new TextDecoder().decode(payload(required(track, 0x86)));
  const codec = new Map([["V_VP8", "vp8"], ["V_VP9", "vp09.00.11.08"]]).get(codecId);
  if (!codec) throw new Error(`출력 마스크의 코덱 ${codecId}을 디코딩할 수 없어요.`);
  const scale = uint(required(children(required(segment, 0x1549a966)), 0x2ad7b1));
  const chunks = segment.filter(({ id }) => id === 0x1f43b675).flatMap((cluster) => {
    const entries = children(cluster);
    const timestamp = uint(required(entries, 0xe7));
    return entries.filter(({ id }) => id === 0xa3).map((block) => {
      const blockTrack = vint(block.start, false);
      const header = block.start + blockTrack.width;
      const flags = bytes[header + 2]!;
      if (header + 3 >= block.end || blockTrack.value !== trackNumber || (flags & 0x06)) {
        throw new Error("출력 마스크의 영상 블록이 잘렸거나 지원 범위를 벗어났어요.");
      }
      const relative = new DataView(bytes.buffer, bytes.byteOffset + header, 2).getInt16(0);
      return new EncodedVideoChunk({ type: flags & 0x80 ? "key" : "delta",
        timestamp: Math.round((timestamp + relative) * scale / 1000), data: bytes.subarray(header + 3, block.end) });
    });
  });
  const expected = sampleFrameTimestamps(chunks.map(({ timestamp }) => timestamp), times, durationSec);
  const samples = new Map<number, T>();
  const decoded = new Set<number>();
  let failure: unknown;
  // seeked 뒤에도 이전 프레임이 남을 수 있다. 파일 시각과 실제 디코더가 돌려준 시각을 맞춘다.
  const decoder = new VideoDecoder({
    output(frame) {
      try {
        decoded.add(frame.timestamp);
        expected.forEach((timestamp, index) => {
          if (timestamp === frame.timestamp) samples.set(index, measure(frame, times[index]!));
        });
      } catch (error) { failure ??= error; }
      finally { frame.close(); }
    },
    error(error) { failure ??= error; },
  });
  try {
    decoder.configure({ codec });
    for (const chunk of chunks) decoder.decode(chunk);
    await decoder.flush();
    if (failure) throw failure;
    if (decoded.size !== chunks.length || samples.size !== times.length) throw new Error("출력 마스크의 프레임을 모두 디코딩하지 못했어요.");
    return { tracks: types, samples: expected.map((timestamp, index) => ({ ...samples.get(index)!, frameTimestampUs: timestamp })) };
  } finally {
    if (decoder.state !== "closed") decoder.close();
  }
}
