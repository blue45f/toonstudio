/**
 * 쉬운 웹툰 제작실 (/studio/easy-comic) — 그림을 그리지 못해도
 * 한 줄 아이디어와 클릭 프리셋만으로 3분 만에 웹툰을 조립하고 내보내는 초보자 제작 공간.
 */

import { FolderOpen, Share } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { Container } from "@/shared/components/section";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { SceneEmpty } from "@/domains/community/public/SceneEmpty";
import { useApp } from "@/shared/lib/store";
import { preferredScrollBehavior } from "@/shared/lib/preferred-scroll-behavior";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { resolveJosa } from "@/shared/lib/resolve-josa";
import { captureStudioComicAuthScope, studioComicAuthScopeIsCurrent } from "../ai/studio-comic-auth-scope";
import { createEasyComicLibraryController, type EasyComicLibraryController, type EasyComicLibrarySnapshot } from "./easy-comic-project-controller";
import type { EasyComicLibraryStorage } from "./easy-comic-project-library";
import { EasyComicLibraryToolbar } from "./EasyComicLibraryToolbar";
import { EasyComicExportSheet } from "./EasyComicExportSheet";
import { hasEasyComicDialogueOverflow } from "./easy-comic-svg-renderer";
import { EasyComicStoryForm } from "./EasyComicStoryForm";
import { useEasyComicSaveNotice } from "./use-easy-comic-save-notice";
import { WorkbenchSheet } from "../studio-shell/WorkbenchSheet";
import { EasyComicProjectControls } from "./EasyComicProjectControls";
import { useEasyComicProject } from "./use-easy-comic-project";
import { easyComicFailureMessage } from "./easy-comic-project-model";
import type { EasyComicArtworkAsset } from "./easy-comic-artwork-assets";

import { downloadBlob } from "../export/studio-export";
import {
  getEasyComicFormat,
  type EasyComicCharacter,
  type EasyComicFormatId,
  type EasyComicPanel,
  type EasyComicProject,
} from "./easy-comic-catalog";
import { addComicPanel, assembleStoryToComic, buildEasyComicPromptBundle, buildPromoHandoffUrl, buildProStudioHandoffUrl, duplicateComicPanel, exportEasyComicJson, moveComicPanel, recommendEmotionDirection, removeComicPanel, renderComicStripPngBlob, switchProjectFormat, updateComicCharacter } from "./easy-comic-director";
import { applyTranslatedComicDialogue, loadSavedEasyComicCast, saveEasyComicCastToCanon, splitComicPanelVertically, type EasyComicTranslatedLine, type EasyComicTranslationReceipt } from "./easy-comic-localization-and-cast-lock";
import { EasyComicDialogueTranslator } from "./EasyComicDialogueTranslator";
import { EasyComicInspector } from "./EasyComicInspector";
import { EasyComicPanelCanvas } from "./EasyComicPanelCanvas";
import { EasyComicPanelToolbar } from "./EasyComicPanelToolbar";
import { EasyComicVisualHeroStrip } from "./EasyComicVisualHeroStrip";
import { useEasyComicCutRehearsal } from "./use-easy-comic-cut-rehearsal";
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
  const [libraryOpen, setLibraryOpen] = useState(false);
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
  if (state.phase !== "ready") return <Container size="wide" className="space-y-4 py-5 sm:py-8">
    <SceneHead scene="panel" size="strip" title={bt("쉬운 만화", "Easy comic")} />
    {state.phase === "loading" ? <p role="status" className="text-center text-sm text-fg-2">{bt("여는 중…", "Opening…")}</p>
      : <SceneEmpty scene="lost" role="alert" text={bt("작품을 읽지 못했어요. 저장본은 그대로예요.", "Could not read your work. The saved copy is unchanged.")}
          action={{ label: bt("다시 불러오기", "Retry loading"), onSelect: () => void controller.retryLoad() }} />}
  </Container>;
  if (loadingAssets || assetError) return <Container size="wide" className="space-y-4 py-5 sm:py-8">
    <SceneHead scene="panel" size="strip" title={bt("쉬운 만화", "Easy comic")}
      more={[{ label: bt("작품 보관함", "Work library"), icon: FolderOpen, opensPanel: true, onSelect: () => setLibraryOpen(true) }]} />
    {loadingAssets ? <p role="status" className="text-center text-sm text-fg-2">{bt("그림을 여는 중…", "Opening artwork…")}</p>
      : <SceneEmpty scene="lost" role="alert" text={bt("그림을 읽지 못했어요. 원본은 그대로예요.", "Could not read the artwork. The original is unchanged.")}
          action={{ label: bt("그림 다시 읽기", "Retry artwork"), onSelect: retryAssets }} />}
    <WorkbenchSheet title={bt("작품 보관함", "Work library")} open={libraryOpen} onClose={() => setLibraryOpen(false)}>
      <EasyComicLibraryToolbar controller={controller} state={state} externalBusy={loadingAssets} />
    </WorkbenchSheet>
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
  // 인계한 그림이 돌아온 컷이 있으면 그 컷을 바로 펼친다.
  const [editing, setEditing] = useState(panelId !== null && project.panels.some(panel => panel.id === panelId));
  const [sheet, setSheet] = useState<"library" | "export" | null>(null);
  const { status: saveStatus, errorText: saveError } = useEasyComicSaveNotice(library);
  const [previewMode, setPreviewMode] = useState<"grid" | "vertical">(() => getEasyComicFormat(project.formatId).defaultPreviewMode);
  const [exportingPng, setExportingPng] = useState(false);
  const [qaOverlay, setQaOverlay] = useState<EasyComicQaCanvasOverlay>({ pins: [], activePinId: null, showCrop9x16Guide: false });
  const [statusMessage, setStatusMessage] = useState("컷을 누르면 고칠 수 있어요");

  const format = getEasyComicFormat(project.formatId);
  const safeSelectedIndex = Math.min(selectedIndex, Math.max(0, project.panels.length - 1));
  const { rehearsing, rehearsalPulse, toggleCutRehearsal } = useEasyComicCutRehearsal(project.panels, safeSelectedIndex, setStatusMessage);
  const selectedPanel = project.panels[safeSelectedIndex] ?? project.panels[0]!;

  const promptBundle = useMemo(
    () => project.promptBundle ?? buildEasyComicPromptBundle(project),
    [project],
  );
  const promoUrl = useMemo(() => buildPromoHandoffUrl(project), [project]);
  const proStudioUrl = useMemo(() => buildProStudioHandoffUrl(project), [project]);

  const canvasHost = useRef<HTMLDivElement>(null);
  // 좁은 화면에서는 아래 판이 화면 반을 덮는다. 고르는 컷을 남은 위쪽으로 올린다.
  useEffect(() => {
    if (!editing || typeof window.matchMedia !== "function" || !window.matchMedia("(max-width: 1023px)").matches) return;
    canvasHost.current?.querySelectorAll("article")[selectedIndex]?.scrollIntoView?.({ block: "start", behavior: preferredScrollBehavior() });
  }, [editing, selectedIndex]);
  const openPanel = (index: number) => {
    setSelectedIndex(index);
    setEditing(true);
  };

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
    setEditing(false);
    setStatusMessage(`'${next.title}' ${next.panels.length}컷을 자동으로 완성했어요.`);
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

  const handleApplyTranslation = (lines: readonly EasyComicTranslatedLine[]): EasyComicTranslationReceipt => {
    // 번역을 기다리는 동안 원고가 바뀔 수 있어, 화면이 들고 있던 원고가 아니라 지금 원고에 넣는다.
    const next = applyTranslatedComicDialogue(controller.getSnapshot().project, lines);
    if (next.replaced.length > 0) setProject(next.project);
    // 보관 중이거나 화면을 떠났으면 편집기가 변경을 받지 않는다. 실제로 들어간 컷만 바뀌었다고 알린다.
    const saved = controller.getSnapshot().project.panels;
    const landed = (cut: number) => saved[cut - 1]?.bubble.text === next.project.panels[cut - 1]?.bubble.text;
    return { replaced: next.replaced.filter(landed), truncated: next.truncated.filter(landed) };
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
      setStatusMessage(resolveJosa`${format.labelKo}은(는) 최대 ${format.maxPanels}컷까지 추가할 수 있어요.`);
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
    if (hasEasyComicDialogueOverflow(project)) {
      setStatusMessage(bt("대사가 말풍선에 다 들어가지 않아요. 줄바꿈을 줄이거나 컷을 나눠 주세요.", "Some dialogue does not fit. Reduce line breaks or split the panel."));
      return;
    }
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
    if (hasEasyComicDialogueOverflow(project)) {
      setStatusMessage(bt("대사가 말풍선에 다 들어가지 않아요. 줄바꿈을 줄이거나 컷을 나눠 주세요.", "Some dialogue does not fit. Reduce line breaks or split the panel."));
      return;
    }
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
  const locked = library.switching || sharing || handoffBusy;
  return (
    <Container size="wide" className="overflow-x-clip py-5 sm:py-8">
      <SceneHead scene="panel" size="strip" title={bt("쉬운 만화", "Easy comic")} moreLabel={bt("더보기", "More")} more={[
        { label: bt("내보내기", "Export"), icon: Share, opensPanel: true, onSelect: () => setSheet("export") },
        { label: bt("작품 보관함", "Work library"), icon: FolderOpen, opensPanel: true, onSelect: () => setSheet("library") },
      ]} />
      <EasyComicVisualHeroStrip formatId={project.formatId} genre={genre} panelCount={project.panels.length} maxPanels={format.maxPanels} />
      <WorkbenchSheet title={bt("작품 보관함", "Work library")} open={sheet === "library"} onClose={() => setSheet(null)}>
        <EasyComicLibraryToolbar controller={controller} state={library} externalBusy={sharing || handoffBusy} />
      </WorkbenchSheet>
      <EasyComicExportSheet open={sheet === "export"} onClose={() => setSheet(null)} project={project} assetDataUrls={assetDataUrls}
        controller={controller} exportingPng={exportingPng} sharing={sharing} locked={locked} status={statusMessage}
        promoUrl={promoUrl} proStudioUrl={proStudioUrl} onStatus={setStatusMessage}
        onPng={() => void handleDownloadPng()} onJson={() => void handleDownloadJson()} onShare={() => void handleShareToBoard()} />
      <fieldset disabled={locked} className="m-0 min-w-0 space-y-4 border-0 p-0">
        <EasyComicStoryForm premise={premiseInput} genre={genre} formatId={project.formatId} onSubmit={handleAssembleStory} onFormat={handleSelectFormat}
          onPremise={(premise) => setProject(previous => ({ ...previous, premise }))} onGenre={(next) => setProject(previous => ({ ...previous, genre: next }))} />
        {saveError && sheet === null ? <p role="alert" className="mx-auto max-w-3xl rounded-xl border border-line bg-panel p-3 text-sm text-fg">{saveError}</p> : null}
        {artworkNotice !== null && <p role="status" className="text-sm text-fg-2">{artworkNotice
          ? bt("그림을 원본 컷에 적용하고 저장했어요.", "Artwork applied to the original panel and saved.")
          : bt("원본 컷과 적용 기록은 저장했어요. 전송 목록 갱신은 완료하지 못했어요.", "The panel and receipt were saved, but the transfer queue was not updated.")}</p>}
        <div className="flex flex-wrap items-center justify-center gap-x-3 text-sm text-fg-2">
          <p role="status" data-testid="easy-comic-status" className="m-0">{statusMessage}</p>
          <p role="status" className={library.revision === null && !library.dirty && !library.saving && !library.error ? "sr-only" : "m-0 text-xs"}>{saveStatus}</p>
        </div>
      <div className={editing ? "grid grid-cols-1 gap-5 max-lg:pb-[52dvh] lg:grid-cols-[minmax(0,1fr)_396px] lg:items-start" : "mx-auto max-w-3xl"}>
        <div ref={canvasHost} className="min-w-0 space-y-3 [&_article]:scroll-mt-20">
          <EasyComicProjectControls controller={controller} state={library} editing={editing} selectedPanelId={selectedPanel.id}
            assetDataUrls={assetDataUrls} onBusyChange={setHandoffBusy} onArtworkApplied={onArtworkApplied} locked={sharing} />
          <EasyComicPanelToolbar
            editing={editing}
            panelCount={project.panels.length}
            maxPanels={format.maxPanels}
            safeSelectedIndex={safeSelectedIndex}
            rehearsing={rehearsing}
            rehearsalPulse={rehearsalPulse}
            previewMode={previewMode}
            canUndo={library.canUndo}
            canRedo={library.canRedo}
            onUndo={controller.undo}
            onRedo={controller.redo}
            onToggleCutRehearsal={toggleCutRehearsal}
            onAddPanel={handleAddPanel}
            onDuplicatePanel={handleDuplicatePanel}
            onSplitVerticalPanel={handleSplitVerticalPanel}
            onMovePanel={handleMovePanel}
            onRemovePanel={handleRemovePanel}
            onSelectPreviewMode={setPreviewMode}
          />

          <EasyComicPanelCanvas
            assetDataUrls={assetDataUrls}
            panels={project.panels}
            characters={project.characters}
            formatId={project.formatId}
            previewMode={previewMode}
            selectedIndex={safeSelectedIndex}
            editing={editing}
            onSelectPanel={openPanel}
            onNudgeBubble={handleNudgeBubble}
            qaPins={editing ? qaOverlay.pins : []}
            activeQaPinId={qaOverlay.activePinId}
            showCrop9x16Guide={editing && qaOverlay.showCrop9x16Guide}
            onSelectQaPin={(pinId) => setQaOverlay((prev) => ({ ...prev, activePinId: pinId }))}
          />
        </div>

        {editing ? <EasyComicInspector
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
          dialogueTools={<EasyComicDialogueTranslator panels={project.panels} selectedIndex={safeSelectedIndex} onApply={handleApplyTranslation} />}
          onSaveCastCanon={handleSaveCastCanon}
          onLoadCastCanon={handleLoadCastCanon}
          onClose={() => setEditing(false)}
        /> : null}
      </div>
      </fieldset>
    </Container>
  );
}
