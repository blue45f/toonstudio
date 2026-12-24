/**
 * 등장인물 × 컷 2차원 의상(Wardrobe)·시그니처 소품(Prop) 상태 전이 연속성 감사기,
 * 원클릭 의상·회상·소품 연속성 잠금 동기화 및 모델시트 매트릭스(`.svg`) 출고 엔진.
 */
import { resolveCharacterBibleSpec } from "./story-beat-character-sheet-model";
import type {
  PlotrConsistencyAsset,
  PlotrCutCard,
  PlotrDocumentState,
} from "./story-beat-types";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export type CharacterWardrobeStateId =
  | "signature-default"
  | "flashback-past"
  | "weather-outerwear"
  | "formal-banquet"
  | "combat-gear";

export const WARDROBE_STATE_META: Readonly<
  Record<CharacterWardrobeStateId, { readonly code: number; readonly labelKo: string; readonly cellOklch: string }>
> = Object.freeze({
  "signature-default": Object.freeze({ code: 1, labelKo: "기본 시그니처", cellOklch: "oklch(0.66 0.14 245)" }),
  "flashback-past": Object.freeze({ code: 2, labelKo: "과거·회상 복식", cellOklch: "oklch(0.72 0.13 82)" }),
  "weather-outerwear": Object.freeze({ code: 3, labelKo: "우천·외투 착용", cellOklch: "oklch(0.62 0.14 205)" }),
  "formal-banquet": Object.freeze({ code: 4, labelKo: "연회·예복", cellOklch: "oklch(0.65 0.17 320)" }),
  "combat-gear": Object.freeze({ code: 5, labelKo: "전투·무장", cellOklch: "oklch(0.6 0.19 25)" }),
});

const CODE_TO_WARDROBE_STATE: readonly (CharacterWardrobeStateId | null)[] = Object.freeze([
  null,
  "signature-default",
  "flashback-past",
  "weather-outerwear",
  "formal-banquet",
  "combat-gear",
]);

const WARDROBE_TRANSITION_CUE_RE = /갈아입|환복|벗어|걸치|변장|옷을\s*바꿔|망토를\s*두르/u;

export type WardrobeContinuityAnomalyKind =
  | "abrupt-wardrobe-flip"
  | "flashback-present-attire-clash"
  | "dropped-prop-in-contiguous-scene";

export interface WardrobeContinuityAnomaly {
  readonly id: string;
  readonly kind: WardrobeContinuityAnomalyKind;
  readonly cutId: string;
  readonly cutLabel: string;
  readonly characterId: string;
  readonly characterName: string;
  readonly expectedState: CharacterWardrobeStateId;
  readonly actualState: CharacterWardrobeStateId;
  readonly missingPropName: string | null;
  readonly messageKo: string;
}

export interface CharacterWardrobeMatrixCell {
  readonly cutId: string;
  readonly cutLabel: string;
  readonly present: boolean;
  readonly wardrobeState: CharacterWardrobeStateId | null;
  readonly activePropNames: readonly string[];
  readonly isFlashback: boolean;
}

export interface CharacterWardrobeMatrixRow {
  readonly characterId: string;
  readonly characterName: string;
  readonly signatureOutfitKo: string;
  readonly signaturePropKo: string;
  readonly cells: readonly CharacterWardrobeMatrixCell[];
}

export interface CharacterWardrobeContinuityReport {
  readonly rows: readonly CharacterWardrobeMatrixRow[];
  readonly anomalies: readonly WardrobeContinuityAnomaly[];
  readonly continuityScore: number;
  readonly propCarryCount: number;
  readonly summaryKo: string;
}

function escapeXml(raw: string): string {
  return raw.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;").replace(/"/gu, "&quot;");
}

function inferCutWardrobeStateForCharacter(cut: PlotrCutCard): CharacterWardrobeStateId {
  const locked = /\[의상 연속성 고정:\s*([a-z-]+)\]/u.exec(cut.scenePrompt ?? "")?.[1];
  if (locked && locked in WARDROBE_STATE_META) {
    return locked as CharacterWardrobeStateId;
  }
  const pool = `${cut.scenePrompt ?? ""} ${cut.actionSummary} ${cut.sceneEnvironment ?? ""} ${cut.locationName}`;
  if (cut.isFlashback || /\[회상 의상 구분:/u.test(cut.scenePrompt ?? "")) return "flashback-past";
  if (/갑옷|전투복|무장|방어구|던전\s*돌입/u.test(pool)) return "combat-gear";
  if (/연회복|턱시도|이브닝\s*드레스|무도회\s*예복/u.test(pool)) return "formal-banquet";
  if (/우비|비옷|외투를\s*여미|젖은\s*코트|폭우/u.test(pool)) return "weather-outerwear";
  return "signature-default";
}

function isCharacterPresentInCut(charAsset: PlotrConsistencyAsset, cut: PlotrCutCard): boolean {
  if (cut.referencedAssetIds.includes(charAsset.id)) return true;
  const canonical = charAsset.name.trim();
  if (!canonical) return false;
  const givenName = /^[가-힣]{3}$/u.test(canonical) ? canonical.slice(1) : "";
  for (const dlg of cut.dialogues) {
    if (dlg.kind === "narration") continue;
    const sp = dlg.speaker.trim();
    if (sp === canonical || (givenName.length >= 2 && sp === givenName)) return true;
  }
  return cut.actionSummary.includes(canonical);
}

/**
 * 회차 전 컷에 걸친 등장인물별 의상 상태 전이 및 시그니처·장면 소품 휴대 연속성을 2차원 행렬로 감사한다.
 */
export function auditCharacterWardrobeAndPropContinuity(
  doc: PlotrDocumentState,
): CharacterWardrobeContinuityReport {
  const characters = doc.assets.filter((a) => a.category === "character");
  const propAssets = doc.assets.filter((a) => a.category === "prop");
  const cuts = doc.cuts;
  const charCount = characters.length;
  const cutCount = cuts.length;

  if (charCount === 0 || cutCount === 0) {
    return Object.freeze({
      rows: Object.freeze([]),
      anomalies: Object.freeze([]),
      continuityScore: 100,
      propCarryCount: 0,
      summaryKo: "인물과 컷이 구성되면 의상·소품 연속성 매트릭스를 자동 감사해요.",
    });
  }

  const stateMatrix = new Int32Array(charCount * cutCount);
  const propBitMatrix = new Int32Array(charCount * cutCount);
  let propCarryCount = 0;

  for (let ci = 0; ci < charCount; ci += 1) {
    const charAsset = characters[ci]!;
    for (let ki = 0; ki < cutCount; ki += 1) {
      const cut = cuts[ki]!;
      const cellIdx = ci * cutCount + ki;
      if (!isCharacterPresentInCut(charAsset, cut)) continue;
      const stateId = inferCutWardrobeStateForCharacter(cut);
      stateMatrix[cellIdx] = WARDROBE_STATE_META[stateId].code;

      const textPool = `${cut.actionSummary} ${cut.scenePrompt ?? ""} ${cut.dialogues.map((d) => d.text).join(" ")}`;
      let mask = 0;
      for (let pi = 0; pi < Math.min(30, propAssets.length); pi += 1) {
        const prop = propAssets[pi]!;
        if (
          cut.referencedAssetIds.includes(prop.id) ||
          (prop.name.trim().length >= 2 && textPool.includes(prop.name.trim()))
        ) {
          mask |= 1 << pi;
          propCarryCount += 1;
        }
      }
      propBitMatrix[cellIdx] = mask;
    }
  }

  const anomalies: WardrobeContinuityAnomaly[] = [];
  const rows: CharacterWardrobeMatrixRow[] = [];

  for (let ci = 0; ci < charCount; ci += 1) {
    const charAsset = characters[ci]!;
    const spec = resolveCharacterBibleSpec(charAsset, doc.assets, ci);
    const cells: CharacterWardrobeMatrixCell[] = [];
    let prevPresentCutIdx = -1;
    let sceneAnchoredCode = 0;

    for (let ki = 0; ki < cutCount; ki += 1) {
      const cut = cuts[ki]!;
      const cellIdx = ci * cutCount + ki;
      const code = stateMatrix[cellIdx] ?? 0;
      const stateId = CODE_TO_WARDROBE_STATE[code] ?? null;
      const pMask = propBitMatrix[cellIdx] ?? 0;
      const activePropNames: string[] = [];
      for (let pi = 0; pi < Math.min(30, propAssets.length); pi += 1) {
        if ((pMask & (1 << pi)) !== 0) activePropNames.push(propAssets[pi]!.name);
      }

      cells.push(
        Object.freeze({
          cutId: cut.id,
          cutLabel: cut.sceneTitle,
          present: code > 0,
          wardrobeState: stateId,
          activePropNames: Object.freeze(activePropNames),
          isFlashback: Boolean(cut.isFlashback),
        }),
      );

      if (code === 0 || !stateId) continue;

      if (
        cut.isFlashback &&
        !/\[회상 의상 구분:/u.test(cut.scenePrompt ?? "") &&
        !/과거\s*복식|어린\s*시절\s*의상|회상\s*의상/u.test(cut.scenePrompt ?? "")
      ) {
        anomalies.push(
          Object.freeze({
            id: `wardrobe-flashback-${cut.id}-${charAsset.id}`,
            kind: "flashback-present-attire-clash",
            cutId: cut.id,
            cutLabel: cut.sceneTitle,
            characterId: charAsset.id,
            characterName: charAsset.name,
            expectedState: "flashback-past",
            actualState: "signature-default",
            missingPropName: null,
            messageKo: `${cut.sceneTitle}(회상 장면)에서 '${charAsset.name}'의 과거 시점 의상 구분이 잠기지 않았어요.`,
          }),
        );
      }

      let continuedSameScene = false;
      if (prevPresentCutIdx >= 0 && ki - prevPresentCutIdx <= 2) {
        const prevCut = cuts[prevPresentCutIdx]!;
        const sameLocation =
          prevCut.locationName.trim() !== "" && prevCut.locationName.trim() === cut.locationName.trim();
        const sameTimeline = Boolean(prevCut.isFlashback) === Boolean(cut.isFlashback);

        if (sameLocation && sameTimeline) {
          continuedSameScene = true;
          const anchoredState = CODE_TO_WARDROBE_STATE[sceneAnchoredCode] ?? "signature-default";
          const hasTransitionCue = WARDROBE_TRANSITION_CUE_RE.test(`${cut.actionSummary} ${cut.scenePrompt ?? ""}`);

          if (hasTransitionCue) {
            sceneAnchoredCode = code;
          } else if (sceneAnchoredCode > 0 && anchoredState !== stateId) {
            anomalies.push(
              Object.freeze({
                id: `wardrobe-flip-${cut.id}-${charAsset.id}`,
                kind: "abrupt-wardrobe-flip",
                cutId: cut.id,
                cutLabel: cut.sceneTitle,
                characterId: charAsset.id,
                characterName: charAsset.name,
                expectedState: anchoredState,
                actualState: stateId,
                missingPropName: null,
                messageKo: `같은 장소(${cut.locationName}) 연속 장면인 ${cut.sceneTitle}에서 '${charAsset.name}' 의상이 환복 지문 없이 바뀌었어요.`,
              }),
            );
          }

          const prevMask = propBitMatrix[ci * cutCount + prevPresentCutIdx] ?? 0;
          const nextSameLocIdx =
            ki + 1 < cutCount &&
            (stateMatrix[ci * cutCount + ki + 1] ?? 0) > 0 &&
            cuts[ki + 1]?.locationName.trim() === cut.locationName.trim()
              ? ki + 1
              : -1;
          const nextMask = nextSameLocIdx >= 0 ? (propBitMatrix[ci * cutCount + nextSameLocIdx] ?? 0) : 0;

          for (let pi = 0; pi < Math.min(30, propAssets.length); pi += 1) {
            const bit = 1 << pi;
            const prop = propAssets[pi]!;
            const isSig = spec.signatureProp.includes(prop.name) || prop.name.includes(spec.signatureProp);
            if ((prevMask & bit) !== 0 && (pMask & bit) === 0 && ((nextMask & bit) !== 0 || isSig)) {
              anomalies.push(
                Object.freeze({
                  id: `prop-drop-${cut.id}-${charAsset.id}-${prop.id}`,
                  kind: "dropped-prop-in-contiguous-scene",
                  cutId: cut.id,
                  cutLabel: cut.sceneTitle,
                  characterId: charAsset.id,
                  characterName: charAsset.name,
                  expectedState: anchoredState,
                  actualState: stateId,
                  missingPropName: prop.name,
                  messageKo: resolveJosa(`${cut.sceneTitle}(${cut.locationName})에서 '${charAsset.name}'이(가) 휴대하던 소품 '${prop.name}' 참조가 중간에 증발했어요.`),
                }),
              );
            }
          }
        }
      }
      if (!continuedSameScene) {
        sceneAnchoredCode = code;
      }
      prevPresentCutIdx = ki;
    }

    rows.push(
      Object.freeze({
        characterId: charAsset.id,
        characterName: charAsset.name,
        signatureOutfitKo: charAsset.costumeOrMaterial.trim() || spec.palette.presetLabelKo,
        signaturePropKo: spec.signatureProp,
        cells: Object.freeze(cells),
      }),
    );
  }

  const continuityScore = Math.max(15, 100 - anomalies.length * 14);
  const summaryKo =
    anomalies.length === 0
      ? `전 컷 의상·회상 복식·소품 휴대 연속성 100% 일치 (${charCount}명 × ${cutCount}컷)`
      : `의상·소품 연속성 주의 ${anomalies.length}건 감지 · 원클릭 연속성 잠금으로 보정할 수 있어요.`;

  return Object.freeze({
    rows: Object.freeze(rows),
    anomalies: Object.freeze(anomalies),
    continuityScore,
    propCarryCount,
    summaryKo,
  });
}

/**
 * 감지된 돌발 의상 변경, 회상 복식 미분리, 동일 장소 연속 장면의 증발 소품 참조를 원클릭으로 동기화·잠금한다.
 */
export function lockWardrobeAndPropContinuityAcrossCuts(doc: PlotrDocumentState): {
  readonly nextDocument: PlotrDocumentState;
  readonly beforeReport: CharacterWardrobeContinuityReport;
  readonly afterReport: CharacterWardrobeContinuityReport;
  readonly lockedCutCount: number;
  readonly restoredPropRefCount: number;
} {
  const beforeReport = auditCharacterWardrobeAndPropContinuity(doc);
  if (beforeReport.anomalies.length === 0) {
    return Object.freeze({
      nextDocument: doc,
      beforeReport,
      afterReport: beforeReport,
      lockedCutCount: 0,
      restoredPropRefCount: 0,
    });
  }

  const propByName = new Map(doc.assets.filter((a) => a.category === "prop").map((a) => [a.name, a.id]));
  const anomaliesByCutId = new Map<string, WardrobeContinuityAnomaly[]>();
  for (const item of beforeReport.anomalies) {
    const list = anomaliesByCutId.get(item.cutId) ?? [];
    list.push(item);
    anomaliesByCutId.set(item.cutId, list);
  }

  let lockedCutCount = 0;
  let restoredPropRefCount = 0;

  const nextCuts: readonly PlotrCutCard[] = Object.freeze(
    doc.cuts.map((cut) => {
      const cutAnomalies = anomaliesByCutId.get(cut.id);
      if (!cutAnomalies || cutAnomalies.length === 0) return cut;

      lockedCutCount += 1;
      const refSet = new Set<string>(cut.referencedAssetIds);
      const promptTags: string[] = [];
      const basePrompt = (cut.scenePrompt ?? cut.compositionBrief).trim();

      for (const anom of cutAnomalies) {
        if (anom.kind === "flashback-present-attire-clash") {
          const tag = `[회상 의상 구분: ${anom.characterName} 과거 시점 복식 유지]`;
          if (!basePrompt.includes(tag) && !promptTags.includes(tag)) promptTags.push(tag);
        } else if (anom.kind === "abrupt-wardrobe-flip") {
          const tag = `[의상 연속성 고정: ${anom.expectedState}]`;
          if (!basePrompt.includes(tag) && !promptTags.includes(tag)) promptTags.push(tag);
        } else if (anom.kind === "dropped-prop-in-contiguous-scene" && anom.missingPropName) {
          const propId = propByName.get(anom.missingPropName);
          if (propId && !refSet.has(propId)) {
            refSet.add(propId);
            restoredPropRefCount += 1;
          }
          const tag = `[소품 연속성 고정: ${anom.missingPropName}]`;
          if (!basePrompt.includes(tag) && !promptTags.includes(tag)) promptTags.push(tag);
        }
      }

      return Object.freeze({
        ...cut,
        referencedAssetIds: Object.freeze(Array.from(refSet)),
        scenePrompt: [basePrompt, ...promptTags].filter(Boolean).join(" "),
      });
    }),
  );

  const nextDocument: PlotrDocumentState = Object.freeze({ ...doc, cuts: nextCuts });
  const afterReport = auditCharacterWardrobeAndPropContinuity(nextDocument);
  return Object.freeze({ nextDocument, beforeReport, afterReport, lockedCutCount, restoredPropRefCount });
}

/**
 * 작화팀·어시스턴트 공유용 등장인물 × 컷 의상·소품 연속성 매트릭스 차트(`.svg`)를 생성한다.
 */
export function exportCastWardrobeContinuityMatrixSvg(
  title: string,
  report: CharacterWardrobeContinuityReport,
): string {
  const rowCount = report.rows.length;
  const colCount = report.rows[0]?.cells.length ?? 0;
  const leftColW = 188;
  const cellW = 46;
  const cellH = 38;
  const width = Math.max(520, leftColW + colCount * cellW + 36);
  const height = Math.max(180, 92 + rowCount * cellH + 34);
  const anomalySet = new Set(report.anomalies.map((a) => `${a.characterId}:${a.cutId}`));

  const colHeaders = (report.rows[0]?.cells ?? [])
    .map((_, ki) => `<text x="${leftColW + ki * cellW + cellW * 0.5}" y="74" text-anchor="middle" font-family="Pretendard, sans-serif" font-size="11" font-weight="700" fill="oklch(0.75 0.03 250)">#${ki + 1}</text>`)
    .join("\n");

  const rowMarkup = report.rows
    .map((row, ri) => {
      const y = 86 + ri * cellH;
      const cellsSvg = row.cells
        .map((cell, ki) => {
          const x = leftColW + ki * cellW;
          const hasAnom = anomalySet.has(`${row.characterId}:${cell.cutId}`);
          const fill = !cell.present || !cell.wardrobeState ? "oklch(0.22 0.01 255)" : WARDROBE_STATE_META[cell.wardrobeState].cellOklch;
          const stroke = hasAnom ? "oklch(0.72 0.2 35)" : "oklch(0.32 0.02 255)";
          const shortCode = !cell.present ? "—" : cell.isFlashback ? "회상" : cell.activePropNames.length > 0 ? `소품${cell.activePropNames.length}` : "고정";
          return `<rect x="${x + 2}" y="${y + 2}" width="${cellW - 4}" height="${cellH - 6}" rx="5" fill="${fill}" stroke="${stroke}" stroke-width="${hasAnom ? "2.2" : "1"}" /><text x="${x + cellW * 0.5}" y="${y + 22}" text-anchor="middle" font-family="Pretendard, sans-serif" font-size="10" font-weight="700" fill="oklch(0.97 0.01 250)">${shortCode}</text>`;
        })
        .join("");
      return `<g data-character-id="${escapeXml(row.characterId)}"><text x="18" y="${y + 18}" font-family="Pretendard, sans-serif" font-size="12" font-weight="700" fill="oklch(0.95 0.01 250)">${escapeXml(row.characterName)}</text><text x="18" y="${y + 31}" font-family="Pretendard, sans-serif" font-size="10" fill="oklch(0.68 0.03 250)">${escapeXml(row.signatureOutfitKo.slice(0, 16))}</text>${cellsSvg}</g>`;
    })
    .join("\n");

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" data-generator="toonstudio-wardrobe-continuity-matrix">`,
    `  <rect width="${width}" height="${height}" rx="14" fill="oklch(0.16 0.015 255)" />`,
    `  <text x="18" y="30" font-family="Pretendard, sans-serif" font-size="14" font-weight="700" fill="oklch(0.96 0.01 250)">${escapeXml(title.trim() || "회차 바이블")} — 의상·소품 연속성 매트릭스 (${report.continuityScore}%)</text>`,
    `  <text x="18" y="50" font-family="Pretendard, sans-serif" font-size="11" fill="oklch(0.74 0.04 245)">${escapeXml(report.summaryKo)}</text>`,
    colHeaders,
    rowMarkup,
    `</svg>`,
  ].join("\n");
}
