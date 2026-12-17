import { describe, expect, it } from "vitest";

import { buildDocumentMarkdown, type DownloadDocument } from "./document-download";
import {
  buildCompetitorComparisonDocument,
  buildFeaturesOverviewDocument,
  buildNextGenTechDocument,
  buildStudioTourDocument,
} from "./technical-document-downloads";
import { COMPARISON_AXES, COMPETITOR_PROFILES } from "./competitor-comparison-data";
import { FEATURE_OVERVIEW_CATEGORIES } from "./features-overview-data";
import { ENGINEERING_ATLAS_WEB_PLATFORM_MEDIA } from "../legal/public/engineering-atlas-web-platform-media";
import { AI_HARNESS_PILLARS, NEXTGEN_CHROME_API_SPECS, TECH_ARCHITECTURE_CARDS } from "../showcase/public/modern-tech-showcase-data";
import { STUDIO_REGIONS, STUDIO_SUPPORT_TILES } from "./studio-tour-content";
import { WORKFLOW_STAGES } from "./public/workflow-stages";

/**
 * 내려받기 문서 원본 검증: 화면 데이터와 파일 내용이 같은 원본에서
 * 나오는지, 사업계획서 최종 제출본 수치만 쓰는지 확인한다.
 */

const FORBIDDEN_TEAM_NAMES = ["이현우", "김수진", "박지훈", "최예린"];

function assertCleanDocument(document: DownloadDocument): void {
  const markdown = buildDocumentMarkdown(document);
  // 1인 예비창업자만 남기고 옛 4인 팀 표기는 들어가지 않는다.
  for (const name of FORBIDDEN_TEAM_NAMES) {
    expect(markdown, document.fileBase).not.toContain(name);
  }
  expect(markdown).toMatch(/1인 예비창업자|solo pre-founder/u);
  // 옛 매출(5억/26억)과 옛 좌석 추가 요금(5,000원/좌석)은 쓰지 않는다.
  expect(markdown).not.toMatch(/연평균 5억|26억/);
  expect(markdown).not.toContain("5,000원/좌석");
  expect(markdown).not.toContain("5,000원/월");
  // 파일 이름은 ASCII다.
  expect(document.fileBase).toMatch(/^[a-z0-9-]+$/u);
  expect(new Set(document.sections.map((section) => section.id)).size).toBe(
    document.sections.length,
  );
}

describe("기능 지도 내려받기 문서", () => {
  it("모든 기능 영역과 제작 7단계, 사업계획서 기준 절을 담는다", () => {
    const document = buildFeaturesOverviewDocument("ko");
    assertCleanDocument(document);
    const markdown = buildDocumentMarkdown(document);
    expect(markdown).toContain("# 툰스튜디오 기능 지도");
    for (const category of FEATURE_OVERVIEW_CATEGORIES) {
      expect(markdown).toContain(category.title.ko);
      for (const item of category.items) {
        expect(markdown).toContain(item.name.ko);
        expect(markdown).toContain(item.href);
      }
    }
    for (const stage of WORKFLOW_STAGES) {
      expect(markdown).toContain(stage.ko.title);
    }
    expect(markdown).toContain("기존 작화 도구와 함께 쓰며, 제작팀 협업·승인 흐름을 맡는다");
    expect(markdown).toContain("개인 9,900원/월(20GB)");
    expect(markdown).toContain("팀 5석 29,000원/월(80GB)");
    expect(markdown).toContain("팀 15석 79,000원/월(250GB)");
    expect(markdown).toContain("제작사 990,000원/월(2년차)");
    expect(markdown).toContain("2027년 6월부터");
    expect(markdown).toContain("테마팩 49종");
    expect(markdown).toContain("배치 가능 배경 에셋 1,929개");
    expect(markdown).not.toContain("14,928개");
    expect(markdown).not.toContain("배경 생성 프리셋 226종");
    expect(markdown).toContain("검증 목표(결과가 아님)");
    expect(markdown).toContain("2년차 3.35억 원");
    expect(markdown).toContain("60,234");
  });

  it("영어 문서는 같은 구조로 영어 제목을 쓴다", () => {
    const document = buildFeaturesOverviewDocument("en");
    assertCleanDocument(document);
    const markdown = buildDocumentMarkdown(document);
    expect(markdown).toContain("# ToonStudio feature map");
    expect(markdown).toContain("Personal KRW 9,900/month (20GB)");
    expect(markdown).toContain("49 theme packs");
  });
});

describe("경쟁 비교 내려받기 문서", () => {
  it("8종 프로필 표와 5개 축, 선택 가이드, Current/Target 경계를 담는다", () => {
    const document = buildCompetitorComparisonDocument("ko");
    assertCleanDocument(document);
    const markdown = buildDocumentMarkdown(document);
    for (const profile of COMPETITOR_PROFILES) {
      expect(markdown).toContain(profile.name);
    }
    for (const axis of COMPARISON_AXES) {
      expect(markdown).toContain(axis.title.ko);
      for (const criterion of axis.criteria) {
        expect(markdown).toContain(criterion.title.ko);
      }
    }
    expect(markdown).toContain("2026-11-22");
    expect(markdown).toContain("현재 구현(Current)과 향후 목표(Target)의 경계");
    expect(markdown).toContain("개인 9,900원/월(20GB)");
  });
});

describe("작업실 둘러보기 내려받기 문서", () => {
  it("다섯 영역과 지원 입구, 더 깊이 읽을 페이지를 담는다", () => {
    const document = buildStudioTourDocument("ko");
    assertCleanDocument(document);
    const markdown = buildDocumentMarkdown(document);
    for (const region of STUDIO_REGIONS) {
      expect(markdown).toContain(region.ko.title);
      expect(markdown).toContain(region.ko.firstStep);
      expect(markdown).toContain(region.href);
    }
    for (const tile of STUDIO_SUPPORT_TILES) {
      expect(markdown).toContain(tile.ko.title);
    }
    expect(markdown).toContain("/about/workflow");
    expect(markdown).toContain("/about/principles");
  });
});

describe("기술 쇼케이스 내려받기 문서", () => {
  it("아키텍처·Remotion·AI 하네스·웹 API 표·도감 미디어 항목을 담는다", () => {
    const document = buildNextGenTechDocument("ko");
    assertCleanDocument(document);
    const markdown = buildDocumentMarkdown(document);
    for (const card of TECH_ARCHITECTURE_CARDS) {
      expect(markdown).toContain(card.title.ko);
    }
    for (const pillar of AI_HARNESS_PILLARS) {
      expect(markdown).toContain(pillar.title.ko);
      expect(markdown).toContain(pillar.command);
    }
    for (const api of NEXTGEN_CHROME_API_SPECS) {
      expect(markdown).toContain(api.name);
    }
    expect(markdown).toContain("| API | Chrome | ToonStudio에서의 쓰임 | 폴백 전략 |");
    for (const entry of ENGINEERING_ATLAS_WEB_PLATFORM_MEDIA) {
      expect(markdown).toContain(entry.name);
    }
    expect(markdown).toContain("9분 18초 제품 투어");
    expect(markdown).toContain("24초 브랜드 필름");
  });
});
