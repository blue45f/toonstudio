import {
  formatI18nTemplate,
  translateCurrentStaticSourceText,
  useBilingual,
} from "@/shared/lib/i18n-bilingual-copy";
import { creatorSub2StatusText } from "../status-i18n/studio-sub-extended-status-i18n";
import {
  BookOpen,
  ClipboardCheck,
  Compass,
  Download,
  FileUp,
  Languages,
  Layers,
  PackagePlus,
  PenTool,
  ScanSearch,
  Settings2,
  Sprout,
  Upload,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { SiteDisclosure } from "@/domains/legal/public/site-disclosure";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneHead } from "@/shared/components/scene/SceneHead";
import { useDocumentTitle } from "@/shared/seo/use-document-title";
import { Container } from "@/shared/components/section";

import { completeAutomaticFreeText } from "../workspace/server-ai-client";
import { SectionPicker } from "../publishing/SectionPicker";
import { SectionTabsFooter } from "../publishing/SectionTabs";
import { useSectionTabHash, type SectionTab } from "../publishing/section-tabs";
import {
  buildBetaFeedbackCsv,
  buildContinuityFactsCsv,
  buildLocalizationDialogueCsv,
  downloadEcosystemCsv,
  ECOSYSTEM_READER_GENRES,
  parseEcosystemGenreParam,
} from "./creator-ecosystem-csv";
import { CreatorEcosystemWorkbench } from "./CreatorEcosystemWorkbench";
import { CreatorMultiFormatAndRightsPanel } from "./CreatorMultiFormatAndRightsPanel";
import { EcosystemIllustrations, EcosystemPractice, EcosystemSampleWorks, EcosystemScenePacks } from "./EcosystemStarterPanels";
import { EcosystemVisualHeroStrip } from "./EcosystemVisualHeroStrip";
import { ReaderFeedbackSummaryPanel } from "./ReaderFeedbackSummaryPanel";

import {
  applySafePreflightFixes,
  createBetaReviewPackage,
  detectContinuityIssues,
  EMPTY_CREATOR_ECOSYSTEM_STATE,
  loadCreatorEcosystemState,
  parseBetaFeedbackPackage,
  parsePreflightDocument,
  runPreflight,
  saveCreatorEcosystemState,
  setDialogueTranslation,
  translationStatus,
  upsertDialogueSource,
  type CreatorEcosystemState,
  type PreflightDocument,
} from "./creator-ecosystem-model";

const ECOSYSTEM_SECTIONS = [
  { id: "ecosystem-samples", ko: "샘플 작품", en: "Sample works", icon: BookOpen },
  { id: "ecosystem-illustrations", ko: "샘플 그림", en: "Illustrations", icon: Layers },
  { id: "ecosystem-scene-packs", ko: "장면 팩", en: "Scene packs", icon: PackagePlus },
  { id: "ecosystem-practice", ko: "따라 하기", en: "Guided practice", icon: Compass },
  { id: "ecosystem-preflight", ko: "원고 검수", en: "Preflight", icon: ScanSearch },
  { id: "ecosystem-continuity", ko: "설정 변경", en: "Continuity", icon: ClipboardCheck },
  { id: "ecosystem-localization", ko: "번역 관리", en: "Localization", icon: Languages },
  { id: "ecosystem-beta", ko: "베타 독자", en: "Beta readers", icon: Users },
  { id: "ecosystem-process", ko: "제작 과정", en: "Process", icon: Upload },
  { id: "ecosystem-workbench", ko: "원고 작업대", en: "Workbench", icon: Wrench },
  { id: "ecosystem-read-create", ko: "보고 그리기", en: "Read to create", icon: PenTool },
] as const satisfies readonly { readonly id: string; readonly ko: string; readonly en: string; readonly icon: LucideIcon }[];

type EcosystemSectionId = (typeof ECOSYSTEM_SECTIONS)[number]["id"];

const ECOSYSTEM_SECTION_IDS: readonly EcosystemSectionId[] = ECOSYSTEM_SECTIONS.map((section) => section.id);
const ecosystemTabId = (id: EcosystemSectionId) => `ecosystem-tab-${id}`;

const INPUT = "min-h-11 w-full rounded-xl border border-line bg-panel px-3 py-2 text-sm text-fg outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/40";
const BUTTON = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-3 py-2 text-sm font-bold text-fg-2 transition-colors hover:bg-raised hover:text-fg disabled:opacity-50";
const PRIMARY = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-5 py-2 text-base font-bold text-on-accent transition-colors hover:bg-accent-2";
const CARD = "rounded-2xl border border-line bg-card p-4";

const PREFLIGHT_EXAMPLE = JSON.stringify({
  title: "  새 연재작  ",
  tags: ["로맨스", "학원", "로맨스"],
  pages: [
    { id: "episode-1", minimumTextPx: 15, missingAssets: ["title-font"], rightsBlocked: [], readingOrderComplete: false, approved: false },
    { id: "episode-2", minimumTextPx: 22, missingAssets: [], rightsBlocked: ["unknown-texture"], readingOrderComplete: true, approved: true },
  ],
}, null, 2);

const PREFLIGHT_FINDING_LABELS: Record<string, string> = {
  TITLE_REQUIRED: "작품 제목 누락",
  TAG_DUPLICATE: "중복 태그 정리 필요",
  TEXT_TOO_SMALL: "모바일 말풍선 글자 크기 점검",
  MISSING_ASSET: "누락 소재 확인 필요",
  RIGHTS_BLOCKED: "라이선스 · 권리 확인 필요",
  READING_ORDER: "읽기 순서 미완료",
  UNAPPROVED_PAGE: "페이지 검수 승인 대기",
};

const LOCALIZATION_STATUS_LABELS: Record<"missing" | "stale" | "draft" | "approved", string> = {
  missing: "미번역",
  stale: "원문 변경 · 재번역 필요",
  draft: "초안 저장됨",
  approved: "검토 승인됨",
};

function preflightFindingTitle(code: string): string {
  return PREFLIGHT_FINDING_LABELS[code] ?? "출고 전 확인 항목";
}

function downloadJson(name: string, value: unknown): void {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  globalThis.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

async function readJsonFile(file: File, maximum = 1_500_000): Promise<unknown> {
  if (!file.size || file.size > maximum) throw new Error(`JSON 파일은 ${Math.round(maximum / 1_000)}KB 이하여야 해요.`);
  return JSON.parse(await file.text()) as unknown;
}

/** 구역 이름은 고르는 단추가 이미 보여 준다. 제목은 화면 읽기에만 두고, 설명은 그림 귀퉁이 단추에 담는다. */
function SectionHeading({ title, description, active }: {
  readonly title: string;
  readonly description: string;
  readonly active: boolean;
}) {
  return (
    <>
      <h2 className="sr-only">{title}</h2>
      {active ? (
        <PageExtra>
          <p className="m-0 text-sm font-bold text-fg">{title}</p>
          <p className="m-0 text-sm leading-6 text-fg-2">{description}</p>
        </PageExtra>
      ) : null}
    </>
  );
}

export function CreatorEcosystemPage() {
  const bt = useBilingual("CreatorEcosystemPage");
  useDocumentTitle(bt("창작 생태계 작업대 · ToonStudio", "Creator ecosystem workbench · ToonStudio"));
  const [searchParams, setSearchParams] = useSearchParams();
  const readerGenre = parseEcosystemGenreParam(searchParams.get("genre"));
  const panelsRef = useRef<HTMLDivElement>(null);
  // 다른 화면에서 /studio/ecosystem#ecosystem-preflight 처럼 들어오면 그 탭을 열고, 열린 패널 영역 머리로 화면을 옮긴다.
  const { active, select } = useSectionTabHash(ECOSYSTEM_SECTION_IDS, "ecosystem-samples", () => {
    requestAnimationFrame(() => panelsRef.current?.scrollIntoView?.({ block: "start" }));
  });
  const [state, setState] = useState<CreatorEcosystemState>(() => {
    try { return loadCreatorEcosystemState(globalThis.localStorage); }
    catch { return structuredClone(EMPTY_CREATOR_ECOSYSTEM_STATE); }
  });
  const [notice, setNotice] = useState("");
  const [preflightSource, setPreflightSource] = useState(PREFLIGHT_EXAMPLE);
  const [preflightDocument, setPreflightDocument] = useState<PreflightDocument | null>(null);
  const [continuityDraft, setContinuityDraft] = useState({ episode: "1", entity: "주인공", field: "의상", value: "교복", transitionReason: "" });
  const [dialogueDraft, setDialogueDraft] = useState({ id: "line-1", source: "내일도 여기서 만날래?", locale: "en", translated: "" });
  const [aiBusy, setAiBusy] = useState(false);
  const translateAbortRef = useRef<AbortController | null>(null);
  const latestTranslationTarget = useRef({ state, draft: dialogueDraft });
  useLayoutEffect(() => {
    latestTranslationTarget.current = { state, draft: dialogueDraft };
  }, [state, dialogueDraft]);
  useEffect(() => () => { translateAbortRef.current?.abort(); translateAbortRef.current = null; }, []);
  const [betaTitle, setBetaTitle] = useState("새 연재작 1화");
  const [betaPages, setBetaPages] = useState("도입\n갈등\n반전\n마무리");
  const [processImages, setProcessImages] = useState<Array<{ label: string; dataUrl: string }>>([]);

  useEffect(() => {
    try { saveCreatorEcosystemState(globalThis.localStorage, state); }
    catch (error) { setNotice(error instanceof Error ? error.message : creatorSub2StatusText("studio.creatorSub2.status.ecosystem.page.saveRecordFailed", "기록을 저장하지 못했어요.")); }
  }, [state]);

  const selectReaderGenre = (nextGenre: string) => {
    const parsedGenre = parseEcosystemGenreParam(nextGenre);
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (parsedGenre === "로맨스") next.delete("genre");
      else next.set("genre", parsedGenre);
      return next;
    }, { replace: true });
  };

  const continuityIssues = detectContinuityIssues(state.continuityFacts);
  const findings = preflightDocument ? runPreflight(preflightDocument) : [];
  const readerPrompt = `${readerGenre} 작품에서 인상적인 감정 변화를 하나 고르고, 인물 두 명·장소 하나·소품 하나만 사용해 4컷으로 다시 구성해 보세요. 원작의 캐릭터·대사·고유 설정은 복제하지 않습니다.`;

  const togglePack = (id: string) => setState((current) => ({ ...current,
    installedScenePackIds: current.installedScenePackIds.includes(id)
      ? current.installedScenePackIds.filter((item) => item !== id)
      : [...current.installedScenePackIds, id],
  }));
  const toggleLessonStep = (lessonId: string, step: string) => setState((current) => {
    const completed = current.lessonSteps[lessonId] ?? [];
    return { ...current, lessonSteps: { ...current.lessonSteps,
      [lessonId]: completed.includes(step) ? completed.filter((item) => item !== step) : [...completed, step],
    } };
  });

  const runPreflightFromSource = () => {
    try {
      const parsed = parsePreflightDocument(JSON.parse(preflightSource));
      setPreflightDocument(parsed);
      setNotice("이 기기에서 점검을 마쳤어요. 분명한 공백과 중복만 자동으로 고치고, 권리·누락·승인 문제는 막아 둔 채로 남겨요.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "원고 점검 JSON을 확인하세요."); }
  };
  const applySafeFixes = () => {
    if (!preflightDocument) return;
    const fixed = applySafePreflightFixes(preflightDocument);
    setPreflightDocument(fixed);
    setPreflightSource(JSON.stringify(fixed, null, 2));
    setNotice("제목 공백과 중복 태그만 수정했어요. 창작 의도·권리·승인 상태는 자동 변경하지 않았어요.");
  };

  const addContinuityFact = () => {
    const episode = Number(continuityDraft.episode);
    if (!Number.isInteger(episode) || episode < 1 || !continuityDraft.entity.trim() || !continuityDraft.field.trim() || !continuityDraft.value.trim()) {
      setNotice("회차와 설정 필드를 확인하세요."); return;
    }
    setState((current) => ({ ...current, continuityFacts: [...current.continuityFacts, {
      id: crypto.randomUUID(), episode, entity: continuityDraft.entity.trim(), field: continuityDraft.field.trim(),
      value: continuityDraft.value.trim(), transitionReason: continuityDraft.transitionReason.trim(),
    }].slice(0, 500) }));
  };

  const saveDialogue = () => {
    if (!/^[A-Za-z0-9._:-]{1,160}$/u.test(dialogueDraft.id) || !dialogueDraft.source.trim()) {
      setNotice("대사 ID와 원문을 확인하세요."); return;
    }
    setState((current) => upsertDialogueSource(current, dialogueDraft.id, dialogueDraft.source));
  };
  const saveTranslation = (approved = false) => {
    if (!dialogueDraft.translated.trim() || !/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/u.test(dialogueDraft.locale)) {
      setNotice("번역 로케일과 번역문을 확인하세요."); return;
    }
    setState((current) => setDialogueTranslation(current, dialogueDraft.id, dialogueDraft.locale, dialogueDraft.translated, approved));
  };
  const suggestTranslation = async () => {
    if (!dialogueDraft.source.trim() || aiBusy) return;
    translateAbortRef.current?.abort();
    const controller = new AbortController();
    translateAbortRef.current = controller;
    const lockedId = dialogueDraft.id;
    const lockedLocale = dialogueDraft.locale;
    const lockedSource = dialogueDraft.source;
    const lockedTranslationText = dialogueDraft.translated;
    const lockedRow = state.dialogue.find((row) => row.id === lockedId);
    const findLockedRow = (candidate: CreatorEcosystemState) =>
      candidate.dialogue.find((row) => row.id === lockedId);
    const isLockedRowUnchanged = (row: typeof lockedRow) =>
      row?.sourceRevision === lockedRow?.sourceRevision &&
      row?.source === lockedRow?.source &&
      row?.translations[lockedLocale] === lockedRow?.translations[lockedLocale];
    const isLockedDraft = (draft: typeof dialogueDraft) =>
      draft.id === lockedId && draft.locale === lockedLocale && draft.source === lockedSource;
    const canSaveDraft = (row: typeof lockedRow) =>
      isLockedRowUnchanged(row) &&
      (!row || (row.source === lockedSource.trim().slice(0, 12_000) && !row.translations[lockedLocale]?.approved));
    setAiBusy(true);
    try {
      const result = await completeAutomaticFreeText(
        "You are a professional webtoon localizer. Return only the translated dialogue, without quotes or explanation.",
        `Target locale: ${lockedLocale}\nDialogue: ${lockedSource}`,
        controller.signal,
      );
      if (controller.signal.aborted || translateAbortRef.current !== controller) return;
      if (!result.ok) { setNotice(result.error); return; }
      const { state: latestState, draft: latestDraft } = latestTranslationTarget.current;
      const latestRow = findLockedRow(latestState);
      if (
        !isLockedRowUnchanged(latestRow) ||
        (latestDraft.id === lockedId && latestDraft.source !== lockedSource)
      ) {
        setNotice("번역을 요청한 뒤 원문 또는 저장된 번역이 바뀌어 제안을 적용하지 않았어요.");
        return;
      }
      if (isLockedDraft(latestDraft)) {
        if (latestDraft.translated !== lockedTranslationText) {
          setNotice("번역을 요청한 뒤 직접 편집한 번역문을 유지했어요.");
          return;
        }
        setDialogueDraft((draft) => isLockedDraft(draft) && draft.translated === lockedTranslationText
          ? { ...draft, translated: result.data.content }
          : draft);
        setNotice(creatorSub2StatusText("studio.creatorSub2.status.ecosystem.page.translationDraftNotice", { provider: result.data.provider, model: result.data.model }, "{provider} / {model} 제안을 검토용 초안으로만 불러왔어요. 승인 전에는 배포 데이터가 되지 않아요."));
        return;
      }
      if (!canSaveDraft(latestRow)) {
        setNotice("기존 원문과 승인 번역을 유지했어요.");
        return;
      }
      setState((current) => {
        const row = findLockedRow(current);
        if (!canSaveDraft(row)) return current;
        return setDialogueTranslation(
          row ? current : upsertDialogueSource(current, lockedId, lockedSource),
          lockedId,
          lockedLocale,
          result.data.content,
        );
      });
      setNotice(`${lockedId} (${lockedLocale}) 번역 초안을 원래 대사 행에 저장했어요. 현재 편집 중인 행은 덮어쓰지 않았어요.`);
    } finally {
      if (translateAbortRef.current === controller) {
        translateAbortRef.current = null;
        setAiBusy(false);
      }
    }
  };
  const cancelTranslationSuggest = () => {
    translateAbortRef.current?.abort();
    translateAbortRef.current = null;
    setAiBusy(false);
    setNotice("번역 초안 요청을 취소했어요.");
  };

  const exportBetaPackage = () => {
    try {
      const pack = createBetaReviewPackage(betaTitle, betaPages.split("\n").map((item) => item.trim()).filter(Boolean));
      downloadJson(`toonstudio-beta-${pack.packageId}.json`, pack);
      setNotice("텍스트와 페이지 이름만 포함한 베타 독자 패키지를 만들었어요. 원고 이미지 공개는 사용자가 별도로 결정해요.");
    } catch (error) { setNotice(error instanceof Error ? error.message : creatorSub2StatusText("studio.creatorSub2.status.ecosystem.page.betaPackageFailed", "베타 패키지를 만들지 못했어요.")); }
  };
  const importFeedback = async (file: File | undefined) => {
    if (!file) return;
    try {
      const feedback = parseBetaFeedbackPackage(await readJsonFile(file));
      setState((current) => ({ ...current, betaFeedback: [...current.betaFeedback, ...feedback.filter((entry) => !current.betaFeedback.some((item) => item.id === entry.id))].slice(0, 500) }));
      setNotice(`${feedback.length}개의 베타 독자 응답을 가져왔어요.`);
    } catch (error) { setNotice(error instanceof Error ? error.message : creatorSub2StatusText("studio.creatorSub2.status.ecosystem.page.feedbackLoadFailed", "피드백을 가져오지 못했어요.")); }
  };

  const addProcessImages = async (files: FileList | null) => {
    if (!files) return;
    const selected = Array.from(files).slice(0, Math.max(0, 4 - processImages.length));
    try {
      const added = await Promise.all(selected.map(async (file, index) => {
        if (!file.type.match(/^image\/(?:png|jpeg|webp)$/u) || file.size > 3_000_000) throw new Error("과정 이미지는 PNG·JPEG·WebP, 장당 3MB 이하여야 해요.");
        return { label: ["콘티", "선화", "채색", "완성"][processImages.length + index] ?? file.name.slice(0, 80), dataUrl: await new Promise<string>((resolve, reject) => {
          const reader = new FileReader(); reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error(creatorSub2StatusText("studio.creatorSub2.status.ecosystem.page.imageReadFailed", "이미지를 읽지 못했어요."))); reader.onerror = () => reject(reader.error ?? new Error(creatorSub2StatusText("studio.creatorSub2.status.ecosystem.page.imageReadFailed", "이미지를 읽지 못했어요."))); reader.readAsDataURL(file);
        }) };
      }));
      setProcessImages((current) => [...current, ...added].slice(0, 4));
    } catch (error) { setNotice(error instanceof Error ? error.message : creatorSub2StatusText("studio.creatorSub2.status.ecosystem.page.processImageReadFailed", "과정 이미지를 읽지 못했어요.")); }
  };

  return (
    <Container size="wide" className="break-keep pb-24 pt-4 sm:py-8">
      <SceneHead
        scene="minitown"
        size="strip"
        title={bt("창작 생태계", "Creator ecosystem")}
        action={{ label: bt("만들기 시작", "Start creating"), icon: PenTool, to: "/studio/templates" }}
        moreLabel={bt("더보기", "More")}
        more={[
          { label: bt("받은 원고 보기", "Open a review file"), icon: FileUp, to: "/studio/ecosystem/viewer" },
          { label: bt("학습실", "Learn"), icon: BookOpen, to: "/learn" },
          { label: bt("작가 성장", "Creator growth"), icon: Sprout, to: "/studio/growth-ip" },
          { label: bt("AI 설정", "AI settings"), icon: Settings2, to: "/settings/ai" },
        ]}
      />
      <PageExtra>
        <p className="m-0 text-sm leading-6 text-fg-2">{bt(
          "샘플을 고르고, 장면을 짜고, 검수와 번역, 독자 반응까지 여기서 챙겨요. 모든 기록은 이 브라우저에 저장돼요.",
          "Pick a sample, build scenes, then handle checks, translation, and reader feedback here. Everything is saved in this browser.",
        )}</p>
        <p className="m-0 text-sm leading-6 text-fg-2">{bt(
          "AI는 자동 무료 풀을 먼저 써요. 무료 한도가 끝나거나 요청이 막힐 때만 AI 설정의 개인 무료 연결로 넘어가요.",
          "AI uses the shared free pool first. Your own free connection in AI settings is used only when that pool is unavailable.",
        )}</p>
      </PageExtra>
      <EcosystemVisualHeroStrip />
      <SectionPicker
        label={bt("작업대 바로가기", "Jump to a workbench section")}
        pickLabel={bt("구역 고르기", "Choose a section")}
        tabs={ECOSYSTEM_SECTIONS.map((section): SectionTab<EcosystemSectionId> => ({ id: section.id, label: bt(section.ko, section.en), icon: section.icon }))}
        active={active}
        onSelect={select}
        tabId={ecosystemTabId}
        panelId={(id) => id}
      />
      <p className={notice ? "mt-3 rounded-xl border border-line bg-card px-4 py-3 text-sm leading-6 text-fg" : "sr-only"} role="status">{notice}</p>

      {/* 11개 구역을 모두 그려 두고 선택한 구역만 보인다(hidden) — 구역을 오가도 쓰던 입력 초안이 사라지지 않는다. */}
      <div ref={panelsRef} className="scroll-mt-[calc(var(--site-header-sticky-offset,5rem)+4.5rem)]">

      <section id="ecosystem-samples" role="tabpanel" aria-labelledby={ecosystemTabId("ecosystem-samples")} hidden={active !== "ecosystem-samples"} className="mt-4 scroll-mt-24"><SectionHeading active={active === "ecosystem-samples"} title={translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "완성형 샘플 작품")} description={translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "자체 제작한 이야기 구조와 장면 조합이에요. 원작 복제가 아닌 편집 가능한 연습 출발점으로 사용해요.")} />
        <EcosystemSampleWorks
          installed={state.installedScenePackIds}
          onAdd={(work) => {
            setState((current) => ({ ...current, installedScenePackIds: [...new Set([...current.installedScenePackIds, ...work.scenePackIds])] }));
            setNotice(`${work.title}에 필요한 장면 팩을 작업대에 추가했어요.`);
          }}
        />
      </section>

      <section id="ecosystem-illustrations" role="tabpanel" aria-labelledby={ecosystemTabId("ecosystem-illustrations")} hidden={active !== "ecosystem-illustrations"} className="mt-4 scroll-mt-24">
        <SectionHeading
          active={active === "ecosystem-illustrations"}
          title={translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "검수 완료 샘플 일러스트")}
          description={translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "재사용 소재라기보다 한 장면의 분위기·원근·광원 예시로 가치가 큰 결과물을 샘플 작품으로 큐레이션했어요. 모두 1152×2048 원본 전체를 검수한 ToonStudio 1차 AI 생성 이미지이며, 같은 원본을 마켓 배경으로도 사용할 수 있어요.")}
        />
        <EcosystemIllustrations />
      </section>

      <section id="ecosystem-scene-packs" role="tabpanel" aria-labelledby={ecosystemTabId("ecosystem-scene-packs")} hidden={active !== "ecosystem-scene-packs"} className="mt-4 scroll-mt-24"><SectionHeading active={active === "ecosystem-scene-packs"} title={translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "장면·연기·배경 팩")} description={translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "낱개 소재 수가 아니라 바로 수정 가능한 장면 목적, 카메라, 포즈, 표정, 소품을 묶어서 제공해요.")} />
        <EcosystemScenePacks installed={state.installedScenePackIds} onToggle={togglePack} />
      </section>

      <section id="ecosystem-practice" role="tabpanel" aria-labelledby={ecosystemTabId("ecosystem-practice")} hidden={active !== "ecosystem-practice"} className="mt-4 scroll-mt-24"><SectionHeading active={active === "ecosystem-practice"} title={translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "실제 완료를 기준으로 하는 안내형 실습")} description={translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "화면을 읽었다고 끝내지 않고 저장·내보내기·재검사까지 체크해요.")} />
        <EcosystemPractice progress={state.lessonSteps} onToggle={toggleLessonStep} />
      </section>

      <section id="ecosystem-preflight" role="tabpanel" aria-labelledby={ecosystemTabId("ecosystem-preflight")} hidden={active !== "ecosystem-preflight"} className="mt-4 scroll-mt-24"><SectionHeading active={active === "ecosystem-preflight"} title={translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "검수 → 위치 → 안전 수정 → 재검사")} description={translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "형식 오류와 편집 제안을 구분해요. 제목 공백·태그 중복만 자동 수정하고 소재 누락·권리·승인 문제는 그대로 막아요.")} />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={PRIMARY} onClick={runPreflightFromSource}><ClipboardCheck size={18} aria-hidden /> {translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "점검")}</button>
          <button type="button" className={BUTTON} onClick={applySafeFixes} disabled={!preflightDocument}>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "안전 수정 적용")}</button>
          <MoreMenu
            label={bt("검수 더보기", "More check actions")}
            items={[
              { label: bt("검증 예제 불러오기", "Load the example"), icon: FileUp, onSelect: () => setPreflightSource(PREFLIGHT_EXAMPLE) },
              { label: bt("수정본 받기", "Download the fixed file"), icon: Download, disabled: !preflightDocument, onSelect: () => { if (preflightDocument) downloadJson("toonstudio-preflight-fixed.json", preflightDocument); } },
            ]}
          />
        </div>
        <div className="mt-4">
          <h3 className="sr-only">{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "점검 결과")}</h3>
          {!findings.length ? <p className="mt-3 text-sm text-fg-3">{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "점검을 실행하거나 현재 오류가 없어요.")}</p> : <ul className="mt-3 grid gap-2">{findings.map((finding, index) => <li key={`${finding.code}-${index}`} className={`rounded-lg border p-3 text-xs ${finding.severity === "error" ? "border-bad/40 bg-bad/10" : "border-warn/40 bg-warn/10"}`}><strong>{preflightFindingTitle(finding.code)}</strong><p className="mt-1">{finding.message}</p><details className="mt-1.5 text-fg-3"><summary className="flex min-h-11 cursor-pointer select-none items-center hover:text-fg-2">{bt("기술 상세 보기", "Technical details")}</summary><code className="mt-1 block break-all text-fg-3">{finding.code} · {finding.path}</code></details></li>)}</ul>}
        </div>
        <SiteDisclosure className="mt-4" title={bt("검수할 원고 자료", "Manuscript data")}>
          <p className="mb-2 text-xs leading-5 text-fg-2 [word-break:keep-all]">
            {bt(
              "스튜디오에서 내보낸 원고 점검 JSON을 붙여 넣거나, 위 검수 더보기에서 예제를 불러와 바로 시험해 볼 수 있어요.",
              "Paste an exported manuscript JSON, or load the sample from More check actions to try it right away.",
            )}
          </p>
          <label className="grid gap-2 text-sm font-bold text-fg">{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "원고 점검 JSON")}<textarea className={`${INPUT} min-h-72 font-mono text-xs`} value={preflightSource} onChange={(event) => setPreflightSource(event.target.value)} /></label>
        </SiteDisclosure>
        <SiteDisclosure className="mt-3" title={bt("연재처별 분할과 권리", "Formats and rights")} badge={<span className="text-sm font-semibold tabular-nums text-fg-2">4</span>}>
          <CreatorMultiFormatAndRightsPanel
            sourceJson={preflightSource}
            onReplaceSourceJson={(nextJson) => setPreflightSource(nextJson)}
            onStatusNotice={(msg) => setNotice(msg)}
          />
        </SiteDisclosure>
      </section>

      <section id="ecosystem-continuity" role="tabpanel" aria-labelledby={ecosystemTabId("ecosystem-continuity")} hidden={active !== "ecosystem-continuity"} className="mt-4 scroll-mt-24"><SectionHeading active={active === "ecosystem-continuity"} title={translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "회차별 설정 변경 영향")} description={translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "캐릭터·의상·소품·장소 값을 회차 순서로 비교하고, 설명 없는 변경만 경고해요.")} />
        <div className="grid gap-4 lg:grid-cols-[0.8fr_1.2fr]">
          <div className={`${CARD} grid gap-3`}>
            <label className="grid gap-1 text-xs font-bold text-fg-2 [word-break:keep-all]">
              <span>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "회차")}</span>
              <input className={INPUT} inputMode="numeric" value={continuityDraft.episode} onChange={(event) => setContinuityDraft((current) => ({ ...current, episode: event.target.value }))} placeholder={bt("회차 번호 (예: 1)", "Episode number (e.g. 1)")} />
            </label>
            <label className="grid gap-1 text-xs font-bold text-fg-2 [word-break:keep-all]">
              <span>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "대상")}</span>
              <input className={INPUT} value={continuityDraft.entity} onChange={(event) => setContinuityDraft((current) => ({ ...current, entity: event.target.value }))} placeholder={bt("인물·소품·장소 (예: 주인공)", "Character, prop, or place")} />
            </label>
            <label className="grid gap-1 text-xs font-bold text-fg-2 [word-break:keep-all]">
              <span>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "설정 필드")}</span>
              <input className={INPUT} value={continuityDraft.field} onChange={(event) => setContinuityDraft((current) => ({ ...current, field: event.target.value }))} placeholder={bt("바뀌는 항목 (예: 의상, 머리색)", "Tracked attribute (e.g. outfit)")} />
            </label>
            <label className="grid gap-1 text-xs font-bold text-fg-2 [word-break:keep-all]">
              <span>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "값")}</span>
              <input className={INPUT} value={continuityDraft.value} onChange={(event) => setContinuityDraft((current) => ({ ...current, value: event.target.value }))} placeholder={bt("해당 회차의 상태 (예: 교복)", "State in this episode (e.g. uniform)")} />
            </label>
            <label className="grid gap-1 text-xs font-bold text-fg-2 [word-break:keep-all]">
              <span>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "변경 이유")}</span>
              <textarea className={INPUT} value={continuityDraft.transitionReason} onChange={(event) => setContinuityDraft((current) => ({ ...current, transitionReason: event.target.value }))} placeholder={translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "변경 이유가 있으면 입력")} />
            </label>
            <div className="flex flex-wrap gap-2"><button type="button" className={BUTTON} onClick={addContinuityFact}>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "설정 기록 추가")}</button><button type="button" className={BUTTON} disabled={!state.continuityFacts.length} onClick={() => downloadEcosystemCsv("toonstudio-ecosystem-continuity.csv", buildContinuityFactsCsv(state.continuityFacts, continuityIssues))}><Download size={15} /> {bt("설정 기록 CSV", "Continuity CSV")}</button></div>
          </div>
          <div className={CARD}><div className="max-h-64 overflow-auto"><table className="w-full text-left text-xs"><thead><tr className="text-fg-3"><th>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "회차")}</th><th>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "대상")}</th><th>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "필드")}</th><th>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "값")}</th><th>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "설명")}</th></tr></thead><tbody>{state.continuityFacts.map((fact) => <tr key={fact.id} className="border-t border-line"><td className="py-2">{fact.episode}</td><td>{fact.entity}</td><td>{fact.field}</td><td>{fact.value}</td><td>{fact.transitionReason || "—"}</td></tr>)}</tbody></table></div>{continuityIssues.length ? <ul className="mt-3 grid gap-2">{continuityIssues.map((issue) => <li key={`${issue.previousId}-${issue.currentId}`} className="rounded-lg border border-warn/40 bg-warn/10 p-2 text-xs">{issue.message}</li>)}</ul> : <p className="mt-3 text-xs text-good">{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "설명 없는 설정 충돌이 없어요.")}</p>}</div>
        </div>
      </section>

      <section id="ecosystem-localization" role="tabpanel" aria-labelledby={ecosystemTabId("ecosystem-localization")} hidden={active !== "ecosystem-localization"} className="mt-4 scroll-mt-24"><SectionHeading active={active === "ecosystem-localization"} title={translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "원문·번역·승인·오래된 번역 관리")} description={bt("원문이 바뀌면 기존 번역을 오래된 상태로 표시해요. 번역을 요청하면 원문과 대상 로케일을 통합 AI 설정의 경로로 보내요. 검토 승인 전에는 배포에 쓰지 않아요.", "Changing the source marks existing translations as stale. A translation request sends the source text and target locale through your AI settings. Translations stay out of releases until you approve them.")} />
        <div className="grid gap-4 lg:grid-cols-2">
          <div className={`${CARD} grid gap-3`}>
            <label className="grid gap-1 text-xs font-bold text-fg-2 [word-break:keep-all]">
              <span>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "대사 ID")}</span>
              <input className={INPUT} value={dialogueDraft.id} onChange={(event) => setDialogueDraft((current) => ({ ...current, id: event.target.value }))} placeholder={bt("대사 번호 (예: line-1)", "Line number (e.g. line-1)")} />
            </label>
            <label className="grid gap-1 text-xs font-bold text-fg-2 [word-break:keep-all]">
              <span>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "원문")}</span>
              <textarea className={INPUT} value={dialogueDraft.source} onChange={(event) => setDialogueDraft((current) => ({ ...current, source: event.target.value }))} placeholder={bt("번역할 원래 대사를 입력해 주세요", "Enter the original dialogue")} />
            </label>
            <div className="grid gap-2 sm:grid-cols-[8.5rem_1fr]">
              <label className="grid gap-1 text-xs font-bold text-fg-2 [word-break:keep-all]">
                <span>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "번역 로케일")}</span>
                <input className={INPUT} value={dialogueDraft.locale} onChange={(event) => setDialogueDraft((current) => ({ ...current, locale: event.target.value }))} placeholder={bt("번역 언어 (예: en)", "Language (e.g. en)")} />
              </label>
              <label className="grid gap-1 text-xs font-bold text-fg-2 [word-break:keep-all]">
                <span>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "번역문")}</span>
                <textarea className={INPUT} value={dialogueDraft.translated} onChange={(event) => setDialogueDraft((current) => ({ ...current, translated: event.target.value }))} placeholder={bt("번역된 대사를 입력하거나 AI 초안을 불러오세요", "Enter translation or draft with AI")} />
              </label>
            </div>
            <div className="flex flex-wrap gap-2"><button type="button" className={BUTTON} onClick={saveDialogue}>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "원문 저장")}</button><button type="button" className={BUTTON} onClick={() => void suggestTranslation()} disabled={aiBusy}>{aiBusy ? translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "제안 중…") : translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "내 AI로 번역 초안")}</button>{aiBusy ? <button type="button" data-testid="ecosystem-translate-cancel-btn" className={BUTTON} onClick={cancelTranslationSuggest}>{bt("취소", "Cancel")}</button> : null}<button type="button" className={BUTTON} onClick={() => saveTranslation(false)}>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "초안 저장")}</button><button type="button" className={`${BUTTON} border-good/40 text-good`} onClick={() => saveTranslation(true)}>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "검토 승인")}</button><button type="button" className={BUTTON} disabled={!state.dialogue.length} onClick={() => downloadEcosystemCsv("toonstudio-ecosystem-localization.csv", buildLocalizationDialogueCsv(state.dialogue, dialogueDraft.locale))}><Download size={15} /> {bt("번역 대사표 CSV", "Dialogue CSV")}</button></div>
          </div>
          <div className={CARD}><table className="w-full text-left text-xs"><thead><tr className="text-fg-3"><th>ID</th><th>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "원문")}</th><th>{dialogueDraft.locale}</th><th>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "상태")}</th></tr></thead><tbody>{state.dialogue.map((row) => { const status = translationStatus(row, dialogueDraft.locale); return <tr key={row.id} className="border-t border-line"><td className="py-2">{row.id}</td><td className="max-w-40 truncate">{row.source}</td><td className="max-w-40 truncate">{row.translations[dialogueDraft.locale]?.text ?? "—"}</td><td className={status === "approved" ? "text-good" : status === "stale" ? "text-warn" : "text-fg-3"}>{LOCALIZATION_STATUS_LABELS[status]}</td></tr>; })}</tbody></table></div>
        </div>
      </section>

      <section id="ecosystem-beta" role="tabpanel" aria-labelledby={ecosystemTabId("ecosystem-beta")} hidden={active !== "ecosystem-beta"} className="mt-4 scroll-mt-24"><SectionHeading active={active === "ecosystem-beta"} title={translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "제작자 검토와 독자 반응을 분리")} description={translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "이해도·가독성·다음 장면 기대를 묻는 가벼운 오프라인 패키지를 내보내고 응답을 다시 가져와요.")} />
        <div className="grid gap-4 lg:grid-cols-2">
          <div className={`${CARD} grid gap-3`}>
            <label className="grid gap-1 text-xs font-bold text-fg-2 [word-break:keep-all]">
              <span>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "베타 패키지 작품명")}</span>
              <input className={INPUT} value={betaTitle} onChange={(event) => setBetaTitle(event.target.value)} placeholder={bt("예: 새 연재작 1화", "e.g. Episode 1")} />
            </label>
            <label className="grid gap-1 text-xs font-bold text-fg-2 [word-break:keep-all]">
              <span>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "페이지 이름 목록")}</span>
              <textarea className={`${INPUT} min-h-32`} value={betaPages} onChange={(event) => setBetaPages(event.target.value)} placeholder={bt("한 줄에 한 페이지씩 적어 주세요", "One page name per line")} />
            </label>
            <div className="flex flex-wrap gap-2"><button type="button" className={BUTTON} onClick={exportBetaPackage}><Download size={15} /> {translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "검토 패키지")}</button><label className={`${BUTTON} cursor-pointer`}><Upload size={15} /> {translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "응답 가져오기")}<input className="sr-only" type="file" accept="application/json" onChange={(event) => void importFeedback(event.target.files?.[0])} /></label><button type="button" className={BUTTON} disabled={!state.betaFeedback.length} onClick={() => downloadEcosystemCsv("toonstudio-ecosystem-beta-feedback.csv", buildBetaFeedbackCsv(state.betaFeedback))}><Download size={15} /> {bt("베타 응답 CSV", "Beta feedback CSV")}</button></div>
          </div>
          <div className={CARD}><h3 className="font-bold text-fg">{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "누적 응답 ")}{state.betaFeedback.length}</h3>{state.betaFeedback.length ? <ul className="mt-3 grid max-h-56 gap-2 overflow-auto">{state.betaFeedback.map((feedback) => <li key={feedback.id} className="rounded-lg border border-line p-2 text-xs"><strong>{feedback.pageId}</strong> {translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "· 이해 ")}{feedback.clarity}{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "/5 · 가독성 ")}{feedback.readability}{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "/5 · 기대 ")}{feedback.curiosity}/5<p className="mt-1 text-fg-3">{feedback.comment || translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "의견 없음")}</p></li>)}</ul> : <p className="mt-2 text-sm text-fg-3">{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "아직 가져온 응답이 없어요.")}</p>}</div>
        </div>
        <ReaderFeedbackSummaryPanel />
      </section>

      <section id="ecosystem-process" role="tabpanel" aria-labelledby={ecosystemTabId("ecosystem-process")} hidden={active !== "ecosystem-process"} className="mt-4 scroll-mt-24"><SectionHeading active={active === "ecosystem-process"} title={translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "완성 이미지에서 제작 방법으로")} description={translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "콘티·선화·채색·완성 단계를 사용자 선택으로 묶어 포트폴리오 패키지로 내보내요. 원본 공개 여부는 작가가 결정해요.")} />
        <div className={CARD}><label className={`${BUTTON} cursor-pointer`}><Upload size={15} /> {translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "과정 이미지 추가")}<input className="sr-only" type="file" multiple accept="image/png,image/jpeg,image/webp" onChange={(event) => void addProcessImages(event.target.files)} /></label><div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{processImages.map((image, index) => <figure key={`${image.label}-${index}`} className="overflow-hidden rounded-xl border border-line bg-panel"><img src={image.dataUrl} alt={formatI18nTemplate(translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "{v0} 단계"), { v0: String(image.label) })} className="aspect-[3/4] w-full object-cover" /><figcaption className="p-2 text-xs font-bold text-fg">{image.label}</figcaption></figure>)}</div><button type="button" className={`${BUTTON} mt-4`} disabled={!processImages.length} onClick={() => downloadJson("toonstudio-process-gallery.json", { kind: "toonstudio-process-gallery", version: 1, exportedAt: new Date().toISOString(), credit: "사용자 제공 이미지", stages: processImages })}><Download size={15} /> {translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "과정 패키지 내보내기")}</button></div>
      </section>

      <section id="ecosystem-workbench" role="tabpanel" aria-labelledby={ecosystemTabId("ecosystem-workbench")} hidden={active !== "ecosystem-workbench"} className="mt-4 scroll-mt-24">
        <h2 id="ecosystem-detailed-workbench-heading" className="sr-only">{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "상세 제작 워크벤치")}</h2>
        <CreatorEcosystemWorkbench active={active === "ecosystem-workbench"} />
      </section>

      <section id="ecosystem-read-create" role="tabpanel" aria-labelledby={ecosystemTabId("ecosystem-read-create")} hidden={active !== "ecosystem-read-create"} className="mb-12 mt-4 scroll-mt-24"><SectionHeading active={active === "ecosystem-read-create"} title={translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "감상에서 창작 연습으로 연결")} description={translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "특정 작품을 복제하지 않고 장르에서 관찰한 감정·구도 원리를 자체 장면으로 다시 연습해요.")} />
        <div className={CARD}><label className="grid max-w-xs gap-1 text-sm font-bold text-fg">{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "관심 장르")}<select className={INPUT} value={readerGenre} onChange={(event) => selectReaderGenre(event.target.value)}>{ECOSYSTEM_READER_GENRES.map((genre) => <option key={genre}>{genre}</option>)}</select></label><blockquote className="mt-4 border-l-2 border-accent pl-4 text-sm leading-7 text-fg-2">{readerPrompt}</blockquote><div className="mt-4 flex flex-wrap gap-2"><Link to="/explore" className={BUTTON}>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "작품 탐색")}</Link><Link to="/learn" className={BUTTON}>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "관련 학습")}</Link><Link to="/studio/templates" className={`${BUTTON} bg-accent text-on-accent`}>{translateCurrentStaticSourceText("domains.creator.ecosystem.CreatorEcosystemPage", "ko", "자체 예제로 제작 시작")}</Link></div></div>
      </section>
        <SectionTabsFooter
          label={bt("이전·다음 구역", "Previous and next section")}
          tabs={ECOSYSTEM_SECTIONS.map((section) => ({ id: section.id, label: bt(section.ko, section.en) }))}
          active={active}
          onSelect={select}
          previousLabel={bt("이전", "Previous")}
          nextLabel={bt("다음", "Next")}
          className="mb-12"
        />
      </div>
    </Container>
  );
}
