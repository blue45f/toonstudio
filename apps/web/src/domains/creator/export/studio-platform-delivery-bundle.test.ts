import { describe, expect, test } from "vitest";

import {
  baselineFromBundle,
  buildPlatformDeliveryBundle,
  compareDeliveryBundleToBaseline,
  type PlatformDeliveryBundle,
} from "./studio-platform-delivery-bundle";
import { checkPlatformDeliverySpec } from "./studio-platform-delivery-spec";

const MB = 1024 * 1024;

function passedCheck() {
  return checkPlatformDeliverySpec({
    presetId: "naver-challenge",
    seriesTitle: "테스트 웹툰",
    episodeLabel: "1화",
    images: [
      { fileName: "ep01-001.jpg", widthPx: 690, heightPx: 1000, format: "jpg", bytes: 2 * MB, dpi: 72, colorMode: "rgb" },
      { fileName: "ep01-002.jpg", widthPx: 690, heightPx: 1000, format: "jpg", bytes: 2 * MB, dpi: 72, colorMode: "rgb" },
    ],
    credits: [
      { role: "원작", name: "김작가" },
      { role: "작화", name: "김작가" },
    ],
  });
}

function buildBundle(overrides: Partial<Parameters<typeof buildPlatformDeliveryBundle>[0]> = {}): PlatformDeliveryBundle {
  return buildPlatformDeliveryBundle({
    specCheck: passedCheck(),
    seriesTitle: "테스트 웹툰",
    episodeLabel: "1화",
    files: [
      { fileName: "ep01-001.jpg", widthPx: 690, heightPx: 1000, format: "jpg", bytes: 2 * MB, dpi: 72 },
      { fileName: "ep01-002.jpg", widthPx: 690, heightPx: 1000, format: "jpg", bytes: 2 * MB, dpi: 72 },
    ],
    credits: [
      { role: "원작", name: "김작가" },
      { role: "작화", name: "김작가" },
    ],
    locales: [{ locale: "en-US", title: "Test Webtoon", dialogueTxtIncluded: true }],
    generatedAtIso: "2026-12-01T10:00:00.000Z",
    ...overrides,
  });
}

describe("buildPlatformDeliveryBundle", () => {
  test("원고·크레딧·다국어·매니페스트를 묶는다", () => {
    const bundle = buildBundle();
    expect(bundle.bundleSchemaVersion).toBe(1);
    expect(bundle.platformId).toBe("naver-challenge");
    expect(bundle.platformLabel).toBe("네이버 도전만화");
    expect(bundle.files).toHaveLength(2);
    expect(bundle.totalBytes).toBe(4 * MB);
    expect(bundle.specCheck.passed).toBe(true);
    expect(bundle.creditsFilename).toBe("credits.json");
    expect(bundle.creditsTxtFilename).toBe("credits.txt");

    const creditsJson = JSON.parse(bundle.creditsJson) as { role: string; name: string }[];
    expect(creditsJson).toHaveLength(2);
    expect(creditsJson[0]).toEqual({ order: 1, role: "원작", name: "김작가" });
    expect(bundle.creditsTxt).toContain("원작: 김작가");
    expect(bundle.creditsTxt).toContain("작화: 김작가");

    expect(bundle.localeFiles).toHaveLength(1);
    expect(bundle.localeFiles[0]?.dialogueFilename).toBe("dialogue-en-US.txt");

    const manifest = JSON.parse(bundle.manifestJson) as { manifestIntegrityHash: string };
    expect(manifest.manifestIntegrityHash).toBe(bundle.manifestIntegrityHash);
    expect(bundle.manifestMarkdown).toContain("테스트 웹툰 1화");
    expect(bundle.manifestMarkdown).toContain("네이버 도전만화");
  });

  test("같은 입력이면 같은 매니페스트 해시가 나온다", () => {
    expect(buildBundle().manifestIntegrityHash).toBe(buildBundle().manifestIntegrityHash);
  });

  test("차단된 묶음도 만들 수 있고 차단 문구가 기록된다", () => {
    const failedCheck = checkPlatformDeliverySpec({
      presetId: "naver-challenge",
      seriesTitle: "테스트 웹툰",
      episodeLabel: "1화",
      images: [
        { fileName: "bad.png", widthPx: 690, heightPx: 1000, format: "png", bytes: 1 * MB, dpi: 72, colorMode: "rgb" },
      ],
      credits: [],
    });
    expect(failedCheck.passed).toBe(false);
    const bundle = buildBundle({
      specCheck: failedCheck,
      files: [{ fileName: "bad.png", widthPx: 690, heightPx: 1000, format: "png", bytes: 1 * MB, dpi: 72 }],
      credits: [],
    });
    expect(bundle.specCheck.passed).toBe(false);
    expect(bundle.manifestMarkdown).toContain("반려될 수 있어요");
  });
});

describe("compareDeliveryBundleToBaseline", () => {
  test("같은 묶음끼리는 일치한다", () => {
    const bundle = buildBundle();
    const diff = compareDeliveryBundleToBaseline(bundle, baselineFromBundle(bundle));
    expect(diff.matched).toBe(true);
    expect(diff.platformMismatch).toBe(false);
    expect(diff.specRegressed).toBe(false);
    expect(diff.addedFiles).toHaveLength(0);
    expect(diff.removedFiles).toHaveLength(0);
    expect(diff.changedFiles).toHaveLength(0);
    expect(diff.totalBytesDelta).toBe(0);
    expect(diff.summaryKo).toContain("일치");
  });

  test("추가·삭제·변경 파일을 가려낸다", () => {
    const baseline = buildBundle();
    const next = buildBundle({
      files: [
        { fileName: "ep01-001.jpg", widthPx: 690, heightPx: 1000, format: "jpg", bytes: 3 * MB, dpi: 72 },
        { fileName: "ep01-003.jpg", widthPx: 690, heightPx: 1000, format: "jpg", bytes: 1 * MB, dpi: 72 },
      ],
    });
    const diff = compareDeliveryBundleToBaseline(next, baselineFromBundle(baseline));
    expect(diff.matched).toBe(false);
    expect(diff.addedFiles).toEqual(["ep01-003.jpg"]);
    expect(diff.removedFiles).toEqual(["ep01-002.jpg"]);
    expect(diff.changedFiles).toHaveLength(1);
    expect(diff.changedFiles[0]?.path).toBe("ep01-001.jpg");
    expect(diff.changedFiles[0]?.beforeBytes).toBe(2 * MB);
    expect(diff.changedFiles[0]?.afterBytes).toBe(3 * MB);
    expect(diff.totalBytesDelta).toBe(0);
    expect(diff.markdown).toContain("ep01-003.jpg");
    expect(diff.markdown).toContain("ep01-002.jpg");
  });

  test("내용 해시가 있으면 해시 변경도 잡아낸다", () => {
    const baseline = buildBundle();
    const next = buildBundle({
      files: [
        { fileName: "ep01-001.jpg", widthPx: 690, heightPx: 1000, format: "jpg", bytes: 2 * MB, dpi: 72, contentHash: "sha-new" },
        { fileName: "ep01-002.jpg", widthPx: 690, heightPx: 1000, format: "jpg", bytes: 2 * MB, dpi: 72, contentHash: "sha-same" },
      ],
    });
    const baselineWithHashes = baselineFromBundle({
      ...baseline,
      files: baseline.files.map((file, index) => ({
        ...file,
        contentHash: index === 0 ? "sha-old" : "sha-same",
      })),
    });
    const diff = compareDeliveryBundleToBaseline(next, baselineWithHashes);
    expect(diff.changedFiles).toHaveLength(1);
    expect(diff.changedFiles[0]?.path).toBe("ep01-001.jpg");
  });

  test("기준은 통과했는데 이번 묶음이 차단이면 규격 후퇴로 보고한다", () => {
    const baseline = buildBundle();
    const failedCheck = checkPlatformDeliverySpec({
      presetId: "naver-challenge",
      seriesTitle: "테스트 웹툰",
      episodeLabel: "2화",
      images: [
        { fileName: "bad.png", widthPx: 690, heightPx: 1000, format: "png", bytes: 1 * MB, dpi: 72, colorMode: "rgb" },
      ],
      credits: [],
    });
    const regressed = buildBundle({
      specCheck: failedCheck,
      episodeLabel: "2화",
      files: [{ fileName: "bad.png", widthPx: 690, heightPx: 1000, format: "png", bytes: 1 * MB, dpi: 72 }],
      credits: [],
    });
    const diff = compareDeliveryBundleToBaseline(regressed, baselineFromBundle(baseline));
    expect(diff.specRegressed).toBe(true);
    expect(diff.matched).toBe(false);
    expect(diff.summaryKo).toContain("후퇴");
  });

  test("플랫폼이 다르면 불일치로 표시한다", () => {
    const baseline = buildBundle();
    const otherPlatform = buildBundle({
      specCheck: checkPlatformDeliverySpec({
        presetId: "kakaopage",
        seriesTitle: "테스트 웹툰",
        episodeLabel: "1화",
        images: [
          { fileName: "ep01-001.jpg", widthPx: 720, heightPx: 1000, format: "jpg", bytes: 2 * MB, dpi: 72, colorMode: "rgb" },
        ],
        credits: [
          { role: "원작", name: "김작가" },
          { role: "작화", name: "김작가" },
        ],
      }),
      files: [
        { fileName: "ep01-001.jpg", widthPx: 720, heightPx: 1000, format: "jpg", bytes: 2 * MB, dpi: 72 },
      ],
    });
    const diff = compareDeliveryBundleToBaseline(otherPlatform, baselineFromBundle(baseline));
    expect(diff.platformMismatch).toBe(true);
    expect(diff.matched).toBe(false);
  });
});
