import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  createStudioAnimaticFromPages,
  exportStudioAnimaticDocument,
  importStudioAnimaticDocument,
  loadStudioAnimaticDocument,
  planStudioAnimaticPreview,
  saveStudioAnimaticDocument,
  STUDIO_ANIMATIC_KIND,
  STUDIO_ANIMATIC_MAX_IMPORT_BYTES,
  STUDIO_ANIMATIC_MAX_SEGMENTS,
  STUDIO_ANIMATIC_VERSION,
  studioAnimaticStorageKey,
  validateStudioAnimaticDocument,
  type StudioAnimaticDocument,
  type StudioAnimaticStorage,
} from "../timeline/animatic-timeline";
import {
  createStudioTranslationMemoryEntry,
  exportStudioTranslationMemory,
  importStudioTranslationMemory,
  loadStudioTranslationMemory,
  saveStudioTranslationMemory,
  STUDIO_TRANSLATION_MEMORY_KIND,
  STUDIO_TRANSLATION_MEMORY_MAX_IMPORT_BYTES,
  STUDIO_TRANSLATION_MEMORY_MAX_IMPORT_CANDIDATES,
  STUDIO_TRANSLATION_MEMORY_VERSION,
  type StudioTranslationMemoryEntry,
  STUDIO_TRANSLATION_MEMORY_MAX_LOCALE_CHARS,
  STUDIO_TRANSLATION_MEMORY_MAX_REVISION_CHARS,
  STUDIO_TRANSLATION_MEMORY_MAX_SCOPE_CHARS,
  STUDIO_TRANSLATION_MEMORY_MAX_SOURCE_CHARS,
  STUDIO_TRANSLATION_MEMORY_MAX_SPEAKER_CHARS,
  STUDIO_TRANSLATION_MEMORY_MAX_TRANSLATION_CHARS,
  type StudioTranslationMemoryStatus,
} from "../studio-translation-memory";
import { parseStudioAnimaticSubtitles } from "../animatic/studio-animatic-subtitles";
import {
  planStudioBg3dLtLayers,
  STUDIO_BG3D_LT_LAYER_NAMES,
  type StudioBg3dLtLayerPlanFailure,
  type StudioBg3dLtPageElementLike,
} from "../bg3d/studio-bg3d-lt-layer-plan";
import {
  resolveBg3dShotBatchPublicPlanErrorFromCause,
  resolveBg3dTemplateMigrationDataPreservedNote,
  resolveBg3dTemplateMigrationErrorByCode,
  resolveStudioMusicPageError,
  resolveStudioTranslationMemoryCreateError,
  resolveStudioAnimaticError,
  resolveStudioTranslationMemoryExportError,
  resolveStudioTranslationMemoryImportError,
} from "./studio-producer-error-i18n";
import {
  resolveStudioBg3dLtLayerName,
  resolveStudioBg3dLtLayerPlanError,
} from "./studio-producer-error-i18n-bg3d-lt";

/**
 * D4 파일럿 계약 (A4 생산자 진단 T0, 2026-10-23): 생산자
 * importStudioTranslationMemory는 표시 문구 대신 구조화 코드+파라미터를
 * 방출하고, 표시는 표시 지점(패널 setNotice)과 문자열 집계 경계
 * (LoadResult.error 패스스루 2곳)에서만 리졸버로 해석한다.
 * ko 해석 결과는 이관 전 원문과 글자 단위로 동일해야 한다(표시 문구 무변경).
 */

describe("D4 pilot — producer emits structured codes", () => {
  it("emits importTooLarge with size param instead of a message", () => {
    const result = importStudioTranslationMemory("x".repeat(STUDIO_TRANSLATION_MEMORY_MAX_IMPORT_BYTES + 1));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toEqual({ code: "importTooLarge", params: { size: "2.0" } });
  });

  it("emits importInvalidJson / importNotDocument / importUnsupportedDocument", () => {
    const invalidJson = importStudioTranslationMemory("{broken");
    const notDocument = importStudioTranslationMemory("42");
    const unsupported = importStudioTranslationMemory(JSON.stringify({ kind: "other", version: 99, entries: [] }));
    for (const [result, code] of [
      [invalidJson, "importInvalidJson"],
      [notDocument, "importNotDocument"],
      [unsupported, "importUnsupportedDocument"],
    ] as const) {
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe(code);
    }
  });

  it("emits importTooManyCandidates with locale-formatted count param", () => {
    const result = importStudioTranslationMemory(JSON.stringify({
      kind: STUDIO_TRANSLATION_MEMORY_KIND,
      version: STUDIO_TRANSLATION_MEMORY_VERSION,
      entries: Array.from({ length: STUDIO_TRANSLATION_MEMORY_MAX_IMPORT_CANDIDATES + 1 }, () => null),
    }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe("importTooManyCandidates");
    expect(result.error.params?.count).toBe(STUDIO_TRANSLATION_MEMORY_MAX_IMPORT_CANDIDATES.toLocaleString("ko-KR"));
  });
});

describe("D4 pilot — display-side resolution keeps ko copy identical", () => {
  it("resolves every code to the exact pre-migration Korean string", () => {
    expect(resolveStudioTranslationMemoryImportError({ code: "importTooLarge", params: { size: "2.0" } }))
      .toBe("가져오기 파일은 2.0MB 이하여야 해요.");
    expect(resolveStudioTranslationMemoryImportError({ code: "importInvalidJson" }))
      .toBe("번역 메모리 JSON을 해석하지 못했어요.");
    expect(resolveStudioTranslationMemoryImportError({ code: "importNotDocument" }))
      .toBe("번역 메모리 문서 형식이 아니에요.");
    expect(resolveStudioTranslationMemoryImportError({ code: "importUnsupportedDocument" }))
      .toBe("지원하는 ToonStudio 번역 메모리 v1 문서가 아니에요.");
    expect(resolveStudioTranslationMemoryImportError({
      code: "importTooManyCandidates",
      params: { count: STUDIO_TRANSLATION_MEMORY_MAX_IMPORT_CANDIDATES.toLocaleString("ko-KR") },
    })).toBe(`한 번에 최대 ${STUDIO_TRANSLATION_MEMORY_MAX_IMPORT_CANDIDATES.toLocaleString("ko-KR")}개 후보만 가져올 수 있어요.`);
  });

  it("string-aggregator boundary (load passthrough) still yields the original string", () => {
    const storage = { getItem: () => "{broken", setItem: () => undefined, removeItem: () => undefined } as unknown as Storage;
    const loaded = loadStudioTranslationMemory(storage);
    expect(loaded.status).toBe("invalid");
    expect(loaded.error).toBe("번역 메모리 JSON을 해석하지 못했어요.");
  });

  it("producer source no longer carries the five import message literals", () => {
    const producer = readFileSync(new URL("../studio-translation-memory.ts", import.meta.url), "utf-8");
    for (const literal of [
      "번역 메모리 JSON을 해석하지 못했습니다.",
      "번역 메모리 문서 형식이 아닙니다.",
      "지원하는 ToonStudio 번역 메모리 v1 문서가 아닙니다.",
      "개 후보만 가져올 수 있습니다.",
      "MB 이하여야 합니다.`",
    ]) {
      expect(producer).not.toContain(literal);
    }
  });

  it("keeps ko/en key parity in the resolver module", () => {
    // R11: 사전이 코어(tm·animatic) + 형제 모듈 5개로 나뉘어, 패리티는 제품군 전체를 누적해 본다.
    // R12: 형제 모듈이 10개로 늘었다(shotBatchRecovery·projectArchive·interchange 2·liveRaster 추가).
    // R13: 형제 모듈이 12개로 늘었다(liveCrdt·liveRoom 추가, projectArchive에 라벨 10키 추가).
    // R14: 형제 모듈이 19개로 늘었다(storyworld·license·personalCloud·vrmPaint·vrmLibrary·brush·comments 추가, bg3dLt에 detach·shared3d 25키, projectArchive에 cause 11키 추가).
    // R15: 형제 모듈이 39개로 늘었다(exports·exports-raster·asset-library·autosave·opfs-recovery·publish·community-pack·psd-import·will-import·generic3d·shortcut·bible·revision-compare·auto-actions·path-boolean·production·promise·scroll-rhythm·sketch·vector 추가).
    const source = [
      "./studio-producer-error-i18n.ts",
      "./studio-producer-error-i18n-glb.ts",
      "./studio-producer-error-i18n-palette.ts",
      "./studio-producer-error-i18n-dialogue.ts",
      "./studio-producer-error-i18n-bg3d-lt.ts",
      "./studio-producer-error-i18n-bg3d-measure.ts",
      "./studio-producer-error-i18n-shot-batch-recovery.ts",
      "./studio-producer-error-i18n-project-archive.ts",
      "./studio-producer-error-i18n-interchange-cbz.ts",
      "./studio-producer-error-i18n-interchange-ora.ts",
      "./studio-producer-error-i18n-live-raster.ts",
      "./studio-producer-error-i18n-live-crdt.ts",
      "./studio-producer-error-i18n-live-room.ts",
      "./studio-producer-error-i18n-storyworld.ts",
      "./studio-producer-error-i18n-license.ts",
      "./studio-producer-error-i18n-personal-cloud.ts",
      "./studio-producer-error-i18n-vrm-paint.ts",
      "./studio-producer-error-i18n-vrm-library.ts",
      "./studio-producer-error-i18n-brush.ts",
      "./studio-producer-error-i18n-comments.ts",
      "./studio-producer-error-i18n-exports.ts",
      "./studio-producer-error-i18n-exports-raster.ts",
      "./studio-producer-error-i18n-asset-library.ts",
      "./studio-producer-error-i18n-autosave.ts",
      "./studio-producer-error-i18n-opfs-recovery.ts",
      "./studio-producer-error-i18n-publish.ts",
      "./studio-producer-error-i18n-community-pack.ts",
      "./studio-producer-error-i18n-psd-import.ts",
      "./studio-producer-error-i18n-will-import.ts",
      "./studio-producer-error-i18n-generic3d.ts",
      "./studio-producer-error-i18n-shortcut.ts",
      "./studio-producer-error-i18n-bible.ts",
      "./studio-producer-error-i18n-revision-compare.ts",
      "./studio-producer-error-i18n-auto-actions.ts",
      "./studio-producer-error-i18n-path-boolean.ts",
      "./studio-producer-error-i18n-production.ts",
      "./studio-producer-error-i18n-promise.ts",
      "./studio-producer-error-i18n-scroll-rhythm.ts",
      "./studio-producer-error-i18n-sketch.ts",
      "./studio-producer-error-i18n-vector.ts",
      "./studio-producer-error-i18n-linked3d.ts",
      "./studio-producer-error-i18n-vrm-paint-artifact.ts",
      "./studio-producer-error-i18n-vrm-proportion.ts",
      "./studio-producer-error-i18n-bg3d-shot-batch-archive.ts",
      "./studio-producer-error-i18n-custom-font.ts",
      "./studio-producer-error-i18n-filter-worker.ts",
      "./studio-producer-error-i18n-gateway.ts",
    ].map((rel) => readFileSync(new URL(rel, import.meta.url), "utf-8")).join("\n");
    // R9: 등록 블록이 구간별로 늘었다(tm 11 + animatic 25 — 본체 23 + 자막 파서 2). 블록 단위 누적으로 패리티를 본다.
    // R10: 코어에 create 11(라벨 7 + 메시지 4)·bg3dTemplate 6(이전 서브코드 5 + 보존 고지 1)·shotBatch 2·music 4가 더해져 코어 누적 59키가 됐다.
    // R11: 형제 모듈 구간(glb 55 + palette 23 + dialogue 105 + bg3dLt 50 + bg3dMeasure·shotBatchPlan 56)이 더해져 전체 누적 348키가 된다.
    // R12: 형제 모듈 5개가 더해졌다(shotBatchRecovery 90 + projectArchive 168 + interchange cbz 62·ora 91 + liveRaster 99) — 전체 누적 858키.
    // R13: projectArchive 라벨 10 + liveCrdt 47(outbox 21·pageBridge 19·scene 7) + liveRoom 68(room 59·protocol 3·p2p 6)이 더해졌다 — 전체 누적 983키.
    // R14: storyworld 55 + license 19 + personalCloud 22 + vrmPaint 87 + vrmLibrary 34 + brush 30 + comments 60 + bg3dLt 확장 25(detach 23·shared3d 2) + projectArchive cause 11이 더해졌다 — 전체 누적 1,326키.
    // R15: exports 51 + exports-raster 58 + asset-library 66 + autosave 17 + opfs-recovery 84 + publish 51 + community-pack 42 + psd-import 85 + will-import 26 + generic3d 69 + shortcut 40 + bible 16 + revision-compare 33 + auto-actions 21 + path-boolean 15 + production 10 + promise 20 + scroll-rhythm 38 + sketch 31 + vector 34가 더해졌다 — 전체 누적 2,133키.
    // R17: linked3d 23(템플릿 18 + save-projection 접두 2·고정 3)이 더해졌다 — 전체 누적 2,156키.
    // R18: vrmPaintArtifact 52(표시 확정 템플릿) + vrmProportion 8(issue 6 + rig 폴백 2)이 더해졌다 — 전체 누적 2,216키.
    // R19: bg3d-shot-batch-archive 64(archive 채널 고유 문구 64종, 워커 프로토콜 v5 운반)가 더해졌다 — 전체 누적 2,280키.
    // R20: customFont 47(패널 병기용 detail 사전 — 템플릿 48종에서 중복 ID 템플릿 병합분 −1, operationFailed의 {detail} 슬롯만 잔존) + filterWorker 25(클라이언트 고유 20 + protocol assert 5, 프로토콜 선택 필드 운반)가 더해졌다 — 전체 누적 2,352키.
    // R21: gateway 23(형식 게이트웨이 파서 코드 kpp 6 + krita-bundle 6 + csp 8 + myb 3 — brush-pack causeCode 2단 해석용, csp:aborted는 표시 제외라 키 없음)이 더해졌다 — 전체 누적 2,375키.
    // R22: exports 에 SVG 젖은 종이 굽기 작업량 한도 근사 1키(wetPaperBakeBudget)가 더해졌다 — 전체 누적 2,376키.
    // R23: 6패스 shadow·depth 레이어명 2 + 컷 배치 미지원 1 + archive 장면 JSON 읽기·검증 2가 더해졌다 — 전체 누적 2,381키.
    const accumulated: Record<string, string[]> = { ko: [], en: [] };
    for (const match of source.matchAll(/registerI18nLocaleEntries\("(ko|en)", \{([\s\S]*?)\}\);/g)) {
      accumulated[match[1] ?? ""]!.push(...[...(match[2] ?? "").matchAll(/"(studio\.producerError\.[^"]+)":/g)].map((m) => m[1] ?? ""));
    }
    // R24+OVERSIZED_PANEL: 외부 혼색 원본 보관 출처 1키 + scrollRhythm OVERSIZED_PANEL 3키 — 전체 누적 2,385키.
    expect(source).toContain('"studio.producerError.livePageBridge.legacyPigmentArchiveInvalid": "외부 혼색 원본의 보관 출처가 올바르지 않아요. 원본 보관본을 다시 확인해 주세요."');
    expect(source).toContain('"studio.producerError.livePageBridge.legacyPigmentArchiveInvalid": "The archived pigment source provenance is invalid. Check the original archive again."');
    // exports에 SVG에 없는 합성 모드를 가장 비슷한 모드로 바꿨다는 안내 1키(blendModeApproximated)를 더했다 — 전체 누적 2,386키.
    // liveScene에 실시간으로 복구할 수 없는 항목은 지우지 않는다는 안내 1키(irreversibleDeletion)를 더했다 — 전체 누적 2,387키.
    // rasterEdit에 페이지 너비가 한도를 넘었다는 안내 1키(invalidDimensionsWidth)를 더했다 — 전체 누적 2,388키.
    // SVG가 대사의 줄과 루비 자리를 그대로 옮기게 되어 «자동 줄바꿈 없음»·«루비 자리 근사» 안내 4키와 rasterEdit의 자동 줄바꿈 복구 안내 1키를 뺐다 — 전체 누적 2,383키.
    // brushPack에 펜의 기울기나 회전을 아는 펜에서만 듣는 굵기와 농도의 안내 1키(warnPenSensorOnly)를 더했다 — 전체 누적 2,384키.
    expect(new Set(accumulated.ko).size).toBe(2384);
    expect(accumulated.ko).toHaveLength(2384);
    expect(accumulated.ko).toContain("studio.producerError.rasterEdit.invalidDimensionsWidth");
    expect(accumulated.ko).not.toContain("studio.producerError.rasterEdit.fidelityActionWrap");
    expect(accumulated.en).toEqual(accumulated.ko);
  });
});

/**
 * R9 후속 (A4 D4): animatic 생산자 23코드 전수 이관 + TM 잔여(export·load·save) 이관.
 * 파일럿과 같은 계약 — 생산자는 코드+파라미터만 방출하고, ko 해석 결과는 이관 전
 * 원문과 글자 단위로 동일해야 하며, LoadResult·SaveResult 문자열 집계 경계에서는
 * 경계 안쪽에서 해석한 문자열이 그대로 나와야 한다.
 */

function animaticDocument(): StudioAnimaticDocument {
  const created = createStudioAnimaticFromPages(
    [{ id: "page-1", name: "오프닝", canvasH: 1_200 }],
    { workScope: "episode-01" },
  );
  if (!created.ok) throw new Error(created.error.code);
  return created.document;
}

describe("R9 animatic — producer emits structured codes", () => {
  it("validate emits document/settings/items/duplicate codes", () => {
    expect(validateStudioAnimaticDocument(null)).toMatchObject({ ok: false, error: { code: "notDocument" } });
    expect(validateStudioAnimaticDocument({ kind: "other", version: 99 })).toMatchObject({ ok: false, error: { code: "unsupportedDocument" } });
    expect(validateStudioAnimaticDocument({
      kind: STUDIO_ANIMATIC_KIND, version: STUDIO_ANIMATIC_VERSION,
      workScope: "", fps: 12, previewMode: "cuts", loop: false, segments: [],
    })).toMatchObject({ ok: false, error: { code: "invalidSettings" } });
    expect(validateStudioAnimaticDocument({
      kind: STUDIO_ANIMATIC_KIND, version: STUDIO_ANIMATIC_VERSION,
      workScope: "episode-01", fps: 12, previewMode: "cuts", loop: false, segments: [{}],
    })).toMatchObject({ ok: false, error: { code: "invalidItems" } });
    const doc = animaticDocument();
    expect(validateStudioAnimaticDocument({ ...doc, segments: [doc.segments[0]!, doc.segments[0]!] }))
      .toMatchObject({ ok: false, error: { code: "duplicateSegmentId" } });
  });

  it("validate emits textLimitExceeded when cue text metadata overflows", () => {
    const doc = animaticDocument();
    const segment = doc.segments[0]!;
    const fat = Array.from({ length: 13 }, (_, i) => ({
      ...segment,
      id: `seg-${i}`,
      cues: Array.from({ length: 32 }, (_, j) => ({
        id: `cue-${j}`, kind: "sfx" as const, offsetMs: 0, text: "x".repeat(500),
      })),
    }));
    expect(validateStudioAnimaticDocument({ ...doc, segments: fat }))
      .toMatchObject({ ok: false, error: { code: "textLimitExceeded" } });
  });

  it("create emits scope/page/segment codes with params", () => {
    expect(createStudioAnimaticFromPages([], { workScope: "  " }))
      .toMatchObject({ ok: false, error: { code: "invalidWorkScope" } });
    expect(createStudioAnimaticFromPages([{ id: "" }], { workScope: "ep" }))
      .toEqual({ ok: false, error: { code: "invalidPageId", params: { page: "1" } } });
    expect(createStudioAnimaticFromPages([{ id: "p1" }, { id: "p1" }], { workScope: "ep" }))
      .toMatchObject({ ok: false, error: { code: "duplicatePageId" } });
    const many = Array.from({ length: STUDIO_ANIMATIC_MAX_SEGMENTS + 1 }, (_, i) => ({ id: `p-${i}`, canvasH: 1 }));
    expect(createStudioAnimaticFromPages(many, { workScope: "ep" }))
      .toEqual({ ok: false, error: { code: "tooManySegments", params: { max: String(STUDIO_ANIMATIC_MAX_SEGMENTS) } } });
    expect(createStudioAnimaticFromPages(
      [{ id: "p1", elements: [{ id: "x".repeat(181), type: "frame", x: 0, y: 0, width: 10, height: 10 }] }],
      { workScope: "ep" },
    )).toMatchObject({ ok: false, error: { code: "invalidCutId" } });
    expect(createStudioAnimaticFromPages(
      [{ id: "p1", canvasH: 100_000 }, { id: "p2", canvasH: 100_000 }],
      { workScope: "ep" },
    )).toMatchObject({ ok: false, error: { code: "stripTooLong" } });
  });

  it("plan emits duration codes with params", () => {
    const doc = animaticDocument();
    const segment = doc.segments[0]!;
    expect(planStudioAnimaticPreview({ ...doc, segments: [{ ...segment, holdMs: 0, transition: { kind: "cut", durationMs: 0 } }] }))
      .toMatchObject({ ok: false, error: { code: "invalidSegmentDuration" } });
    const long = Array.from({ length: 21 }, (_, i) => ({ ...segment, id: `d-${i}`, holdMs: 30_000, transition: { kind: "cut" as const, durationMs: 0 } }));
    expect(planStudioAnimaticPreview({ ...doc, segments: long }))
      .toEqual({ ok: false, error: { code: "totalDurationTooLong", params: { minutes: "10" } } });
  });

  it("import emits tooLarge/invalidJson codes with params", () => {
    expect(importStudioAnimaticDocument("x".repeat(STUDIO_ANIMATIC_MAX_IMPORT_BYTES + 1)))
      .toEqual({ ok: false, error: { code: "importTooLarge", params: { size: "1000" } } });
    expect(importStudioAnimaticDocument("{broken"))
      .toMatchObject({ ok: false, error: { code: "importInvalidJson" } });
    expect(exportStudioAnimaticDocument(animaticDocument()).ok).toBe(true);
  });
});

describe("R9 animatic — subtitle parser emits structured codes (통합 후속)", () => {
  it("parse failures carry codes that resolve to the pre-migration ko copy", () => {
    const empty = parseStudioAnimaticSubtitles("");
    expect(empty).toMatchObject({ ok: false, error: { code: "subtitlesEmpty" } });
    if (!empty.ok) expect(resolveStudioAnimaticError(empty.error)).toBe("자막 파일 내용이 비어 있어요.");
    const noCues = parseStudioAnimaticSubtitles("자막이 아닌 메모\n그냥 텍스트");
    expect(noCues).toMatchObject({ ok: false, error: { code: "subtitlesNoCues" } });
    if (!noCues.ok) expect(resolveStudioAnimaticError(noCues.error)).toBe("자막 파일에서 읽을 수 있는 큐가 없어요.");
  });
});

describe("R9 animatic — display-side resolution keeps ko copy identical", () => {
  it("resolves all 23 codes to the exact pre-migration Korean strings", () => {
    const cases: readonly [Parameters<typeof resolveStudioAnimaticError>[0], string][] = [
      [{ code: "notDocument" }, "애니매틱 문서 형식이 아니에요."],
      [{ code: "unsupportedDocument" }, "지원하는 ToonStudio 애니매틱 v1 문서가 아니에요."],
      [{ code: "invalidSettings" }, "애니매틱 설정 또는 세그먼트 한도가 올바르지 않아요."],
      [{ code: "invalidItems" }, "유효하지 않은 컷·카메라·cue 항목이 있어요."],
      [{ code: "duplicateSegmentId" }, "중복된 애니매틱 세그먼트 ID가 있어요."],
      [{ code: "textLimitExceeded" }, "애니매틱 텍스트 메타데이터 한도를 넘었어요."],
      [{ code: "invalidWorkScope" }, "유효한 작품 범위가 필요해요."],
      [{ code: "invalidPageId", params: { page: "3" } }, "3페이지 ID가 올바르지 않아요."],
      [{ code: "duplicatePageId" }, "중복된 페이지 ID가 있어요."],
      [{ code: "tooManySegments", params: { max: "180" } }, "애니매틱은 최대 180개 페이지·컷까지 만들 수 있어요."],
      [{ code: "invalidCutId" }, "유효하지 않은 컷 ID가 있어요."],
      [{ code: "stripTooLong" }, "세로 페이지 스트립 길이 한도를 넘었어요."],
      [{ code: "invalidSegmentDuration" }, "유효하지 않은 컷 길이가 있어요."],
      [{ code: "totalDurationTooLong", params: { minutes: "10" } }, "총 길이는 10분 이하여야 해요."],
      [{ code: "tooManyFrames", params: { max: "18,000" } }, "미리보기는 최대 18,000프레임까지 만들 수 있어요."],
      [{ code: "exportTooLarge", params: { size: "800" } }, "애니매틱 JSON은 800KB 이하여야 해요."],
      [{ code: "importTooLarge", params: { size: "1000" } }, "가져오기 파일은 1000KB 이하여야 해요."],
      [{ code: "importInvalidJson" }, "애니매틱 JSON을 해석하지 못했어요."],
      [{ code: "storageUnavailable" }, "브라우저 로컬 저장소를 사용할 수 없어요."],
      [{ code: "storageReadFailed" }, "브라우저 로컬 저장소를 읽을 수 없어요."],
      [{ code: "wrongWorkScope" }, "다른 작품 범위의 애니매틱 문서예요."],
      [{ code: "saveNoStorage" }, "로컬 저장소가 없어 현재 탭에서만 유지돼요."],
      [{ code: "saveStorageFull" }, "브라우저 저장 공간이 부족하거나 로컬 저장이 차단됐어요."],
    ];
    expect(cases).toHaveLength(23);
    for (const [error, expected] of cases) {
      expect(resolveStudioAnimaticError(error)).toBe(expected);
    }
  });

  it("string-aggregator boundaries (load/save) still yield the original strings", () => {
    const doc = animaticDocument();
    expect(loadStudioAnimaticDocument(null, "episode-01"))
      .toEqual({ document: null, status: "unavailable", error: "브라우저 로컬 저장소를 사용할 수 없어요." });
    const blocked: StudioAnimaticStorage = {
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("blocked"); },
    };
    expect(loadStudioAnimaticDocument(blocked, "episode-01").error).toBe("브라우저 로컬 저장소를 읽을 수 없어요.");
    expect(saveStudioAnimaticDocument(blocked, doc).error).toBe("브라우저 저장 공간이 부족하거나 로컬 저장이 차단됐어요.");
    expect(saveStudioAnimaticDocument(null, doc).error).toBe("로컬 저장소가 없어 현재 탭에서만 유지돼요.");
    const broken: StudioAnimaticStorage = { getItem: () => "{broken", setItem: () => undefined };
    expect(loadStudioAnimaticDocument(broken, "episode-01"))
      .toEqual({ document: null, status: "invalid", error: "애니매틱 JSON을 해석하지 못했어요." });
    const exported = exportStudioAnimaticDocument(doc);
    if (!exported.ok) throw new Error(exported.error.code);
    const planted = new Map([[studioAnimaticStorageKey("episode-02"), exported.json]]);
    const scoped: StudioAnimaticStorage = {
      getItem: (key) => planted.get(key) ?? null,
      setItem: (key, value) => { planted.set(key, value); },
    };
    expect(loadStudioAnimaticDocument(scoped, "episode-02"))
      .toEqual({ document: null, status: "invalid", error: "다른 작품 범위의 애니매틱 문서예요." });
  });

  it("producer source no longer carries the animatic error literals", () => {
    const producer = readFileSync(new URL("../timeline/animatic-timeline.ts", import.meta.url), "utf-8");
    for (const literal of [
      "애니매틱 문서 형식이 아닙니다.",
      "지원하는 ToonStudio 애니매틱 v1 문서가 아닙니다.",
      "애니매틱 JSON을 해석하지 못했습니다.",
      "다른 작품 범위의 애니매틱 문서입니다.",
      "브라우저 로컬 저장소를 사용할 수 없습니다.",
      "로컬 저장소가 없어 현재 탭에서만 유지됩니다.",
      "개 페이지·컷까지 만들 수 있습니다.",
      "프레임까지 만들 수 있습니다.",
    ]) {
      expect(producer).not.toContain(literal);
    }
  });
});

describe("R9 TM remainder — export codes and storage boundaries", () => {
  function tmEntry(): StudioTranslationMemoryEntry {
    const created = createStudioTranslationMemoryEntry({
      workScope: "episode-01", sourceText: "안녕", speaker: "유나",
      sourceLocale: "ko", targetLocale: "en", translation: "Hello", sourceRevision: "r1",
    });
    if (!created.ok) throw new Error(created.error.code);
    return created.entry;
  }

  it("export emits structured codes and resolves to the original ko strings", () => {
    const invalid = { bogus: true } as unknown as StudioTranslationMemoryEntry;
    const failed = exportStudioTranslationMemory([invalid]);
    expect(failed).toEqual({ ok: false, error: { code: "exportInvalidEntries" } });
    if (!failed.ok) {
      expect(resolveStudioTranslationMemoryExportError(failed.error))
        .toBe("유효하지 않거나 저장 한도를 넘는 항목이 있어 내보내기를 중단했어요.");
    }
    expect(resolveStudioTranslationMemoryExportError({ code: "exportTooLarge", params: { size: "1.5" } }))
      .toBe("내보내기 결과가 1.5MB 제한을 넘어요.");
  });

  it("save resolves export failures at the SaveResult string boundary", () => {
    const storage = { getItem: () => null, setItem: () => undefined } as unknown as Storage;
    const invalid = { bogus: true } as unknown as StudioTranslationMemoryEntry;
    expect(saveStudioTranslationMemory(storage, [invalid]))
      .toEqual({ ok: false, error: "유효하지 않거나 저장 한도를 넘는 항목이 있어 내보내기를 중단했어요." });
  });

  it("load/save storage boundaries still yield the original strings", () => {
    const entry = tmEntry();
    expect(loadStudioTranslationMemory(null).error).toBe("브라우저 로컬 저장소를 사용할 수 없어요.");
    const blocked = {
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("blocked"); },
    } as unknown as Storage;
    expect(loadStudioTranslationMemory(blocked).error).toBe("브라우저 로컬 저장소를 읽을 수 없어요.");
    expect(saveStudioTranslationMemory(null, [entry]).error).toBe("로컬 저장소가 없어 현재 탭에서만 유지돼요.");
    expect(saveStudioTranslationMemory(blocked, [entry]).error).toBe("브라우저 저장 공간이 부족하거나 로컬 저장이 차단됐어요.");
  });

  it("producer source no longer carries the export/storage error literals", () => {
    const producer = readFileSync(new URL("../studio-translation-memory.ts", import.meta.url), "utf-8");
    for (const literal of [
      "유효하지 않거나 저장 한도를 넘는 항목이 있어 내보내기를 중단했습니다.",
      "MB 제한을 넘습니다.",
      "브라우저 로컬 저장소를 사용할 수 없습니다.",
      "브라우저 저장 공간이 부족하거나 로컬 저장이 차단되었습니다.",
    ]) {
      expect(producer).not.toContain(literal);
    }
  });
});

/**
 * R10 후속 (A4 D4): TM create 채널 전수 이관 — 필드 라벨 코드화 + 조사 규칙.
 * 생산자는 필드 코드(params.field 7종)와 고정 코드 2종만 방출하고, 표시는
 * 패널 saveDraft의 setNotice 1곳에서만 리졸버로 해석한다. ko 해석 결과는
 * 이관 전 템플릿에 조사 규칙(받침 있음 → 이/은, 없음 → 가/는)을 적용한
 * 문자열과 글자 단위로 동일해야 한다. 고정 방출 2건은 원문 그대로다.
 */

describe("R10 TM create — producer emits structured codes", () => {
  const base = {
    workScope: "episode-01",
    sourceText: "안녕",
    speaker: "유나",
    sourceLocale: "ko",
    targetLocale: "en",
    translation: "Hello",
    sourceRevision: "r1",
  } as const;
  type BaseOverride = Partial<Record<keyof typeof base, string>>;

  it("emits createFieldEmpty with the field code for each required field", () => {
    const cases: readonly [BaseOverride, string][] = [
      [{ workScope: "" }, "workScope"],
      [{ sourceText: "" }, "sourceText"],
      [{ sourceLocale: "" }, "sourceLanguage"],
      [{ targetLocale: "" }, "targetLanguage"],
      [{ translation: "" }, "translation"],
      [{ sourceRevision: "" }, "sourceRevision"],
    ];
    for (const [override, field] of cases) {
      const result = createStudioTranslationMemoryEntry({ ...base, ...override });
      expect(result).toEqual({ ok: false, error: { code: "createFieldEmpty", params: { field } } });
    }
    // 화자는 빈 값을 허용하는 유일한 필드다(allowEmpty) — empty 방출이 없다.
    expect(createStudioTranslationMemoryEntry({ ...base, speaker: "" }).ok).toBe(true);
  });

  it("emits createFieldTooLong with field code and ko-KR formatted max for all 7 fields", () => {
    const cases: readonly [BaseOverride, string, number][] = [
      [{ workScope: "x".repeat(STUDIO_TRANSLATION_MEMORY_MAX_SCOPE_CHARS + 1) }, "workScope", STUDIO_TRANSLATION_MEMORY_MAX_SCOPE_CHARS],
      [{ sourceText: "x".repeat(STUDIO_TRANSLATION_MEMORY_MAX_SOURCE_CHARS + 1) }, "sourceText", STUDIO_TRANSLATION_MEMORY_MAX_SOURCE_CHARS],
      [{ speaker: "x".repeat(STUDIO_TRANSLATION_MEMORY_MAX_SPEAKER_CHARS + 1) }, "speaker", STUDIO_TRANSLATION_MEMORY_MAX_SPEAKER_CHARS],
      [{ sourceLocale: "x".repeat(STUDIO_TRANSLATION_MEMORY_MAX_LOCALE_CHARS + 1) }, "sourceLanguage", STUDIO_TRANSLATION_MEMORY_MAX_LOCALE_CHARS],
      [{ targetLocale: "x".repeat(STUDIO_TRANSLATION_MEMORY_MAX_LOCALE_CHARS + 1) }, "targetLanguage", STUDIO_TRANSLATION_MEMORY_MAX_LOCALE_CHARS],
      [{ translation: "x".repeat(STUDIO_TRANSLATION_MEMORY_MAX_TRANSLATION_CHARS + 1) }, "translation", STUDIO_TRANSLATION_MEMORY_MAX_TRANSLATION_CHARS],
      [{ sourceRevision: "x".repeat(STUDIO_TRANSLATION_MEMORY_MAX_REVISION_CHARS + 1) }, "sourceRevision", STUDIO_TRANSLATION_MEMORY_MAX_REVISION_CHARS],
    ];
    for (const [override, field, max] of cases) {
      const result = createStudioTranslationMemoryEntry({ ...base, ...override });
      expect(result).toEqual({
        ok: false,
        error: { code: "createFieldTooLong", params: { field, max: max.toLocaleString("ko-KR") } },
      });
    }
  });

  it("emits createUnsupportedStatus and createGlossaryConflict", () => {
    const unsupported = createStudioTranslationMemoryEntry({
      ...base,
      status: "archived" as unknown as StudioTranslationMemoryStatus,
    });
    expect(unsupported).toEqual({ ok: false, error: { code: "createUnsupportedStatus" } });
    const conflict = createStudioTranslationMemoryEntry({
      workScope: "episode-01",
      sourceText: "민수가 왔다.",
      speaker: "",
      sourceLocale: "ko",
      targetLocale: "en",
      translation: "Minsoo is here.",
      sourceRevision: "1",
      status: "approved",
      glossaryRules: [{ sourceTerm: "민수", targetTerm: "Minsu" }],
    });
    expect(conflict).toEqual({ ok: false, error: { code: "createGlossaryConflict" } });
  });
});

describe("R10 TM create — display-side resolution applies the particle rule", () => {
  it("resolves all 7 field labels with the correct particle for both templates", () => {
    // 받침 있는 라벨(원문·번역문·원문 리비전) → 이/은, 없는 라벨(작품 범위·화자·원문 언어·대상 언어) → 가/는.
    const cases: readonly [string, string, string, string][] = [
      ["workScope", "200", "작품 범위가 비어 있어요.", "작품 범위는 200자 이하여야 해요."],
      ["sourceText", "4,000", "원문이 비어 있어요.", "원문은 4,000자 이하여야 해요."],
      ["speaker", "160", "화자가 비어 있어요.", "화자는 160자 이하여야 해요."],
      ["sourceLanguage", "48", "원문 언어가 비어 있어요.", "원문 언어는 48자 이하여야 해요."],
      ["targetLanguage", "48", "대상 언어가 비어 있어요.", "대상 언어는 48자 이하여야 해요."],
      ["translation", "8,000", "번역문이 비어 있어요.", "번역문은 8,000자 이하여야 해요."],
      ["sourceRevision", "160", "원문 리비전이 비어 있어요.", "원문 리비전은 160자 이하여야 해요."],
    ];
    expect(cases).toHaveLength(7);
    for (const [field, max, emptyExpected, tooLongExpected] of cases) {
      expect(resolveStudioTranslationMemoryCreateError({ code: "createFieldEmpty", params: { field } }))
        .toBe(emptyExpected);
      expect(resolveStudioTranslationMemoryCreateError({ code: "createFieldTooLong", params: { field, max } }))
        .toBe(tooLongExpected);
    }
  });

  it("resolves the two fixed codes to the exact pre-migration Korean strings", () => {
    expect(resolveStudioTranslationMemoryCreateError({ code: "createUnsupportedStatus" }))
      .toBe("지원하지 않는 번역 메모리 상태예요.");
    expect(resolveStudioTranslationMemoryCreateError({ code: "createGlossaryConflict" }))
      .toBe("용어집 충돌이 있는 번역은 충돌을 해소한 뒤 승인할 수 있어요.");
  });

  it("end-to-end: emitted codes resolve to the particle-selected ko strings", () => {
    const emptyScope = createStudioTranslationMemoryEntry({
      workScope: "", sourceText: "안녕", speaker: "유나", sourceLocale: "ko",
      targetLocale: "en", translation: "Hello", sourceRevision: "r1",
    });
    if (!emptyScope.ok) {
      expect(resolveStudioTranslationMemoryCreateError(emptyScope.error)).toBe("작품 범위가 비어 있어요.");
    } else {
      throw new Error("expected createFieldEmpty");
    }
    const longSource = createStudioTranslationMemoryEntry({
      workScope: "episode-01", sourceText: "x".repeat(STUDIO_TRANSLATION_MEMORY_MAX_SOURCE_CHARS + 1),
      speaker: "유나", sourceLocale: "ko", targetLocale: "en", translation: "Hello", sourceRevision: "r1",
    });
    if (!longSource.ok) {
      expect(resolveStudioTranslationMemoryCreateError(longSource.error)).toBe("원문은 4,000자 이하여야 해요.");
    } else {
      throw new Error("expected createFieldTooLong");
    }
  });

  it("producer source no longer carries the create message literals or Korean labels", () => {
    const producer = readFileSync(new URL("../studio-translation-memory.ts", import.meta.url), "utf-8");
    for (const literal of [
      "지원하지 않는 번역 메모리 상태입니다.",
      "용어집 충돌이 있는 번역은 충돌을 해소한 뒤 승인할 수 있습니다.",
      "이(가) 비어 있습니다",
      "은(는)",
      "\"작품 범위\"",
      "\"원문\"",
      "\"화자\"",
      "\"원문 언어\"",
      "\"대상 언어\"",
      "\"번역문\"",
      "\"원문 리비전\"",
    ]) {
      expect(producer).not.toContain(literal);
    }
  });
});

/**
 * R10 후속 (A4 D4): bg3d 템플릿 라이브러리의 이전 실패를 구 "migration-failed"
 * 단일 코드에서 방출 지점별 서브코드 5종으로 분해했다. 생산자는 코드 문자열을
 * 메시지로 실어 방출하고, 표시 지점(useStudioBg3dEditorEffects)은 코드 기반
 * 진입점으로 해석한다. ko 해석 결과는 이관 전 원문과 글자 단위 동일해야 한다.
 */

describe("R10 bg3d template migration — display-side resolution keeps ko copy identical", () => {
  it("resolves each migration subcode to the pre-migration ko literal", () => {
    expect(resolveBg3dTemplateMigrationErrorByCode("migration-legacy-read-failed"))
      .toBe("기존 IndexedDB 3D 템플릿을 SQLite/OPFS로 이전하지 못했어요.");
    expect(resolveBg3dTemplateMigrationErrorByCode("migration-corrupt-rows"))
      .toBe("기존 3D 템플릿 저장소에 손상되거나 지원하지 않는 행이 있어 자동 이전을 중단했어요.");
    expect(resolveBg3dTemplateMigrationErrorByCode("migration-conversion-failed"))
      .toBe("기존 3D 템플릿을 정규 V12 행으로 변환하지 못했어요.");
    expect(resolveBg3dTemplateMigrationErrorByCode("migration-total-size-exceeded"))
      .toBe("기존 3D 템플릿의 전체 크기가 V12 이전 한도를 초과했어요.");
    expect(resolveBg3dTemplateMigrationErrorByCode("migration-publish-failed"))
      .toBe("기존 3D 템플릿을 SQLite/OPFS manifest에 최종 게시하지 못했어요.");
  });

  it("returns null for non-migration codes so the display falls back", () => {
    expect(resolveBg3dTemplateMigrationErrorByCode("storage-unavailable")).toBeNull();
    expect(resolveBg3dTemplateMigrationErrorByCode("migration-failed")).toBeNull();
    expect(resolveBg3dTemplateMigrationErrorByCode("unknown-code")).toBeNull();
  });

  it("resolves the preserved-data note to the pre-migration suffix", () => {
    expect(resolveBg3dTemplateMigrationDataPreservedNote())
      .toBe("기존 IndexedDB 데이터는 삭제하지 않았어요.");
  });

  it("producer source no longer carries the migration message literals or the unified code", () => {
    const producer = readFileSync(new URL("../bg3d/bg3d-template-library.ts", import.meta.url), "utf-8");
    for (const literal of [
      "기존 IndexedDB 3D 템플릿을 SQLite/OPFS로 이전하지 못했습니다.",
      "기존 3D 템플릿 저장소에 손상되거나 지원하지 않는 행이 있어 자동 이전을 중단했습니다.",
      "기존 3D 템플릿을 정규 V12 행으로 변환하지 못했습니다.",
      "기존 3D 템플릿의 전체 크기가 V12 이전 한도를 초과했습니다.",
      "기존 3D 템플릿을 SQLite/OPFS manifest에 최종 게시하지 못했습니다.",
      "\"migration-failed\"",
    ]) {
      expect(producer).not.toContain(literal);
    }
  });
});

/**
 * R10 후속 (A4 D4): 샷 배치 공개 투영 검증 실패 2방출을 전용 오류 클래스의
 * 코드로 전환했다. 표시 지점(export-run)은 원인 객체 덕 타이핑으로 해석하고,
 * ko 해석 결과는 이관 전 원문과 글자 단위 동일해야 한다.
 */

describe("R10 bg3d shot batch public plan — display-side resolution keeps ko copy identical", () => {
  it("resolves coded causes to the pre-migration ko literals", () => {
    expect(resolveBg3dShotBatchPublicPlanErrorFromCause({
      name: "StudioBg3dShotBatchPublicPlanError", code: "publicProfileInvalid",
    })).toBe("공개 archive 렌더 구현 프로필이 올바르지 않아요.");
    expect(resolveBg3dShotBatchPublicPlanErrorFromCause({
      name: "StudioBg3dShotBatchPublicPlanError", code: "publicPlanDigestInvalid",
    })).toBe("공개 archive로 투영할 컷 렌더 Plan v2의 digest가 올바르지 않아요.");
  });

  it("returns null for other causes so the display keeps the message path", () => {
    expect(resolveBg3dShotBatchPublicPlanErrorFromCause(new Error("기타 오류"))).toBeNull();
    expect(resolveBg3dShotBatchPublicPlanErrorFromCause({
      name: "StudioBg3dShotBatchPublicPlanError", code: "unknownCode",
    })).toBeNull();
    expect(resolveBg3dShotBatchPublicPlanErrorFromCause(null)).toBeNull();
    expect(resolveBg3dShotBatchPublicPlanErrorFromCause("publicProfileInvalid")).toBeNull();
  });

  it("producer source no longer carries the public plan message literals", () => {
    const producer = readFileSync(new URL("../bg3d/studio-bg3d-shot-batch.ts", import.meta.url), "utf-8");
    for (const literal of [
      "공개 archive 렌더 구현 프로필이 올바르지 않습니다.",
      "공개 archive로 투영할 컷 렌더 Plan v2의 digest가 올바르지 않습니다.",
    ]) {
      expect(producer).not.toContain(literal);
    }
  });
});

/**
 * R10 후속 (A4 D4): StudioMusicPage 콜백의 거부 4방출을 전용 오류 클래스의
 * 코드로 전환했다. 표시 지점(카드·가져오기 패널 catch)이 원인 객체 덕
 * 타이핑으로 해석하고, ko 해석 결과는 이관 전 원문과 글자 단위 동일해야 한다.
 */

describe("R10 music page callbacks — display-side resolution keeps ko copy identical", () => {
  it("resolves coded reasons to the pre-migration ko literals", () => {
    const coded = (code: string) => ({ name: "StudioMusicPageError", code });
    expect(resolveStudioMusicPageError(coded("saveWhilePending")))
      .toBe("진행 중인 음악 생성을 마친 뒤 저장해 주세요.");
    expect(resolveStudioMusicPageError(coded("deleteWhilePending")))
      .toBe("진행 중인 음악 생성을 마친 뒤 삭제해 주세요.");
    expect(resolveStudioMusicPageError(coded("importWhilePending")))
      .toBe("진행 중인 생성·저장을 마친 뒤 외부 음원을 가져와 주세요.");
    expect(resolveStudioMusicPageError(coded("libraryFull")))
      .toBe("보관함은 계정당 20곡까지예요. 기존 음원을 다운로드한 뒤 삭제해 주세요.");
  });

  it("returns null for other producers' errors so their messages pass through", () => {
    expect(resolveStudioMusicPageError(new Error("보관함은 계정당 20곡까지예요. 음원을 다운로드하거나 기존 곡을 삭제해 주세요."))).toBeNull();
    expect(resolveStudioMusicPageError({ name: "StudioMusicPageError", code: "unknownCode" })).toBeNull();
    expect(resolveStudioMusicPageError(null)).toBeNull();
  });

  it("producer source no longer carries the callback message literals", () => {
    const producer = readFileSync(new URL("../music/StudioMusicPage.tsx", import.meta.url), "utf-8");
    for (const literal of [
      "진행 중인 음악 생성을 마친 뒤 저장해 주세요.",
      "진행 중인 음악 생성을 마친 뒤 삭제해 주세요.",
      "진행 중인 생성·저장을 마친 뒤 외부 음원을 가져와 주세요.",
      "보관함은 계정당 20곡까지예요. 기존 음원을 다운로드한 뒤 삭제해 주세요.",
    ]) {
      expect(producer).not.toContain(literal);
    }
  });
});

/**
 * R11 (A4 D4): bg3d LT 레이어 계획 생산자 서브코드 46종 전수 이관.
 * 기존 code 31종을 문구 단위 서브코드(`<기존 code>.<문구 슬러그>`)로 분해했고,
 * 동적 1곳(missing-allocation.layerId)은 params.layerName에 역할 코드를 싣고
 * 해석 시점에 라벨 맵(layerName.*)으로 먼저 해석한다. ko 해석은 원문과 동일해야 한다.
 */

const LT_PNG = "data:image/png;base64,TUFJTg==";

describe("R11 bg3dLt — producer emits structured subcodes", () => {
  it("emits pageLocked / duplicateElementId subcodes without messages", () => {
    const locked = planStudioBg3dLtLayers({
      elements: [], groups: [], pageLocked: true,
      render: { pngDataUrl: LT_PNG, width: 100, height: 50, bg3dScene: { sceneId: "s" } },
    });
    expect(locked).toEqual({ ok: false, code: "page-locked.pageLocked" });
    const dup = planStudioBg3dLtLayers({
      elements: [
        { id: "x", type: "text" }, { id: "x", type: "text" },
      ],
      groups: [],
      render: { pngDataUrl: LT_PNG, width: 100, height: 50, bg3dScene: { sceneId: "s" } },
    });
    expect(dup).toEqual({ ok: false, code: "duplicate-element-id.duplicateElementId" });
  });

  it("emits layerId with the role code as the layerName param", () => {
    // elements 가 빈 배열이면 TElement 가 never 로 추론돼 newElementTemplate 을 받을 수 없다.
    const result = planStudioBg3dLtLayers<StudioBg3dLtPageElementLike, { sceneId: string }>({
      elements: [], groups: [],
      render: {
        kind: "separated", width: 100, height: 50, bg3dScene: { sceneId: "s" },
        layers: [{ role: "tone", pngDataUrl: LT_PNG, width: 100, height: 50 }],
      },
      allocations: { bundleId: "b-1", groupId: "g-1", elementIds: {} },
      newElementTemplate: {
        id: "t", type: "image", src: LT_PNG, x: 0, y: 0, width: 100, height: 50,
      },
    });
    expect(result).toEqual({
      ok: false,
      code: "missing-allocation.layerId",
      params: { layerName: "tone" },
    });
  });
});

describe("R11 bg3dLt — display-side resolution keeps ko copy identical", () => {
  it("resolves all 46 subcodes to the exact pre-migration Korean strings", () => {
    const cases: readonly [StudioBg3dLtLayerPlanFailure, string][] = [
      [{ ok: false, code: "invalid-render-mode.renderResultFormat" }, "3D LT 렌더 결과 형식이 올바르지 않아요."],
      [{ ok: false, code: "invalid-render-mode.mixedModes" }, "분리 렌더와 통합 렌더 값이 섞여 있어요."],
      [{ ok: false, code: "invalid-render-mode.unknownLayerRole" }, "알 수 없는 3D LT 레이어 역할이 포함되어 있어요."],
      [{ ok: false, code: "invalid-render-mode.unsupportedFormat" }, "지원하지 않는 3D LT 렌더 형식이에요."],
      [{ ok: false, code: "invalid-render-dimensions.outOfRange" }, "3D LT 렌더 크기가 허용 범위를 벗어났어요."],
      [{ ok: false, code: "missing-scene.missingScene" }, "다시 편집할 3D 장면 정보가 없어요."],
      [{ ok: false, code: "missing-render-layer.missingLayer" }, "삽입할 3D LT 레이어가 없어요."],
      [{ ok: false, code: "duplicate-render-role.duplicateRole" }, "같은 역할의 3D LT 레이어가 중복되었어요."],
      [{ ok: false, code: "mismatched-layer-dimensions.layerSizeMismatch" }, "분리된 3D LT 레이어의 렌더 크기가 서로 달라요."],
      [{ ok: false, code: "invalid-png-data-url.layerPng" }, "3D LT 레이어 PNG 데이터가 올바르지 않아요."],
      [{ ok: false, code: "invalid-png-data-url.combinedPng" }, "통합 3D PNG 데이터가 올바르지 않아요."],
      [{ ok: false, code: "invalid-png-data-url.existingPngOrFragment" }, "기존 3D PNG 데이터나 장면 프래그먼트가 올바르지 않아요."],
      [{ ok: false, code: "page-locked.pageLocked" }, "검토 잠금된 페이지에는 3D LT 레이어를 적용할 수 없어요."],
      [{ ok: false, code: "duplicate-element-id.duplicateElementId" }, "페이지에 중복된 요소 ID가 있어 안전하게 적용할 수 없어요."],
      [{ ok: false, code: "duplicate-group-id.duplicateGroupId" }, "페이지에 중복된 그룹 ID가 있어 안전하게 적용할 수 없어요."],
      [{ ok: false, code: "target-not-found.targetNotFound" }, "다시 적용할 3D LT 레이어를 찾지 못했어요."],
      [{ ok: false, code: "target-not-image.targetNotImage" }, "선택한 요소는 3D LT 이미지 레이어가 아니에요."],
      [{ ok: false, code: "target-locked.layerLocked" }, "잠긴 3D LT 레이어는 변경할 수 없어요."],
      [{ ok: false, code: "target-locked.bundleLayerLocked" }, "잠긴 3D LT 번들 레이어는 변경할 수 없어요."],
      [{ ok: false, code: "target-locked.groupPngLocked" }, "잠긴 그룹의 기존 3D PNG는 변경할 수 없어요."],
      [{ ok: false, code: "invalid-bundle-metadata.incomplete" }, "기존 3D LT 번들 메타데이터가 불완전해요."],
      [{ ok: false, code: "invalid-bundle-metadata.mismatch" }, "기존 3D LT 번들 메타데이터가 일치하지 않아요."],
      [{ ok: false, code: "invalid-bundle-element.nonImageElement" }, "3D LT 번들에 이미지가 아닌 요소가 섞여 있어요."],
      [{ ok: false, code: "noncontiguous-bundle.noncontiguous" }, "3D LT 번들 레이어 사이에 다른 레이어가 끼어 있어요."],
      [{ ok: false, code: "inconsistent-bundle-geometry.placement" }, "기존 3D LT 번들의 배치 값이 올바르지 않아요."],
      [{ ok: false, code: "inconsistent-bundle-geometry.positionOrSize" }, "기존 3D LT 번들 레이어의 위치나 크기가 서로 달라요."],
      [{ ok: false, code: "inconsistent-bundle-geometry.existingPngPlacement" }, "기존 3D PNG의 배치 값이 올바르지 않아요."],
      [{ ok: false, code: "inconsistent-bundle-group.missingDedicatedGroup" }, "기존 3D LT 번들에 전용 그룹이 없어요."],
      [{ ok: false, code: "inconsistent-bundle-group.groupMismatch" }, "기존 3D LT 번들 레이어의 그룹이 서로 달라요."],
      [{ ok: false, code: "duplicate-bundle-role.duplicateRole" }, "기존 3D LT 번들에 같은 역할의 레이어가 중복되었어요."],
      [{ ok: false, code: "missing-bundle-group.groupNotFound" }, "기존 3D LT 번들의 전용 그룹을 찾지 못했어요."],
      [{ ok: false, code: "bundle-group-locked.groupLocked" }, "잠긴 3D LT 그룹은 변경할 수 없어요."],
      [{ ok: false, code: "mixed-bundle-group.mixedGroup" }, "3D LT 전용 그룹에 관련 없는 레이어가 섞여 있어요."],
      [{ ok: false, code: "missing-allocation.bundleAndGroupIds" }, "새 3D LT 번들과 그룹 ID가 필요해요."],
      [{ ok: false, code: "missing-allocation.identifiersUndecided" }, "3D LT 번들 식별자를 결정하지 못했어요."],
      [{ ok: false, code: "bundle-id-collision.bundleIdCollision" }, "새 3D LT 번들 ID가 기존 번들과 겹쳐요."],
      [{ ok: false, code: "group-id-collision.groupIdCollision" }, "새 3D LT 그룹 ID가 기존 그룹과 겹쳐요."],
      [{ ok: false, code: "allocation-collision.existingElement" }, "새 3D LT 레이어 ID가 기존 요소와 겹쳐요."],
      [{ ok: false, code: "allocation-collision.mutual" }, "새 3D LT 레이어 ID가 서로 겹쳐요."],
      [{ ok: false, code: "missing-element-template.missingTemplate" }, "새 3D LT 레이어를 만들 이미지 템플릿이 필요해요."],
      [{ ok: false, code: "invalid-element-template.template" }, "새 3D LT 이미지 템플릿이 올바르지 않아요."],
      [{ ok: false, code: "invalid-element-template.templatePlacement" }, "새 3D LT 이미지 템플릿의 배치 값이 올바르지 않아요."],
      [{ ok: false, code: "invalid-element-template.commonPlacementUndecided" }, "3D LT 레이어의 공통 배치 값을 결정하지 못했어요."],
      [{ ok: false, code: "template-source-mismatch.sourceMismatch" }, "이미지 템플릿이 현재 3D LT 렌더와 일치하지 않아요."],
      [{ ok: false, code: "template-aspect-mismatch.aspectMismatch" }, "이미지 템플릿과 3D LT 렌더의 화면 비율이 달라요."],
    ];
    expect(cases).toHaveLength(45);
    for (const [error, expected] of cases) {
      expect(resolveStudioBg3dLtLayerPlanError(error)).toBe(expected);
    }
  });

  it("resolves the layerId message through the coded layer-name map for every role", () => {
    for (const role of ["color", "tone", "texture-line", "main-line"] as const) {
      expect(resolveStudioBg3dLtLayerName(role)).toBe(STUDIO_BG3D_LT_LAYER_NAMES[role]);
      expect(resolveStudioBg3dLtLayerPlanError({
        ok: false, code: "missing-allocation.layerId", params: { layerName: role },
      })).toBe(`${STUDIO_BG3D_LT_LAYER_NAMES[role]} 레이어 ID가 필요해요.`);
    }
    expect(resolveStudioBg3dLtLayerName("unknown-role")).toBe("unknown-role");
  });

  it("producer source no longer carries the lt error literals", () => {
    const producer = readFileSync(new URL("../bg3d/studio-bg3d-lt-layer-plan.ts", import.meta.url), "utf-8");
    for (const literal of [
      "검토 잠금된 페이지에는 3D LT 레이어를 적용할 수 없어요.",
      "3D LT 렌더 결과 형식이 올바르지 않아요.",
      "레이어 ID가 필요해요.",
      "이미지 템플릿과 3D LT 렌더의 화면 비율이 달라요.",
    ]) {
      expect(producer).not.toContain(literal);
    }
  });
});
