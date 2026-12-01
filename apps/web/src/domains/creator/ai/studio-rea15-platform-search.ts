/**
 * Rea15 플랫폼 토큰 인스펙터의 칩 검색.
 * 카탈로그가 1,200종이라 칩을 전부 그리면 패널을 열 때마다 버튼 1,200개를 만든다. 검색 결과 앞쪽
 * {@link REA15_PLATFORM_CHIP_LIMIT}개만 그리고, 고른 플랫폼이 그 밖에 있으면 끝에 덧붙여 선택 상태가
 * 화면에서 사라지지 않게 한다.
 */

import { useMemo, useState } from "react";

import type { Rea15PlatformId, Rea15PlatformUiThemeSpec } from "./assist/assist-rea15-platform-ui-theme-catalog";

/** 한 번에 그리는 플랫폼 칩 수. 나머지는 검색으로 찾는다. */
export const REA15_PLATFORM_CHIP_LIMIT = 24;

export interface Rea15PlatformSearch {
  readonly query: string;
  readonly setQuery: (value: string) => void;
  /** 검색어와 맞는 전체 플랫폼(검색어가 없으면 전체). */
  readonly matchedThemes: readonly Rea15PlatformUiThemeSpec[];
  /** 실제로 칩으로 그릴 플랫폼: 일치 결과 앞쪽 + (밖에 있으면) 선택한 플랫폼. */
  readonly visibleThemes: readonly Rea15PlatformUiThemeSpec[];
  /** 일치 결과 가운데 칩으로 그린 수(덧붙인 선택 플랫폼은 세지 않는다). */
  readonly shownMatchCount: number;
}

/** 대소문자·공백·`-`·`_` 차이를 무시하고 비교한다. */
export function normalizeRea15PlatformSearch(value: string): string {
  return value.toLocaleLowerCase().replace(/[\s_-]+/gu, " ").trim();
}

export function useRea15PlatformSearch(
  platformThemes: readonly Rea15PlatformUiThemeSpec[],
  selectedPlatformId: Rea15PlatformId,
): Rea15PlatformSearch {
  const [query, setQuery] = useState("");
  const indexedThemes = useMemo(
    () =>
      platformThemes.map((theme) => ({
        theme,
        haystack: normalizeRea15PlatformSearch(`${theme.platformId} ${theme.nameKo}`),
      })),
    [platformThemes],
  );
  const matchedThemes = useMemo(() => {
    const needle = normalizeRea15PlatformSearch(query);
    if (!needle) return platformThemes;
    return indexedThemes.filter((entry) => entry.haystack.includes(needle)).map((entry) => entry.theme);
  }, [indexedThemes, platformThemes, query]);
  const visibleThemes = useMemo(() => {
    const head = matchedThemes.slice(0, REA15_PLATFORM_CHIP_LIMIT);
    if (head.some((theme) => theme.platformId === selectedPlatformId)) return head;
    const selected = platformThemes.find((theme) => theme.platformId === selectedPlatformId);
    return selected ? [...head, selected] : head;
  }, [matchedThemes, platformThemes, selectedPlatformId]);
  const shownMatchCount = Math.min(matchedThemes.length, REA15_PLATFORM_CHIP_LIMIT);
  return { query, setQuery, matchedThemes, visibleThemes, shownMatchCount };
}
