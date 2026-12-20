/**
 * 쉬운 웹툰 제작실 (/studio/easy-comic) — 그림을 그리지 못해도
 * 한 줄 아이디어와 클릭 프리셋만으로 3분 만에 웹툰을 조립하고 내보내는 초보자 제작 공간.
 */

import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  CopyPlus,
  Download,
  FileJson,
  LayoutGrid,
  PenTool,
  Play,
  Plus,
  Rows3,
  Share2,
  Trash2,
  Wand2,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { Container } from "@/shared/components/section";
import Link from "@/shared/navigation/router-link";
import { useApp } from "@/shared/lib/store";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../ai/studio-comic-auth-scope";
import { createEasyComicLibraryController, type EasyComicLibraryController, type EasyComicLibrarySnapshot } from "./easy-comic-project-controller";
import type { EasyComicLibraryStorage } from "./easy-comic-project-library";
import { EasyComicLibraryToolbar } from "./EasyComicLibraryToolbar";
import { EasyComicPdfExportButton } from "./EasyComicPdfExportButton";
import { EasyComicProjectControls } from "./EasyComicProjectControls";
import { useEasyComicProject } from "./use-easy-comic-project";
import { easyComicFailureMessage } from "./easy-comic-project-model";
import type { EasyComicArtworkAsset } from "./easy-comic-artwork-assets";

import { downloadBlob } from "../export/studio-export";
import {
  EASY_COMIC_FORMATS,
  EASY_COMIC_GENRES,
  getEasyComicFormat,
  type EasyComicCharacter,
  type EasyComicFormatId,
  type EasyComicGenreId,
  type EasyComicPanel,
  type EasyComicProject,
} from "./easy-comic-catalog";
import {
  addComicPanel,
  assembleStoryToComic,
  buildEasyComicPromptBundle,
  buildPromoHandoffUrl,
  buildProStudioHandoffUrl,
  duplicateComicPanel,
  exportEasyComicJson,
  loadSavedEasyComicCast,
  moveComicPanel,
  recommendEmotionDirection,
  regenerateLocalizedComicBubble,
  removeComicPanel,
  renderComicStripPngBlob,
  saveEasyComicCastToCanon,
  splitComicPanelVertically,
  stageEasyComicMotionSeed,
  stageEasyComicProHandoff,
  switchProjectFormat,
  updateComicCharacter,
} from "./easy-comic-director";
import { EasyComicInspector } from "./EasyComicInspector";
import { EasyComicPanelCanvas } from "./EasyComicPanelCanvas";
import type { EasyComicQaCanvasOverlay } from "./easy-comic-readability-qa";
import { getEasyComicVfxPreset } from "./easy-comic-vfx";

export function EasyComicStudioPage({ storage }: { readonly storage?: EasyComicLibraryStorage } = {}) {
  const [query] = useSearchParams();
  const [initialProjectId] = useState(() => query.get("project") || undefined);
  const userId = useApp(state => state.userId);
  const authGeneration = useApp(state => state.authGeneration);
  const sessionToken = useApp(state => state.sessionToken);
  const controller = useMemo(() => {
    const scope = { userId, authGeneration, sessionToken };
    return createEasyComicLibraryController({ actorId: userId, initialProjectId, storage, isCurrent: () => studioComicAuthScopeIsCurrent(scope) });
  }, [userId, authGeneration, sessionToken, storage, initialProjectId]);
  return <EasyComicSavedWorkspace key={userId === null ? "guest:" + authGeneration : "actor:" + userId + ":" + authGeneration} controller={controller} />;
}

export function EasyComicSavedWorkspace({ controller }: { readonly controller: EasyComicLibraryController }) {
  const bt = useBilingual("EasyComicSavedWorkspace");
  const { state, assets, assetDataUrls, loadingAssets, assetError, retryAssets } = useEasyComicProject(controller);
  const [query, setQuery] = useSearchParams();
  const [artworkNotice, setArtworkNotice] = useState<{ projectId: string; acknowledged: boolean } | null>(null);
  const onArtworkApplied = (panel: string, acknowledged: boolean) => {
    const { project } = controller.getSnapshot();
    if (!controller.isActive() || query.get("project") !== project.id || !project.panels.some(item => item.id === panel)) return;
    const next = new URLSearchParams(query);
    next.set("panel", panel);
    setQuery(next, { replace: true });
    setArtworkNotice({ projectId: project.id, acknowledged });
  };
  useEffect(() => {
    if (state.phase !== "ready" || !state.revision || state.switching || state.dirty || !controller.isActive()) return;
    if (query.get("project") !== state.project.id) setQuery({ project: state.project.id }, { replace: true });
  }, [controller, query, setQuery, state.phase, state.revision, state.switching, state.dirty, state.project.id]);
  if (state.phase !== "ready") return <Container size="wide" className="space-y-4 py-8">
    <h1 className="text-2xl font-bold text-fg">{bt("쉬운 웹툰 제작실", "Easy comic studio")}</h1>
    {state.phase === "loading" ? <p role="status">{bt("이 계정의 기기 보관함을 여는 중이에요…", "Opening this account's device library…")}</p>
      : <div role="alert" className="space-y-3 text-fg">
        <p>{bt("기존 작품을 안전하게 읽지 못해 편집을 시작하지 않았어요. 저장 기록은 덮어쓰지 않았어요.", "Editing has not started because saved work could not be read safely. The saved records were not overwritten.")}</p>
        <button type="button" className="min-h-11 rounded-xl border border-line px-4" onClick={() => void controller.retryLoad()}>{bt("다시 불러오기", "Retry loading")}</button>
      </div>}
  </Container>;
  if (loadingAssets || assetError) return <Container size="wide" className="space-y-4 py-8">
    <EasyComicLibraryToolbar controller={controller} state={state} externalBusy={loadingAssets} />
    {loadingAssets ? <p role="status">{bt("원고의 그림을 확인하는 중이에요…", "Checking the comic artwork…")}</p>
      : <div role="alert" className="space-y-3 text-fg">
        <p>{bt("작품에 연결된 그림을 읽지 못했어요. 원본을 보존했어요. 그림을 다시 읽거나 보관함에서 다른 작품을 열어 주세요.", "Linked artwork could not be read. The original was kept. Retry or open another work.")}</p>
        <button type="button" className="min-h-11 rounded-xl border border-line px-4" onClick={retryAssets}>{bt("그림 다시 읽기", "Retry artwork")}</button>
      </div>}
  </Container>;
  return <EasyComicWorkspace key={JSON.stringify([state.project.id, query.get("panel")])} controller={controller} library={state}
    assets={assets} assetDataUrls={assetDataUrls} panelId={query.get("panel")} onArtworkApplied={onArtworkApplied}
    artworkNotice={artworkNotice?.projectId === state.project.id ? artworkNotice.acknowledged : null} />;
}

function EasyComicWorkspace({ controller, library, assets, assetDataUrls, panelId, onArtworkApplied, artworkNotice }: {
  readonly assets: readonly EasyComicArtworkAsset[];
  readonly assetDataUrls: Readonly<Record<string, string>>;
  readonly panelId: string | null;
  readonly onArtworkApplied: (panelId: string, acknowledged: boolean) => void;
  readonly artworkNotice: boolean | null;
  readonly controller: EasyComicLibraryController;
  readonly library: EasyComicLibrarySnapshot;
}) {
  const bt = useBilingual("EasyComicWorkspace");
  const navigate = useNavigate();
  const project = library.project;
  const setProject = controller.editProject;
  const premiseInput = project.premise;
  const genre = project.genre;
  const [sharing, setSharing] = useState(false);
  const [handoffBusy, setHandoffBusy] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(() => Math.max(0, project.panels.findIndex(panel => panel.id === panelId)));
  const [previewMode, setPreviewMode] = useState<"grid" | "vertical">(() => getEasyComicFormat(project.formatId).defaultPreviewMode);
  const [exportingPng, setExportingPng] = useState(false);
  const [qaOverlay, setQaOverlay] = useState<EasyComicQaCanvasOverlay>({ pins: [], activePinId: null, showCrop9x16Guide: false });
  const [statusMessage, setStatusMessage] = useState(
    "예시 4컷을 바로 눌러 고치거나, 위에 한 줄 이야기를 적어 새 콘티를 만들어 보세요.",
  );

  const format = getEasyComicFormat(project.formatId);
  const safeSelectedIndex = Math.min(selectedIndex, Math.max(0, project.panels.length - 1));
  const selectedPanel = project.panels[safeSelectedIndex] ?? project.panels[0]!;

  const promptBundle = useMemo(
    () => project.promptBundle ?? buildEasyComicPromptBundle(project),
    [project],
  );
  const promoUrl = useMemo(() => buildPromoHandoffUrl(project), [project]);
  const proStudioUrl = useMemo(() => buildProStudioHandoffUrl(project), [project]);

  const handleAssembleStory = (event: FormEvent) => {
    event.preventDefault();
    const next = assembleStoryToComic({
      premise: premiseInput,
      genre,
      formatId: project.formatId,
      characters: project.characters,
    });
    setProject(next);
    setSelectedIndex(0);
    setStatusMessage(
      `'${next.title}' 콘티 ${next.panels.length}컷을 자동으로 완성했어요. 컷을 눌러 대사와 표정을 자유롭게 바꿔 보세요.`,
    );
  };

  const handleSelectFormat = (formatId: EasyComicFormatId) => {
    const nextFormat = getEasyComicFormat(formatId);
    if (project.panels.length > nextFormat.maxPanels) {
      setStatusMessage(bt("현재 컷이 새 규격의 한도보다 많아 전환하지 않았어요. 작품을 복제한 뒤 컷을 정리해 주세요.", "The current panels exceed this format's limit. Duplicate the work and organize its panels before switching."));
      return;
    }
    const next = switchProjectFormat(project, formatId);
    setProject(next);
    setPreviewMode(nextFormat.defaultPreviewMode);
    setSelectedIndex((prev) => Math.min(prev, Math.max(0, next.panels.length - 1)));
    setStatusMessage(`${nextFormat.labelKo} 규격(${nextFormat.aspectLabel})으로 전환했어요.`);
  };

  const patchPanelAt = (panelIndex: number, updater: (panel: EasyComicPanel) => EasyComicPanel) => {
    setProject((prev) => {
      const panels = prev.panels.map((item, idx) => (idx === panelIndex ? updater(item) : item));
      const updated: EasyComicProject = { ...prev, panels };
      return { ...updated, promptBundle: buildEasyComicPromptBundle(updated) };
    });
  };

  const handleUpdatePanel = (patch: Partial<EasyComicPanel>) => {
    patchPanelAt(safeSelectedIndex, (panel) => ({ ...panel, ...patch }));
  };

  const handleUpdateBubble = (patch: Partial<EasyComicPanel["bubble"]>) => {
    patchPanelAt(safeSelectedIndex, (panel) => ({
      ...panel,
      bubble: { ...panel.bubble, ...patch },
    }));
  };

  const handleNudgeBubble = (panelIndex: number, offsetX: number, offsetY: number) => {
    patchPanelAt(panelIndex, (panel) => ({
      ...panel,
      bubble: { ...panel.bubble, offsetX, offsetY },
    }));
  };

  const handleUpdateCastMember = (
    slotIndex: number,
    patch: Partial<EasyComicPanel["cast"][number]>,
  ) => {
    patchPanelAt(safeSelectedIndex, (panel) => ({
      ...panel,
      cast: panel.cast.map((member, index) => (index === slotIndex ? { ...member, ...patch } : member)),
    }));
  };

  const handleSetCastCount = (count: 1 | 2) => {
    patchPanelAt(safeSelectedIndex, (panel) => {
      if (count === 1) {
        const primary = panel.cast[0] ?? {
          characterId: project.characters[0]?.id ?? "char-haneul",
          slot: "center" as const,
          expression: "bright" as const,
          pose: "stand" as const,
        };
        return {
          ...panel,
          cast: [{ ...primary, slot: "center" }],
          bubble: { ...panel.bubble, speakerSlot: "center" },
        };
      }
      const first = panel.cast[0] ?? {
        characterId: project.characters[0]?.id ?? "char-haneul",
        slot: "left" as const,
        expression: "bright" as const,
        pose: "wave" as const,
      };
      const secondChar = project.characters.find((c) => c.id !== first.characterId) ?? project.characters[1] ?? project.characters[0]!;
      const second = panel.cast[1] ?? {
        characterId: secondChar.id,
        slot: "right" as const,
        expression: "calm" as const,
        pose: "stand" as const,
      };
      return {
        ...panel,
        cast: [
          { ...first, slot: "left" },
          { ...second, slot: "right" },
        ],
        bubble: {
          ...panel.bubble,
          speakerSlot: panel.bubble.speakerSlot === "center" ? "left" : panel.bubble.speakerSlot,
        },
      };
    });
  };

  const handleApplyEmotionDirection = () => {
    const rec = recommendEmotionDirection(selectedPanel.bubble.text, selectedPanel.emotion);
    const vfxPreset = getEasyComicVfxPreset(rec.recommendedVfxId);
    patchPanelAt(safeSelectedIndex, (panel) => ({
      ...panel,
      emotion: rec.emotion,
      effect: rec.effect,
      vfxId: rec.recommendedVfxId,
      vfxIntensity: rec.recommendedVfxId === "none" ? (panel.vfxIntensity ?? 65) : vfxPreset.defaultIntensity,
      sfxText: rec.sfxText,
      bgmMood: rec.bgmMood,
      bubble: {
        ...panel.bubble,
        style: panel.bubble.style === "narration" ? "narration" : rec.recommendedBubbleStyle,
      },
      cast: panel.cast.map((member) =>
        member.slot === panel.bubble.speakerSlot || panel.cast.length === 1
          ? { ...member, expression: rec.recommendedExpression }
          : member,
      ),
    }));
    setStatusMessage(`${safeSelectedIndex + 1}번 컷에 '${rec.labelKo}' 연출을 적용했어요. ${rec.reasonKo}`);
  };

  const handleUpdateCharacter = (
    characterId: string,
    patch: Partial<Pick<EasyComicCharacter, "name" | "hairColor" | "outfitColor" | "accessory">>,
  ) => {
    setProject((prev) => updateComicCharacter(prev, characterId, patch));
    setStatusMessage("캐릭터 외형을 바꿨어요. 등장하는 모든 컷에 똑같이 반영돼요.");
  };

  const handleSaveCastCanon = () => {
    const savedCount = saveEasyComicCastToCanon(project.characters);
    setStatusMessage(
      savedCount > 0
        ? `출연진 ${savedCount}명의 외형·소품을 회차 간 캐스트 락과 AI 디렉터 캐논 시트에 고정했어요.`
        : "출연진 정보를 기기에 저장하지 못했어요.",
    );
  };

  const handleLoadCastCanon = () => {
    const loaded = loadSavedEasyComicCast();
    if (!loaded) {
      setStatusMessage("이 기기에 저장된 고정 출연진이 아직 없어요.");
      return;
    }
    setProject((prev) => {
      const next: EasyComicProject = { ...prev, characters: loaded };
      return { ...next, promptBundle: buildEasyComicPromptBundle(next) };
    });
    setStatusMessage(`저장된 출연진 ${loaded.length}명의 외형 설정을 현재 회차에 불러왔어요.`);
  };

  const handleLocalizeBubble = (targetLocale: "ko" | "en" | "ja" | "es") => {
    const result = regenerateLocalizedComicBubble({
      panel: selectedPanel,
      targetLocale,
      formatId: project.formatId,
    });
    handleUpdateBubble(result.nextBubble);
    setStatusMessage(`${safeSelectedIndex + 1}번 컷 말풍선을 ${targetLocale.toUpperCase()} 규격으로 다시 다듬었어요. ${result.reasonKo}`);
  };

  const handleSplitVerticalPanel = () => {
    if (project.panels.length >= format.maxPanels) {
      setStatusMessage(`최대 ${format.maxPanels}컷에 도달해 컷을 분할할 수 없어요.`);
      return;
    }
    const next = splitComicPanelVertically(project, safeSelectedIndex);
    setProject(next);
    setStatusMessage(`${safeSelectedIndex + 1}번 컷의 호흡을 세로 스크롤 2컷으로 나눴어요.`);
  };

  const handleAddPanel = () => {
    if (project.panels.length >= format.maxPanels) {
      setStatusMessage(`${format.labelKo}은 최대 ${format.maxPanels}컷까지 추가할 수 있어요.`);
      return;
    }
    const next = addComicPanel(project);
    setProject(next);
    setSelectedIndex(next.panels.length - 1);
    setStatusMessage(`${next.panels.length}번 새 컷을 추가했어요.`);
  };

  const handleDuplicatePanel = () => {
    if (project.panels.length >= format.maxPanels) {
      setStatusMessage(`최대 ${format.maxPanels}컷에 도달해 복제할 수 없어요.`);
      return;
    }
    const next = duplicateComicPanel(project, safeSelectedIndex);
    setProject(next);
    setSelectedIndex(safeSelectedIndex + 1);
    setStatusMessage(`${safeSelectedIndex + 1}번 컷을 바로 뒤에 복제했어요.`);
  };

  const handleMovePanel = (direction: -1 | 1) => {
    const target = safeSelectedIndex + direction;
    if (target < 0 || target >= project.panels.length) return;
    setProject((prev) => moveComicPanel(prev, safeSelectedIndex, direction));
    setSelectedIndex(target);
    setStatusMessage(`컷을 ${target + 1}번 자리로 옮겼어요.`);
  };

  const handleRemovePanel = () => {
    if (project.panels.length <= 1) {
      setStatusMessage("최소 1컷은 남겨 두어야 해요.");
      return;
    }
    const next = removeComicPanel(project, safeSelectedIndex);
    setProject(next);
    setSelectedIndex(Math.min(safeSelectedIndex, next.panels.length - 1));
    setStatusMessage("선택한 컷을 지웠어요.");
  };

  const handleDownloadPng = async () => {
    setExportingPng(true);
    try {
      const blob = await renderComicStripPngBlob(project, assetDataUrls);
      if (!controller.isActive()) return;
      const ext = blob.type.includes("png") ? "png" : "svg";
      downloadBlob(blob, `${project.id}.${ext}`);
      setStatusMessage(`세로 웹툰 이미지(${ext.toUpperCase()})를 이 기기에 저장했어요.`);
    } catch {
      setStatusMessage("이미지 변환 중 문제가 생겨 JSON으로 먼저 저장해 주세요.");
    } finally {
      setExportingPng(false);
    }
  };

  const handleDownloadJson = async () => {
    try {
      const json = assets.length
        ? await (await import("./easy-comic-portable-project")).exportPortableEasyComicProject(project, assets)
        : exportEasyComicJson(project);
      if (!controller.isActive() || controller.getSnapshot().project !== project) return;
      downloadBlob(new Blob([json], { type: "application/json;charset=utf-8" }), `${project.id}.json`);
      setStatusMessage(bt("프로젝트 JSON 파일을 저장했어요.", "Saved the project JSON file."));
    } catch (error) { if (controller.isActive()) setStatusMessage(easyComicFailureMessage(error)); }
  };


  const handleShareToBoard = async () => {
    if (sharing) return;
    if (project.title.length > 100) {
      setStatusMessage(bt("보드로 보낼 작품 제목은 100자 이내로 정리해 주세요. 현재 제목은 그대로 유지했어요.", "Use a title of at most 100 characters for board sharing. Your current title was preserved."));
      return;
    }
    const scope = captureStudioComicAuthScope();
    const current = () => controller.isActive() && studioComicAuthScopeIsCurrent(scope);
    setSharing(true);
    try {
      if (!await controller.save() || !current()) return;
      const blob = await renderComicStripPngBlob(project, assetDataUrls);
      if (!current()) return;
      const { fileToAttachmentDataUrl } = await import("@/shared/lib/image-attach");
      if (!current()) return;
      const image = await fileToAttachmentDataUrl(new File([blob], blob.type.includes("png") ? "comic.png" : "comic.svg", { type: blob.type }));
      if (!current()) return;
      const { stageCreationShareDraft } = await import("@/domains/community/public/creation-share");
      if (!current()) return;
      const draft = stageCreationShareDraft({
        source: "comic", title: project.title || bt("제목 없는 작품", "Untitled work"),
        text: project.premise || project.title || bt("만화 작품", "Comic work"), images: [image],
      }, scope.userId, current);
      if (current()) navigate(draft.url);
    } catch {
      if (current()) setStatusMessage(bt("공유용 사본을 준비하지 못했어요. 원고는 유지했으니 다시 시도해 주세요.", "Could not prepare a sharing copy. Your manuscript was preserved; please try again."));
    } finally { if (current()) setSharing(false); }
  };
  return (
    <Container size="wide" className="overflow-x-clip py-5 sm:py-8">
      <EasyComicLibraryToolbar controller={controller} state={library} externalBusy={sharing || handoffBusy} />
      <EasyComicProjectControls controller={controller} state={library} selectedPanelId={selectedPanel.id}
        assetDataUrls={assetDataUrls} onBusyChange={setHandoffBusy} onArtworkApplied={onArtworkApplied} locked={sharing} />
      {artworkNotice !== null && <p role="status" className="mb-4 text-sm text-fg-2">{artworkNotice
        ? bt("그림을 원본 컷에 적용하고 저장했어요.", "Artwork applied to the original panel and saved.")
        : bt("원본 컷과 적용 기록은 저장했어요. 전송 목록 갱신은 완료하지 못했어요.", "The panel and receipt were saved, but the transfer queue was not updated.")}</p>}
      <fieldset disabled={library.switching || sharing || handoffBusy} className="m-0 min-w-0 border-0 p-0">
      <header className="atelier-surface-card rounded-2xl border border-line p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <Link
              href="/create"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg text-xs font-semibold text-fg-2 transition-colors duration-150 hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              <ArrowLeft size={14} aria-hidden="true" />
              작품 시작으로 돌아가기
            </Link>
            <h1 className="mt-1 text-xl font-bold tracking-tight text-fg [text-wrap:balance] [word-break:keep-all] sm:text-2xl">
              쉬운 웹툰 제작실
            </h1>
            <p className="mt-1 text-sm leading-6 text-fg-2 [word-break:keep-all]">
              {bt("한 줄 이야기와 캐릭터·배경을 조합해 컷을 편집하고 저장하세요.", "Combine an idea, characters and backgrounds to edit and save your comic.")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="저장 및 확장 연결">
            <EasyComicPdfExportButton project={project} assetDataUrls={assetDataUrls} controller={controller} onStatus={setStatusMessage} />
            <button type="button" disabled={sharing} onClick={() => void handleShareToBoard()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-semibold text-fg hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
              <Share2 size={15} aria-hidden />{sharing ? bt("공유 사본 준비 중…", "Preparing a sharing copy…") : bt("그룹 보드로 보내기", "Send to group board")}
            </button>
            <button
              type="button"
              disabled={exportingPng}
              onClick={() => void handleDownloadPng()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-semibold text-fg transition-colors duration-150 hover:border-line-strong hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
            >
              <Download size={15} aria-hidden="true" />
              {exportingPng ? "PNG 준비 중…" : "세로 PNG 저장"}
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadJson()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-semibold text-fg transition-colors duration-150 hover:border-line-strong hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
            >
              <FileJson size={15} aria-hidden="true" />
              JSON 저장
            </button>
            <Link
              href="/studio/motion-webtoon"
              data-testid="easy-comic-open-motion-link"
              onClick={() => stageEasyComicMotionSeed(project, assetDataUrls)}
              className="fx-press inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-accent/40 bg-accent/10 px-3.5 text-xs font-semibold text-accent transition-colors duration-150 hover:bg-accent/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
            >
              <Play size={15} aria-hidden="true" />
              모션 웹툰으로 움직이기
            </Link>
            <Link
              href={promoUrl}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
            >
              <Clapperboard size={15} aria-hidden="true" />
              예고편(Google Flow) 연결
            </Link>
            <Link
              href={proStudioUrl}
              onClick={() => stageEasyComicProHandoff(project)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-semibold text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
            >
              <PenTool size={15} aria-hidden="true" />
              프로 에디터로 열기
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </div>

        {/* 한 줄 아이디어 자동 콘티 입력 폼 */}
        <form
          onSubmit={handleAssembleStory}
          className="mt-4 grid grid-cols-1 gap-2.5 md:grid-cols-[minmax(0,1fr)_160px_auto]"
          aria-label="한 줄 이야기로 웹툰 콘티 자동 완성"
        >
          <label className="min-w-0">
            <span className="sr-only">한 줄 이야기 입력</span>
            <input
              type="text"
              value={premiseInput}
              maxLength={120}
              onChange={(event) => setProject(previous => ({ ...previous, premise: event.target.value }))}
              placeholder="예: 비 오는 정류장에서 우산을 나눠 쓰다 첫사랑을 만난 이야기"
              className="min-h-11 w-full rounded-xl border border-line bg-panel px-3.5 text-sm text-fg placeholder:text-fg-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
          </label>
          <label className="min-w-0">
            <span className="sr-only">장르 선택</span>
            <select
              aria-label="스토리 장르"
              value={genre}
              onChange={(event) => setProject(previous => ({ ...previous, genre: event.target.value as EasyComicGenreId }))}
              className="min-h-11 w-full rounded-xl border border-line bg-panel px-3 text-sm font-medium text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {EASY_COMIC_GENRES.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.labelKo}
                </option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            data-testid="easy-comic-assemble-btn"
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-on-accent transition-colors duration-150 hover:opacity-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]"
          >
            <Wand2 size={16} aria-hidden="true" />
            자동 콘티 완성
          </button>
        </form>

        {/* 장르 안료 빠른 선택 칩 */}
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5" role="group" aria-label="빠른 장르 분위기 선택">
          {EASY_COMIC_GENRES.map((item) => {
            const selected = genre === item.id;
            const domain = item.id === "daily" ? "3d" : item.id === "romance" ? "draw" : item.id === "comedy" ? "character" : item.id === "fantasy" ? "collab" : "market";
            return (
              <button
                key={item.id}
                type="button"
                data-spectrum-domain={domain}
                aria-pressed={selected}
                onClick={() => setProject(previous => ({ ...previous, genre: item.id }))}
                className="atelier-kinetic-pill px-3 py-1.5 text-xs"
              >
                <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: "var(--spectrum-domain-pigment)" }} />
                <span>{item.labelKo}</span>
              </button>
            );
          })}
        </div>

        {/* 포맷 4종 전환 탭 + 컬러 미니 컷 다이어그램 */}
        <div className="fx-swipe-snap-rail mt-3 min-w-0 max-w-full items-center gap-2 pb-0.5 pr-6" role="group" aria-label="웹툰 포맷 선택">
          {EASY_COMIC_FORMATS.map((item) => {
            const active = project.formatId === item.id;
            const domain = item.id === "four-cut-grid" ? "draw" : item.id === "vertical-scroll" ? "3d" : item.id === "insta-square" ? "character" : "market";
            return (
              <button
                key={item.id}
                type="button"
                data-spectrum-domain={domain}
                aria-pressed={active}
                data-testid={`easy-comic-format-${item.id}`}
                onClick={() => handleSelectFormat(item.id)}
                className={`ink-frame atelier-chromatic-card inline-flex min-h-11 shrink-0 items-center gap-2.5 px-3 py-1.5 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [word-break:keep-all] ${
                  active ? "!border-accent bg-accent text-on-accent" : "text-fg-2 hover:text-fg"
                }`}
              >
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" className="size-5 shrink-0">
                  {item.id === "four-cut-grid" ? (
                    <>
                      <rect x="2" y="2" width="9" height="9" rx="1.5" fill={active ? "currentColor" : "var(--spectrum-pigment-draw)"} fillOpacity={active ? 0.9 : 0.78} />
                      <rect x="13" y="2" width="9" height="9" rx="1.5" fill={active ? "currentColor" : "var(--spectrum-pigment-3d)"} fillOpacity={active ? 0.7 : 0.72} />
                      <rect x="2" y="13" width="9" height="9" rx="1.5" fill={active ? "currentColor" : "var(--spectrum-pigment-character)"} fillOpacity={active ? 0.7 : 0.78} />
                      <rect x="13" y="13" width="9" height="9" rx="1.5" fill={active ? "currentColor" : "var(--spectrum-pigment-market)"} fillOpacity={active ? 0.9 : 0.75} />
                    </>
                  ) : item.id === "vertical-scroll" ? (
                    <>
                      <rect x="6" y="1.5" width="12" height="5.5" rx="1.5" fill={active ? "currentColor" : "var(--spectrum-pigment-3d)"} fillOpacity={active ? 0.9 : 0.82} />
                      <rect x="6" y="9" width="12" height="6" rx="1.5" fill={active ? "currentColor" : "var(--spectrum-pigment-draw)"} fillOpacity={active ? 0.72 : 0.75} />
                      <rect x="6" y="17" width="12" height="5.5" rx="1.5" fill={active ? "currentColor" : "var(--spectrum-pigment-character)"} fillOpacity={active ? 0.9 : 0.78} />
                    </>
                  ) : item.id === "insta-square" ? (
                    <>
                      <rect x="3" y="3" width="18" height="18" rx="2.5" fill="none" stroke={active ? "currentColor" : "var(--spectrum-pigment-character)"} strokeWidth="2" />
                      <rect x="6" y="6" width="12" height="7" rx="1.2" fill={active ? "currentColor" : "var(--spectrum-pigment-character)"} fillOpacity={active ? 0.85 : 0.65} />
                      <rect x="6" y="15" width="8" height="3" rx="1" fill={active ? "currentColor" : "var(--spectrum-pigment-draw)"} fillOpacity={active ? 0.75 : 0.75} />
                    </>
                  ) : (
                    <>
                      <rect x="2.5" y="3" width="19" height="8" rx="1.8" fill={active ? "currentColor" : "var(--spectrum-pigment-market)"} fillOpacity={active ? 0.88 : 0.78} />
                      <rect x="2.5" y="13" width="19" height="8" rx="1.8" fill={active ? "currentColor" : "var(--spectrum-pigment-3d)"} fillOpacity={active ? 0.68 : 0.72} />
                    </>
                  )}
                </svg>
                <span>{item.labelKo}</span>
                <span className={active ? "text-on-accent tabular-nums" : "text-fg-3 tabular-nums"}>{item.aspectLabel}</span>
              </button>
            );
          })}
        </div>

        <p role="status" data-testid="easy-comic-status" className="mt-3 text-xs leading-5 text-fg-2 [word-break:keep-all]">
          {statusMessage}
        </p>
      </header>

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_396px] lg:items-start">
        <div className="min-w-0 space-y-3">
          {/* 컷 스트립 관리 바 */}
          <div
            className="atelier-surface-card flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line px-3 py-2.5"
            aria-label="컷 순서 및 보기 조절"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-lg bg-raised px-2.5 py-1 text-xs font-semibold tabular-nums text-fg">
                {project.panels.length} / {format.maxPanels}컷
              </span>
              <button
                type="button"
                onClick={handleAddPanel}
                disabled={project.panels.length >= format.maxPanels}
                className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg transition-colors duration-150 hover:border-line-strong disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <Plus size={14} aria-hidden="true" />
                컷 추가
              </button>
              <button
                type="button"
                onClick={handleDuplicatePanel}
                disabled={project.panels.length >= format.maxPanels}
                className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-3 text-xs font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <CopyPlus size={14} aria-hidden="true" />
                복제
              </button>
              <button
                type="button"
                data-testid="easy-comic-split-vertical-btn"
                onClick={handleSplitVerticalPanel}
                disabled={project.panels.length >= format.maxPanels}
                className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line bg-panel px-3 text-xs font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <Rows3 size={14} aria-hidden="true" />
                세로 2분할
              </button>
              <button
                type="button"
                aria-label="선택한 컷 앞으로 이동"
                onClick={() => handleMovePanel(-1)}
                disabled={safeSelectedIndex === 0}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-panel text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <ChevronLeft size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="선택한 컷 뒤로 이동"
                onClick={() => handleMovePanel(1)}
                disabled={safeSelectedIndex >= project.panels.length - 1}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-panel text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <ChevronRight size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="선택한 컷 삭제"
                onClick={handleRemovePanel}
                disabled={project.panels.length <= 1}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-line bg-panel text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                <Trash2 size={15} aria-hidden="true" />
              </button>
            </div>

            <div className="inline-flex items-center gap-1" role="group" aria-label="미리보기 배치">
              <button
                type="button"
                aria-pressed={previewMode === "grid"}
                onClick={() => setPreviewMode("grid")}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  previewMode === "grid"
                    ? "border-accent bg-accent/15 text-accent"
                    : "border-line bg-panel text-fg-2 hover:text-fg"
                }`}
              >
                <LayoutGrid size={14} aria-hidden="true" />
                격자 보기
              </button>
              <button
                type="button"
                aria-pressed={previewMode === "vertical"}
                onClick={() => setPreviewMode("vertical")}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                  previewMode === "vertical"
                    ? "border-accent bg-accent/15 text-accent"
                    : "border-line bg-panel text-fg-2 hover:text-fg"
                }`}
              >
                <Rows3 size={14} aria-hidden="true" />
                세로 스크롤
              </button>
            </div>
          </div>

          <EasyComicPanelCanvas
            assetDataUrls={assetDataUrls}
            panels={project.panels}
            characters={project.characters}
            formatId={project.formatId}
            previewMode={previewMode}
            selectedIndex={safeSelectedIndex}
            onSelectPanel={setSelectedIndex}
            onNudgeBubble={handleNudgeBubble}
            qaPins={qaOverlay.pins}
            activeQaPinId={qaOverlay.activePinId}
            showCrop9x16Guide={qaOverlay.showCrop9x16Guide}
            onSelectQaPin={(pinId) => setQaOverlay((prev) => ({ ...prev, activePinId: pinId }))}
          />
        </div>

        <EasyComicInspector
          panel={selectedPanel}
          panelIndex={safeSelectedIndex}
          formatId={project.formatId}
          characters={project.characters}
          promptBundle={promptBundle}
          onUpdatePanel={handleUpdatePanel}
          onUpdateBubble={handleUpdateBubble}
          onReadabilityAutoFixNotice={(reasonKo) =>
            setStatusMessage(`${safeSelectedIndex + 1}번 컷 말풍선 위치를 다듬었어요. ${reasonKo}`)
          }
          activeQaPinId={qaOverlay.activePinId}
          onQaOverlayChange={setQaOverlay}
          onUpdateCastMember={handleUpdateCastMember}
          onSetCastCount={handleSetCastCount}
          onApplyEmotionDirection={handleApplyEmotionDirection}
          onUpdateCharacter={handleUpdateCharacter}
          onRegenerateLocalizedBubble={handleLocalizeBubble}
          onSaveCastCanon={handleSaveCastCanon}
          onLoadCastCanon={handleLoadCastCanon}
        />
      </div>
      </fieldset>
    </Container>
  );
}
