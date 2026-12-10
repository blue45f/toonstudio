import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
  applyStudioBg3dShot,
  captureStudioBg3dShot,
  parseStudioBg3dSceneDocument,
  serializeStudioBg3dSceneDocument,
} from "./studio-bg3d-scene-document";
import { applyStudioBg3dOutputStyle, createStudioBg3dOutputStylePorts } from "./studio-bg3d-output-style-ports";
import { createStudioBg3dWorkbenchHostPorts } from "./studio-bg3d-workbench-host-ports";
import { renderStudioBg3dLtLayers } from "./studio-bg3d-lt-render";
import type { StudioBg3dSceneDocument } from "./studio-bg3d-scene-document";

function scene() {
  const captured = captureStudioBg3dShot(DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, { id: "shot-a", name: "현재 컷" });
  if (!captured) throw new Error("검증용 컷 생성 실패");
  return captured;
}

describe("작업대 선·톤 출력 명령", () => {
  it("프리셋과 조정 값을 정본·현재 컷에 저장하고 다시 열 때 복원한다", () => {
    const before = scene();
    const styled = applyStudioBg3dOutputStyle(before, { kind: "preset", id: "monochrome-manga" });
    if (!styled) throw new Error("프리셋 적용 실패");
    const next = applyStudioBg3dOutputStyle(styled, { kind: "tone", patch: { frequency: 83, angleDegrees: -25 } });
    expect(next?.output.tone).toMatchObject({ frequency: 83, angleDegrees: -25 });
    expect(next?.shots?.[0]?.output?.tone).toEqual(next?.output.tone);
    expect(next?.camera).toEqual(before.camera);
    expect(next?.lighting).toEqual(before.lighting);
    expect(next?.output.exportHeight).toBe(before.output.exportHeight);
    const encoded = serializeStudioBg3dSceneDocument(next);
    if (!encoded) throw new Error("출력 스타일 저장 실패");
    expect(applyStudioBg3dShot(parseStudioBg3dSceneDocument(encoded), "shot-a")?.output.tone).toEqual(next?.output.tone);
  });

  it("UI 설정으로 바뀐 정본이 실제 LT 렌더 픽셀을 바꾼다", () => {
    const base = scene();
    const next = applyStudioBg3dOutputStyle(base, { kind: "tone", patch: {
      mode: "screentone", type: "pattern", pattern: "crosshatch", frequency: 60, angleDegrees: 15, opacity: 0.7,
    } });
    if (!next) throw new Error("스크린톤 적용 실패");
    const rgba = new Uint8ClampedArray(32 * 32 * 4);
    for (let index = 0; index < 32 * 32; index += 1) rgba.set([80, 120, 160, 255], index * 4);
    const input = { width: 32, height: 32, rgba };
    const beforeRaster = renderStudioBg3dLtLayers(input, base.output);
    const afterRaster = renderStudioBg3dLtLayers(input, next.output);
    const tone = afterRaster.layers.find((layer) => layer.role === "tone");
    expect(tone).toBeDefined();
    expect(tone?.data).not.toEqual(beforeRaster.layers[0]?.data);
    expect(new Set(tone?.data.filter((_value, index) => index % 4 === 3)).size).toBeGreaterThan(1);
    expect(rgba.slice(0, 4)).toEqual(new Uint8ClampedArray([80, 120, 160, 255]));
  });

  it("실제 작업대 브리지는 최신 문서와 기존 undo 커밋을 사용한다", () => {
    let current = scene();
    const before = current;
    let locked = false;
    const commit = vi.fn((_previous: StudioBg3dSceneDocument, next: StudioBg3dSceneDocument) => { current = next; return true; });
    const host = {
      open: true, get sceneBaseDocument() { return current; },
      cameraLensInteractionLocked: () => locked,
      readCurrentCanonicalSceneForShot: () => current, commitAppliedShot: commit,
    };
    const ports = createStudioBg3dWorkbenchHostPorts(host).outputStyle;
    expect(ports?.available).toBe(true);
    expect(ports?.apply({ kind: "line", patch: { color: "#884422", widthPx: 2 } })).toBe(true);
    expect(commit).toHaveBeenCalledWith(before, current);
    expect(current.output.line.color).toBe("#884422");
    locked = true;
    expect(ports?.apply({ kind: "line", patch: { enabled: false } })).toBe(false);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("텍스트로 복사한 스타일은 기존 LT 프리셋 계약으로만 붙여넣는다", () => {
    const source = applyStudioBg3dOutputStyle(scene(), { kind: "preset", id: "rough-pen" });
    if (!source) throw new Error("복사할 프리셋 적용 실패");
    const ports = createStudioBg3dOutputStylePorts({ open: true, sceneBaseDocument: source,
      cameraLensInteractionLocked: () => false, readCurrentCanonicalSceneForShot: () => source, commitAppliedShot: () => true });
    const text = ports.copy();
    if (!text) throw new Error("스타일 복사 실패");
    const target = scene();
    const next = applyStudioBg3dOutputStyle(target, { kind: "paste", payload: text });
    expect(next?.output.line).toEqual(source.output.line);
    expect(next?.output.tone).toEqual(source.output.tone);
    expect(next?.nodes).toEqual(target.nodes);
    expect(applyStudioBg3dOutputStyle(target, { kind: "paste", payload: '{"camera":{"fov":99}}' })).toBeNull();
    expect(applyStudioBg3dOutputStyle(target, { kind: "paste", payload: text.replace('"widthPx":', '"unknown":') })).toBeNull();
  });

  it("잘못된 값과 연결되지 않은 호스트는 저장하지 않는다", () => {
    const document = scene();
    expect(applyStudioBg3dOutputStyle(document, { kind: "tone", patch: { frequency: Number.NaN } })).toBeNull();
    expect(applyStudioBg3dOutputStyle(document, { kind: "tone", patch: { levels: 99 } })).toBeNull();
    expect(applyStudioBg3dOutputStyle(document, { kind: "preset", id: "missing" })).toBeNull();
    const ports = createStudioBg3dOutputStylePorts({});
    expect(ports.available).toBe(false);
    expect(ports.apply({ kind: "line", patch: { enabled: true } })).toBe(false);
    expect(ports.copy()).toBeNull();
  });
});
