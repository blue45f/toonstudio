import { describe, expect, test } from "vitest";

import {
  checkPlatformDeliverySpec,
  findPlatformDeliverySpec,
  isPlatformDeliverySpecSatisfied,
  PLATFORM_DELIVERY_MAX_CUT_COUNT,
  platformDeliveryCheckHash,
  type PlatformDeliveryCheckInput,
} from "./studio-platform-delivery-spec";

const MB = 1024 * 1024;

function baseInput(overrides: Partial<PlatformDeliveryCheckInput> = {}): PlatformDeliveryCheckInput {
  return {
    presetId: "naver-challenge",
    seriesTitle: "테스트 웹툰",
    episodeLabel: "1화",
    images: [
      { fileName: "ep01-001.jpg", widthPx: 690, heightPx: 1000, format: "jpg", bytes: 2 * MB, dpi: 72, colorMode: "rgb" },
      { fileName: "ep01-002.jpg", widthPx: 690, heightPx: 1000, format: "jpg", bytes: 2 * MB, dpi: 72, colorMode: "rgb" },
    ],
    cutCount: 42,
    gutterPx: 80,
    credits: [
      { role: "원작", name: "김작가" },
      { role: "작화", name: "김작가" },
    ],
    ...overrides,
  };
}

describe("findPlatformDeliverySpec", () => {
  test("연재처 프리셋 4종에만 납품 규격이 있다", () => {
    expect(findPlatformDeliverySpec("naver-challenge")?.platformLabel).toBe("네이버 도전만화");
    expect(findPlatformDeliverySpec("webtoon-canvas")?.platformLabel).toBe("웹툰 캔버스");
    expect(findPlatformDeliverySpec("lezhin")?.platformLabel).toBe("레진코믹스");
    expect(findPlatformDeliverySpec("kakaopage")?.platformLabel).toBe("카카오페이지");
    expect(findPlatformDeliverySpec("instagram-square")).toBeUndefined();
    expect(findPlatformDeliverySpec("original")).toBeUndefined();
    expect(findPlatformDeliverySpec("unknown-preset")).toBeUndefined();
  });
});

describe("checkPlatformDeliverySpec", () => {
  test("규격에 맞는 회차는 통과한다", () => {
    const result = checkPlatformDeliverySpec(baseInput());
    expect(result.passed).toBe(true);
    expect(result.blockerCount).toBe(0);
    expect(result.warningCount).toBe(0);
    expect(result.imageCount).toBe(2);
    expect(result.totalBytes).toBe(4 * MB);
    expect(result.summaryKo).toContain("통과");
    expect(isPlatformDeliverySpecSatisfied(result)).toBe(true);
  });

  test("같은 입력이면 같은 검사 해시가 나온다", () => {
    const first = checkPlatformDeliverySpec(baseInput());
    const second = checkPlatformDeliverySpec(baseInput());
    expect(platformDeliveryCheckHash(first)).toBe(platformDeliveryCheckHash(second));
  });

  test("알 수 없는 프리셋은 오류", () => {
    const result = checkPlatformDeliverySpec(baseInput({ presetId: "no-such-preset" }));
    expect(result.passed).toBe(false);
    expect(result.issues.some((issue) => issue.code === "PRESET_NOT_FOUND")).toBe(true);
  });

  test("연재처가 아닌 프리셋은 납품 검사 대상이 아니다", () => {
    const result = checkPlatformDeliverySpec(baseInput({ presetId: "instagram-square" }));
    expect(result.passed).toBe(false);
    expect(result.issues.some((issue) => issue.code === "PRESET_NOT_DELIVERY_PLATFORM")).toBe(true);
  });

  test("이미지가 없으면 오류", () => {
    const result = checkPlatformDeliverySpec(baseInput({ images: [] }));
    expect(result.passed).toBe(false);
    expect(result.issues.some((issue) => issue.code === "IMAGE_COUNT_INVALID")).toBe(true);
  });

  test("네이버 도전만화에 PNG는 오류, 높·폭 초과는 경고", () => {
    const result = checkPlatformDeliverySpec(
      baseInput({
        images: [
          { fileName: "bad.png", widthPx: 800, heightPx: 2000, format: "png", bytes: 1 * MB, dpi: 72, colorMode: "rgb" },
        ],
      }),
    );
    expect(result.passed).toBe(false);
    expect(result.issues.some((issue) => issue.code === "FORMAT_NOT_ALLOWED" && issue.severity === "error")).toBe(true);
    expect(result.issues.some((issue) => issue.code === "IMAGE_HEIGHT_OVER" && issue.severity === "warning")).toBe(true);
    expect(result.issues.some((issue) => issue.code === "WIDTH_MISMATCH" && issue.severity === "warning")).toBe(true);
  });

  test("장별 용량 초과는 오류", () => {
    const result = checkPlatformDeliverySpec(
      baseInput({
        images: [
          { fileName: "huge.jpg", widthPx: 690, heightPx: 1000, format: "jpg", bytes: 6 * MB, dpi: 72, colorMode: "rgb" },
        ],
      }),
    );
    expect(result.passed).toBe(false);
    expect(result.issues.some((issue) => issue.code === "FILE_BYTES_OVER")).toBe(true);
  });

  test("회차 합계 50MB 초과는 오류", () => {
    const images = Array.from({ length: 12 }, (_, index) => ({
      fileName: `ep01-${String(index + 1).padStart(3, "0")}.jpg`,
      widthPx: 690,
      heightPx: 1000,
      format: "jpg" as const,
      bytes: 4.5 * MB,
      dpi: 72,
      colorMode: "rgb" as const,
    }));
    const result = checkPlatformDeliverySpec(baseInput({ images }));
    expect(result.passed).toBe(false);
    expect(result.issues.some((issue) => issue.code === "EPISODE_BYTES_OVER")).toBe(true);
  });

  test("레진 권장 300DPI 미달은 경고, CMYK는 오류", () => {
    const lowDpi = checkPlatformDeliverySpec(
      baseInput({
        presetId: "lezhin",
        images: [
          { fileName: "ep01-001.jpg", widthPx: 1440, heightPx: 1000, format: "jpg", bytes: 2 * MB, dpi: 72, colorMode: "rgb" },
        ],
      }),
    );
    expect(lowDpi.passed).toBe(true);
    expect(lowDpi.issues.some((issue) => issue.code === "DPI_BELOW_RECOMMENDED")).toBe(true);

    const cmyk = checkPlatformDeliverySpec(
      baseInput({
        images: [
          { fileName: "ep01-001.jpg", widthPx: 690, heightPx: 1000, format: "jpg", bytes: 2 * MB, dpi: 72, colorMode: "cmyk" },
        ],
      }),
    );
    expect(cmyk.passed).toBe(false);
    expect(cmyk.issues.some((issue) => issue.code === "COLOR_MODE_CMYK")).toBe(true);
  });

  test("흑백 원고는 경고, 컷 수·간격 초과도 경고", () => {
    const result = checkPlatformDeliverySpec(
      baseInput({
        images: [
          { fileName: "ep01-001.jpg", widthPx: 690, heightPx: 1000, format: "jpg", bytes: 2 * MB, dpi: 72, colorMode: "grayscale" },
        ],
        cutCount: PLATFORM_DELIVERY_MAX_CUT_COUNT + 20,
        gutterPx: 10,
      }),
    );
    expect(result.passed).toBe(true);
    expect(result.issues.some((issue) => issue.code === "COLOR_MODE_GRAYSCALE")).toBe(true);
    expect(result.issues.some((issue) => issue.code === "CUT_COUNT_OVER")).toBe(true);
    expect(result.issues.some((issue) => issue.code === "GUTTER_OUT_OF_RANGE")).toBe(true);
  });

  test("제목·회차 표기 누락은 오류", () => {
    const result = checkPlatformDeliverySpec(baseInput({ seriesTitle: "  ", episodeLabel: "" }));
    expect(result.passed).toBe(false);
    expect(result.issues.some((issue) => issue.code === "TITLE_MISSING")).toBe(true);
    expect(result.issues.some((issue) => issue.code === "EPISODE_LABEL_MISSING")).toBe(true);
  });

  test("크레딧 없음·저자 크레딧 없음은 오류, 한쪽만 있으면 경고", () => {
    const empty = checkPlatformDeliverySpec(baseInput({ credits: [] }));
    expect(empty.issues.some((issue) => issue.code === "CREDITS_EMPTY")).toBe(true);

    const noAuthor = checkPlatformDeliverySpec(
      baseInput({ credits: [{ role: "번역", name: "이역자" }] }),
    );
    expect(noAuthor.issues.some((issue) => issue.code === "CREDITS_AUTHOR_MISSING")).toBe(true);

    const partial = checkPlatformDeliverySpec(
      baseInput({ credits: [{ role: "원작", name: "김작가" }] }),
    );
    expect(partial.passed).toBe(true);
    expect(partial.issues.some((issue) => issue.code === "CREDITS_ROLE_PARTIAL")).toBe(true);
  });

  test("선언한 로케일의 대사 TXT·현지 제목 누락은 오류", () => {
    const result = checkPlatformDeliverySpec(
      baseInput({
        locales: [
          { locale: "en-US", title: "Test Webtoon", dialogueTxtIncluded: true },
          { locale: "ja-JP", title: "", dialogueTxtIncluded: false },
        ],
      }),
    );
    expect(result.passed).toBe(false);
    expect(result.issues.some((issue) => issue.code === "LOCALE_DIALOGUE_MISSING")).toBe(true);
    expect(result.issues.some((issue) => issue.code === "LOCALE_TITLE_MISSING")).toBe(true);
  });

  test("로케일이 없으면 다국어 검사는 건너뛴다", () => {
    const result = checkPlatformDeliverySpec(baseInput());
    expect(result.issues.some((issue) => issue.code.startsWith("LOCALE_"))).toBe(false);
  });
});
