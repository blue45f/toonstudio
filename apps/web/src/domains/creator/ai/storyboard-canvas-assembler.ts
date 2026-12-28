/**
 * 초안(대본·다음 장면·분기 텍스트)을 기존 `PageState`를 변이하지 않고
 * 컷 프레임(`FrameEl`), 매칭 배경(`ImageEl` + 권리 메타데이터),
 * 포즈 연출 가이드(`TextEl`), 말풍선(`BubbleEl`)으로 비파괴 조립하는 순수 모듈.
 */

import type { StudioAsset } from "../assets/asset-library";
import type { SerialReverseAssetMetadata } from "../assets/serial-reverse-asset-store";
import type { PageState } from "../project/page-state";
import type { RecurringLocationRecord } from "../reverse-kit/recurring-location-bank-store";
import type { UserPosePresetRecord } from "../reverse-kit/user-pose-preset-store";
import { parseDialogueScript } from "../studio-dialogue";
import type { El, FrameEl } from "../studio-element-model";
import { SCENARIO_BEAT_LABELS, type ScenarioBeatType } from "../studio-story-beats";
import { layoutScenarioPanels, type ScenarioSceneInput } from "../workspace/scenario-layout";
import type { ScenarioSceneDraft, ScenarioScenesPlan } from "../workspace/scenario-scenes";
import { uid } from "../workspace/studio-id";

export type StoryboardScenarioCodec = Pick<
  typeof import("../workspace/scenario-scenes"),
  "buildLocalScenarioScenesPlan" | "parseScenarioScenesResponse"
>;

export type StoryboardAssemblyMode = "append" | "replace";

export interface StoryboardWorldviewCharacterHint {
  readonly name: string;
  readonly dominantRegister?: string;
}

export interface AssembleStoryboardCanvasInput {
  readonly scriptText: string;
  readonly basePage: PageState;
  readonly mode?: StoryboardAssemblyMode;
  readonly canvasWidth?: number;
  readonly sceneCountHint?: number;
  readonly locations?: readonly RecurringLocationRecord[];
  readonly posePresets?: readonly UserPosePresetRecord[];
  readonly assets?: readonly StudioAsset[];
  readonly serialMetadataLookup?: (idOrHash: string) => SerialReverseAssetMetadata | null;
  readonly worldviewCharacters?: readonly StoryboardWorldviewCharacterHint[];
  readonly scenarioCodec?: StoryboardScenarioCodec;
  readonly idFactory?: () => string;
}

export interface StoryboardCutPreview {
  readonly cutIndex: number;
  readonly frameId: string;
  readonly beatType: ScenarioBeatType;
  readonly beatLabelKo: string;
  readonly summary: string;
  readonly locationName: string | null;
  readonly locationPaletteHex: string | null;
  readonly hasBackgroundImage: boolean;
  readonly rightsTracked: boolean;
  readonly posePresetName: string | null;
  readonly poseSummaryKo: string | null;
  readonly bubbleCount: number;
  readonly speakers: readonly string[];
  readonly dialoguePreview: string;
}

export interface AssembleStoryboardCanvasResult {
  readonly nextPage: PageState;
  readonly previousPageSnapshot: PageState;
  readonly addedFrameCount: number;
  readonly matchedLocationCount: number;
  readonly matchedPoseCount: number;
  readonly addedBubbleCount: number;
  readonly rightsTrackedImageCount: number;
  readonly diffLines: readonly string[];
  readonly cutPreviews: readonly StoryboardCutPreview[];
}

const DEFAULT_CANVAS_WIDTH = 720;
const MIN_CANVAS_HEIGHT = 1080;
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/iu;
const CUT_HEADER_RE = /^(?:#+\s*)?(?:(?:\d+\s*(?:컷|장면|씬|cut|scene))|(?:(?:컷|장면|씬|cut|scene)\s*#?\s*\d+))(?:\s*[:：\-·]|\s*\[|\s*$)/iu;
const LOCATION_LINE_RE = /^(?:장소|배경|로케이션|location)\s*[:：]\s*(.+)$/iu;
const BRACKET_HINT_RE = /\[([^\]]{1,40})\]/gu;
const SPEAKER_LINE_RE = /^([^:：]{1,16})[:：]\s*(.+)$/u;
const NARRATION_LINE_RE = /^[([](.*)[)\]]$/u;

const BEAT_SEQUENCE: readonly ScenarioBeatType[] = [
  "setup",
  "inciting",
  "escalation",
  "turn",
  "climax",
  "resolution",
  "transition",
];

function clonePageState(page: PageState): PageState {
  if (typeof globalThis.structuredClone === "function") {
    return globalThis.structuredClone(page);
  }
  return JSON.parse(JSON.stringify(page)) as PageState;
}

function normalizeSearchText(value: string): string {
  return value.toLowerCase().replace(/\s+/gu, " ").trim();
}

function tokenizeKeywords(value: string): string[] {
  return normalizeSearchText(value)
    .split(/[^a-z0-9가-힣]+/u)
    .filter((token) => token.length >= 2);
}

function buildCharacterContext(
  worldviewCharacters: readonly StoryboardWorldviewCharacterHint[] | undefined,
): string {
  if (!worldviewCharacters || worldviewCharacters.length === 0) return "";
  return worldviewCharacters
    .map((character) => {
      const name = character.name.trim();
      if (!name) return "";
      const register = character.dominantRegister?.trim();
      return register ? `${name}(말투: ${register})` : name;
    })
    .filter(Boolean)
    .join(", ");
}

interface ParsedExplicitCut {
  readonly rawText: string;
  readonly summary: string;
  readonly imagePrompt: string;
  readonly dialogue: string;
  readonly locationHint?: string;
  readonly speakers: readonly string[];
}

function extractExplicitScriptCuts(scriptText: string): readonly ParsedExplicitCut[] {
  const normalized = scriptText.replace(/\r\n/gu, "\n").trim();
  if (!normalized) return [];

  const rawLines = normalized.split("\n");
  const hasExplicitCutHeaders = rawLines.some((line) => CUT_HEADER_RE.test(line.trim()));

  const blocks: string[][] = [];
  if (hasExplicitCutHeaders) {
    let current: string[] = [];
    for (const rawLine of rawLines) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;
      if (CUT_HEADER_RE.test(trimmed) && current.length > 0) {
        blocks.push(current);
        current = [trimmed];
      } else {
        current.push(trimmed);
      }
    }
    if (current.length > 0) blocks.push(current);
  } else {
    const paragraphs = normalized
      .split(/\n\s*\n+/u)
      .map((chunk) => chunk.split("\n").map((line) => line.trim()).filter(Boolean))
      .filter((chunk) => chunk.length > 0);
    if (paragraphs.length >= 2) {
      blocks.push(...paragraphs);
    } else {
      return [];
    }
  }

  return blocks.slice(0, 10).map((lines, index) => {
    const dialogueLines: string[] = [];
    const descriptionLines: string[] = [];
    const speakers: string[] = [];
    let locationHint: string | undefined;

    for (const line of lines) {
      const locMatch = LOCATION_LINE_RE.exec(line);
      if (locMatch) {
        locationHint = locMatch[1]!.trim();
        descriptionLines.push(locationHint);
        continue;
      }
      if (CUT_HEADER_RE.test(line)) {
        for (const bracketMatch of line.matchAll(BRACKET_HINT_RE)) {
          const hint = bracketMatch[1]?.trim();
          if (hint && !locationHint && !/클로즈업|와이드|미디엄|접사|전신|샷|close|wide|mid/iu.test(hint)) {
            locationHint = hint;
          }
        }
        const cleanedHeader = line.replace(CUT_HEADER_RE, "").trim();
        if (cleanedHeader) descriptionLines.push(cleanedHeader);
        continue;
      }
      if (NARRATION_LINE_RE.test(line)) {
        dialogueLines.push(line);
        continue;
      }
      const speakerMatch = SPEAKER_LINE_RE.exec(line);
      if (speakerMatch) {
        const speaker = speakerMatch[1]!.trim();
        if (speaker && !speakers.includes(speaker)) speakers.push(speaker);
        dialogueLines.push(`${speaker}: ${speakerMatch[2]!.trim()}`);
        continue;
      }
      descriptionLines.push(line);
    }

    const rawText = lines.join(" ");
    const description = descriptionLines.join(" ").trim();
    const dialogue = dialogueLines.join("\n").trim();
    const summary = (description || dialogueLines[0] || `${index + 1}컷 장면`).slice(0, 140);
    const imagePrompt = (description || locationHint || rawText).slice(0, 220);

    return {
      rawText,
      summary,
      imagePrompt,
      dialogue,
      ...(locationHint ? { locationHint } : {}),
      speakers,
    };
  });
}

function buildFallbackScenarioPlan(scriptText: string, sceneCountHint: number | undefined): ScenarioScenesPlan {
  const count = Math.max(1, Math.min(8, Math.round(sceneCountHint ?? 3)));
  const snippet = scriptText.replace(/\s+/gu, " ").trim().slice(0, 120) || "장면 초안";
  const scenes: ScenarioSceneDraft[] = Array.from({ length: count }, (_, index) => ({
    beatType: BEAT_SEQUENCE[index % BEAT_SEQUENCE.length] ?? "transition",
    summary: `${index + 1}컷: ${snippet}`,
    imagePrompt: snippet,
    dialogue: `내레이션: ${snippet}`,
  }));
  return { characterDescription: "", scenes };
}

function buildSceneDrafts(
  scriptText: string,
  sceneCountHint: number | undefined,
  worldviewCharacters: readonly StoryboardWorldviewCharacterHint[] | undefined,
  scenarioCodec?: StoryboardScenarioCodec,
): readonly { readonly draft: ScenarioSceneDraft; readonly rawText: string }[] {
  const parsedJson = scenarioCodec?.parseScenarioScenesResponse(scriptText);
  if (parsedJson?.ok) {
    return parsedJson.data.scenes.map((draft) => ({
      draft,
      rawText: [draft.continuity?.location, draft.summary, draft.imagePrompt, draft.dialogue]
        .filter(Boolean)
        .join(" "),
    }));
  }

  const characterContext = buildCharacterContext(worldviewCharacters);
  const explicitCuts = extractExplicitScriptCuts(scriptText);
  const effectiveHint = sceneCountHint ?? (explicitCuts.length >= 2 ? explicitCuts.length : undefined);
  const localPlan = scenarioCodec
    ? scenarioCodec.buildLocalScenarioScenesPlan(scriptText, effectiveHint, characterContext)
    : buildFallbackScenarioPlan(scriptText, effectiveHint);

  if (explicitCuts.length > 0) {
    return explicitCuts.map((cut, index) => {
      const fallback = localPlan.scenes[index % Math.max(1, localPlan.scenes.length)];
      const beatType = fallback?.beatType ?? BEAT_SEQUENCE[index % BEAT_SEQUENCE.length] ?? "transition";
      const characterNames = cut.speakers.length > 0
        ? [...cut.speakers]
        : matchWorldviewNamesInText(cut.rawText, worldviewCharacters);
      const location = cut.locationHint ?? fallback?.continuity?.location;
      return {
        draft: {
          beatType,
          summary: cut.summary,
          imagePrompt: cut.imagePrompt || fallback?.imagePrompt || cut.summary,
          dialogue: cut.dialogue,
          continuity: {
            ...(fallback?.continuity ?? {}),
            ...(characterNames.length > 0 ? { characterNames } : {}),
            ...(location ? { location } : {}),
          },
        },
        rawText: cut.rawText,
      };
    });
  }

  // 명시적 컷 구분은 없지만 대사/지문 줄이 들어 있다면 실제 대사를 컷별로 분배해 보존한다.
  const rawLines = scriptText
    .replace(/\r\n/gu, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const locationLine = rawLines.find((line) => LOCATION_LINE_RE.test(line));
  const explicitLocation = locationLine ? LOCATION_LINE_RE.exec(locationLine)?.[1]?.trim() : undefined;
  const dialogueRawLines = rawLines.filter(
    (line) => !LOCATION_LINE_RE.test(line) && (SPEAKER_LINE_RE.test(line) || NARRATION_LINE_RE.test(line)),
  );
  const descriptionRawText = rawLines
    .filter((line) => !SPEAKER_LINE_RE.test(line) && !NARRATION_LINE_RE.test(line))
    .join(" ");

  if (dialogueRawLines.length > 0) {
    const targetCount = Math.max(
      1,
      Math.min(localPlan.scenes.length, sceneCountHint ?? Math.max(1, Math.ceil(dialogueRawLines.length / 2))),
    );
    const chunkSize = Math.max(1, Math.ceil(dialogueRawLines.length / targetCount));
    return localPlan.scenes.slice(0, targetCount).map((scene, index) => {
      const slice = dialogueRawLines.slice(index * chunkSize, (index + 1) * chunkSize);
      const dialogue = slice.join("\n");
      const parsed = parseDialogueScript(dialogue);
      const speakers = [...new Set(parsed.map((line) => line.speaker).filter(Boolean))];
      const rawText = [descriptionRawText, explicitLocation, dialogue, scene.imagePrompt].filter(Boolean).join(" ");
      const names = speakers.length > 0 ? speakers : matchWorldviewNamesInText(rawText, worldviewCharacters);
      return {
        draft: {
          ...scene,
          summary: `${index + 1}컷 (${SCENARIO_BEAT_LABELS[scene.beatType ?? "transition"]}): ${(slice[0] ?? scene.summary ?? "").slice(0, 100)}`,
          imagePrompt: descriptionRawText ? `${descriptionRawText.slice(0, 120)}, ${scene.imagePrompt}` : scene.imagePrompt,
          dialogue,
          continuity: {
            ...(scene.continuity ?? {}),
            ...(names.length > 0 ? { characterNames: names } : {}),
            ...(explicitLocation ? { location: explicitLocation } : {}),
          },
        },
        rawText,
      };
    });
  }

  return localPlan.scenes.map((scene) => {
    const rawText = [scriptText, scene.continuity?.location, scene.summary, scene.imagePrompt].filter(Boolean).join(" ");
    const names = matchWorldviewNamesInText(rawText, worldviewCharacters);
    return {
      draft: {
        ...scene,
        continuity: {
          ...(scene.continuity ?? {}),
          ...(names.length > 0 ? { characterNames: names } : {}),
          ...(explicitLocation ? { location: explicitLocation } : {}),
        },
      },
      rawText,
    };
  });
}

function matchWorldviewNamesInText(
  text: string,
  worldviewCharacters: readonly StoryboardWorldviewCharacterHint[] | undefined,
): string[] {
  if (!worldviewCharacters || worldviewCharacters.length === 0) return [];
  const lower = normalizeSearchText(text);
  const matched: string[] = [];
  for (const character of worldviewCharacters) {
    const clean = character.name.trim();
    if (clean && lower.includes(clean.toLowerCase()) && !matched.includes(clean)) {
      matched.push(clean);
    }
  }
  return matched;
}

function matchLocationForCut(
  searchableText: string,
  continuityLocation: string | undefined,
  locations: readonly RecurringLocationRecord[],
): RecurringLocationRecord | null {
  if (locations.length === 0) return null;
  const normalizedAll = normalizeSearchText(searchableText);
  const normalizedLoc = normalizeSearchText(continuityLocation ?? "");

  let best: { readonly record: RecurringLocationRecord; readonly score: number } | null = null;
  for (const location of locations) {
    const nameKey = normalizeSearchText(location.nameKo);
    const slugKey = normalizeSearchText(location.locationId.replace(/[-_]+/gu, " "));
    let score = 0;

    if (nameKey && normalizedLoc && (normalizedLoc.includes(nameKey) || nameKey.includes(normalizedLoc))) {
      score += 100;
    }
    if (nameKey && normalizedAll.includes(nameKey)) {
      score += 65;
    } else if (slugKey && slugKey.length >= 2 && normalizedAll.includes(slugKey)) {
      score += 45;
    }

    for (const token of tokenizeKeywords(location.nameKo)) {
      if (normalizedAll.includes(token)) score += 25;
    }

    if (score <= 0) continue;
    if (
      !best
      || score > best.score
      || (score === best.score && location.appearanceCount > best.record.appearanceCount)
      || (score === best.score
        && location.appearanceCount === best.record.appearanceCount
        && location.bgAssetIds.length > best.record.bgAssetIds.length)
    ) {
      best = { record: location, score };
    }
  }
  return best?.record ?? null;
}

function resolveLocationBackgroundAsset(
  location: RecurringLocationRecord,
  assets: readonly StudioAsset[],
  serialMetadataLookup?: (idOrHash: string) => SerialReverseAssetMetadata | null,
): {
  readonly asset: StudioAsset | null;
  readonly serialMeta: SerialReverseAssetMetadata | null;
} {
  const byId = new Map<string, StudioAsset>();
  const byHash = new Map<string, StudioAsset>();
  for (const asset of assets) {
    byId.set(asset.id, asset);
    if (asset.contentHash) byHash.set(asset.contentHash, asset);
  }

  for (const bgId of location.bgAssetIds) {
    const asset = byId.get(bgId) ?? byHash.get(bgId) ?? null;
    const serialMeta =
      serialMetadataLookup?.(bgId)
      ?? (asset?.contentHash ? serialMetadataLookup?.(asset.contentHash) : null)
      ?? (asset ? serialMetadataLookup?.(asset.id) : null)
      ?? null;
    if (asset || serialMeta) {
      return { asset, serialMeta };
    }
  }

  const locationKey = normalizeSearchText(location.nameKo).replace(/\s+/gu, "");
  if (locationKey) {
    for (const asset of assets) {
      const assetKey = normalizeSearchText(asset.name).replace(/\s+/gu, "");
      const serialMeta =
        serialMetadataLookup?.(asset.id)
        ?? (asset.contentHash ? serialMetadataLookup?.(asset.contentHash) : null)
        ?? null;
      const serialTagMatched = serialMeta?.role === "serial-bg" && serialMeta.tags.some((tag) => {
        const cleanTag = normalizeSearchText(tag).replace(/\s+/gu, "");
        return cleanTag.length > 0 && (cleanTag.includes(locationKey) || locationKey.includes(cleanTag));
      });
      if ((assetKey && (assetKey.includes(locationKey) || locationKey.includes(assetKey))) || serialTagMatched) {
        return { asset, serialMeta };
      }
    }
  }

  return { asset: null, serialMeta: null };
}

function buildLocationPlaceholderDataUrl(locationName: string, paletteHex: string | null): string {
  const fill = paletteHex && HEX_COLOR_RE.test(paletteHex) ? paletteHex : "#f3f0e8";
  const escapedName = locationName.replace(/[<>&"']/gu, "");
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="400" viewBox="0 0 720 400">`
    + `<rect width="720" height="400" fill="${fill}" />`
    + `<text x="24" y="42" font-family="sans-serif" font-size="18" fill="#1f2937">${escapedName}</text>`
    + `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function matchPosePresetForCut(
  searchableText: string,
  beatType: ScenarioBeatType,
  posePresets: readonly UserPosePresetRecord[],
): UserPosePresetRecord | null {
  if (posePresets.length === 0) return null;
  const text = normalizeSearchText(searchableText);

  const wantsCloseUp = /클로즈업|접사|얼굴|시선|역광|close|cu\b/iu.test(text) || beatType === "climax";
  const wantsWide = /와이드|전신|원경|에스태블리싱|배경|wide|full|long|estab/iu.test(text);
  const wantsMedium = /미디엄|상반신|쓰리쿼터|대치|대화|medium|mid|waist/iu.test(text);
  const wantsDramaticLight = /역광|밤|새벽|어둠|야간|달빛|노을|황혼|긴장|대치|rim|back|night|dramatic|sunset/iu.test(text);

  let best: { readonly preset: UserPosePresetRecord; readonly score: number } | null = null;
  for (const preset of posePresets) {
    let score = 0;
    const presetName = normalizeSearchText(preset.name);
    if (presetName && text.includes(presetName)) score += 85;

    for (const token of [...tokenizeKeywords(preset.name), ...tokenizeKeywords(preset.note)]) {
      if (text.includes(token)) score += 25;
    }

    const shot = preset.shotId.toLowerCase();
    if (wantsCloseUp && /close|cu|bust|face/u.test(shot)) score += 40;
    if (wantsWide && /wide|full|long|estab/u.test(shot)) score += 40;
    if (wantsMedium && /mid|medium|waist|knee|three/u.test(shot)) score += 35;

    const mood = `${preset.lightingMoodId} ${preset.expressionId}`.toLowerCase();
    if (wantsDramaticLight && /rim|back|night|dramatic|sunset|moody|contrast|tense|intense|serious/u.test(mood)) {
      score += 25;
    }

    if (score <= 0) continue;
    if (
      !best
      || score > best.score
      || (score === best.score && preset.createdAt > best.preset.createdAt)
    ) {
      best = { preset, score };
    }
  }
  return best?.preset ?? null;
}

function buildPoseGuideText(pose: UserPosePresetRecord): string {
  const parts = [
    `[포즈 가이드] ${pose.name}`,
    `샷 ${pose.shotId}`,
    `렌즈 ${pose.cameraLensId}(${Math.round(pose.cameraFovDeg)}°)`,
    `조명 ${pose.lightingMoodId}`,
    `표정 ${pose.expressionId}`,
  ];
  if (pose.note.trim()) parts.push(pose.note.trim());
  return parts.join(" · ");
}

/**
 * 대본/장면 초안을 기존 `PageState`를 전혀 변이하지 않고 비파괴 콘티 페이지로 조립한다.
 * 반환되는 `previousPageSnapshot`은 깊은 복사본으로 1클릭 즉시 되돌리기에 그대로 사용할 수 있다.
 */
export function assembleStoryboardCanvas(
  input: AssembleStoryboardCanvasInput,
): AssembleStoryboardCanvasResult {
  const mode: StoryboardAssemblyMode = input.mode ?? "append";
  const canvasWidth = Math.max(
    320,
    Math.round(input.canvasWidth ?? input.basePage.canvasW ?? DEFAULT_CANVAS_WIDTH),
  );
  const idFactory = input.idFactory ?? uid;
  const locations = input.locations ?? [];
  const posePresets = input.posePresets ?? [];
  const assets = input.assets ?? [];
  const worldviewCharacters = input.worldviewCharacters ?? [];

  const previousPageSnapshot = clonePageState(input.basePage);
  const workingBase = clonePageState(input.basePage);
  const existingElements: El[] = mode === "append" ? [...workingBase.elements] : [];
  const existingFrames = existingElements.filter(
    (element): element is FrameEl => element.type === "frame",
  );

  const builtDrafts = buildSceneDrafts(
    input.scriptText,
    input.sceneCountHint,
    worldviewCharacters,
    input.scenarioCodec,
  );
  const sceneInputs: ScenarioSceneInput[] = builtDrafts.map(({ draft }) => ({
    beatType: draft.beatType,
    summary: draft.summary,
    imagePrompt: draft.imagePrompt,
    dialogue: draft.dialogue,
    ...(draft.continuity ? { continuity: draft.continuity } : {}),
  }));

  const baseCanvasH = mode === "append"
    ? Math.max(MIN_CANVAS_HEIGHT, workingBase.canvasH)
    : MIN_CANVAS_HEIGHT;
  const layout = layoutScenarioPanels(existingFrames, canvasWidth, baseCanvasH, sceneInputs);

  const registerByCharacter = new Map<string, string>();
  for (const character of worldviewCharacters) {
    if (character.name.trim() && character.dominantRegister?.trim()) {
      registerByCharacter.set(character.name.trim(), character.dominantRegister.trim());
    }
  }

  const assembledElements: El[] = [];
  const cutPreviews: StoryboardCutPreview[] = [];
  let matchedLocationCount = 0;
  let matchedPoseCount = 0;
  let addedBubbleCount = 0;
  let rightsTrackedImageCount = 0;

  layout.panels.forEach((panel, index) => {
    const cutNumber = index + 1;
    const rawText = builtDrafts[index]?.rawText ?? "";
    const searchable = [
      rawText,
      panel.continuity?.location,
      panel.summary,
      panel.imagePrompt,
      panel.dialogue,
    ]
      .filter(Boolean)
      .join(" ");

    const matchedLocation = matchLocationForCut(searchable, panel.continuity?.location ?? undefined, locations);
    const locationPaletteHex = matchedLocation?.paletteHex[0] && HEX_COLOR_RE.test(matchedLocation.paletteHex[0])
      ? matchedLocation.paletteHex[0]
      : null;
    if (matchedLocation) matchedLocationCount += 1;

    const matchedPose = matchPosePresetForCut(searchable, panel.beatType, posePresets);
    if (matchedPose) matchedPoseCount += 1;

    const frameId = idFactory();
    const beatLabelKo = SCENARIO_BEAT_LABELS[panel.beatType];
    const nextContinuity = matchedLocation
      ? { ...(panel.continuity ?? {}), location: matchedLocation.nameKo }
      : panel.continuity;

    const frameEl: Extract<El, { type: "frame" }> = {
      id: frameId,
      type: "frame",
      x: panel.frame.x,
      y: panel.frame.y,
      width: panel.frame.width,
      height: panel.frame.height,
      ...(locationPaletteHex ? { bgColor: locationPaletteHex } : {}),
      name: `${cutNumber}컷 · ${beatLabelKo}${matchedLocation ? ` · ${matchedLocation.nameKo}` : ""}`.slice(0, 120),
      storyBeat: {
        type: panel.beatType,
        summary: panel.summary,
        ...(nextContinuity ? { continuity: nextContinuity } : {}),
      },
    };
    assembledElements.push(frameEl);

    let hasBackgroundImage = false;
    let rightsTracked = false;
    if (matchedLocation) {
      const { asset, serialMeta } = resolveLocationBackgroundAsset(
        matchedLocation,
        assets,
        input.serialMetadataLookup,
      );
      if (asset || serialMeta) {
        hasBackgroundImage = true;
        const src = asset?.dataUrl ?? buildLocationPlaceholderDataUrl(matchedLocation.nameKo, locationPaletteHex);
        const bgImageEl: Extract<El, { type: "image" }> = {
          id: idFactory(),
          type: "image",
          src,
          x: panel.frame.x,
          y: panel.frame.y,
          width: panel.frame.width,
          height: panel.frame.height,
          rotation: 0,
          opacity: 1,
          frameClipId: frameId,
          // StudioLayerRole 정본 집합("color" = 채색/배경, 내보내기 대상 유지)을 따른다.
          layerRole: "color",
          name: `배경 · ${matchedLocation.nameKo}`.slice(0, 120),
          ...(serialMeta?.sourceRights ? { sourceRights: serialMeta.sourceRights } : {}),
          ...(serialMeta?.aiProvenance ? { aiProvenance: serialMeta.aiProvenance } : {}),
          ...(asset?.bundleSourceCredit ? { bundleSourceCredit: asset.bundleSourceCredit } : {}),
        };
        assembledElements.push(bgImageEl);
        rightsTracked = Boolean(bgImageEl.sourceRights || bgImageEl.aiProvenance || bgImageEl.bundleSourceCredit);
        if (rightsTracked) rightsTrackedImageCount += 1;
      }
    }

    let poseSummaryKo: string | null = null;
    if (matchedPose) {
      poseSummaryKo = buildPoseGuideText(matchedPose);
      const poseGuideEl: Extract<El, { type: "text" }> = {
        id: idFactory(),
        type: "text",
        text: poseSummaryKo,
        x: panel.frame.x + 16,
        y: Math.max(panel.frame.y + 12, panel.frame.y + panel.frame.height - 46),
        width: Math.max(160, panel.frame.width - 32),
        fontSize: 13,
        lineHeight: 1.4,
        fill: "#1f2937",
        rotation: 0,
        align: "left",
        fontStyle: "bold",
        textBackgroundEnabled: true,
        textBackgroundColor: "#faf8f3",
        textBackgroundAlpha: 0.92,
        textBackgroundPaddingPx: 8,
        frameClipId: frameId,
        layerRole: "storyboard",
        name: `포즈 연출 · ${matchedPose.name}`.slice(0, 120),
      };
      assembledElements.push(poseGuideEl);
    }

    const parsedDialogue = parseDialogueScript(panel.dialogue);
    const speakers = [...new Set(parsedDialogue.map((line) => line.speaker).filter(Boolean))].map(
      (speaker) => {
        const register = registerByCharacter.get(speaker);
        return register ? `${speaker}(${register})` : speaker;
      },
    );

    panel.bubbles.forEach((bubbleSeed, bubbleIndex) => {
      const bubbleEl: Extract<El, { type: "bubble" }> = {
        id: idFactory(),
        ...bubbleSeed,
        frameClipId: frameId,
        layerRole: "lettering",
        name: `${cutNumber}컷 대사 ${bubbleIndex + 1}`.slice(0, 120),
      };
      assembledElements.push(bubbleEl);
      addedBubbleCount += 1;
    });

    const firstDialogue = parsedDialogue[0]?.text ?? "";
    cutPreviews.push({
      cutIndex: cutNumber,
      frameId,
      beatType: panel.beatType,
      beatLabelKo,
      summary: panel.summary,
      locationName: matchedLocation?.nameKo ?? null,
      locationPaletteHex,
      hasBackgroundImage,
      rightsTracked,
      posePresetName: matchedPose?.name ?? null,
      poseSummaryKo,
      bubbleCount: panel.bubbles.length,
      speakers,
      dialoguePreview: firstDialogue.slice(0, 80),
    });
  });

  const nextPage: PageState = {
    ...workingBase,
    canvasW: canvasWidth,
    canvasH: layout.nextCanvasH,
    elements: [...existingElements, ...assembledElements],
  };

  const diffLines: string[] = [
    mode === "replace"
      ? `적용 방식: 현재 페이지 컷 교체 (기존 요소 ${previousPageSnapshot.elements.length}개는 되돌리기 스냅샷에 보관)`
      : `적용 방식: 현재 페이지 아래에 ${layout.panels.length}컷 이어 붙이기 (기존 요소 ${previousPageSnapshot.elements.length}개 보존)`,
    `추가 구성: 프레임 ${layout.panels.length}개 · 말풍선 ${addedBubbleCount}개 · 배경 매칭 ${matchedLocationCount}컷 · 포즈 가이드 ${matchedPoseCount}컷${rightsTrackedImageCount > 0 ? ` · 권리 추적 이미지 ${rightsTrackedImageCount}건` : ""}`,
    ...cutPreviews.map((cut) => {
      const segments = [`${cut.cutIndex}컷 [${cut.beatLabelKo}]`];
      if (cut.locationName) {
        segments.push(`배경 ${cut.locationName}${cut.rightsTracked ? "(권리 BOM)" : ""}`);
      }
      if (cut.posePresetName) {
        segments.push(`포즈 ${cut.posePresetName}`);
      }
      segments.push(`말풍선 ${cut.bubbleCount}개`);
      return segments.join(" · ");
    }),
  ];

  return {
    nextPage,
    previousPageSnapshot,
    addedFrameCount: layout.panels.length,
    matchedLocationCount,
    matchedPoseCount,
    addedBubbleCount,
    rightsTrackedImageCount,
    diffLines,
    cutPreviews,
  };
}
