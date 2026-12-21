/**
 * 표준 MIDI 파일(Standard MIDI File, SMF Format 1 · `MThd` + 3 `MTrk` · 480 PPQ)
 * 컷 마커 동기화 & 캐릭터 라이트모티프 템프 스코어(`.mid`) 바이너리 컴파일러·역파서 검증기.
 *
 * - Track 0: BPM 템포 메타(`0xFF 0x51`), 4/4 박자표(`0xFF 0x58`), 컷 전환 UTF-8 마커(`0xFF 0x06`).
 * - Track 1: 장르 선법(D 도리안 / F 리디안 / A 화성 단음계) 기반 캐릭터 라이트모티프 리드 선율.
 * - Track 2: 컷 텐션 곡선 연동 3화음 시네마틱 패드 보이싱(Note-On/Note-Off 무결성 100% 보장).
 */
import type { PlotrDocumentState } from "./story-beat-types";
import { effectiveClipDurationSec, type StoryMovieTimelineState } from "./story-movie-timeline";

export const MIDI_TICKS_PER_QUARTER = 480;

export interface ParsedStandardMidiSummary {
  readonly format: number;
  readonly trackCount: number;
  readonly ticksPerQuarter: number;
  readonly bpm: number;
  readonly markerLabels: readonly string[];
  readonly totalNoteOnCount: number;
  readonly totalNoteOffCount: number;
  readonly balancedNotes: boolean;
}

function encodeVlq(value: number): readonly number[] {
  let v = Math.max(0, Math.floor(value));
  const bytes = [v & 0x7f];
  v >>>= 7;
  while (v > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  return bytes;
}

function decodeVlq(
  bytes: Uint8Array,
  offset: number,
): { readonly value: number; readonly nextOffset: number } {
  let value = 0;
  let cursor = offset;
  for (let i = 0; i < 4 && cursor < bytes.length; i += 1) {
    const b = bytes[cursor] ?? 0;
    cursor += 1;
    value = (value << 7) | (b & 0x7f);
    if ((b & 0x80) === 0) break;
  }
  return { value, nextOffset: cursor };
}

interface MidiRawEvent {
  readonly tick: number;
  readonly data: readonly number[];
}

function serializeMidiTrackChunk(events: readonly MidiRawEvent[]): Uint8Array {
  const sorted = [...events].sort((a, b) => a.tick - b.tick);
  const body: number[] = [];
  let prevTick = 0;
  for (const ev of sorted) {
    const delta = Math.max(0, ev.tick - prevTick);
    prevTick = Math.max(prevTick, ev.tick);
    for (const b of encodeVlq(delta)) body.push(b);
    for (const b of ev.data) body.push(b & 0xff);
  }
  // End of Track meta event (delta 0, FF 2F 00)
  body.push(0x00, 0xff, 0x2f, 0x00);

  const chunk = new Uint8Array(8 + body.length);
  chunk[0] = 0x4d; // M
  chunk[1] = 0x54; // T
  chunk[2] = 0x72; // r
  chunk[3] = 0x6b; // k
  const view = new DataView(chunk.buffer);
  view.setUint32(4, body.length, false);
  for (let i = 0; i < body.length; i += 1) {
    chunk[8 + i] = body[i]!;
  }
  return chunk;
}

function resolveGenreScaleIntervals(doc?: PlotrDocumentState): {
  readonly rootMidi: number;
  readonly scaleOffsets: readonly number[];
} {
  if (doc?.templateId === "rofan" || doc?.templateId === "campus-romance") {
    // F Lydian (밝고 서정적인 로판·청춘물 선법)
    return { rootMidi: 65, scaleOffsets: [0, 2, 4, 6, 7, 9, 11] };
  }
  if (doc?.templateId === "thriller" || doc?.templateId === "regression-hunter") {
    // D Harmonic Minor (긴박한 스릴러·회귀 헌터물 선법)
    return { rootMidi: 62, scaleOffsets: [0, 2, 3, 5, 7, 8, 11] };
  }
  // D Dorian 시네마틱 기본 선법
  return { rootMidi: 62, scaleOffsets: [0, 2, 3, 5, 7, 9, 10] };
}

export function compileMovieLeitmotifMidiBytes(
  timeline: StoryMovieTimelineState,
  options?: {
    readonly bpm?: number;
    readonly document?: PlotrDocumentState;
  },
): Uint8Array {
  const safeBpm = Math.max(40, Math.min(240, Math.round(options?.bpm ?? 120)));
  const usPerQuarter = Math.round(60_000_000 / safeBpm);
  const encoder = new TextEncoder();
  const { rootMidi, scaleOffsets } = resolveGenreScaleIntervals(options?.document);
  const cutById = new Map(options?.document?.cuts.map((c) => [c.id, c]) ?? []);

  const conductorEvents: MidiRawEvent[] = [
    {
      tick: 0,
      data: [
        0xff,
        0x51,
        0x03,
        (usPerQuarter >>> 16) & 0xff,
        (usPerQuarter >>> 8) & 0xff,
        usPerQuarter & 0xff,
      ],
    },
    { tick: 0, data: [0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08] },
  ];

  // Program Change: Ch0 = 73 (Flute/Lead), Ch1 = 48 (String Ensemble 1)
  const leadEvents: MidiRawEvent[] = [{ tick: 0, data: [0xc0, 73] }];
  const padEvents: MidiRawEvent[] = [{ tick: 0, data: [0xc1, 48] }];

  const ticksPerSec = (safeBpm / 60) * MIDI_TICKS_PER_QUARTER;
  let cursorTick = 0;

  timeline.clips.forEach((clip, idx) => {
    const cut = cutById.get(clip.sourceCutId);
    const tension = cut?.tensionScore ?? 65;
    const durTicks = Math.max(
      MIDI_TICKS_PER_QUARTER,
      Math.round(effectiveClipDurationSec(clip) * ticksPerSec),
    );

    const markerText = encoder.encode(`#${idx + 1} ${clip.labelKo} [T${tension}]`);
    conductorEvents.push({
      tick: cursorTick,
      data: [0xff, 0x06, ...encodeVlq(markerText.length), ...Array.from(markerText)],
    });

    // 시네마틱 3화음 패드 보이싱 (1옥타브 아래)
    const chordDegree = (idx * 3) % scaleOffsets.length;
    const chordPitches = [
      rootMidi - 12 + scaleOffsets[chordDegree]!,
      rootMidi - 12 + scaleOffsets[(chordDegree + 2) % scaleOffsets.length]!,
      rootMidi - 12 + scaleOffsets[(chordDegree + 4) % scaleOffsets.length]!,
    ];
    const padVel = Math.max(42, Math.min(96, Math.round(38 + tension * 0.52)));
    const padEndTick = cursorTick + Math.max(120, durTicks - 24);
    for (const pitch of chordPitches) {
      padEvents.push({ tick: cursorTick, data: [0x91, pitch, padVel] });
      padEvents.push({ tick: padEndTick, data: [0x81, pitch, 0x40] });
    }

    // 라이트모티프 리드 멜로디 (텐션이 높을수록 8분음표 밀도·음역 상승)
    const stepTicks = tension >= 80 ? MIDI_TICKS_PER_QUARTER / 2 : MIDI_TICKS_PER_QUARTER;
    const noteCount = Math.max(1, Math.min(16, Math.floor(durTicks / stepTicks)));
    const octaveLift = tension >= 85 ? 12 : 0;
    const motifSeed = (cut?.referencedAssetIds[0]?.charCodeAt(0) ?? idx * 5) & 0x07;

    for (let nIdx = 0; nIdx < noteCount; nIdx += 1) {
      const startT = cursorTick + nIdx * stepTicks;
      const gateT = Math.max(80, Math.floor(stepTicks * 0.82));
      const deg = (motifSeed + nIdx * 2) % scaleOffsets.length;
      const pitch = Math.min(96, rootMidi + octaveLift + scaleOffsets[deg]!);
      const vel = Math.max(52, Math.min(118, Math.round(54 + tension * 0.58)));
      leadEvents.push({ tick: startT, data: [0x90, pitch, vel] });
      leadEvents.push({ tick: startT + gateT, data: [0x80, pitch, 0x40] });
    }

    cursorTick += durTicks;
  });

  const trk0 = serializeMidiTrackChunk(conductorEvents);
  const trk1 = serializeMidiTrackChunk(leadEvents);
  const trk2 = serializeMidiTrackChunk(padEvents);

  const totalLen = 14 + trk0.length + trk1.length + trk2.length;
  const out = new Uint8Array(totalLen);
  const view = new DataView(out.buffer);
  // MThd header (14 bytes)
  out[0] = 0x4d;
  out[1] = 0x54;
  out[2] = 0x68;
  out[3] = 0x64;
  view.setUint32(4, 6, false);
  view.setUint16(8, 1, false); // Format 1
  view.setUint16(10, 3, false); // 3 tracks
  view.setUint16(12, MIDI_TICKS_PER_QUARTER, false);

  let pos = 14;
  out.set(trk0, pos);
  pos += trk0.length;
  out.set(trk1, pos);
  pos += trk1.length;
  out.set(trk2, pos);
  return out;
}

/** 생성된 SMF `.mid` 바이너리의 청크 구조·BPM·컷 마커·Note-On/Off 짝 무결성을 역파싱 검증한다. */
export function inspectStandardMidiBytes(midiBytes: Uint8Array): ParsedStandardMidiSummary {
  if (midiBytes.length < 14) throw new Error("유효한 SMF MIDI 헤더 길이가 아니에요.");
  const view = new DataView(midiBytes.buffer, midiBytes.byteOffset, midiBytes.byteLength);
  if (view.getUint32(0, false) !== 0x4d546864) {
    throw new Error("SMF MThd 시그니처가 일치하지 않아요.");
  }
  const format = view.getUint16(8, false);
  const trackCount = view.getUint16(10, false);
  const ticksPerQuarter = view.getUint16(12, false);

  const decoder = new TextDecoder();
  const markerLabels: string[] = [];
  let bpm = 120;
  let totalNoteOnCount = 0;
  let totalNoteOffCount = 0;
  let cursor = 14;

  for (let t = 0; t < trackCount; t += 1) {
    if (cursor + 8 > midiBytes.length || view.getUint32(cursor, false) !== 0x4d54726b) {
      throw new Error(`SMF MTrk #${t} 시그니처가 손상됐어요.`);
    }
    const chunkLen = view.getUint32(cursor + 4, false);
    const trackEnd = cursor + 8 + chunkLen;
    let p = cursor + 8;

    while (p < trackEnd) {
      const vlq = decodeVlq(midiBytes, p);
      p = vlq.nextOffset;
      const status = midiBytes[p] ?? 0;
      p += 1;

      if (status === 0xff) {
        const metaType = midiBytes[p] ?? 0;
        p += 1;
        const lenInfo = decodeVlq(midiBytes, p);
        p = lenInfo.nextOffset;
        if (metaType === 0x51 && lenInfo.value === 3) {
          const us =
            ((midiBytes[p] ?? 0) << 16) |
            ((midiBytes[p + 1] ?? 0) << 8) |
            (midiBytes[p + 2] ?? 0);
          if (us > 0) bpm = Math.round(60_000_000 / us);
        } else if (metaType === 0x06) {
          markerLabels.push(decoder.decode(midiBytes.subarray(p, p + lenInfo.value)));
        }
        p += lenInfo.value;
      } else if ((status & 0xf0) === 0x90) {
        const vel = midiBytes[p + 1] ?? 0;
        if (vel > 0) totalNoteOnCount += 1;
        else totalNoteOffCount += 1;
        p += 2;
      } else if ((status & 0xf0) === 0x80) {
        totalNoteOffCount += 1;
        p += 2;
      } else if ((status & 0xf0) === 0xc0 || (status & 0xf0) === 0xd0) {
        p += 1;
      } else {
        p += 2;
      }
    }
    cursor = trackEnd;
  }

  return {
    format,
    trackCount,
    ticksPerQuarter,
    bpm,
    markerLabels,
    totalNoteOnCount,
    totalNoteOffCount,
    balancedNotes: totalNoteOnCount > 0 && totalNoteOnCount === totalNoteOffCount,
  };
}

export function triggerStoryMidiDownload(filename: string, midiBytes: Uint8Array): boolean {
  if (typeof document === "undefined" || typeof URL === "undefined") return false;
  try {
    const safe = new Uint8Array(midiBytes.byteLength);
    safe.set(midiBytes);
    const blob = new Blob([safe.buffer], { type: "audio/midi" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}
