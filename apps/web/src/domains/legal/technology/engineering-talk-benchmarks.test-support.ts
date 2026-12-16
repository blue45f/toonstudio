
import { expect, it } from "vitest";

import { D } from "./engineering-map-competitors-kit";
import {
  COMPETITOR_COUNTS,
  COMPETITOR_DOMAIN_SUMMARY,
  isUnresearchedCompetitorRow,
} from "./engineering-map-competitors-summary";
import { findEngineeringMap } from "./engineering-map-content";
import {
  BENCHMARK_GROUPS,
  BENCHMARK_NAME_CHAR_BUDGET,
  BENCHMARK_PLAN,
  benchmarkNamesCell,
  planBenchmarks,
  type BenchmarkDomainInput,
} from "./engineering-talk-benchmarks";
import { type TalkSlide } from "./engineering-talk-deck";
import { TALK_TABLE_MAX_ROWS } from "./engineering-talk-kit";

export function registerBenchmarkTableTests(slide: TalkSlide, hangul: RegExp) {
  const map = findEngineeringMap("competitors");
  const rows = map?.rows ?? [];
  const studied = rows.filter((row) => !isUnresearchedCompetitorRow(row));
  const tableRows = slide.table?.rows ?? [];
  const countIn = (label: string | undefined): number => Number(/\((\d+)\)$/u.exec(label ?? "")?.[1]);
  const domainLabel = (id: string): string => (D as Readonly<Record<string, { readonly ko: string }>>)[id]?.ko ?? "";

  it("참고한 제품 이름을 지도 요약에서 받아 보여 주고 감시 목록에만 있는 제품은 참고로 세지 않는다", () => {
    expect(rows.length).toBeGreaterThan(0);
    // 개수는 지도 행과 지도 요약(COMPETITOR_COUNTS)이 센 값과 같다.
    expect(BENCHMARK_PLAN.total).toBe(rows.length);
    expect(BENCHMARK_PLAN.total).toBe(COMPETITOR_COUNTS.total);
    expect(BENCHMARK_PLAN.studied).toBe(studied.length);
    expect(BENCHMARK_PLAN.studied).toBe(COMPETITOR_COUNTS.studied);
    expect(BENCHMARK_PLAN.watchOnly).toBe(COMPETITOR_COUNTS.unresearched);
    expect(tableRows.length).toBeLessThanOrEqual(TALK_TABLE_MAX_ROWS);
    const shown = new Set(tableRows.flatMap((row) => (row[1]?.ko ?? "").replace(/, 외 \d+곳$/u, "").split(", ")));
    const english = new Set(tableRows.flatMap((row) => (row[1]?.en ?? "").replace(/, \+\d+ more$/u, "").split(", ")));
    // 이름이 예산 안이면 비교 기록이 있는 모든 제품이 표에 있다. 예산을 넘으면 앞쪽만 남기고 나머지는 "외 N곳"으로 센다.
    if (BENCHMARK_PLAN.omitted === 0) {
      for (const row of studied) {
        expect(shown.has(row.name), `${row.name} (ko)`).toBe(true);
        expect(english.has(row.name), `${row.name} (en)`).toBe(true);
      }
    } else {
      expect(shown.size + BENCHMARK_PLAN.omitted, "보이는 이름 + 외 N곳 = 참고한 제품 수").toBe(studied.length);
      BENCHMARK_PLAN.areas.forEach((area, index) => {
        const cell = tableRows[index]?.[1]?.ko ?? "";
        expect(cell.endsWith(`, 외 ${area.omitted}곳`), `${area.key}: 예산을 넘긴 영역은 외 N곳으로 끝난다`).toBe(area.omitted > 0);
      });
    }
    for (const row of rows.filter(isUnresearchedCompetitorRow)) {
      expect(shown.has(row.name), `감시 목록 ${row.name}`).toBe(false);
      expect(/미조사|감시 목록|대상 목록/u.test(row.cells.learned?.ko ?? ""), row.name).toBe(true);
    }
    // 영역 칸의 괄호 숫자(제품 수)의 합은 참고한 제품 수다.
    expect(tableRows.reduce((sum, row) => sum + countIn(row[0]?.ko), 0)).toBe(studied.length);
    // 지도의 모든 이름은 라틴 문자다(영어 화면에 그대로 쓴다). 한글 이름이 생기면 영어 표기를 더해야 한다.
    for (const row of rows) expect(row.name, row.id).not.toMatch(hangul);
  });

  it("영역 묶음은 8개 이하이고 지도의 모든 영역이 어딘가에 들어간다", () => {
    expect(BENCHMARK_GROUPS.length).toBeLessThanOrEqual(TALK_TABLE_MAX_ROWS);
    expect(BENCHMARK_GROUPS.filter((group) => group.catchAll)).toHaveLength(1);
    expect(BENCHMARK_GROUPS.at(-1)?.catchAll).toBe(true);
    const known = new Set(BENCHMARK_GROUPS.flatMap((group) => group.domainIds));
    expect(new Set([...known]).size, "영역 키는 한 묶음에만 든다").toBe(BENCHMARK_GROUPS.flatMap((group) => group.domainIds).length);
    const unknown = COMPETITOR_DOMAIN_SUMMARY.map((domain) => domain.domainId).filter((id) => !known.has(id));
    // 모르는 영역이 생겨도 마지막 묶음이 받는다(이름이 사라지지 않는다).
    expect(tableRows.reduce((sum, row) => sum + countIn(row[0]?.ko), 0), `묶음에 없는 영역: ${unknown.join(",")}`).toBe(studied.length);
    // 묶음이 쓰는 영역 키는 지도 영역 정의(D)에 실제로 있다(오타로 이름이 마지막 묶음에 쏠리지 않는다).
    for (const id of BENCHMARK_GROUPS.flatMap((group) => group.domainIds)) expect(domainLabel(id), id).not.toBe("");
  });

  it("제목·리드의 개수는 계산한 값이고 전체는 기술 지도에서 보게 안내한다", () => {
    expect(slide.title.ko).toContain(`${BENCHMARK_PLAN.studied}곳`);
    expect(slide.title.en).toContain(`${BENCHMARK_PLAN.studied} products`);
    expect(slide.lead.ko).toContain(`${BENCHMARK_PLAN.studied}곳`);
    expect(slide.lead.ko).toContain("기술 지도에서");
    if (BENCHMARK_PLAN.watchOnly > 0) {
      expect(slide.lead.ko).toContain(`전체 ${BENCHMARK_PLAN.total}곳`);
      expect(slide.lead.ko).toContain(`${BENCHMARK_PLAN.watchOnly}곳`);
      expect(slide.lead.en).toContain(`all ${BENCHMARK_PLAN.total}`);
    }
    expect(slide.notes.ko).toContain(`${BENCHMARK_PLAN.studied}곳`);
    expect(slide.notes.en).toContain(`${BENCHMARK_PLAN.studied} benchmarked`);
  });

  it("배운 점 한 줄은 지도 행의 learned 칸에서 근거를 찾을 수 있다", () => {
    /** 묶음 키 → [지도 learned 칸에서 찾을 말, 슬라이드 한 줄에 있어야 할 말] 쌍들. */
    const GROUNDING: Readonly<Record<string, readonly (readonly [RegExp, RegExp])[]>> = {
      "drawing-animation": [[/손 떨림 보정/u, /손떨림 보정/u], [/비파괴/u, /비파괴/u], [/가져오지 않/u, /가져오지 않/u], [/변형/u, /변형/u]],
      "three-d": [[/품질 기준/u, /품질 기준/u], [/포즈/u, /포즈/u], [/런타임·자산을 넣지 않/u, /런타임·자산은 넣지 않/u]],
      collaboration: [[/커서/u, /커서/u], [/근접 대화/u, /근접 대화/u], [/P2P/u, /P2P/u], [/동등/u, /동등/u]],
      "storyboard-design": [[/검토 상태/u, /검토 상태/u], [/검토 링크/u, /검토 링크/u], [/템플릿/u, /템플릿/u]],
      publishing: [[/예약/u, /예약/u], [/분석/u, /분석/u], [/수익 동기화를 주장하지 않/u, /수익 연동은 주장하지 않/u]],
      ai: [[/다른 공급자로 다시 보내지 않/u, /다시 보내지 않/u], [/자동 라우팅|라우터/u, /라우팅/u]],
      engines: [[/미리 고르는|엔진 하나만 고르고/u, /미리 하나를 고르고/u], [/자동 폴백하지 않/u, /몰래 갈아타지 않/u], [/채택하지 않/u, /채택하지 않/u]],
    };
    for (const group of BENCHMARK_GROUPS) {
      const pairs = GROUNDING[group.key];
      if (!pairs) {
        expect(group.catchAll, `${group.key} 는 근거 쌍이 없으므로 안내 문구여야 한다`).toBe(true);
        expect(group.learned.ko).toContain("기술 지도에서");
        continue;
      }
      const labels = new Set(group.domainIds.map(domainLabel));
      const mapText = rows
        .filter((row) => labels.has(row.cells.domain?.ko ?? "") && !isUnresearchedCompetitorRow(row))
        .map((row) => row.cells.learned?.ko ?? "")
        .join("\n");
      for (const [inMap, inSlide] of pairs) {
        expect(mapText, `${group.key} 지도 learned 칸에서 ${String(inMap)}`).toMatch(inMap);
        expect(group.learned.ko, `${group.key} 슬라이드 한 줄에서 ${String(inSlide)}`).toMatch(inSlide);
      }
      expect(group.learned.ko.length, group.key).toBeLessThanOrEqual(45);
      expect(group.learned.ko).not.toMatch(/대체|동등하|우위|최고|1위/u);
    }
  });

  it("예산을 넘는 지도에서도 영역마다 앞쪽 이름만 남기고 '외 N곳'으로 센다(가짜 영역으로 확인)", () => {
    const ids = ["drawing", "threeD", "collab", "brand-new-area"];
    const fake: BenchmarkDomainInput[] = ids.map((domainId, index) => ({
      domainId,
      studiedNames: Array.from({ length: 100 }, (_, n) => `Product ${domainId} ${n}`),
      watchedCount: index === 0 ? 3 : 0,
    }));
    const plan = planBenchmarks(fake);
    expect(plan.studied).toBe(400);
    expect(plan.watchOnly).toBe(3);
    expect(plan.total).toBe(403);
    expect(plan.omitted).toBeGreaterThan(0);
    expect(plan.areas.length).toBeLessThanOrEqual(TALK_TABLE_MAX_ROWS);
    let shownChars = 0;
    for (const area of plan.areas) {
      expect(area.shown.length + area.omitted, area.key).toBe(area.total);
      expect(area.shown.length, area.key).toBeGreaterThan(0);
      shownChars += area.shown.join(", ").length;
      const cell = benchmarkNamesCell(area);
      if (area.omitted > 0) {
        expect(cell.ko.endsWith(`외 ${area.omitted}곳`), area.key).toBe(true);
        expect(cell.en.endsWith(`+${area.omitted} more`), area.key).toBe(true);
      }
      expect(cell.en).not.toMatch(hangul);
    }
    expect(plan.areas.reduce((sum, area) => sum + area.total, 0)).toBe(plan.studied);
    expect(shownChars).toBeLessThanOrEqual(BENCHMARK_NAME_CHAR_BUDGET + plan.areas.length * 40);
    // 모르는 영역의 제품은 마지막(받는) 묶음에 들어간다.
    const other = plan.areas.find((area) => area.key === BENCHMARK_GROUPS.find((group) => group.catchAll)?.key);
    expect(other?.total).toBe(100);
    // 예산 안이면 아무것도 빠지지 않는다.
    const small = planBenchmarks([{ domainId: "drawing", studiedNames: Array.from({ length: 20 }, (_, n) => `Small ${n}`), watchedCount: 0 }]);
    expect(small.omitted).toBe(0);
    expect(small.areas.reduce((sum, area) => sum + area.shown.length, 0)).toBe(20);
    // 합친 묶음 안의 이름 순서는 입력 순서가 아니라 묶음의 영역 순서(그림 → 애니메이션)다.
    const merged = planBenchmarks([
      { domainId: "animation", studiedNames: ["Anim One"], watchedCount: 0 },
      { domainId: "drawing", studiedNames: ["Draw One"], watchedCount: 0 },
    ]);
    expect(merged.areas[0]?.shown).toEqual(["Draw One", "Anim One"]);
  });
}
