import { describe, expect, it, vi } from "vitest";
import type { CreativeImageResult } from "./creative-image-engine";
import {
  REFERENCE_BUNDLE_BYTES, exportReferenceBundle, importReferenceBundle, savedReference, validateWorkspaceReferences,
} from "./creative-reference-bundle";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({
  translateBilingualPair: (_key: string, ko: string) => ko,
}));

const scope = { ownerId: "account/private", projectId: "project:private" };
const image: CreativeImageResult = {
  id: "00000000-0000-4000-8000-000000000001", operation: "generate",
  dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yCVgAAAAASUVORK5CYII=",
  createdAt: 123, width: 1, height: 1, prompt: "비공개 원문", userPrompt: "원래 설명", model: "fixture-model",
};
const second = { ...image, id: "00000000-0000-4000-8000-000000000002", createdAt: 456, dataUrl: "data:image/png;base64,iVBORw0KGgo=" };
const images = [image, second];
function sample() {
  return [savedReference(second, "method", "전경", "인물 위로 넓은 여백"), savedReference(image, "character", "여우", "붉은 털")];
}

describe("보관함 이미지의 참고 묶음", () => {
  it("원본과 계정 식별자를 내보내지 않고 현재 보관함의 같은 결과로만 순서와 지시를 복원한다", () => {
    const originals = sample();
    const raw = exportReferenceBundle(scope, originals, images);
    for (const secret of ["data:", "base64", scope.ownerId, scope.projectId, image.prompt, image.userPrompt, image.model, originals[0]?.id]) {
      expect(raw).not.toContain(secret);
    }
    expect(JSON.parse(raw)).toEqual({ version: 1, scope: expect.any(String), references: [
      { id: second.id, createdAt: second.createdAt, role: "method", label: "전경", guidance: "인물 위로 넓은 여백" },
      { id: image.id, createdAt: image.createdAt, role: "character", label: "여우", guidance: "붉은 털" },
    ] });
    const restored = importReferenceBundle(raw, scope, images);
    expect(restored.map((item) => item.dataUrl)).toEqual([second.dataUrl, image.dataUrl]);
    expect(exportReferenceBundle(scope, restored, images)).toBe(raw);
  });

  it("다른 계정·작품, 삭제, 같은 ID의 다른 생성 시각 중 하나라도 있으면 불러오지 않는다", () => {
    const raw = exportReferenceBundle(scope, sample(), images);
    expect(() => importReferenceBundle(raw, { ...scope, ownerId: "guest" }, images)).toThrow(/계정/u);
    expect(() => importReferenceBundle(raw, { ...scope, projectId: "other" }, images)).toThrow(/작품/u);
    expect(() => importReferenceBundle(raw, scope, [second])).toThrow(/보관함/u);
    expect(() => importReferenceBundle(raw, scope, [second, { ...image, createdAt: 124 }])).toThrow(/보관함/u);
    expect(() => exportReferenceBundle(scope, sample(), [{ ...image, dataUrl: second.dataUrl }, second])).toThrow(/보관함/u);
  });

  it("기기 파일이나 로고는 저장한 원본으로 간주하지 않는다", () => {
    const upload = { id: crypto.randomUUID(), role: "style" as const, dataUrl: image.dataUrl, label: "업로드", guidance: "" };
    expect(() => exportReferenceBundle(scope, [upload], images)).toThrow(/보관함/u);
  });

  it("이미지 삽입, 역할 변조, 손상된 형식과 용량 초과를 거부한다", () => {
    const raw = exportReferenceBundle(scope, sample(), images);
    for (const broken of [
      "", "{", raw.replace('"version":1', '"version":2'), raw.replace('"method"', '"anything"'),
      raw.replace('"method"', '"method","dataUrl":"https://example.invalid"'),
      raw.replace("붉은 털", "글".repeat(1201)), raw.replace("전경", "가".repeat(161)),
      raw.replace("붉은 털", image.dataUrl), " ".repeat(REFERENCE_BUNDLE_BYTES) + raw,
    ]) expect(() => importReferenceBundle(broken, scope, images)).toThrow(/JSON/u);
  });

  it("같은 역할과 이미지가 중복되면 조용히 합치지 않고, 역할을 달리 주면 두 지시를 모두 유지한다", () => {
    const style = savedReference(image, "style", "질감");
    const character = savedReference(image, "character", "주인공");
    expect(() => validateWorkspaceReferences([style, { ...character, role: "style" }])).toThrow(/이미 추가/u);
    const raw = exportReferenceBundle(scope, [style, character], images);
    expect(importReferenceBundle(raw, scope, images)).toHaveLength(2);
    expect(() => importReferenceBundle(raw.replace('"character"', '"style"'), scope, images)).toThrow(/이미 추가/u);
  });

  it("역할별 6장, 요청 16장 제한과 올바르지 않은 원본을 확인한다", () => {
    const inputs = Array.from({ length: 17 }, (_, index) => savedReference({
      ...image, id: crypto.randomUUID(), dataUrl: "data:image/png;base64," + btoa("fixture-" + index),
    }, index < 6 ? "prop" : index < 12 ? "style" : "location", String(index)));
    expect(() => validateWorkspaceReferences(inputs.slice(0, 16))).not.toThrow();
    expect(() => validateWorkspaceReferences(inputs)).toThrow();
    expect(() => validateWorkspaceReferences(inputs.slice(0, 7).map((item) => ({ ...item, role: "style" })))).toThrow();
    expect(() => validateWorkspaceReferences([savedReference({ ...image, dataUrl: "https://example.invalid" }, "style", "invalid")])).toThrow();
  });
});
