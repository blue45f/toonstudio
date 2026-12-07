import { describe, expect, it } from "vitest";

import {
  buildCutDuckingEnvelopeGeometry,
  clampDialogueOffsetAtSeconds,
  clampSfxCueAtSeconds,
  duckingDbToRatioY,
  moveCutDialogueOffsetAtIndex,
  moveCutSfxCueAtIndex,
  pointerRatioXToCutSeconds,
  pointerRatioYToDuckingDb,
  sampleCutAudioGainAtLocalTime,
  sliceCutPreviewWavBytes,
} from "./motion-webtoon-audio-envelope-scrub";
import type { MotionCut } from "./motion-webtoon-model";

function makeCut(duckingDb?: number): MotionCut {
  return {
    id: "cut-env-1",
    imageUrl: "data:image/png;base64,AAA",
    altKo: "컷 1",
    altEn: "Cut 1",
    direction: { cameraMove: "zoom-in", durationSeconds: 6, intensity: 0.6 },
    transitionIn: "fade",
    bgm: {
      sceneMood: "tension",
      crossfadeSeconds: 1,
      ...(duckingDb !== undefined ? { duckingDb } : {}),
    },
    dialogues: [
      { id: "dlg-1", text: "지금이 기회야!", characterId: "char-1", startOffsetSeconds: 1.2 },
    ],
    sfxCues: [{ kind: "impact", atSeconds: 0.1 }],
  };
}

describe("motion-webtoon-audio-envelope-scrub", () => {
  it("수직 포인터 비율과 덕킹 dB(-24dB ~ 0dB)를 양방향 정확하게 변환한다", () => {
    expect(duckingDbToRatioY(0)).toBe(0);
    expect(duckingDbToRatioY(-12)).toBe(0.5);
    expect(duckingDbToRatioY(-24)).toBe(1);

    expect(pointerRatioYToDuckingDb(0)).toBe(0);
    expect(pointerRatioYToDuckingDb(0.25)).toBe(-6);
    expect(pointerRatioYToDuckingDb(0.5)).toBe(-12);
    expect(pointerRatioYToDuckingDb(1.4)).toBe(-24);
  });

  it("플레이헤드·효과음·대사 시각을 컷 길이 안전 범위로 클램프하고 이동한다", () => {
    expect(pointerRatioXToCutSeconds(0.5, 6)).toBe(3);
    expect(clampSfxCueAtSeconds(9.5, 6)).toBe(5.95);
    expect(clampDialogueOffsetAtSeconds(9.5, 6)).toBe(5.9);

    const movedSfx = moveCutSfxCueAtIndex(
      [
        { kind: "impact", atSeconds: 0.06 },
        { kind: "heartbeat", atSeconds: 2.0 },
      ],
      1,
      4.35,
      6,
    );
    expect(movedSfx).toEqual([
      { kind: "impact", atSeconds: 0.06 },
      { kind: "heartbeat", atSeconds: 4.35 },
    ]);

    const movedDlg = moveCutDialogueOffsetAtIndex(
      [{ id: "d1", text: "대사", characterId: "c1", startOffsetSeconds: 1 }],
      0,
      3.4,
      6,
    );
    expect(movedDlg[0]?.startOffsetSeconds).toBe(3.4);
  });

  it("컷의 어택·홀드·릴리즈 덕킹 커브 SVG 경로와 홀드 구간 게인을 계산한다", () => {
    const cut = makeCut(-12);
    const geometry = buildCutDuckingEnvelopeGeometry(cut);
    expect(geometry.duckingDb).toBe(-12);
    expect(geometry.svgLinePath.startsWith("M 0 ")).toBe(true);
    expect(geometry.handleRatioY).toBe(0.5);

    const holdSample = sampleCutAudioGainAtLocalTime(cut, 0.8);
    expect(holdSample.activeDuckingDb).toBe(-12);
    expect(holdSample.gainPercent).toBe(25);

    const tailSample = sampleCutAudioGainAtLocalTime(cut, 5.8);
    expect(tailSample.activeDuckingDb).toBe(0);
    expect(tailSample.gainPercent).toBe(100);
  });

  it("플레이헤드 위치에서 추출한 1.5초 RIFF/WAVE 슬라이스에 실제 덕킹 감쇠가 반영된다", () => {
    const dryCut: MotionCut = { ...makeCut(0), sfxCues: [] };
    const duckedCut: MotionCut = { ...makeCut(-12), sfxCues: [] };

    const drySlice = sliceCutPreviewWavBytes(dryCut, 0.3, 1.2);
    const duckedSlice = sliceCutPreviewWavBytes(duckedCut, 0.3, 1.2);

    const headerAscii = String.fromCharCode(...drySlice.wavBytes.subarray(0, 4));
    expect(headerAscii).toBe("RIFF");
    expect(drySlice.sliceDurationSeconds).toBeCloseTo(1.2, 1);
    expect(duckedSlice.rmsAmplitude).toBeLessThan(drySlice.rmsAmplitude * 0.45);
  });
});
