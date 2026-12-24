import { isStudioAiComicDirectorSessionTitle } from "@toonstudio/contracts/studio-ai-comic-director-limits";
import { layoutScenarioPanels } from "../workspace/scenario-layout";
import {
  createStudioAiComicDirectorSession,
  type StudioAiComicDirectorSessionDocument,
  type StudioAiVisualBibleDocument,
} from "./studio-ai-comic-director-session";
import { hydrateStudioAiImageReferenceDocument, STUDIO_AI_IMAGE_REFERENCE_LIMITS, type StudioAiImageReferenceDocument } from "./studio-ai-image-reference-roles";
import { STUDIO_COMIC_CONTEXT_LIMITS, hydrateStudioComicCoverText } from "./studio-comic-session-context";

import { resolveJosa } from "@/shared/lib/resolve-josa";

type Session = StudioAiComicDirectorSessionDocument;

function text(value: string, maximum: number, label: string, required = false): string {
  if (value.length > maximum) throw new Error(resolveJosa(`${label}은(는) ${maximum.toLocaleString("ko-KR")}자까지 입력할 수 있어요. 내용을 줄인 뒤 다시 시도해 주세요.`));
  if (required && !value.trim()) throw new Error(resolveJosa(`${label}을(를) 입력해 주세요.`));
  return value;
}

function sessionTitle(value: string, label: string): string {
  if (!isStudioAiComicDirectorSessionTitle(value)) {
    throw new Error(resolveJosa(`${label}은(는) 1~${STUDIO_COMIC_CONTEXT_LIMITS.sessionTitle}자로 입력해 주세요. 입력한 원문은 보존했어요.`));
  }
  return value;
}

/** 저장된 기준을 복사하되 외부 전송 허용 여부는 새 요청마다 다시 검사한다. */
export function compileStudioDerivedBibleContext(bible: StudioAiVisualBibleDocument): string {
  const entries = bible.entries.filter(entry => entry.rightsStatus === "allowed" && entry.canSendToExternalProvider);
  if (!entries.length) return "";
  const serialized = JSON.stringify(entries.map(entry => ({ kind: entry.kind, name: entry.name, constraints: entry.constraints })));
  if (serialized.length > 8_000) throw new Error("작품 기준이 너무 길어요. 이번 작업에 쓸 기준을 줄여 주세요.");
  return `<studio-visual-bible>\n${serialized.replace(/</gu, "\\u003c").replace(/>/gu, "\\u003e")}\n</studio-visual-bible>`;
}

/** 자동 삽입한 기준만 교체하고 직접 쓴 원고·구도·후보는 보존한다. */
export function refreshStudioComicSessionReferences(source: Session): Session {
  const current = compileStudioDerivedBibleContext(source.visualBible);
  const replace = (value: string) => value.replace(/<studio-visual-bible>\n[^]*?\n<\/studio-visual-bible>/gu, current).trim();
  return { ...source, imageReferences: inheritedReferences(source, source.visualBible),
    characterDescription: replace(source.characterDescription),
    scenes: source.scenes.map(scene => {
      const imagePrompt = replace(scene.imagePrompt);
      return imagePrompt === scene.imagePrompt ? scene : { ...scene, imagePrompt, approvedImageCandidateId: undefined, approvalRevision: undefined };
    }),
  };
}

function inheritedReferences(source: Session, bible: StudioAiVisualBibleDocument): StudioAiImageReferenceDocument {
  const denied = new Set(source.visualBible.entries.filter(entry => entry.rightsStatus !== "allowed" || !entry.canSendToExternalProvider)
    .flatMap(entry => entry.referenceAssetIds));
  const references = [...(source.imageReferences?.references ?? [])].filter(reference => !reference.asset.assetId || !denied.has(reference.asset.assetId));
  for (const entry of bible.entries) {
    if (entry.rightsStatus !== "allowed" || !entry.canSendToExternalProvider) continue;
    const role = entry.kind === "location" ? "location" : entry.kind === "prop" ? "prop"
      : entry.kind === "style" || entry.kind === "lighting" ? "style" : "character";
    for (const assetId of entry.referenceAssetIds) {
      if (denied.has(assetId) || references.some(reference => reference.asset.assetId === assetId)) continue;
      let ordinal = references.length + 1;
      while (references.some(reference => reference.id === `bible-reference-${ordinal}`)) ordinal++;
      references.push({ id: `bible-reference-${ordinal}`, role, asset: { assetId }, label: entry.name });
    }
  }
  if (references.length > STUDIO_AI_IMAGE_REFERENCE_LIMITS.maxReferences) throw new Error("참조 이미지가 너무 많아요. 이번 작업에 쓸 참조를 줄여 주세요.");
  const document = hydrateStudioAiImageReferenceDocument({ version: 1, references });
  if (document.references.length !== references.length) throw new Error("참조 형식이나 역할별 한도를 확인해 주세요. 참조는 생략하지 않았어요.");
  return structuredClone(document);
}

export interface StudioNextEpisodeInput {
  readonly title: string;
  readonly recap: string;
  readonly endingState: string;
  readonly opening: string;
  readonly storyText: string;
}

export function createStudioNextEpisodeSession(source: Session, input: StudioNextEpisodeInput, id: string): Session {
  if (id === source.id) throw new Error("다음 회차는 새 세션에서 시작해야 해요.");
  const limits = STUDIO_COMIC_CONTEXT_LIMITS;
  const visualBible = structuredClone(source.visualBible);
  return createStudioAiComicDirectorSession({
    id, workId: source.workId, remixSourceWorkId: source.remixSourceWorkId, creationSettings: source.creationSettings,
    title: sessionTitle(input.title, "회차 제목"), entrySource: "episode-script",
    storyText: text(input.storyText, limits.story, "새 회차 원고"),
    characterDescription: source.characterDescription,
    visualBible, imageReferences: inheritedReferences(source, visualBible), worldSelection: source.worldSelection ? structuredClone(source.worldSelection) : undefined,
    previousEpisodeContext: {
      sourceSessionId: source.id, sourceRevision: source.revision, sourceTitle: text(source.title, limits.title, "이전 회차 제목"),
      recap: text(input.recap, limits.recap, "이전 회차 요약", true),
      endingState: text(input.endingState, limits.endingState, "마지막 상태"),
      opening: text(input.opening, limits.opening, "다음 오프닝"),
    },
  });
}

export interface StudioComicCoverInput {
  readonly title: string;
  readonly subtitle: string;
  readonly brief: string;
  readonly bibleEntryIds: readonly string[];
}

export function createStudioComicCoverSession(source: Session, input: StudioComicCoverInput, id: string): Session {
  if (id === source.id) throw new Error("표지는 새 세션에서 만들어야 해요.");
  const limits = STUDIO_COMIC_CONTEXT_LIMITS;
  const title = sessionTitle(input.title, "표지 제목");
  const subtitle = text(input.subtitle, limits.subtitle, "표지 부제");
  if (!hydrateStudioComicCoverText({ title, subtitle })) throw new Error("표지 제목은 4줄, 부제는 6줄 이내로 입력해 주세요.");
  const brief = text(input.brief, limits.coverBrief, "표지 설명", true);
  const selected = new Set(input.bibleEntryIds);
  const entries = source.visualBible.entries.filter(entry => selected.has(entry.id));
  if (entries.length !== selected.size || entries.some(entry => entry.rightsStatus !== "allowed" || !entry.canSendToExternalProvider)) {
    throw new Error("선택한 작품 기준의 사용 권한을 다시 확인해 주세요.");
  }
  const visualBible = structuredClone({ ...source.visualBible, entries });
  const imagePrompt = [
    "한 장의 만화 표지 일러스트. 한 화면에 명확한 초점과 인물 실루엣을 배치한다. 여러 컷이나 콜라주를 만들지 않는다.",
    brief, compileStudioDerivedBibleContext(visualBible),
    "상단에는 제목을 따로 편집할 여백을 남긴다. 제목·부제·문자·말풍선·로고·워터마크는 이미지에 그리지 않는다.",
  ].filter(Boolean).join("\n\n");
  const panel = layoutScenarioPanels([], 800, 1_200, [{ imagePrompt, dialogue: "", summary: "표지 일러스트", beatType: "setup" }]).panels[0];
  if (!panel) throw new Error("표지 틀을 만들지 못했어요.");
  return createStudioAiComicDirectorSession({
    id, workId: source.workId, remixSourceWorkId: source.remixSourceWorkId, creationSettings: source.creationSettings,
    title, entrySource: "storyboard", storyText: brief, visualBible,
    characterDescription: compileStudioDerivedBibleContext(visualBible),
    imageReferences: inheritedReferences({ ...source, imageReferences: undefined }, visualBible), worldSelection: source.worldSelection ? structuredClone(source.worldSelection) : undefined,
    cover: { sourceSessionId: source.id, sourceRevision: source.revision },
    scenes: [{ ...panel, comicArtStyleId: source.creationSettings?.artStyleId, frame: { x: 24, y: 24, width: 752, height: 1_128 }, aspect: "portrait", coverText: { title, subtitle } }],
  });
}
