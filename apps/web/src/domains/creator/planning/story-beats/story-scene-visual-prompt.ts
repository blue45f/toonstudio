/**
 * 장면별 구체 시각 묘사 프롬프트 생성 · 3D 블로킹/컷어웨이 공간 번역 · 강화 · 원본 복원 · 5인 자문단 사전 점검 모듈.
 */
import { z } from "zod";
import {
  STORY_CUT_PANEL_TYPE_LABELS,
  type PlotrConsistencyAsset,
  type PlotrCutCard,
  type PlotrDocumentState,
  type StoryCutPanelType,
  type StoryThreeDBlockingState,
} from "./story-beat-types";
import { auditReverseShotAxis } from "./story-beat-script-cut-engine";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export interface ScenePromptComposeContext {
  readonly cut: PlotrCutCard;
  readonly assets: readonly PlotrConsistencyAsset[];
  readonly worldSettingNote?: string;
  readonly docMood?: string;
}

export interface ContiAdvisorStance {
  readonly code: "01" | "02" | "03" | "04" | "05";
  readonly roleKo: string;
  readonly verdict: "찬성" | "조건부 찬성" | "반대";
  readonly noteKo: string;
}

export interface ContiReadinessPanelReview {
  readonly voteSplitKo: string;
  readonly consensusVerdictKo: string;
  readonly mostWeightedLensKo: string;
  readonly keyGuardrailKo: string;
  readonly decisionFlipThresholdKo: string;
  readonly faultLineKo: string;
  readonly advisors: readonly ContiAdvisorStance[];
}

const TEMPORAL_NOISE_PATTERNS: readonly [RegExp, string][] = Object.freeze([
  [/\(카메라:[^)]*\)/gu, ""],
  [/\b\d{3,5}\s*K\b/giu, "따뜻한 호박빛 광원"],
  [/\b(?:85|50|35|28|24)\s*mm\b/giu, ""],
  [/(?:익스트림\s*)?클로즈업|바스트\s*(?:투)?샷|와이드\s*풀샷|풀\s*샷|로우\s*앵글|하이\s*앵글|아이\s*레벨|오버\s*더\s*숄더/gu, ""],
  [/서서히|점점|이내|천천히|조금씩/gu, ""],
  [/([가-힣]+)하더니\s*/gu, "$1한 채 "],
  [/([가-힣]+)하다가\s*/gu, "$1한 상태로 "],
  [/~?하는\s*순간/gu, "정지한 찰나"],
]);

const EMOTION_TO_POSE_MAP: readonly [RegExp, string][] = Object.freeze([
  [/긴장|포착|불안|경계/u, "어깨가 안쪽으로 굳고 눈꺼풀이 크게 열린 채 시선이 정면에 고정되어 있다"],
  [/충격|반전|공포|경악/u, "동공에 작은 반사광만 남고 상체가 반 걸음 뒤로 젖혀진 정지 자세다"],
  [/분노|냉소|적대|대치/u, "턱선이 단단히 다물리고 눈썹 안쪽이 낮게 모인 채 상대를 정면으로 응시한다"],
  [/설렘|여운|미소|따뜻/u, "어깨 힘이 풀리고 입꼬리가 부드럽게 올라간 채 시선이 상대의 눈가에 머문다"],
  [/슬픔|상실|체념|고독/u, "고개가 반쯤 숙여지고 손끝이 옷자락을 쥔 채 그림자가 눈가에 길게 드리워진다"],
]);

export function inferSceneEnvironmentLock(
  cut: Pick<PlotrCutCard, "actionSummary" | "locationName" | "lightingMood">,
  worldSettingNote = "",
  docMood = "",
): string {
  const combined = `${cut.locationName} ${cut.actionSummary} ${worldSettingNote} ${docMood}`;
  if (cut.lightingMood === "rain" || /비\s*오|빗물|우산|젖은|폭우|장마/u.test(combined)) {
    return "비 내리는 흐린 하늘 · 젖은 바닥면 반사광과 차가운 청회색 확산광";
  }
  if (cut.lightingMood === "sunset" || /노을|석양|해질녘|황혼|저녁/u.test(combined)) {
    return "해질녘 · 낮게 깔린 주황 직사광과 바닥으로 길게 뻗은 그림자";
  }
  if (cut.lightingMood === "neon-night" || /밤|심야|네온|골목|어둠|가로등|달빛/u.test(combined)) {
    return "어두운 밤 · 한쪽 측면에서 비치는 차가운 간판 반사광과 깊은 암부 대비";
  }
  return "맑은 주간 · 위쪽 45도 방향의 부드러운 자연광과 또렷한 형태 그림자";
}

export function inferCutPanelType(
  cut: Pick<PlotrCutCard, "cameraShot" | "actionSummary" | "tensionScore" | "panelHeightWeight">,
): StoryCutPanelType {
  const text = `${cut.cameraShot} ${cut.actionSummary}`;
  if (/눈동자|눈가|시선\s*클로즈업|익스트림\s*클로즈업/u.test(text)) return "eye-closeup";
  if (/전경|공간\s*설정|연회장|하늘|옥상\s*전체|와이드/u.test(text)) return "establishing";
  if ((cut.panelHeightWeight ?? 1) >= 1.65 || /연속\s*동작|낙하|질주|세로\s*액션/u.test(text)) return "scroll-action";
  if (/치비|SD|작게\s*데포르메/iu.test(text)) return "sd";
  if (/개그|당황한\s*얼굴|땀방울/u.test(text)) return "gag-face";
  if (/몽타주|회상\s*파편|여러\s*기억/u.test(text)) return "montage";
  return "normal";
}

export function inferCutFlashback(text: string): boolean {
  return /회상|과거|어린\s*시절|기억\s*속|몇\s*년\s*전/u.test(text);
}

export function sanitizeConcreteVisualSentence(raw: string): string {
  let cleaned = raw.trim();
  for (const [pattern, replacement] of TEMPORAL_NOISE_PATTERNS) cleaned = cleaned.replace(pattern, replacement);
  return cleaned.replace(/\s{2,}/gu, " ").replace(/^[,·\s]+|[,·\s]+$/gu, "").trim();
}

export function resolvePosePhraseForEmotion(emotionBeat: string, actionSummary: string): string {
  const merged = `${emotionBeat} ${actionSummary}`;
  for (const [pattern, pose] of EMOTION_TO_POSE_MAP) {
    if (pattern.test(merged)) return pose;
  }
  return "시선과 무게중심이 흔들림 없이 한 지점에 머문 정지 자세다";
}

export function describeThreeDBlockingStagingKo(blocking: StoryThreeDBlockingState | undefined): string {
  if (!blocking) return "";
  const [a, b] = blocking.actors;
  const parts: string[] = [];
  if (a && b) {
    const aName = a.labelKo.trim() || "인물 A";
    const bName = b.labelKo.trim() || "인물 B";
    const horiz =
      a.x + 24 < b.x
        ? `화면 왼쪽에 ${aName}, 오른쪽에 ${bName}`
        : b.x + 24 < a.x
          ? `화면 왼쪽에 ${bName}, 오른쪽에 ${aName}`
          : resolveJosa(`${aName}과(와) ${bName}이(가) 중앙 축에 나란히`);
    const depth =
      a.z > b.z + 18
        ? resolveJosa(`${aName}이(가) 앞선 전경에, ${bName}이(가) 안쪽 깊이감 있는 위치에 자리한다.`)
        : b.z > a.z + 18
          ? resolveJosa(`${bName}이(가) 앞선 전경에, ${aName}이(가) 안쪽 깊이감 있는 위치에 자리한다.`)
          : "두 인물이 같은 거리감에서 마주 선다.";
    parts.push(`${horiz} 배치되어 ${depth}`);
  }
  const hidden = blocking.hiddenSurfaces ?? [];
  if (hidden.length > 0) {
    parts.push(
      hidden.includes("ceiling")
        ? "개방된 위쪽과 측면 방향에서 답답함 없이 고른 실내 확산광이 스며든다."
        : "시야를 가로막는 앞쪽 벽면을 걷어낸 개방 구도로 실내 깊이감을 확보한다.",
    );
  }
  return parts.join(" ");
}

export function resolveAllowedBackgroundDirective(
  cut: Pick<PlotrCutCard, "locationName" | "referencedAssetIds">,
  assets: readonly PlotrConsistencyAsset[],
): string {
  const referenced = assets.filter((asset) => cut.referencedAssetIds.includes(asset.id));
  const locationAssets = referenced.filter((asset) => asset.category === "location");
  const propAssets = referenced.filter((asset) => asset.category === "prop");
  const allowedParts: string[] = [];
  if (locationAssets.length > 0) {
    allowedParts.push(...locationAssets.map((loc) => (loc.visualNote.trim() ? `${loc.name}(${loc.visualNote.trim()})` : loc.name)));
  } else if (cut.locationName.trim()) {
    allowedParts.push(cut.locationName.trim());
  }
  for (const prop of propAssets) {
    allowedParts.push(prop.visualNote.trim() ? `${prop.name}(${prop.visualNote.trim()})` : prop.name);
  }
  if (allowedParts.length === 0) {
    return "배경에는 임의의 가구나 소품을 보태지 않고 뒤쪽 초점을 부드럽게 날려 단순한 색면으로 비워 둔다";
  }
  return `공간과 소품은 ${allowedParts.join(", ")}만 화면에 배치하고 목록 밖 사물은 그리지 않는다`;
}

function resolveCastIdentityDirective(
  cut: Pick<PlotrCutCard, "referencedAssetIds" | "dialogues">,
  assets: readonly PlotrConsistencyAsset[],
): string {
  const cast = assets.filter((asset) => asset.category === "character" && cut.referencedAssetIds.includes(asset.id));
  if (cast.length === 0) {
    const speakers = [...new Set(cut.dialogues.filter((d) => d.kind === "speech" && d.speaker.trim()).map((d) => d.speaker.trim()))];
    return speakers.length > 0 ? resolveJosa(`${speakers.join(", ")}이(가) 화면 중심에 자리한다`) : "";
  }
  const phrases = cast.map((char) => {
    if (char.referenceImageDataUrl || char.generatedImage) return `${char.name}(외형과 의상은 연결된 인물 시트 기준 유지)`;
    const brief = char.visualNote.trim() || char.costumeOrMaterial.trim();
    return brief ? `${char.name}(${brief})` : char.name;
  });
  return resolveJosa(`${phrases.join(", ")}이(가) 등장한다`);
}

export function composeConcreteSceneVisualPrompt(ctx: ScenePromptComposeContext): {
  readonly scenePrompt: string;
  readonly sceneEnvironment: string;
  readonly panelType: StoryCutPanelType;
  readonly isFlashback: boolean;
} {
  const { cut, assets, worldSettingNote = "", docMood = "" } = ctx;
  const sceneEnvironment = cut.sceneEnvironment?.trim() || inferSceneEnvironmentLock(cut, worldSettingNote, docMood);
  const panelType = cut.panelType ?? inferCutPanelType(cut);
  const isFlashback = cut.isFlashback ?? inferCutFlashback(`${cut.actionSummary} ${cut.sceneTitle}`);

  const cleanAction = sanitizeConcreteVisualSentence(cut.actionSummary) || `${cut.sceneTitle}의 핵심 정지 장면`;
  const castLine = resolveCastIdentityDirective(cut, assets);
  const poseLine = resolvePosePhraseForEmotion(cut.emotionBeat, cut.actionSummary);
  const bgLine = resolveAllowedBackgroundDirective(cut, assets);
  const blockingCue = describeThreeDBlockingStagingKo(cut.blocking3d);
  const panelTypeCue =
    panelType === "normal" ? "" : `${STORY_CUT_PANEL_TYPE_LABELS[panelType]} 연출 구도에 맞춰 피사체 밀도를 조절한다.`;
  const flashbackCue = isFlashback ? "회상 장면으로 채도를 한 단계 낮추고 가장자리에 부드러운 기억 비네팅을 둔다." : "";

  const sentences = [
    castLine ? `${castLine}. ${cleanAction}.` : `${cleanAction}.`,
    `${poseLine}.`,
    `${sceneEnvironment} 아래에서 빛의 방향과 그림자 경계를 분명히 잡고, ${bgLine}.`,
    [blockingCue, panelTypeCue, flashbackCue].filter(Boolean).join(" "),
  ]
    .map((s) => s.trim())
    .filter(Boolean);

  return { scenePrompt: sentences.join(" "), sceneEnvironment, panelType, isFlashback };
}

export function populateDocumentScenePrompts(
  doc: PlotrDocumentState,
  options: { readonly overwriteEdited?: boolean } = {},
): PlotrDocumentState {
  const envByLocation = new Map<string, string>();
  const nextCuts = doc.cuts.map((cut) => {
    const locKey = cut.productionSceneId || cut.locationName.trim() || cut.id;
    const sharedEnv = envByLocation.get(locKey);
    const composed = composeConcreteSceneVisualPrompt({
      cut: sharedEnv ? { ...cut, sceneEnvironment: sharedEnv } : cut,
      assets: doc.assets,
      worldSettingNote: doc.helper.worldSettingNote,
      docMood: doc.helper.mood,
    });
    if (!sharedEnv) envByLocation.set(locKey, composed.sceneEnvironment);
    const hasUserEdit =
      Boolean(cut.scenePrompt?.trim()) && Boolean(cut.originalScenePrompt?.trim()) && cut.scenePrompt !== cut.originalScenePrompt;
    return Object.freeze({
      ...cut,
      scenePrompt: hasUserEdit && !options.overwriteEdited ? cut.scenePrompt! : composed.scenePrompt,
      originalScenePrompt:
        cut.originalScenePrompt?.trim() && !options.overwriteEdited ? cut.originalScenePrompt : composed.scenePrompt,
      sceneEnvironment: composed.sceneEnvironment,
      panelType: cut.panelType ?? composed.panelType,
      isFlashback: cut.isFlashback ?? composed.isFlashback,
    });
  });
  return Object.freeze({ ...doc, cuts: Object.freeze(nextCuts) });
}

export function resetCutScenePromptToOriginal(doc: PlotrDocumentState, cutId: string): PlotrDocumentState {
  return Object.freeze({
    ...doc,
    cuts: Object.freeze(
      doc.cuts.map((cut) => {
        if (cut.id !== cutId) return cut;
        if (cut.originalScenePrompt?.trim()) return Object.freeze({ ...cut, scenePrompt: cut.originalScenePrompt });
        const composed = composeConcreteSceneVisualPrompt({
          cut,
          assets: doc.assets,
          worldSettingNote: doc.helper.worldSettingNote,
          docMood: doc.helper.mood,
        });
        return Object.freeze({
          ...cut,
          scenePrompt: composed.scenePrompt,
          originalScenePrompt: composed.scenePrompt,
          sceneEnvironment: composed.sceneEnvironment,
        });
      }),
    ),
  });
}

export function enhanceSingleCutVisualPrompt(doc: PlotrDocumentState, cutId: string): PlotrDocumentState {
  return Object.freeze({
    ...doc,
    cuts: Object.freeze(
      doc.cuts.map((cut) => {
        if (cut.id !== cutId) return cut;
        const baseText = cut.scenePrompt?.trim() || cut.actionSummary;
        const composed = composeConcreteSceneVisualPrompt({
          cut: { ...cut, actionSummary: sanitizeConcreteVisualSentence(baseText) || cut.actionSummary },
          assets: doc.assets,
          worldSettingNote: doc.helper.worldSettingNote,
          docMood: doc.helper.mood,
        });
        return Object.freeze({
          ...cut,
          scenePrompt: composed.scenePrompt,
          originalScenePrompt: cut.originalScenePrompt ?? composed.scenePrompt,
          sceneEnvironment: composed.sceneEnvironment,
          panelType: cut.panelType ?? composed.panelType,
          isFlashback: cut.isFlashback ?? composed.isFlashback,
        });
      }),
    ),
  });
}

const aiPromptResponseSchema = z.object({ scenePrompt: z.string().trim().min(10).max(4_000) });

export async function requestAiCutScenePromptRewrite(
  doc: PlotrDocumentState,
  cutId: string,
  signal: AbortSignal,
): Promise<string> {
  const cut = doc.cuts.find((item) => item.id === cutId);
  if (!cut) throw new Error("선택한 컷을 찾지 못했어요.");
  const fallback = composeConcreteSceneVisualPrompt({
    cut,
    assets: doc.assets,
    worldSettingNote: doc.helper.worldSettingNote,
    docMood: doc.helper.mood,
  });
  try {
    const { completeAutomaticFreeText } = await import("../../workspace/server-ai-client");
    const payload = JSON.stringify({
      currentPrompt: cut.scenePrompt ?? fallback.scenePrompt,
      actionSummary: cut.actionSummary,
      location: cut.locationName,
      sceneEnvironment: cut.sceneEnvironment ?? fallback.sceneEnvironment,
      allowedBackground: resolveAllowedBackgroundDirective(cut, doc.assets),
      panelType: STORY_CUT_PANEL_TYPE_LABELS[cut.panelType ?? fallback.panelType],
      isFlashback: Boolean(cut.isFlashback ?? fallback.isFlashback),
    });
    const res = await completeAutomaticFreeText(
      "당신은 웹툰·스토리보드 콘티 작가다. 입력된 장면 정보를 화가가 읽고 바로 그릴 수 있는 한국어 2~4문장 정지 장면 묘사로 다듬어 JSON {\"scenePrompt\":\"...\"}만 반환한다. 장면 환경(시간대·날씨·빛 색감)을 어기지 말고 색온도 숫자(3000K 등)나 카메라 렌즈 표기(85mm, 클로즈업 등)는 문장에 넣지 않는다. allowedBackground 밖의 배경 사물을 지어내지 않는다.",
      payload,
      signal,
    );
    signal.throwIfAborted();
    if (res.ok) {
      const cleaned = res.data.content.trim().replace(/^```(?:json)?\s*/u, "").replace(/\s*```$/u, "");
      const parsed = aiPromptResponseSchema.safeParse(JSON.parse(cleaned));
      if (parsed.success) return sanitizeConcreteVisualSentence(parsed.data.scenePrompt);
    }
  } catch (err) {
    if (signal.aborted) throw err;
  }
  return fallback.scenePrompt;
}

export function evaluateContiReadinessPerspectives(doc: PlotrDocumentState): ContiReadinessPanelReview {
  const totalCuts = doc.cuts.length;
  const emptyAssets = doc.assets.filter((a) => !a.visualNote.trim() && !a.referenceImageDataUrl && !a.generatedImage).length;
  const missingPrompts = doc.cuts.filter((c) => !c.scenePrompt?.trim()).length;
  const axisWarnings = auditReverseShotAxis(doc.cuts).length;
  const longDialogues = doc.cuts.filter((c) => c.dialogues.some((d) => d.text.replace(/\s+/gu, "").length > 45)).length;
  const renderedCuts = doc.cuts.filter((c) => Boolean(c.generatedImage)).length;

  const opVerdict: ContiAdvisorStance["verdict"] = totalCuts > 0 && missingPrompts === 0 ? "찬성" : totalCuts > 0 ? "조건부 찬성" : "반대";
  const skepticVerdict: ContiAdvisorStance["verdict"] =
    emptyAssets === 0 && axisWarnings === 0 ? "찬성" : emptyAssets <= 1 && axisWarnings === 0 ? "조건부 찬성" : "반대";
  const pdVerdict: ContiAdvisorStance["verdict"] = totalCuts >= 3 && longDialogues === 0 ? "찬성" : totalCuts > 0 ? "조건부 찬성" : "반대";
  const readerVerdict: ContiAdvisorStance["verdict"] = longDialogues === 0 && totalCuts > 0 ? "찬성" : longDialogues <= 1 && totalCuts > 0 ? "조건부 찬성" : "반대";
  const financeVerdict: ContiAdvisorStance["verdict"] = emptyAssets === 0 && totalCuts > 0 ? "찬성" : totalCuts > 0 ? "조건부 찬성" : "반대";

  const advisors: readonly ContiAdvisorStance[] = Object.freeze([
    {
      code: "01",
      roleKo: "제작 운영(Operator)",
      verdict: opVerdict,
      noteKo: totalCuts === 0 ? "아직 분해된 컷이 없어요. 대본 분해나 손그림 콘티 분석으로 컷 골격부터 확정해야 합니다." : `총 ${totalCuts}컷 중 장면 프롬프트 확정 ${totalCuts - missingPrompts}컷 · 이미지 준비 ${renderedCuts}컷입니다.`,
    },
    {
      code: "02",
      roleKo: "리스크 검증(Skeptic)",
      verdict: skepticVerdict,
      noteKo: emptyAssets > 0 || axisWarnings > 0 ? `빈 일관성 소재 ${emptyAssets}건, 180° 시선축 경고 ${axisWarnings}건이 남아 있어 일괄 생성 시 재작업 위험이 있습니다.` : "소재 슬롯과 카메라 시선축이 모두 잠겨 컷 간 외형·방향 이탈 위험이 낮습니다.",
    },
    {
      code: "03",
      roleKo: "연재 연출 PD(Specialist)",
      verdict: pdVerdict,
      noteKo: longDialogues > 0 ? `공백 제외 45자를 넘는 긴 대사 컷이 ${longDialogues}개 있어 375px 모바일 가독성이 떨어질 수 있습니다.` : "컷 호흡과 대사 길이가 모바일 세로 스크롤 한 호흡(45자 이내)에 안정적으로 들어옵니다.",
    },
    {
      code: "04",
      roleKo: "독자 몰입(Customer)",
      verdict: readerVerdict,
      noteKo: totalCuts > 0 ? `첫 컷 도입부터 마지막 컷(${doc.cuts[totalCuts - 1]?.emotionBeat ?? "엔딩"})까지 감정선 흐름이 바로 읽힙니다.` : "첫 스크롤 훅을 판단할 컷 카드가 필요합니다.",
    },
    {
      code: "05",
      roleKo: "제작 비용·효율(Finance)",
      verdict: financeVerdict,
      noteKo: emptyAssets > 0 ? `소재 ${emptyAssets}건을 먼저 채우거나 로컬 콘티 렌더링으로 구도를 검수한 뒤 AI 본생성을 돌리는 편이 재시도 비용을 아낍니다.` : "일관성 소재가 고정되어 빈 컷 일괄 렌더링의 1회 통과 효율이 높습니다.",
    },
  ]);

  const forCount = advisors.filter((a) => a.verdict === "찬성").length;
  const condCount = advisors.filter((a) => a.verdict === "조건부 찬성").length;
  const againstCount = advisors.filter((a) => a.verdict === "반대").length;

  return {
    voteSplitKo: `찬성 ${forCount} · 조건부 ${condCount} · 반대 ${againstCount}${forCount === 5 ? " (전원 일치 표결 주의)" : ""}`,
    consensusVerdictKo:
      againstCount > 0
        ? "소재 빈 슬롯·시선축 경고를 먼저 잠근 뒤 일괄 이미지 생성을 실행하세요."
        : condCount > 0
          ? "장면 프롬프트 일괄 정리와 로컬 콘티 프리뷰 확인 후 본 생성으로 넘어가세요."
          : "일관성 소재·장면 프롬프트·모바일 대사 호흡이 모두 검증되어 즉시 장면별 이미지 생성과 원고 인계가 가능합니다.",
    mostWeightedLensKo: "02 리스크 검증 · 03 연재 연출 PD (일괄 생성 재작업률과 모바일 가독성 직결)",
    keyGuardrailKo: "장면 환경(시간대·날씨·빛) 고정 + 등록된 소재 외 배경 사물 임의 추가 금지",
    decisionFlipThresholdKo: "[추정 기준] 빈 일관성 소재 2건 이상 또는 45자 초과 말풍선 2컷 이상이면 일괄 AI 생성 전 수정 우선으로 전환",
    faultLineKo: "04 독자 몰입(빠른 전컷 시각화) ↔ 02 리스크 검증(소재 미고정 상태 생성 시 캐릭터 얼굴 흔들림 재작업)",
    advisors,
  };
}
