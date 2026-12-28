import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { scanHardcodedStatusStrings } from "@/shared/language/status-i18n";

/**
 * 파일 크기 래칫 동결 패널 상태 문구 i18n 키 이관 계약 3
 * (A4 잔여 5라운드 — 동결 tsx 줄중립 이관).
 *
 * 배경: 래칫 기준선과 동률이라 순증이 불가능한 동결 패널 15파일의
 * 로딩·실패·성공·빈 상태·확인 중·사용 불가 사유 문구가 호출부에 한국어로
 * 하드코딩돼 en 사용자의 동선이 끊겼다. 표시 정본은
 * studio-authoring-tools-status-i18n 등록 모듈의 `studio.frozenStatus3.*` 키이며,
 * 코드 안의 한국어 원문은 `frozenStatus3Text(키, …, 한국어 폴백)`의 폴백
 * 인자로만 남아야 한다. 3·4라운드 모듈(studio-library-export-status-i18n.ts,
 * studio-collaboration-publish-status-i18n.ts)은 각 테스트가 전 키의 소비 파일을 단언해
 * 확장할 수 없어 형제 모듈로 분리했다. 소비 파일의 줄 수는 이관 전과
 * 같거나 줄어야 하며(래칫 동결), 증가분은 같은 파일의 다중행 호출 접기와
 * 중복 문구 키 통합으로 상쇄한다. 콘텐츠 본문·폼 라벨·placeholder·예시
 * 데이터는 대상이 아니다. 잔여 탐지기 위반은 라벨·본문 부류로만 남아야
 * 하며 파일별로 고정한다.
 */

const HANGUL = /[가-힣]/;

function readSource(relativePath: string): string {
  return readFileSync(new URL(`../${relativePath}`, import.meta.url), "utf-8");
}

/** 등록 모듈(registerI18nLocaleEntries)의 locale 블록을 전부 병합해 파싱한다. */
function parseRegisterModule(source: string): Record<"ko" | "en", Record<string, string>> {
  const blocks: Record<string, Record<string, string>> = {};
  const pattern = /registerI18nLocaleEntries\("(ko|en)", \{([\s\S]*?)\}\);/g;
  for (const match of source.matchAll(pattern)) {
    const entries: Record<string, string> = {};
    for (const entry of (match[2] ?? "").matchAll(/"([^"]+)":\s*"((?:[^"\\]|\\.)*)"/g)) {
      entries[entry[1] ?? ""] = (entry[2] ?? "").replace(/\\"/g, '"');
    }
    blocks[match[1] ?? ""] = { ...(blocks[match[1] ?? ""] ?? {}), ...entries };
  }
  return blocks as Record<"ko" | "en", Record<string, string>>;
}

/**
 * frozenStatus3Text 호출을 균형 괄호 스캔으로 전부 추출한다. 파라미터 객체
 * 안에 중첩된 frozenStatus3Text 호출(예: 저장 실패 폴백 합성)도 각각 잡는다.
 * 반환값은 [키, 폴백] 쌍이며, 폴백은 최상위 인자 중 마지막 문자열 리터럴이다.
 */
function extractFrozenCalls(source: string): Array<[string, string]> {
  const results: Array<[string, string]> = [];
  const needle = "frozenStatus3Text(";
  let idx = 0;
  for (;;) {
    const at = source.indexOf(needle, idx);
    if (at < 0) break;
    idx = at + needle.length;
    let pos = idx;
    let paren = 1;
    let brace = 0;
    let bracket = 0;
    let state: string | null = null;
    let escaped = false;
    let current = "";
    const parts: string[] = [];
    while (pos < source.length) {
      const c = source[pos] ?? "";
      if (state !== null) {
        current += c;
        if (escaped) escaped = false;
        else if (c === "\\") escaped = true;
        else if (c === state) state = null;
        pos += 1;
        continue;
      }
      if (c === '"' || c === "'" || c === "`") {
        state = c;
        current += c;
        pos += 1;
        continue;
      }
      if (c === "(") paren += 1;
      else if (c === ")") {
        paren -= 1;
        if (paren === 0) {
          parts.push(current);
          break;
        }
      } else if (c === "{") brace += 1;
      else if (c === "}") brace -= 1;
      else if (c === "[") bracket += 1;
      else if (c === "]") bracket -= 1;
      else if (c === "," && paren === 1 && brace === 0 && bracket === 0) {
        parts.push(current);
        current = "";
        pos += 1;
        continue;
      }
      current += c;
      pos += 1;
    }
    const unquote = (raw: string): string | null => {
      const match = /^"((?:[^"\\]|\\[\s\S])*)"$/.exec(raw.trim());
      return match ? (match[1] ?? "").replace(/\\"/g, '"') : null;
    };
    const key = parts.length > 0 ? unquote(parts[0] ?? "") : null;
    const fallback = parts.length > 0 ? unquote(parts[parts.length - 1] ?? "") : null;
    if (key !== null && fallback !== null) results.push([key, fallback]);
  }
  return results;
}

const MODULE_FILE = "studio-authoring-tools-status-i18n.ts";
const PREFIX = "studio.frozenStatus3.";
const CONSUMERS = [
  "hybrid-dcc/StudioHybridDccPanel.tsx",
  "StudioContinuityPanel.tsx",
  "StudioAnimaticTimelinePanel.tsx",
  "StudioDialogueTranslationMemoryPanel.tsx",
  "StudioWorkspaceMenu.tsx",
  "StudioHelpCenterDialog.tsx",
  "StudioProductionBiblePanel.tsx",
  "StudioSelectionToolsPanel.tsx",
  "character-platform/sculpt-workspace/CharacterSculptInspector.tsx",
  // 2026-10-23(ff4e8ddc): 헤어 구역을 인스펙터에서 분리했다(원본 헤어 메시 안내 키 1개가 함께 옮겨 감).
  "character-platform/sculpt-workspace/CharacterSculptHairInspector.tsx",
  "character-platform/sculpt-workspace/CharacterSculptHairAdvancedControls.tsx",
  // 의상 빈 상태 키는 인스펙터에서 분리된 의상 구역이 소비한다.
  "character-platform/sculpt-workspace/CharacterSculptGarmentSection.tsx",
  // 액세서리 빈 상태 키는 인스펙터에서 분리된 액세서리 편집기가 소비한다.
  "character-platform/sculpt-workspace/CharacterAccessoryEditor.tsx",
  "production-workflow/StudioProductionHubPageProduction.tsx",
  "layer/StudioLayerNavigator.tsx",
  "StudioMenubarContent.tsx",
  "character-platform/sculpt-workspace/CharacterSculptReferenceDrawer.tsx",
  "character-platform/sculpt-workspace/CharacterReferenceColors.tsx",
  "character-platform/sculpt-workspace/CharacterReferenceCombination.tsx",
  "live/StudioLiveCollaborationProvider.tsx",
  "CreateWorkPage.tsx",
  // 2026-10-27(22b8d72f): 작품 만들기 페이지의 커뮤니티·댓글·인스펙터 섹션을 분리했다(설정 저장·댓글 불러오기 실패 키 2개가 함께 옮겨 감).
  "publishing/CreateWorkPageSections.tsx",
  "publishing/WorkInspector.tsx",
  // 2026-12-07: 레이어 빠른 정리 모델(mergeFallbackNote 키 포함)을 helper로 분리했다.
  "layer/studio-layer-quick-maintenance.ts",
] as const;

/** 이관 전 줄 수(래칫 기준선) — 소비 파일은 이 줄 수를 넘을 수 없다. */
const BASELINE_LINES: Record<(typeof CONSUMERS)[number], number> = {
  "hybrid-dcc/StudioHybridDccPanel.tsx": 1140,
  "StudioContinuityPanel.tsx": 1099,
  "StudioAnimaticTimelinePanel.tsx": 1342,
  "StudioDialogueTranslationMemoryPanel.tsx": 862,
  "StudioWorkspaceMenu.tsx": 2481,
  "StudioHelpCenterDialog.tsx": 952,
  "StudioProductionBiblePanel.tsx": 1073,
  "StudioSelectionToolsPanel.tsx": 1506,
  "character-platform/sculpt-workspace/CharacterSculptInspector.tsx": 1039,
  "character-platform/sculpt-workspace/CharacterSculptHairInspector.tsx": 315,
  "character-platform/sculpt-workspace/CharacterSculptHairAdvancedControls.tsx": 200,
  "character-platform/sculpt-workspace/CharacterSculptGarmentSection.tsx": 292,
  "character-platform/sculpt-workspace/CharacterAccessoryEditor.tsx": 144,
  "production-workflow/StudioProductionHubPageProduction.tsx": 1216,
  "layer/StudioLayerNavigator.tsx": 2125,
  "StudioMenubarContent.tsx": 2490,
  "character-platform/sculpt-workspace/CharacterSculptReferenceDrawer.tsx": 972,
  "character-platform/sculpt-workspace/CharacterReferenceColors.tsx": 115,
  "character-platform/sculpt-workspace/CharacterReferenceCombination.tsx": 182,
  "live/StudioLiveCollaborationProvider.tsx": 1081,
  "CreateWorkPage.tsx": 1107,
  "publishing/CreateWorkPageSections.tsx": 404,
  "publishing/WorkInspector.tsx": 174,
  "layer/studio-layer-quick-maintenance.ts": 324,
};

/**
 * 이관 뒤에도 남는 탐지기 위반 수(실측 고정). 전부 상태 채널이 아닌 부류다:
 * ContinuityPanel은 심각도 라벨 1건과 안내 본문 1건만 남는다.
 * 나머지 파일은 0이어야 한다.
 */
const EXPECTED_VIOLATIONS: Record<(typeof CONSUMERS)[number], number> = {
  "hybrid-dcc/StudioHybridDccPanel.tsx": 0,
  "StudioContinuityPanel.tsx": 2,
  "StudioAnimaticTimelinePanel.tsx": 0,
  "StudioDialogueTranslationMemoryPanel.tsx": 0,
  "StudioWorkspaceMenu.tsx": 0,
  "StudioHelpCenterDialog.tsx": 0,
  "StudioProductionBiblePanel.tsx": 0,
  "StudioSelectionToolsPanel.tsx": 0,
  "character-platform/sculpt-workspace/CharacterSculptInspector.tsx": 0,
  "character-platform/sculpt-workspace/CharacterSculptHairInspector.tsx": 0,
  "character-platform/sculpt-workspace/CharacterSculptHairAdvancedControls.tsx": 0,
  "character-platform/sculpt-workspace/CharacterSculptGarmentSection.tsx": 0,
  "character-platform/sculpt-workspace/CharacterAccessoryEditor.tsx": 0,
  "production-workflow/StudioProductionHubPageProduction.tsx": 0,
  "layer/StudioLayerNavigator.tsx": 0,
  "StudioMenubarContent.tsx": 0,
  "character-platform/sculpt-workspace/CharacterSculptReferenceDrawer.tsx": 0,
  "character-platform/sculpt-workspace/CharacterReferenceColors.tsx": 0,
  "character-platform/sculpt-workspace/CharacterReferenceCombination.tsx": 0,
  "live/StudioLiveCollaborationProvider.tsx": 0,
  "CreateWorkPage.tsx": 0,
  "publishing/CreateWorkPageSections.tsx": 0,
  "publishing/WorkInspector.tsx": 0,
  "layer/studio-layer-quick-maintenance.ts": 0,
};

const blocks = parseRegisterModule(readSource(MODULE_FILE));
const ALL_KEYS = Object.keys(blocks.ko).sort();

describe("frozen panel status i18n r5frz", () => {
  it("등록 모듈의 ko/en 키가 패리티를 이루고 en에 한글이 없다", () => {
    expect(Object.keys(blocks.en).sort()).toEqual(ALL_KEYS);
    for (const key of ALL_KEYS) {
      expect(blocks.ko[key], `ko missing ${key}`).toBeTruthy();
      expect(blocks.en[key], `en missing ${key}`).toBeTruthy();
      expect(HANGUL.test(blocks.en[key] ?? ""), `en value has Hangul: ${key}`).toBe(false);
    }
  });

  it("플레이스홀더가 ko/en에서 정확히 일치한다", () => {
    for (const key of ALL_KEYS) {
      const koPh = [...(blocks.ko[key] ?? "").matchAll(/\{([A-Za-z0-9_]+)\}/g)].map((m) => m[1]).sort();
      const enPh = [...(blocks.en[key] ?? "").matchAll(/\{([A-Za-z0-9_]+)\}/g)].map((m) => m[1]).sort();
      expect(enPh, `placeholder mismatch: ${key}`).toEqual(koPh);
    }
  });

  it("전 키가 소비 파일에서 참조되고 미등록 참조가 없다", () => {
    const consumerSource = CONSUMERS.map((file) => readSource(file)).join("\n");
    for (const key of ALL_KEYS) {
      expect(consumerSource.includes(`"${key}"`), `unreferenced key: ${key}`).toBe(true);
    }
    const referenced = new Set(
      [...consumerSource.matchAll(new RegExp(`"(${PREFIX.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[A-Za-z0-9.]+)"`, "g"))].map((m) => m[1] ?? ""),
    );
    for (const key of referenced) {
      expect(ALL_KEYS.includes(key), `dangling key reference: ${key}`).toBe(true);
    }
  });

  it("소비 파일의 폴백 인자가 등록된 ko 원문과 일치한다", () => {
    for (const file of CONSUMERS) {
      for (const [key, fallback] of extractFrozenCalls(readSource(file))) {
        expect(fallback, `${file}: fallback mismatch for ${key}`).toBe(blocks.ko[key]);
      }
    }
  });

  it("이관 파일의 탐지기 위반이 파일별 고정값을 넘지 않는다", () => {
    for (const file of CONSUMERS) {
      const violations = scanHardcodedStatusStrings(readSource(file));
      expect(violations.length, `${file}: ${JSON.stringify(violations)}`).toBe(EXPECTED_VIOLATIONS[file]);
    }
  });

  it("소비 파일 줄 수가 래칫 기준선을 넘지 않는다 (줄중립)", () => {
    for (const file of CONSUMERS) {
      const source = readSource(file);
      const lines = source.split("\n").length - (source.endsWith("\n") ? 1 : 0);
      expect(lines, `${file} lines ${lines} > baseline ${BASELINE_LINES[file]}`).toBeLessThanOrEqual(BASELINE_LINES[file]);
    }
  });

  it("등록 모듈이 800줄 상한을 넘지 않는다", () => {
    const source = readSource(MODULE_FILE);
    const lines = source.split("\n").length - (source.endsWith("\n") ? 1 : 0);
    expect(lines, `module lines ${lines} > 800`).toBeLessThanOrEqual(800);
  });
});
