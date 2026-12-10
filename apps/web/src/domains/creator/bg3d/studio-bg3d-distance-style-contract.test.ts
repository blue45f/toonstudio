import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  applyStudioBg3dShot, captureStudioBg3dShot, DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  normalizeStudioBg3dSceneDocument, parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument,
  type StudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";
import { patchStudioBg3dLtStyle } from "./studio-bg3d-lt-style-edit";
import { parseStudioBg3dToneClipboard, serializeStudioBg3dToneClipboard, studioBg3dTonePastePatch } from "./studio-bg3d-tone-clipboard";
import { createStudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import { commitStudioBg3dHistoryTransition, resetStudioBg3dCommandHistory, stepStudioBg3dCommandHistory, type StudioBg3dHistoryCommandRefs } from "./studio-bg3d-history-command-adapter";
import { studioBg3dShotBatchNeedsDepth } from "./studio-bg3d-shot-batch-pass-catalog";

const base = DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT;
const lineProfile = { nearPx: 4, farPx: 0.75, referenceMeters: 20 };
const toneProfile = { nearFrequency: 90, farFrequency: 30, referenceMeters: 35 };

function saved(document: StudioBg3dSceneDocument): string {
  const text = serializeStudioBg3dSceneDocument(document);
  if (!text) throw new Error("정본 문서를 저장하지 못했어요.");
  return text;
}

function styled(document = base): StudioBg3dSceneDocument {
  return patchStudioBg3dLtStyle(document, {
    line: { distanceWidth: lineProfile, widthReferenceHeight: 640 },
    tone: { mode: "screentone", type: "pattern", distanceDensity: toneProfile, waveAmount: 0.6, inkStrength: 0.8 },
  });
}

describe("거리 선·톤의 정본 저장 계약", () => {
  it("이전 문서의 고정 SHA256과 저장 왕복을 유지한다", () => {
    const text = readFileSync(new URL("./fixtures/legacy-scene-document-20261023.json", import.meta.url), "utf8").trimEnd();
    const document = parseStudioBg3dSceneDocument(text);
    if (!document) throw new Error("이전 문서 fixture를 열지 못했어요.");
    const serialized = saved(document);
    expect(serialized).toBe(text);
    expect(createHash("sha256").update(serialized).digest("hex"))
      .toBe("df55d009ebe7c37bec88083e5a48df63ad81a1d851e569cf0e422db727d0a8fb");
    expect(document.output.line).not.toHaveProperty("distanceWidth");
    expect(document.output.tone).not.toHaveProperty("distanceDensity");
  });

  it("실제 거리·해상도 기준·물결·진하기를 손실 없이 저장하며 설정 변경은 저장 바이트를 바꾼다", () => {
    const document = styled();
    expect(parseStudioBg3dSceneDocument(saved(document))).toEqual(document);
    expect(saved(document)).not.toBe(saved(base));
    expect(document.output.line.distanceWidth).toEqual(lineProfile);
    expect(document.output.tone.distanceDensity).toEqual(toneProfile);
    expect(base.output.line).not.toHaveProperty("distanceWidth");
    expect(lineProfile).toEqual({ nearPx: 4, farPx: 0.75, referenceMeters: 20 });
  });

  it("정규화는 경계를 제한하고 엄격 파싱은 잘못된 값이나 알 수 없는 중첩 키를 거부한다", () => {
    const invalid = { ...base, output: { ...base.output,
      line: { ...base.output.line, distanceWidth: { nearPx: 100, farPx: -1, referenceMeters: 0 }, widthReferenceHeight: 10 },
      tone: { ...base.output.tone, distanceDensity: { nearFrequency: 0, farFrequency: 999, referenceMeters: 9e9 }, waveAmount: 2, inkStrength: -1 },
    } };
    const normalized = normalizeStudioBg3dSceneDocument(invalid);
    expect(normalized.output.line).toMatchObject({ distanceWidth: { nearPx: 8, farPx: 0.25, referenceMeters: 0.01 }, widthReferenceHeight: 64 });
    expect(normalized.output.tone).toMatchObject({ distanceDensity: { nearFrequency: 1, farFrequency: 200, referenceMeters: 100_000 }, waveAmount: 1, inkStrength: 0 });
    expect(parseStudioBg3dSceneDocument(JSON.stringify(invalid))).toBeNull();
    const document = styled();
    expect(parseStudioBg3dSceneDocument(JSON.stringify({ ...document, output: { ...document.output,
      line: { ...document.output.line, distanceWidth: { ...lineProfile, unknown: true } },
    } }))).toBeNull();
  });

  it("새 컷은 끔을 기억하고 기존 컷의 누락 필드는 계속 상속한다", () => {
    const captured = captureStudioBg3dShot(base, { id: "off", name: "거리 끔" });
    if (!captured) throw new Error("컷 캡처 실패");
    expect(captured.shots?.[0]?.output?.line).toMatchObject({ distanceWidth: null, widthReferenceHeight: null });
    expect(captured.shots?.[0]?.output?.tone).toMatchObject({ distanceDensity: null, waveAmount: 0, inkStrength: 1 });
    const changed = styled(captured);
    const restored = applyStudioBg3dShot(changed, "off");
    expect(restored?.output.line).toMatchObject({ distanceWidth: null, widthReferenceHeight: null });
    expect(restored?.output.tone).toMatchObject({ distanceDensity: null, waveAmount: 0, inkStrength: 1 });

    const legacy = normalizeStudioBg3dSceneDocument({ ...changed, shots: [{ id: "inherit", name: "기존 컷", output: { line: { widthPx: 2 }, tone: { frequency: 40 } } }], activeShotId: "inherit" });
    expect(legacy.shots?.[0]?.output?.line).not.toHaveProperty("distanceWidth");
    expect(parseStudioBg3dSceneDocument(saved(legacy))).toEqual(legacy);
    expect(applyStudioBg3dShot(legacy, "inherit")?.output.line.distanceWidth).toEqual(lineProfile);
    expect(applyStudioBg3dShot(legacy, "inherit")?.output.tone.distanceDensity).toEqual(toneProfile);
  });

  it("거리 설정이 있는 새 컷은 이후의 스타일 변경과 독립적으로 복원된다", () => {
    const document = styled();
    const captured = captureStudioBg3dShot(document, { id: "enabled", name: "거리 설정" });
    if (!captured) throw new Error("컷 캡처 실패");
    const altered = patchStudioBg3dLtStyle(captured, { line: { distanceWidth: null }, tone: { distanceDensity: null, waveAmount: 0, inkStrength: 0.2 } });
    const applied = applyStudioBg3dShot(altered, "enabled");
    expect(applied?.output.line).toEqual(document.output.line);
    expect(applied?.output.tone).toEqual(document.output.tone);
  });
});

describe("톤 복사·붙여넣기와 실행 취소", () => {
  it("버전이 있는 톤 텍스트를 왕복하며 잘못된 입력·과도한 크기·미래 키를 거부한다", () => {
    const tone = styled().output.tone;
    expect(parseStudioBg3dToneClipboard(serializeStudioBg3dToneClipboard(tone))).toEqual(tone);
    for (const text of ["", "{}", "x".repeat(32769), JSON.stringify({ kind: "toonstudio.bg3d.tone", version: 2, tone }),
      JSON.stringify({ kind: "toonstudio.bg3d.tone", version: 1, tone: { ...tone, inkStrength: 2 } }),
      JSON.stringify({ kind: "toonstudio.bg3d.tone", version: 1, tone: { ...tone, future: true } })]) {
      expect(parseStudioBg3dToneClipboard(text)).toBeNull();
    }
  });

  it("이전 형식의 톤 붙여넣기도 대상의 거리·물결을 끄고 한 단계 undo/redo로 왕복한다", () => {
    const before = styled();
    const tone = parseStudioBg3dToneClipboard(serializeStudioBg3dToneClipboard(base.output.tone));
    if (!tone) throw new Error("기존 톤 읽기 실패");
    const after = patchStudioBg3dLtStyle(before, { tone: studioBg3dTonePastePatch(tone) });
    expect(after.output.tone).toMatchObject({ distanceDensity: null, waveAmount: 0, inkStrength: 1 });
    expect(after.output.line).toEqual(before.output.line);
    const refs: StudioBg3dHistoryCommandRefs = { historyRef: { current: [] }, historyIndexRef: { current: -1 }, historyCommandTimelineRef: { current: null } };
    const snapshot = (document: StudioBg3dSceneDocument) => createStudioBg3dHistorySnapshot({ primitives: [], customModels: [], document });
    resetStudioBg3dCommandHistory(refs, snapshot(before));
    commitStudioBg3dHistoryTransition(refs, { before: snapshot(before), after: snapshot(after), source: "inspector", label: "톤 붙여넣기" });
    expect(refs.historyRef.current).toHaveLength(2);
    expect(stepStudioBg3dCommandHistory(refs, "undo")?.state.document.output).toEqual(before.output);
    expect(stepStudioBg3dCommandHistory(refs, "redo")?.state.document.output).toEqual(after.output);
  });

  it("배치 출력은 깊이선이 꺼져 있어도 거리 톤만으로 실제 깊이를 요구한다", () => {
    const line = { depthEnabled: false };
    const tone = styled().output.tone;
    expect(studioBg3dShotBatchNeedsDepth(line, ["tone"], tone)).toBe(true);
    expect(studioBg3dShotBatchNeedsDepth(line, ["tone"], { ...tone, distanceDensity: null })).toBe(false);
    expect(studioBg3dShotBatchNeedsDepth(line, ["tone"], { ...tone, mode: "none" })).toBe(false);
    expect(studioBg3dShotBatchNeedsDepth(line, ["tone"])).toBe(false);
  });
});
