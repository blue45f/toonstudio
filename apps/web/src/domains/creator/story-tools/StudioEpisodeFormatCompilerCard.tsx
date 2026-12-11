import { Copy, Download, RefreshCw, ShieldCheck, ListChecks, UserCheck } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { copyText } from "@/shared/lib/copy-text";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  compileManuscriptToEpisodePlan,
  EPISODE_READING_FORMATS,
  rerollAllEpisodePanels,
  rerollSingleEpisodePanel,
  WEBTOON_GENRE_TREND_TAGS,
  type CharacterIdentityAnchor,
  type CompiledEpisodeStoryboardPlan,
  type EpisodeReadingFormatId,
  type LocationIdentityAnchor,
  type ManuscriptInputKind,
  type WebtoonGenreTrendId,
} from "./episode-storyboard-format-compiler";
import { STORY_TOOL_CONTROL_CLASS } from "./StudioStoryToolFields";

export interface StudioEpisodeFormatCompilerCardProps {
  readonly disabled?: boolean;
  readonly seedManuscript?: string;
}

const DEFAULT_MANUSCRIPT = [
  "비 내리는 자정, 서하가 봉인된 시계탑 문을 밀고 들어선다.",
  "서하: \"10년 전 그날 밤으로 시계가 되감기고 있어.\"",
  "계단 위 어둠 속에서 태현이 푸른 검집을 쥔 채 내려다본다.",
  "태현: \"이번 회차에서도 같은 선택을 할 셈이야?\"",
  "시계추 아래 금이 간 회중시계가 번쩍이며 바닥이 갈라진다.",
  "서하: \"아니, 이번엔 결말의 주인을 바꿀 거야.\"",
].join("\n");

function downloadMarkdown(content: string, filename: string): void {
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  globalThis.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/**
 * 원고·웹소설 → 5종 포맷 컷 콘티 컴파일러 · 캐릭터 얼굴/의상 고정 · 크레딧 보호 게이트 · 컷별 리롤 워크벤치.
 */
export function StudioEpisodeFormatCompilerCard({
  disabled = false,
  seedManuscript,
}: StudioEpisodeFormatCompilerCardProps) {
  const bt = useBilingual("StudioEpisodeFormatCompilerCard");
  const uid = useId();
  const [inputKind, setInputKind] = useState<ManuscriptInputKind>("novel-prose");
  const [formatId, setFormatId] = useState<EpisodeReadingFormatId>("vertical-webtoon");
  const [genreId, setGenreId] = useState<WebtoonGenreTrendId>("regression-fantasy");
  const [panelCount, setPanelCount] = useState<number>(6);
  const [manuscript, setManuscript] = useState<string>(seedManuscript?.trim() || DEFAULT_MANUSCRIPT);
  const [charName, setCharName] = useState("서하");
  const [charAppearance, setCharAppearance] = useState("흑발 단발, 호박색 눈동자, 왼쪽 눈 밑 점");
  const [charOutfit, setCharOutfit] = useState("짙은 네이비 트렌치코트와 은색 회중시계 체인");
  const [locationName, setLocationName] = useState("봉인된 시계탑 내부");
  const [locationAtmosphere, setLocationAtmosphere] = useState("푸른 달빛 스테인드글라스와 톱니바퀴 안개");
  const [autoGenerateImages, setAutoGenerateImages] = useState(false);
  const [enableFallbackModel, setEnableFallbackModel] = useState(true);
  const [overridePlan, setOverridePlan] = useState<{
    readonly key: string;
    readonly plan: CompiledEpisodeStoryboardPlan;
  } | null>(null);
  const [notice, setNotice] = useState("");

  const characters: readonly CharacterIdentityAnchor[] = useMemo(
    () =>
      charName.trim()
        ? [
            {
              id: "lead-char",
              name: charName.trim(),
              appearanceLock: charAppearance.trim() || "기본 외형 유지",
              outfitLock: charOutfit.trim() || "기본 의상 유지",
              copyScope: "face-and-outfit-only",
            },
          ]
        : [],
    [charAppearance, charName, charOutfit],
  );

  const locations: readonly LocationIdentityAnchor[] = useMemo(
    () =>
      locationName.trim()
        ? [
            {
              id: "main-loc",
              name: locationName.trim(),
              atmosphereLock: locationAtmosphere.trim() || "기본 공간 톤 유지",
            },
          ]
        : [],
    [locationAtmosphere, locationName],
  );

  const baseKey = JSON.stringify([
    manuscript,
    inputKind,
    formatId,
    genreId,
    panelCount,
    characters,
    locations,
    autoGenerateImages,
    enableFallbackModel,
  ]);

  const basePlan = useMemo(
    () =>
      compileManuscriptToEpisodePlan({
        manuscript,
        inputKind,
        formatId,
        genreId,
        requestedPanelCount: panelCount,
        characters,
        locations,
        policy: {
          autoGenerateImages,
          enableFallbackModel,
          primaryModelLabel: "기본 고해상도 작화 모델",
          fallbackModelLabel: "고속 안정화 대체 모델",
        },
      }),
    [
      autoGenerateImages,
      characters,
      enableFallbackModel,
      formatId,
      genreId,
      inputKind,
      locations,
      manuscript,
      panelCount,
    ],
  );

  const activePlan = overridePlan?.key === baseKey ? overridePlan.plan : basePlan;
  const outlineBtn = buttonClass({
    variant: "outline",
    className: "h-auto min-h-11 whitespace-normal px-3 py-2 text-xs",
  });

  const handleSingleReroll = (panelNumber: number) => {
    const next = rerollSingleEpisodePanel(activePlan, panelNumber);
    setOverridePlan({ key: baseKey, plan: next });
    setNotice(bt(`${panelNumber}컷 연출 시드만 새로 뽑았어요(대사와 캐릭터 시트는 그대로 유지).`, `Rerolled panel ${panelNumber} seed while keeping dialogue and character locks.`));
  };

  const handleWholePageReroll = () => {
    const next = rerollAllEpisodePanels(activePlan);
    setOverridePlan({ key: baseKey, plan: next });
    setNotice(bt("전체 컷 연출 시드를 일괄 재추첨했어요.", "Rerolled all panel variation seeds."));
  };

  const handleCopyMarkdown = async () => {
    const ok = await copyText(activePlan.compiledMarkdown);
    setNotice(
      ok
        ? bt("컴파일된 컷 콘티 마크다운을 클립보드에 복사했어요.", "Copied compiled storyboard Markdown.")
        : bt("클립보드 복사에 실패했어요. 파일 저장을 이용해 주세요.", "Could not copy to clipboard; use file download."),
    );
  };

  return (
    <details
      className="rounded-2xl border border-line bg-card p-4 sm:p-5 [word-break:keep-all]"
      data-testid="episode-format-compiler-card"
    >
      <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2 text-base font-bold text-fg">
        <span className="inline-flex items-center gap-2">
          <ListChecks size={17} aria-hidden="true" />
          {bt(
            "원고·소설 → 5종 포맷 컷 콘티 컴파일러 (인물 고정 · 크레딧 보호 · 리롤)",
            "Manuscript-to-Panel 5-Format Compiler (Character Lock · Credit Gate · Reroll)",
          )}
        </span>
        <span className="text-xs font-semibold text-fg-2 tabular-nums">
          {bt(`완독 예측 ${activePlan.forecast.predictedCompletionScore}점 · 후킹 ${activePlan.forecast.cliffhangerPullScore}점`, `Completion ${activePlan.forecast.predictedCompletionScore} · Hook ${activePlan.forecast.cliffhangerPullScore}`)}
        </span>
      </summary>

      <div className="mt-4 space-y-4 border-t border-line pt-4">
        {seedManuscript?.trim() ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-panel px-3 py-2 text-xs text-fg-2">
            <span>{bt("방금 생성한 집필 초안을 콘티 원고로 바로 불러올 수 있어요.", "Load the current writing draft directly into the panel compiler.")}</span>
            <button
              type="button"
              disabled={disabled}
              className={outlineBtn}
              onClick={() => {
                setManuscript(seedManuscript.trim());
                setOverridePlan(null);
                setNotice(bt("집필 초안을 콘티 원고 입력란으로 가져왔어요.", "Loaded the current writing draft."));
              }}
            >
              {bt("현재 집필 결과 가져오기", "Use current draft")}
            </button>
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block space-y-1 text-xs font-semibold text-fg" htmlFor={`${uid}-kind`}>
            <span>{bt("입력 원고 유형", "Manuscript type")}</span>
            <select
              id={`${uid}-kind`}
              disabled={disabled}
              className={STORY_TOOL_CONTROL_CLASS}
              value={inputKind}
              onChange={(event) => setInputKind(event.target.value as ManuscriptInputKind)}
            >
              <option value="novel-prose">{bt("웹소설 산문", "Web novel prose")}</option>
              <option value="synopsis">{bt("회차 시놉시스", "Episode synopsis")}</option>
              <option value="dialogue-script">{bt("대본·텍스트 콘티", "Dialogue script")}</option>
            </select>
          </label>

          <label className="block space-y-1 text-xs font-semibold text-fg" htmlFor={`${uid}-format`}>
            <span>{bt("표현 포맷 선택 (5종)", "Reading & layout format")}</span>
            <select
              id={`${uid}-format`}
              disabled={disabled}
              className={STORY_TOOL_CONTROL_CLASS}
              value={formatId}
              onChange={(event) => setFormatId(event.target.value as EpisodeReadingFormatId)}
            >
              {EPISODE_READING_FORMATS.map((fmt) => (
                <option key={fmt.id} value={fmt.id}>
                  {fmt.labelKo}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1 text-xs font-semibold text-fg" htmlFor={`${uid}-genre`}>
            <span>{bt("웹툰 장르 트렌드 태그", "Genre trend preset")}</span>
            <select
              id={`${uid}-genre`}
              disabled={disabled}
              className={STORY_TOOL_CONTROL_CLASS}
              value={genreId}
              onChange={(event) => setGenreId(event.target.value as WebtoonGenreTrendId)}
            >
              {WEBTOON_GENRE_TREND_TAGS.map((genre) => (
                <option key={genre.id} value={genre.id}>
                  {genre.labelKo}
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1 text-xs font-semibold text-fg" htmlFor={`${uid}-cuts`}>
            <span>{bt("분할 패널 분량", "Target panel count")}</span>
            <select
              id={`${uid}-cuts`}
              disabled={disabled || formatId === "four-cut-strip"}
              className={STORY_TOOL_CONTROL_CLASS}
              value={formatId === "four-cut-strip" ? 4 : panelCount}
              onChange={(event) => setPanelCount(Number(event.target.value))}
            >
              {[3, 4, 6, 8, 10, 12].map((count) => (
                <option key={count} value={count}>
                  {count}컷
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid gap-3 rounded-xl border border-line bg-panel p-3 sm:grid-cols-2">
          <div className="space-y-2">
            <p className="inline-flex items-center gap-1.5 text-xs font-bold text-fg">
              <UserCheck size={14} aria-hidden="true" />
              {bt("캐릭터 얼굴·의상 고정 시트 (포즈·배경 비복사)", "Character face & outfit lock (pose-free)")}
            </p>
            <input
              type="text"
              aria-label={bt("고정 캐릭터 이름", "Locked character name")}
              disabled={disabled}
              value={charName}
              maxLength={40}
              className={STORY_TOOL_CONTROL_CLASS}
              onChange={(event) => setCharName(event.target.value)}
            />
            <input
              type="text"
              aria-label={bt("캐릭터 얼굴·이목구비 특징", "Character facial features")}
              disabled={disabled}
              value={charAppearance}
              maxLength={140}
              className={STORY_TOOL_CONTROL_CLASS}
              onChange={(event) => setCharAppearance(event.target.value)}
            />
            <input
              type="text"
              aria-label={bt("캐릭터 고정 복장", "Character outfit lock")}
              disabled={disabled}
              value={charOutfit}
              maxLength={140}
              className={STORY_TOOL_CONTROL_CLASS}
              onChange={(event) => setCharOutfit(event.target.value)}
            />
          </div>

          <div className="space-y-2">
            <p className="inline-flex items-center gap-1.5 text-xs font-bold text-fg">
              <ShieldCheck size={14} aria-hidden="true" />
              {bt("장소 시트 & 크레딧 안전 생성 정책", "Location lock & credit-safe generation policy")}
            </p>
            <input
              type="text"
              aria-label={bt("고정 장소 이름", "Location sheet name")}
              disabled={disabled}
              value={locationName}
              maxLength={60}
              className={STORY_TOOL_CONTROL_CLASS}
              onChange={(event) => setLocationName(event.target.value)}
            />
            <input
              type="text"
              aria-label={bt("장소 조명·분위기 설정", "Location lighting & mood")}
              disabled={disabled}
              value={locationAtmosphere}
              maxLength={140}
              className={STORY_TOOL_CONTROL_CLASS}
              onChange={(event) => setLocationAtmosphere(event.target.value)}
            />
            <label className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-card px-3 text-xs text-fg">
              <input
                type="checkbox" className="size-5 shrink-0"
                checked={enableFallbackModel}
                disabled={disabled}
                onChange={(event) => setEnableFallbackModel(event.target.checked)}
              />
              <span>{bt("생성 오류 시 대체 모델 자동 전환(Fallback ON)", "Use fallback image model on provider failure")}</span>
            </label>
            <label className="flex min-h-11 items-center gap-2 rounded-xl border border-line bg-card px-3 text-xs text-fg">
              <input
                type="checkbox" className="size-5 shrink-0"
                checked={autoGenerateImages}
                disabled={disabled}
                onChange={(event) => setAutoGenerateImages(event.target.checked)}
              />
              <span>{bt("자동 이미지 생성 허용 (끄면 대사·프롬프트 검수 전 크레딧 소모 방지)", "Automatically generate images (off protects credits until prompt review)")}</span>
            </label>
          </div>
        </div>

        <label className="block space-y-1.5 text-xs font-semibold text-fg" htmlFor={`${uid}-manuscript`}>
          <span>{bt("분할할 웹소설·시놉시스·대본 원문", "Source manuscript or chapter prose")}</span>
          <textarea
            id={`${uid}-manuscript`}
            rows={4}
            maxLength={6000}
            disabled={disabled}
            value={manuscript}
            className={STORY_TOOL_CONTROL_CLASS}
            onChange={(event) => setManuscript(event.target.value)}
          />
        </label>

        <div className="grid gap-2 rounded-xl border border-line bg-panel p-3 sm:grid-cols-3">
          <div>
            <span className="block text-xs text-fg-2">{bt("예상 완독·흥행 지수", "Predicted completion")}</span>
            <strong className="text-base text-fg tabular-nums" data-testid="compiler-completion-score">
              {activePlan.forecast.predictedCompletionScore}점
            </strong>
          </div>
          <div>
            <span className="block text-xs text-fg-2">{bt("엔딩 클리프행어 견인력", "Cliffhanger pull")}</span>
            <strong className="text-base text-fg tabular-nums" data-testid="compiler-cliffhanger-score">
              {activePlan.forecast.cliffhangerPullScore}점
            </strong>
          </div>
          <div>
            <span className="block text-xs text-fg-2">{bt("수동 게이트 절약 크레딧(추정)", "Estimated credits guarded")}</span>
            <strong className="text-base text-fg tabular-nums">
              ≈{activePlan.forecast.estimatedCreditsSavedByManualGate}cr
            </strong>
          </div>
          <p className="text-xs text-fg-2 sm:col-span-3">{activePlan.forecast.pacingVerdictKo}</p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong className="text-sm text-fg">
            {bt(`분할된 컷 콘티 (${activePlan.panels.length}컷 · ${activePlan.readingDirection})`, `Compiled panels (${activePlan.panels.length} · ${activePlan.readingDirection})`)}
          </strong>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="reroll-all-panels-btn"
              disabled={disabled || !activePlan.panels.some((panel) => !panel.isBlank)}
              className={outlineBtn}
              onClick={handleWholePageReroll}
            >
              <RefreshCw size={14} aria-hidden="true" />
              {bt("전체 페이지 리롤", "Reroll whole page")}
            </button>
            <button
              type="button"
              data-testid="copy-compiled-storyboard-btn"
              disabled={disabled}
              className={outlineBtn}
              onClick={() => void handleCopyMarkdown()}
            >
              <Copy size={14} aria-hidden="true" />
              {bt("콘티 마크다운 복사", "Copy Markdown")}
            </button>
            <button
              type="button"
              data-testid="download-compiled-storyboard-btn"
              disabled={disabled}
              className={outlineBtn}
              onClick={() => downloadMarkdown(activePlan.compiledMarkdown, `toonstudio-storyboard-${activePlan.formatId}.md`)}
            >
              <Download size={14} aria-hidden="true" />
              {bt("콘티 .md 저장", "Download .md")}
            </button>
          </div>
        </div>

        <ol className="grid gap-2.5 sm:grid-cols-2" aria-label={bt("컴파일된 컷 목록", "Compiled panel list")}>
          {activePlan.panels.map((panel) => panel.isBlank ? (
            <li key={panel.panelNumber} data-testid={`compiled-panel-card-${panel.panelNumber}`}
              className="rounded-xl border border-dashed border-line bg-panel p-3 text-xs text-fg-2">
              <strong className="text-fg">[컷 {panel.panelNumber}] {panel.beatRoleKo}</strong>
              <p className="mt-2">{bt("빈 컷 · 원문에 다음 장면을 한 줄로 추가해 주세요.", "Empty panel · Add the next scene on a new manuscript line.")}</p>
            </li>
          ) : (
            <li
              key={panel.panelNumber}
              data-testid={`compiled-panel-card-${panel.panelNumber}`}
              className="flex flex-col justify-between gap-2 rounded-xl border border-line bg-panel p-3 text-xs"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <strong className="text-fg">
                    [컷 {panel.panelNumber}] {panel.beatRoleKo} · {panel.shotCode}
                  </strong>
                  <span className="text-fg-2 tabular-nums">
                    #{panel.variationSeed}
                    {panel.rerollRevision > 0 ? ` (리롤 ${panel.rerollRevision})` : ""}
                  </span>
                </div>
                <p className="leading-relaxed text-fg-2">{panel.visualPromptKo}</p>
                <div className="font-medium text-fg">
                  말풍선(총 {panel.balloonCharCount}자{panel.balloonWithinMobileLimit ? "" : " · 분할 권장"})
                  <p className="whitespace-pre-line">{panel.dialogueLineKo}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 text-fg-2">
                <span className="tabular-nums">
                  거터 {panel.gutterAfterPx}px{panel.slantAngleDeg > 0 ? ` · 사선 ${panel.slantAngleDeg}°` : ""}
                </span>
                <button
                  type="button"
                  data-testid={`reroll-panel-btn-${panel.panelNumber}`}
                  disabled={disabled}
                  className={outlineBtn}
                  onClick={() => handleSingleReroll(panel.panelNumber)}
                >
                  <RefreshCw size={13} aria-hidden="true" />
                  {bt("이 컷만 리롤", "Reroll cut")}
                </button>
              </div>
            </li>
          ))}
        </ol>

        {notice ? (
          <p role="status" aria-live="polite" className="text-xs text-fg-2">
            {notice}
          </p>
        ) : null}
      </div>
    </details>
  );
}
