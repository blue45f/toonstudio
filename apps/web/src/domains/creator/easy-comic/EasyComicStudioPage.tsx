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
  Trash2,
  Wand2,
} from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";

import { Container } from "@/shared/components/section";
import Link from "@/shared/navigation/router-link";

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
  createStarterEasyComicProject,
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
import { getEasyComicVfxPreset } from "./easy-comic-vfx";

export function EasyComicStudioPage() {
  const [project, setProject] = useState<EasyComicProject>(() => createStarterEasyComicProject("four-cut-grid"));
  const [premiseInput, setPremiseInput] = useState(
    "마감 10분 전 단골 카페에서 영감이 번쩍 떠오른 순간",
  );
  const [genre, setGenre] = useState<EasyComicGenreId>("daily");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [previewMode, setPreviewMode] = useState<"grid" | "vertical">("grid");
  const [exportingPng, setExportingPng] = useState(false);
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
      const blob = await renderComicStripPngBlob(project);
      const ext = blob.type.includes("png") ? "png" : "svg";
      downloadBlob(blob, `${project.id}.${ext}`);
      setStatusMessage(`세로 웹툰 이미지(${ext.toUpperCase()})를 이 기기에 저장했어요.`);
    } catch {
      setStatusMessage("이미지 변환 중 문제가 생겨 JSON으로 먼저 저장해 주세요.");
    } finally {
      setExportingPng(false);
    }
  };

  const handleDownloadJson = () => {
    const json = exportEasyComicJson(project);
    downloadBlob(new Blob([json], { type: "application/json;charset=utf-8" }), `${project.id}.json`);
    setStatusMessage("프로젝트 JSON 파일을 저장했어요.");
  };

  return (
    <Container size="wide" className="overflow-x-clip py-5 sm:py-8">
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
              그림을 직접 그리지 않아도 한 줄 이야기와 클릭 프리셋만으로 3분 만에 웹툰을 완성할 수 있어요.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="저장 및 확장 연결">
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
              onClick={handleDownloadJson}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-line bg-panel px-3.5 text-xs font-semibold text-fg transition-colors duration-150 hover:border-line-strong hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
            >
              <FileJson size={15} aria-hidden="true" />
              JSON 저장
            </button>
            <Link
              href="/studio/motion-webtoon"
              data-testid="easy-comic-open-motion-link"
              onClick={() => stageEasyComicMotionSeed(project)}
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
              onChange={(event) => setPremiseInput(event.target.value)}
              placeholder="예: 비 오는 정류장에서 우산을 나눠 쓰다 첫사랑을 만난 이야기"
              className="min-h-11 w-full rounded-xl border border-line bg-panel px-3.5 text-sm text-fg placeholder:text-fg-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
          </label>
          <label className="min-w-0">
            <span className="sr-only">장르 선택</span>
            <select
              aria-label="스토리 장르"
              value={genre}
              onChange={(event) => setGenre(event.target.value as EasyComicGenreId)}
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

        {/* 포맷 4종 전환 탭 */}
        <div className="fx-swipe-snap-rail mt-3.5 min-w-0 max-w-full items-center gap-2 pb-0.5 pr-6" role="group" aria-label="웹툰 포맷 선택">
          {EASY_COMIC_FORMATS.map((item) => {
            const active = project.formatId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                data-testid={`easy-comic-format-${item.id}`}
                onClick={() => handleSelectFormat(item.id)}
                className={`ink-frame inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all] ${
                  active
                    ? "!border-accent bg-accent text-on-accent"
                    : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg"
                }`}
              >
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
            panels={project.panels}
            characters={project.characters}
            formatId={project.formatId}
            previewMode={previewMode}
            selectedIndex={safeSelectedIndex}
            onSelectPanel={setSelectedIndex}
            onNudgeBubble={handleNudgeBubble}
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
          onUpdateCastMember={handleUpdateCastMember}
          onSetCastCount={handleSetCastCount}
          onApplyEmotionDirection={handleApplyEmotionDirection}
          onUpdateCharacter={handleUpdateCharacter}
          onRegenerateLocalizedBubble={handleLocalizeBubble}
          onSaveCastCanon={handleSaveCastCanon}
          onLoadCastCanon={handleLoadCastCanon}
        />
      </div>
    </Container>
  );
}
