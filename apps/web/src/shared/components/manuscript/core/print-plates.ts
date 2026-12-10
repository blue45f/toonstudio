import type { PlateId, SpectrumDomain } from "./print-types";

/** 판 다섯의 정해진 차례(견본·대비표가 이 차례를 따른다). */
export const PLATE_IDS: readonly PlateId[] = ["vermilion", "teal", "amber", "blue", "green"];

/** 구역 도메인 → 판. 길찾기 색과 그림 색이 같아야 "이 구역은 이 색"이 학습된다. */
export const DOMAIN_PLATE: Readonly<Record<SpectrumDomain, PlateId>> = {
  draw: "vermilion",
  "3d": "blue",
  character: "amber",
  market: "green",
  collab: "teal",
};

/** 판 id → CSS 값. 부품 루트에 `style={{ "--print-plate": plateVar(plate) }}` 로 단다. */
export function plateVar(id: PlateId): string {
  return `var(--print-plate-${id})`;
}

/** 부품 루트에 붙이는 인라인 스타일 조각. 조상 속성에 기대지 않고 판을 정한다. */
export function plateStyle(id: PlateId): Readonly<Record<"--print-plate", string>> {
  return { "--print-plate": plateVar(id) };
}
