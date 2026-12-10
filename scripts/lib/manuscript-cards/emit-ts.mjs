// 그림 목록·이름표 자리 생성 파일(.generated.ts) 원문을 만든다.

const HEADER = "// 생성 파일 — scripts/generate-manuscript-cards.mjs 가 쓴다. 손으로 고치지 않는다.\n";

const q = (value) => JSON.stringify(value);

/** 객체 리터럴(식별자 키는 따옴표 없이). */
function literal(value) {
  if (Array.isArray(value)) return `[${value.map(literal).join(", ")}]`;
  if (value && typeof value === "object") {
    return `{ ${Object.entries(value).map(([k, v]) => `${/^[a-z_$][\w$]*$/iu.test(k) ? k : q(k)}: ${literal(v)}`).join(", ")} }`;
  }
  return q(value);
}

/** rendered: [{ entry, orient, W, H, tilt, origin, slots }] */
export function catalogSource(entries, rendered) {
  const byName = new Map();
  for (const item of rendered) {
    if (!byName.has(item.entry.name)) byName.set(item.entry.name, []);
    byName.get(item.entry.name).push(item);
  }
  const ids = entries.map((entry) => q(entry.name));
  const rows = entries.map((entry) => {
    const sizes = byName.get(entry.name).map((item) => `${item.orient}: [${item.W}, ${item.H}]`).join(", ");
    return `  ${q(entry.name)}: { kind: ${q(entry.kind)}, plate: ${q(entry.plate)}, sizes: { ${sizes} }, alt: { ko: ${q(entry.alt.ko)}, en: ${q(entry.alt.en)} } },`;
  });
  return `${HEADER}import type { Bi, PlateId } from "../core/print-types";

export type ManuscriptArtKind = "entry" | "empty" | "head" | "genre";
export type ManuscriptArtOrientation = "wide" | "tall" | "single";

export type ManuscriptArtId =
${ids.map((id) => `  | ${id}`).join("\n")};

export interface ManuscriptArtEntry {
  readonly kind: ManuscriptArtKind;
  readonly plate: PlateId;
  /** 방향 → viewBox [폭, 높이]. single 은 파일 이름에 꼬리가 없다. */
  readonly sizes: Readonly<Partial<Record<ManuscriptArtOrientation, readonly [number, number]>>>;
  /** 보이는 것 한 문장(이름표와 같은 말을 되풀이하지 않는다). */
  readonly alt: Bi;
}

export const MANUSCRIPT_ART_ROOT = "/brand/manuscript-cards";

export const MANUSCRIPT_ART: Readonly<Record<ManuscriptArtId, ManuscriptArtEntry>> = {
${rows.join("\n")}
};
`;
}

export function labelsSource(rendered) {
  const byName = new Map();
  for (const item of rendered) {
    if (item.slots.length === 0) continue;
    if (!byName.has(item.entry.name)) byName.set(item.entry.name, []);
    byName.get(item.entry.name).push(item);
  }
  const rows = [...byName].map(([name, items]) => {
    const layers = items.map((item) => {
      const slots = item.slots.map((slot) => `        ${literal(slot)},`).join("\n");
      return `    ${item.orient}: {\n      viewBox: [${item.W}, ${item.H}],\n      rotate: ${item.tilt},\n      origin: [${item.origin.cx}, ${item.origin.cy}],\n      slots: [\n${slots}\n      ],\n    },`;
    });
    return `  ${q(name)}: {\n${layers.join("\n")}\n  },`;
  });
  return `${HEADER}import type { LabelSlot } from "../core/PrintLabels";

import type { ManuscriptArtId, ManuscriptArtOrientation } from "./manuscript-art-catalog.generated";

export interface ManuscriptArtLabelLayer {
  readonly viewBox: readonly [number, number];
  /** 시트 기울기(°) — 자리 좌표만 이 각도로 옮긴다(글자는 0°). */
  readonly rotate: number;
  readonly origin: readonly [number, number];
  readonly slots: readonly LabelSlot[];
}

export const MANUSCRIPT_ART_LABELS: Readonly<Partial<Record<ManuscriptArtId, Readonly<Partial<Record<ManuscriptArtOrientation, ManuscriptArtLabelLayer>>>>>> = {
${rows.join("\n")}
};
`;
}
