import { afterEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import {
  projectStudioFilterMaskElementsForServerSave,
  projectStudioFilterMaskPagesForServerSave,
  type StudioFilterMaskSurfaceElementLike,
} from "../filter/studio-filter-mask-surface-projection";
import {
  STUDIO_API_MAX_JSON_BYTES,
  StudioApiPayloadSafetyError,
  studioApiJsonByteLength,
} from "../workspace/api-payload-safety";
import {
  assertStudioApiJsonPayloadSize,
  assertStudioSavePicturesFit,
  studioEmbeddedDataBytes,
  studioSaveSizeNotice,
} from "../workspace/save-size-limit";
import { extractStudioDraftSaveError, isStudioDraftSaveConflictMessage } from "./studio-draft-save-error";

describe("studio API payload safety", () => {
  it("실제 JSON UTF-8 byte를 계산하고 기본 상한 이하를 허용한다", () => {
    const payload = { text: "한글", pages: ["data:image/png;base64,AA=="] };
    expect(studioApiJsonByteLength(payload)).toBe(
      new TextEncoder().encode(JSON.stringify(payload)).byteLength
    );
    expect(assertStudioApiJsonPayloadSize(payload)).toBeLessThan(
      STUDIO_API_MAX_JSON_BYTES
    );
  });

  it("상한과 같은 JSON은 허용하고 한 byte라도 초과하면 저장 전에 안내한다", () => {
    const payload = { page: "가" };
    const bytes = studioApiJsonByteLength(payload);
    expect(assertStudioApiJsonPayloadSize(payload, bytes)).toBe(bytes);
    expect(() => assertStudioApiJsonPayloadSize(payload, bytes - 1)).toThrow(
      /서버 저장 한도/
    );
  });

  it("순환 참조와 JSON으로 표현할 수 없는 최상위 값을 거부한다", () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => studioApiJsonByteLength(circular)).toThrow(
      StudioApiPayloadSafetyError
    );
    expect(() => studioApiJsonByteLength(circular)).toThrow(/JSON으로 바꾸지 못했어요/);
    expect(() => studioApiJsonByteLength(undefined)).toThrow(/올바르지 않아요/);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])(
    "잘못된 용량 제한 %s를 거부한다",
    (maximumBytes) => {
      expect(() => assertStudioApiJsonPayloadSize({ ok: true }, maximumBytes)).toThrow(
        /용량 제한이 올바르지 않아요/
      );
    }
  );
});

const MiB = 1024 * 1024;
const png = (length: number): string => `data:image/png;base64,${"A".repeat(length - 22)}`;

describe("서버 저장 한도를 넘었다는 글", () => {
  afterEach(() => useI18n.getState().setLang("ko"));

  it("실제 크기와 한도, 그대로 되는 일, 지금 쓸 수 있는 길을 함께 알린다", () => {
    expect(studioSaveSizeNotice(STUDIO_API_MAX_JSON_BYTES)).toBeNull();
    const notice = studioSaveSizeNotice(58 * MiB);
    for (const part of ["58MB 이상", "서버 저장 한도 15MB", "편집과 이 기기 자동 저장은 그대로", "작업 파일이나 아카이브 백업", "‘게시 화면으로 바로 보내기’"]) {
      expect(notice).toContain(part);
    }
    expect(notice).not.toMatch(/[{}]|이미지를 더 작게/u);
  });

  it("한도를 1바이트만 넘어도 한도와 같은 크기로 적지 않는다", () => {
    expect(studioSaveSizeNotice(STUDIO_API_MAX_JSON_BYTES + 1)).toContain("15.1MB 이상");
  });

  it.each(["ko", "en"] as const)("%s로 적어도 초안 저장 센터가 충돌이 아닌 저장 실패로 알아본다", (language) => {
    useI18n.getState().setLang(language);
    const notice = studioSaveSizeNotice(20 * MiB) ?? "";
    expect(notice).toMatch(language === "en" ? /20 MB or more.*limit of 15 MB/u : /20MB 이상/u);
    expect(extractStudioDraftSaveError(notice)).toBe(notice);
    expect(isStudioDraftSaveConflictMessage(notice)).toBe(false);
  });
});

/** 씨앗이 같으면 같은 수를 차례로 낸다. */
function sequence(seed: number): (limit: number) => number {
  let state = seed;
  return (limit) => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return Math.floor((state / 2 ** 32) * limit);
  };
}

const TEXTS = [png(40), "data:image/webp;base64,QUJD", 'data:image/svg+xml,<svg title="한글"/>', '그림 "따옴표"\n', "🖍️", "", "https://example.test/a.png"] as const;
const KEYS = ["src", "maskSrc", "filterMaskSrc", "filterMaskSurfaceId", "bg", "frames", "points", "text"] as const;
const SURFACE = "filter-mask:v1:123e4567-e89b-42d3-a456-426614174000";

/** 그림·따옴표·이모지·좌표 목록·빈 값이 아무 데나 섞인 값. */
function anyValue(next: (limit: number) => number, depth = 0): unknown {
  const kind = next(depth > 3 ? 7 : 10);
  if (kind < 4) return TEXTS[next(TEXTS.length)];
  if (kind === 4) return Array.from({ length: next(5) }, () => next(1000) / 7);
  if (kind === 5) return next(2) === 0 ? null : undefined;
  if (kind === 6) return next(2) === 0;
  const children = Array.from({ length: next(5) }, () => anyValue(next, depth + 1));
  return kind === 7 ? children : Object.fromEntries(children.map((child) => [KEYS[next(KEYS.length)], child]));
}

function anyElement(next: (limit: number) => number, index: number): StudioFilterMaskSurfaceElementLike {
  const fields = Object.fromEntries(Array.from({ length: next(6) }, () => [KEYS[next(KEYS.length)], anyValue(next, 1)]));
  return { ...fields, ...(next(3) === 0 ? { filterMaskSurfaceId: SURFACE, filterMaskSrc: png(50) } : {}), id: `element-${index}`, type: next(4) === 0 ? "draw" : "image" };
}

describe("원고에 든 그림의 크기", () => {
  it("쪽과 공통 요소의 어디에 있든 그림의 글자 수를 더하고, 다른 글과 좌표는 세지 않는다", () => {
    const pages = [
      { id: "1", note: "메모", elements: [{ type: "image", src: png(100), maskSrc: png(50) }, { type: "draw", points: [1, 2, 3], stroke: "#000" }] },
      { id: "2", elements: [{ type: "frame", bg: png(30), children: [{ src: png(25) }] }, { type: "text", text: "가나다" }] },
    ];
    expect(studioEmbeddedDataBytes(pages)).toBe(205);
    expect(studioEmbeddedDataBytes([pages, { elements: [{ src: png(1000) }] }])).toBe(1205);
    // 같은 그림을 여러 요소가 쓰면 본문에도 여러 번 실린다.
    expect(studioEmbeddedDataBytes([pages, pages])).toBe(410);
    expect([undefined, null, 3, "글", [], {}].map(studioEmbeddedDataBytes)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it("서버가 따로 지녀 본문에서 빠질 수 있는 마스크는 세지 않는다", () => {
    const element = { id: "image", type: "image", src: png(100), filterMaskSrc: png(60) };
    expect(studioEmbeddedDataBytes(element)).toBe(160);
    expect(studioEmbeddedDataBytes({ ...element, filterMaskSurfaceId: SURFACE })).toBe(100);
  });

  it("어떤 원고에서도 실제 본문보다 크게 어림하지 않는다", () => {
    let measured = 0;
    for (let seed = 1; seed <= 300; seed += 1) {
      const next = sequence(seed);
      const elements = (): StudioFilterMaskSurfaceElementLike[] => Array.from({ length: 1 + next(4) }, (_value, index) => anyElement(next, index));
      const pages = Array.from({ length: 1 + next(3) }, (_value, index) => ({ id: `page-${index}`, bg: "#ffffff", elements: elements() }));
      const master = { elements: elements() };
      const body = { doc: { pagesList: projectStudioFilterMaskPagesForServerSave(pages, () => true), master: { elements: projectStudioFilterMaskElementsForServerSave(master.elements, () => true) } } };
      const estimate = studioEmbeddedDataBytes([pages, master]);
      expect(estimate, `seed ${seed}`).toBeLessThan(studioApiJsonByteLength(body));
      measured += estimate;
    }
    expect(measured, "표본에 그림이 넉넉히 들었는지").toBeGreaterThan(20_000);
  });

  it("그림이 한도와 같으면 넘기고, 한 글자라도 많으면 거른다", () => {
    const page = (length: number) => [{ elements: [{ src: png(length / 2) }, { src: png(length / 2) }] }];
    expect(() => assertStudioSavePicturesFit(page(STUDIO_API_MAX_JSON_BYTES))).not.toThrow();
    expect(() => assertStudioSavePicturesFit(page(STUDIO_API_MAX_JSON_BYTES + 2))).toThrow(StudioApiPayloadSafetyError);
    expect(() => assertStudioSavePicturesFit(page(20 * MiB))).toThrow(/20MB 이상이라 서버 저장 한도 15MB/u);
  });
});
