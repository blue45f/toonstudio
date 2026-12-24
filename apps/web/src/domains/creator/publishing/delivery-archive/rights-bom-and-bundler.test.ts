import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";

import {
  buildEpisodeDeliveryPack,
  createEpisodeDeliveryPackZip,
  DELIVERY_MANIFEST_PATH,
  MATERIAL_LIST_PATH,
} from "./delivery-pack-bundler";
import {
  mapWorkspaceDiagnosticAssetsToDeliveryBom,
  validateDeliveryRightsBom,
  type DeliveryRightsBomAsset,
} from "./rights-bom-validator";

const FIXED_TIME = "2026-11-22T03:30:00.000Z";
const textDecoder = new TextDecoder();

function clearedAssets(): DeliveryRightsBomAsset[] {
  return [
    {
      id: "font-pretendard",
      name: "Pretendard",
      category: "font",
      licenseStatus: "commercial-allowed",
      licenseCode: "OFL-1.1",
      creatorOrVendor: "Kil Hyung-jin",
      requiresAttribution: false,
      licenseProofRef: "OFL-OPEN",
    },
    {
      id: "brush-gpen-pro",
      name: "스튜디오 G펜 브러시",
      category: "brush",
      licenseStatus: "commercial-allowed",
      licenseCode: "COMMERCIAL-PAID",
      creatorOrVendor: "ToonStudio Market",
      requiresAttribution: false,
      licenseProofRef: "ORD-2026-0041",
    },
    {
      id: "bg3d-cafe-interior",
      name: "도심 카페 3D 배경",
      category: "bg3d",
      licenseStatus: "commercial-attribution",
      licenseCode: "CC-BY-4.0",
      creatorOrVendor: "Atelier3D",
      requiresAttribution: true,
      attributionText: "3D 배경: 도심 카페 (Atelier3D / CC-BY 4.0)",
      sourceUrl: "https://example.invalid/assets/cafe-3d",
    },
    {
      id: "fx-speedlines",
      name: "집중선 효과팩",
      category: "effect",
      licenseStatus: "commercial-allowed",
      licenseCode: "CC0-1.0",
      creatorOrVendor: "Public Domain",
      requiresAttribution: false,
    },
  ];
}

describe("Rights BOM 상업 라이선스 fail-closed 검증", () => {
  it("상업 허용 및 출처 표기가 충족된 폰트·브러시·3D 배경·효과 목록을 통과시킨다", () => {
    const report = validateDeliveryRightsBom(clearedAssets(), { evaluatedAt: FIXED_TIME });
    expect(report.clearedForDelivery).toBe(true);
    expect(report.totalAssetCount).toBe(4);
    expect(report.clearedAssetCount).toBe(4);
    expect(report.blockedAssetCount).toBe(0);
    expect(report.attributionRequiredCount).toBe(1);
    expect(report.attributionLines).toEqual(["3D 배경: 도심 카페 (Atelier3D / CC-BY 4.0)"]);
    expect(report.categoryCounts).toEqual({
      font: 1,
      brush: 1,
      bg3d: 1,
      effect: 1,
      audio: 0,
      reference: 0,
    });
  });

  it("비상업 전용(non-commercial), 제한(restricted), 미확인(unknown), GPL/NC 코드가 있으면 즉시 차단한다", () => {
    const report = validateDeliveryRightsBom(
      [
        {
          id: "font-nc",
          name: "비상업 손글씨체",
          category: "font",
          licenseStatus: "non-commercial",
          licenseCode: "CC-BY-NC-4.0",
          creatorOrVendor: "HobbyFont",
          requiresAttribution: false,
        },
        {
          id: "bg3d-restricted",
          name: "평가판 학교 3D 세트",
          category: "bg3d",
          licenseStatus: "restricted",
          licenseCode: "TRIAL-ONLY",
          creatorOrVendor: "Demo3D",
          requiresAttribution: false,
        },
        {
          id: "brush-gpl",
          name: "외부 브러시 팩",
          category: "brush",
          licenseStatus: "commercial-allowed",
          licenseCode: "GPL-3.0",
          creatorOrVendor: "ThirdParty",
          requiresAttribution: false,
        },
        {
          id: "fx-unknown",
          name: "출처 미확인 톤",
          category: "effect",
          licenseStatus: "unknown",
          licenseCode: "",
          creatorOrVendor: "Unknown",
          requiresAttribution: false,
        },
      ],
      { evaluatedAt: FIXED_TIME },
    );

    expect(report.clearedForDelivery).toBe(false);
    expect(report.blockedAssetCount).toBe(4);
    expect(report.blockers.map((b) => b.code)).toEqual([
      "NON_COMMERCIAL_LICENSE",
      "RESTRICTED_LICENSE",
      "RESTRICTED_LICENSE",
      "UNKNOWN_LICENSE",
    ]);
  });

  it("출처 표기 필수 소재(CC-BY / commercial-attribution)의 출처 문구가 비어 있으면 fail-closed 차단한다", () => {
    const report = validateDeliveryRightsBom(
      [
        {
          id: "bg3d-ccby-empty",
          name: "지하철역 3D 배경",
          category: "bg3d",
          licenseStatus: "commercial-attribution",
          licenseCode: "CC-BY-4.0",
          creatorOrVendor: "StationCreator",
          requiresAttribution: true,
          attributionText: "   ",
        },
      ],
      { evaluatedAt: FIXED_TIME },
    );

    expect(report.clearedForDelivery).toBe(false);
    expect(report.blockers).toHaveLength(1);
    expect(report.blockers[0]?.code).toBe("ATTRIBUTION_MISSING");
  });

  it("라이선스 만료 소재는 차단하고 30일 이내 만료 임박 소재는 경고로 보고한다", () => {
    const report = validateDeliveryRightsBom(
      [
        {
          id: "font-expired",
          name: "만료된 구독 폰트",
          category: "font",
          licenseStatus: "commercial-allowed",
          licenseCode: "SUBSCRIPTION-PRO",
          creatorOrVendor: "TypeCloud",
          requiresAttribution: false,
          expiresAt: "2026-11-01T00:00:00.000Z",
        },
        {
          id: "font-expiring-soon",
          name: "갱신 임박 폰트",
          category: "font",
          licenseStatus: "commercial-allowed",
          licenseCode: "SUBSCRIPTION-PRO",
          creatorOrVendor: "TypeCloud",
          requiresAttribution: false,
          expiresAt: "2026-12-05T00:00:00.000Z",
        },
      ],
      { evaluatedAt: FIXED_TIME },
    );

    expect(report.clearedForDelivery).toBe(false);
    expect(report.blockers.map((b) => b.code)).toEqual(["LICENSE_EXPIRED"]);
    expect(report.warnings.map((w) => w.code)).toEqual(["LICENSE_EXPIRING_SOON"]);
  });

  it("워크스페이스 진단 자산을 보수적(blocked→restricted, warning→출처 확인 필수)으로 매핑한다", () => {
    const mapped = mapWorkspaceDiagnosticAssetsToDeliveryBom([
      { id: "font-main", status: "allowed" },
      { id: "bg3d-school", status: "warning" },
      { id: "brush-trial", status: "blocked" },
    ]);
    expect(mapped.map((m) => [m.id, m.category, m.licenseStatus])).toEqual([
      ["font-main", "font", "commercial-allowed"],
      ["bg3d-school", "bg3d", "commercial-attribution"],
      ["brush-trial", "brush", "restricted"],
    ]);

    const audit = validateDeliveryRightsBom(mapped, { evaluatedAt: FIXED_TIME });
    expect(audit.clearedForDelivery).toBe(false);
    expect(audit.blockers.map((b) => b.code)).toContain("ATTRIBUTION_MISSING");
    expect(audit.blockers.map((b) => b.code)).toContain("RESTRICTED_LICENSE");
  });
});

describe("납품 목록(소재 목록 + 나눌 계획)", () => {
  it("상업 불가 소재가 1건이라도 있으면 목록을 만들지 않는다", () => {
    const blockedPack = buildEpisodeDeliveryPack({
      projectId: "proj-delivery-blocked",
      seriesTitle: "달빛 편의점",
      authorName: "김작가",
      platformId: "naver_webtoon",
      episodes: [{ episodeNumber: 1, sourceWidthPx: 690, sourceHeightPx: 3200 }],
      rightsBomAssets: [
        ...clearedAssets(),
        {
          id: "font-personal",
          name: "개인용 비상업 폰트",
          category: "font",
          licenseStatus: "non-commercial",
          licenseCode: "PERSONAL-ONLY",
          creatorOrVendor: "FreeFont",
          requiresAttribution: false,
        },
      ],
      generatedAt: FIXED_TIME,
    });

    expect(blockedPack.ok).toBe(false);
    expect(blockedPack.blocked).toBe(true);
    expect(blockedPack.materialListMarkdown).toBeNull();
    expect(blockedPack.manifest).toBeNull();
    expect(blockedPack.files).toEqual([]);
    expect(blockedPack.blockReasons.some((reason) => reason.ko.includes("개인용 비상업 폰트"))).toBe(true);
    expect(() => createEpisodeDeliveryPackZip(blockedPack)).toThrow(/납품 목록을 만들 수 없어요/u);
  });

  it("소재 목록과 나눌 계획을 적고, 같은 입력이면 같은 ZIP을 만든다", () => {
    const pack = buildEpisodeDeliveryPack({
      projectId: "proj-delivery-ok",
      seriesTitle: "달빛 편의점",
      authorName: "김작가",
      platformId: "naver_webtoon",
      format: "jpg",
      episodes: [
        {
          episodeNumber: 1,
          episodeTitle: "1화 첫 손님",
          sourceWidthPx: 690,
          sourceHeightPx: 3200,
          protectedZones: [{ id: "bubble-1", kind: "speech-bubble", topY: 1550, bottomY: 1650 }],
        },
        {
          episodeNumber: 2,
          episodeTitle: "2화 새벽 손님",
          sourceWidthPx: 690,
          sourceHeightPx: 1600,
        },
      ],
      rightsBomAssets: clearedAssets(),
      generatedAt: FIXED_TIME,
    });

    expect(pack.ok).toBe(true);
    if (!pack.ok) throw new Error("expected a delivery list");

    expect(pack.digest).toMatch(/^tsbom-[0-9a-f]{16}$/u);
    expect(pack.materialListMarkdown).toContain("# 납품 소재 목록");
    expect(pack.materialListMarkdown).toContain("달빛 편의점");
    expect(pack.materialListMarkdown).toContain("네이버 웹툰");
    expect(pack.materialListMarkdown).toContain("Pretendard");
    expect(pack.materialListMarkdown).toContain("3D 배경: 도심 카페 (Atelier3D / CC-BY 4.0)");

    expect(pack.manifest.schemaVersion).toBe(2);
    expect(pack.manifest.imagesIncluded).toBe(false);
    expect(pack.manifest.platform.id).toBe("naver_webtoon");
    expect(pack.manifest.platform.targetWidthPx).toBe(690);
    expect(pack.manifest.platform.officiallyConfirmed).toBe(false);
    expect(pack.manifest.materials.listedBy).toBe("author");
    expect(pack.manifest.materials.listPath).toBe(MATERIAL_LIST_PATH);
    expect(pack.manifest.materials.items).toHaveLength(4);
    expect(pack.manifest.summary.episodeCount).toBe(2);
    expect(pack.manifest.summary.totalAdjustedCutCount).toBe(1);

    expect(pack.files.map((file) => file.fileName)).toEqual([MATERIAL_LIST_PATH, DELIVERY_MANIFEST_PATH]);
    const plannedNames = pack.manifest.episodes.flatMap((episode) => episode.slices.map((slice) => slice.fileName));
    expect(plannedNames).toContain("EP01_001.jpg");
    expect(plannedNames).toContain("EP02_001.jpg");

    const zipBytes = createEpisodeDeliveryPackZip(pack);
    expect(zipBytes).toEqual(createEpisodeDeliveryPackZip(pack));

    const unpacked = unzipSync(zipBytes);
    expect(Object.keys(unpacked).sort()).toEqual([DELIVERY_MANIFEST_PATH, MATERIAL_LIST_PATH].sort());
    expect(textDecoder.decode(unpacked[MATERIAL_LIST_PATH])).toBe(pack.materialListMarkdown);
    expect(JSON.parse(textDecoder.decode(unpacked[DELIVERY_MANIFEST_PATH]))).toEqual(pack.manifest);
  });

  it("소재를 적지 않았으면 쓰지 않았다고 단정하지 않는다", () => {
    const pack = buildEpisodeDeliveryPack({
      projectId: "proj-delivery-empty",
      seriesTitle: "빈 목록",
      authorName: "",
      platformId: "naver_webtoon",
      episodes: [{ episodeNumber: 1, sourceWidthPx: 690, sourceHeightPx: 1600 }],
      rightsBomAssets: [],
      generatedAt: FIXED_TIME,
    });
    if (!pack.ok) throw new Error("expected a delivery list");
    expect(pack.materialListMarkdown).toContain("적은 소재가 없어요");
    expect(pack.materialListMarkdown).toContain("소재를 쓰지 않았다는 뜻은 아니에요");
    expect(pack.materialListMarkdown).not.toMatch(/100%|증명|적합/u);
  });
});
