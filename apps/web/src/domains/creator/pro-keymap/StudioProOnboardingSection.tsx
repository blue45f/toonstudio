/**
 * 웹툰 현업 작가·종사자 온보딩 UI 섹션 (`StudioActionFxLabPanel` · `StudioQuickStartPanel` 공용).
 *
 * - 1) ToonStudio 기본 / 클립스튜디오(CSP) 호환 / 포토샵(PS) 호환 단축키 스킨 전환 + 실시간 충돌 검증
 * - 2) 7단계 실무 공정 흐름도 & 4대 직군(글/콘티 · 3D배경 · 선화/채색 · PD/감독) 핵심 진입 액션
 * - 3) 개발 용어 → 웹툰 현업 용어 1:1 번역 사전 검색
 * - 4) .psd / .skp 왕복 체크리스트 + .psb(64비트 커널 준비)·.clip 안내
 * - Web Storage 0건 · 모든 버튼·서머리 min-h-11 · Calm Atelier 토큰 전용
 */

import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  FileCheck2,
  Keyboard,
  Search,
  Users,
  Workflow,
} from "lucide-react";
import { useId, useMemo, useState, type ReactElement } from "react";

import {
  defaultStudioShortcuts,
  type StudioShortcutActionId,
} from "../studio-app-settings";
import {
  STUDIO_KEYMAP_SKIN_PRESETS,
  applyKeymapSkinToShortcuts,
  detectBestMatchingKeymapSkin,
  dispatchKeymapPresetChangeEvent,
  getKeymapSkinPreset,
  type KeymapSkinId,
} from "./studio-keymap-presets";
import {
  FORMAT_INTERCHANGE_BRIDGES,
  ROUNDTRIP_CHECKLIST_ITEMS,
  WEBTOON_PIPELINE_STAGES,
  WEBTOON_PRO_ROLE_GUIDES,
  evaluateRoundtripChecklistProgress,
  getWebtoonProRoleGuide,
  translateDevTermToWebtoonPro,
  type GlossaryCategory,
  type RoundtripFormatGroup,
  type WebtoonProRoleId,
} from "./webtoon-pro-glossary";
import { StudioProVisualPipelineWidget } from "./StudioProVisualPipelineWidget";

export type ProOnboardingTabId = "keymap" | "workflow" | "glossary" | "roundtrip";

export interface StudioProOnboardingSectionProps {
  readonly variant?: "full" | "compact";
  readonly currentShortcuts?: Partial<Record<StudioShortcutActionId, string>>;
  readonly onApplyShortcuts?: (
    shortcuts: Readonly<Record<StudioShortcutActionId, string>>,
    skinId: KeymapSkinId,
  ) => void;
  readonly onNavigateAction?: (
    actionKind: "montage" | "directing-fx" | "keymap" | "roundtrip" | "animatic",
  ) => void;
  readonly defaultExpanded?: boolean;
  readonly initialTab?: ProOnboardingTabId;
  readonly className?: string;
}

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-1 focus-visible:ring-offset-canvas";
const CHIP_BTN = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-line bg-card px-3 py-2 text-xs font-semibold text-fg transition-colors motion-reduce:transition-none hover:border-line-strong hover:bg-raised ${FOCUS_RING} [word-break:keep-all]`;
const CHIP_ACTIVE = `inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-accent bg-accent-soft px-3 py-2 text-xs font-semibold text-accent transition-colors motion-reduce:transition-none ${FOCUS_RING} [word-break:keep-all]`;

export function StudioProOnboardingSection({
  variant = "full",
  currentShortcuts,
  onApplyShortcuts,
  onNavigateAction,
  defaultExpanded = false,
  initialTab = "keymap",
  className = "",
}: StudioProOnboardingSectionProps): ReactElement {
  const titleId = useId();
  const glossaryInputId = useId();
  const roundtripIdPrefix = useId();
  const baseShortcuts = useMemo(
    () => currentShortcuts ?? defaultStudioShortcuts(),
    [currentShortcuts],
  );

  const [activeTab, setActiveTab] = useState<ProOnboardingTabId>(initialTab);
  const [selectedSkinId, setSelectedSkinId] = useState<KeymapSkinId>(() =>
    detectBestMatchingKeymapSkin(baseShortcuts),
  );
  const [activeShortcuts, setActiveShortcuts] = useState<
    Readonly<Record<StudioShortcutActionId, string>>
  >(() => applyKeymapSkinToShortcuts(detectBestMatchingKeymapSkin(baseShortcuts), baseShortcuts).shortcuts);

  const [selectedRoleId, setSelectedRoleId] = useState<WebtoonProRoleId>("ink-color-assistant");
  const [glossaryQuery, setGlossaryQuery] = useState<string>("");
  const [glossaryCategory, setGlossaryCategory] = useState<GlossaryCategory | "all">("all");
  const [checkedChecklistIds, setCheckedChecklistIds] = useState<readonly string[]>([]);
  const [activeRoundtripGroup, setActiveRoundtripGroup] =
    useState<RoundtripFormatGroup>("psd-roundtrip");
  const [statusMessage, setStatusMessage] = useState<string>("");

  const appliedSummary = useMemo(
    () => applyKeymapSkinToShortcuts(selectedSkinId, activeShortcuts),
    [selectedSkinId, activeShortcuts],
  );
  const selectedSkin = getKeymapSkinPreset(selectedSkinId);
  const selectedRole = getWebtoonProRoleGuide(selectedRoleId);

  const glossaryMatches = useMemo(
    () => translateDevTermToWebtoonPro(glossaryQuery, glossaryCategory),
    [glossaryQuery, glossaryCategory],
  );

  const psdProgress = useMemo(
    () => evaluateRoundtripChecklistProgress("psd-roundtrip", checkedChecklistIds),
    [checkedChecklistIds],
  );
  const skpProgress = useMemo(
    () => evaluateRoundtripChecklistProgress("skp-roundtrip", checkedChecklistIds),
    [checkedChecklistIds],
  );

  const handleSelectSkin = (skinId: KeymapSkinId): void => {
    const result = applyKeymapSkinToShortcuts(skinId, activeShortcuts);
    setSelectedSkinId(skinId);
    setActiveShortcuts(result.shortcuts);
    dispatchKeymapPresetChangeEvent(skinId, result.shortcuts);
    onApplyShortcuts?.(result.shortcuts, skinId);
    setStatusMessage(
      `${result.skin.labelKo} 스킨을 적용했어요. 충돌 ${result.validation.conflictCount}건 · 변경 ${result.diffEntries.length}개`,
    );
  };

  const toggleChecklistItem = (id: string): void => {
    setCheckedChecklistIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const tabs: readonly { readonly id: ProOnboardingTabId; readonly labelKo: string }[] =
    variant === "compact"
      ? [
          { id: "keymap", labelKo: "단축키 호환" },
          { id: "workflow", labelKo: "7단계 공정·직군" },
        ]
      : [
          { id: "keymap", labelKo: "단축키 호환" },
          { id: "workflow", labelKo: "7단계 공정·직군" },
          { id: "glossary", labelKo: "현업 용어 번역" },
          { id: "roundtrip", labelKo: ".psd/.skp 왕복 점검" },
        ];

  const activeProgress =
    activeRoundtripGroup === "psd-roundtrip" ? psdProgress : skpProgress;

  return (
    <details
      open={defaultExpanded}
      data-testid="pro-onboarding-disclosure"
      className={`rounded-2xl border border-line bg-panel text-fg ${className}`.trim()}
    >
      <summary
        aria-labelledby={titleId}
        className={`flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-4 py-2.5 text-sm font-semibold hover:bg-raised ${FOCUS_RING} [word-break:keep-all]`}
      >
        <span id={titleId} className="flex min-w-0 items-center gap-2">
          <Keyboard className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          <span>웹툰 현업 스킨(CSP·PS) · 7단계 실무 공정 · 파일 왕복 가이드</span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span
            data-testid="pro-onboarding-active-skin-badge"
            className="rounded-md border border-line bg-card px-2 py-0.5 text-xs font-medium text-fg-2"
          >
            {selectedSkin.labelKo}
          </span>
          <ChevronDown className="h-4 w-4 text-fg-2" aria-hidden="true" />
        </span>
      </summary>

      <div className="space-y-4 border-t border-line p-4">
        <StudioProVisualPipelineWidget activeSkinId={selectedSkinId} activeRoleTitleKo={selectedRole.roleTitleKo} />
        <div
          role="tablist"
          aria-label="웹툰 현업 온보딩 섹션"
          className="flex flex-wrap gap-1.5"
        >
          {tabs.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                data-testid={`pro-onboarding-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={selected ? CHIP_ACTIVE : CHIP_BTN}
              >
                {tab.labelKo}
              </button>
            );
          })}
        </div>

        {activeTab === "keymap" ? (
          <div data-testid="pro-onboarding-panel-keymap" className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-3">
              {STUDIO_KEYMAP_SKIN_PRESETS.map((skin) => {
                const active = skin.id === selectedSkinId;
                return (
                  <button
                    key={skin.id}
                    type="button"
                    data-testid={`keymap-skin-btn-${skin.id}`}
                    aria-pressed={active}
                    onClick={() => handleSelectSkin(skin.id)}
                    className={`flex min-h-11 flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors motion-reduce:transition-none ${FOCUS_RING} [word-break:keep-all] ${
                      active
                        ? "border-accent bg-accent-soft"
                        : "border-line bg-card hover:bg-raised"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-xs font-bold text-fg">{skin.labelKo}</span>
                      <span className="rounded border border-line bg-panel px-1.5 py-0.5 text-xs font-semibold text-fg-2">
                        {skin.badgeText}
                      </span>
                    </div>
                    <span className="text-xs text-fg-2">{skin.summaryKo}</span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-2 rounded-xl border border-line bg-card p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-fg">{selectedSkin.audienceKo}</span>
                <span
                  data-testid="keymap-validation-badge"
                  className="inline-flex items-center gap-1 rounded-md border border-good/40 bg-good-soft px-2 py-0.5 font-semibold text-good tabular-nums"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  키 충돌 {appliedSummary.validation.conflictCount}건 · 브라우저 충돌 {appliedSummary.validation.browserReservedWarnings.length}건
                </span>
              </div>
              <p className="text-fg-2 [word-break:keep-all]">{selectedSkin.workflowNoteKo}</p>
              <div className="flex flex-wrap gap-1.5">
                {selectedSkin.highlights.map((chip) => (
                  <span
                    key={chip.actionId}
                    className="inline-flex items-center gap-1 rounded-lg border border-line bg-panel px-2.5 py-1 text-xs text-fg"
                  >
                    <kbd className="font-mono font-bold text-accent">{chip.formattedKeys}</kbd>
                    <span className="text-fg-2">{chip.noteKo}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>
        ) : null}

        {activeTab === "workflow" ? (
          <div data-testid="pro-onboarding-panel-workflow" className="space-y-4">
            <div className="space-y-2">
              <p className="flex items-center gap-1.5 text-xs font-bold text-fg">
                <Workflow className="h-4 w-4 text-accent" aria-hidden="true" />
                웹툰 실무 7단계 공정 흐름
              </p>
              <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {WEBTOON_PIPELINE_STAGES.map((stage) => (
                  <li
                    key={stage.id}
                    className="rounded-xl border border-line bg-card p-2.5 text-xs [word-break:keep-all]"
                  >
                    <div className="flex items-center justify-between gap-1 font-bold text-fg tabular-nums">
                      <span>
                        {stage.stepNumber}. {stage.labelKo}
                      </span>
                    </div>
                    <p className="mt-1 font-medium text-accent">{stage.studioToolNameKo}</p>
                    <p className="mt-0.5 text-fg-2">{stage.summaryKo}</p>
                  </li>
                ))}
              </ol>
            </div>

            <div className="space-y-2.5 rounded-xl border border-line bg-card p-3">
              <p className="flex items-center gap-1.5 text-xs font-bold text-fg">
                <Users className="h-4 w-4 text-accent" aria-hidden="true" />
                4대 직군별 빠른 작업 진입
              </p>
              <div className="flex flex-wrap gap-1.5">
                {WEBTOON_PRO_ROLE_GUIDES.map((role) => (
                  <button
                    key={role.id}
                    type="button"
                    data-testid={`pro-role-btn-${role.id}`}
                    aria-pressed={selectedRoleId === role.id}
                    onClick={() => setSelectedRoleId(role.id)}
                    className={selectedRoleId === role.id ? CHIP_ACTIVE : CHIP_BTN}
                  >
                    {role.roleTitleKo}
                  </button>
                ))}
              </div>
              <p className="text-xs text-fg-2 [word-break:keep-all]">{selectedRole.summaryKo}</p>
              <div className="flex flex-wrap gap-2">
                {selectedRole.primaryActions.map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    data-testid={`pro-role-action-${act.id}`}
                    onClick={() => {
                      if (act.actionKind === "keymap") {
                        handleSelectSkin(selectedRole.recommendedKeymapSkin);
                      } else if (act.actionKind === "roundtrip" && variant === "full") {
                        setActiveTab("roundtrip");
                      } else {
                        onNavigateAction?.(act.actionKind);
                      }
                      setStatusMessage(`${selectedRole.roleTitleKo} 추천: ${act.studioSurfaceKo}`);
                    }}
                    className={CHIP_BTN}
                  >
                    {act.labelKo}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : null}

        {activeTab === "glossary" ? (
          <div data-testid="pro-onboarding-panel-glossary" className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={glossaryInputId} className="relative min-w-52 flex-1">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-fg-2"
                  aria-hidden="true"
                />
                <input
                  id={glossaryInputId}
                  type="search"
                  data-testid="pro-glossary-search-input"
                  value={glossaryQuery}
                  onChange={(event) => setGlossaryQuery(event.currentTarget.value)}
                  placeholder="예: 클리핑, 망점, 몽타주, PSB, SKP, 여백..."
                  className={`min-h-11 w-full rounded-lg border border-line bg-card pl-9 pr-3 text-xs text-fg placeholder:text-fg-2 ${FOCUS_RING}`}
                />
              </label>
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { id: "all", labelKo: "전체" },
                    { id: "directing", labelKo: "연출" },
                    { id: "layer-paint", labelKo: "채색·망점" },
                    { id: "3d-stage", labelKo: "3D" },
                    { id: "file-interop", labelKo: "파일 호환" },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    aria-pressed={glossaryCategory === cat.id}
                    onClick={() => setGlossaryCategory(cat.id)}
                    className={glossaryCategory === cat.id ? CHIP_ACTIVE : CHIP_BTN}
                  >
                    {cat.labelKo}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              {glossaryMatches.map((entry) => (
                <article
                  key={entry.id}
                  className="space-y-1 rounded-xl border border-line bg-card p-3 text-xs [word-break:keep-all]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-bold text-fg">{entry.proTermKo}</span>
                    <span className="inline-flex items-center gap-1 rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-xs text-fg-2">
                      <BookOpen className="h-3 w-3" aria-hidden="true" />
                      {entry.devTerm}
                    </span>
                  </div>
                  <p className="text-fg-2">{entry.explanationKo}</p>
                  <p className="font-medium text-accent">{entry.proTipKo}</p>
                </article>
              ))}
            </div>
          </div>
        ) : null}

        {activeTab === "roundtrip" ? (
          <div data-testid="pro-onboarding-panel-roundtrip" className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-2">
              {FORMAT_INTERCHANGE_BRIDGES.map((bridge) => (
                <div
                  key={bridge.extension}
                  className="space-y-1 rounded-xl border border-line bg-card p-3 text-xs [word-break:keep-all]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-bold text-fg">{bridge.extension}</span>
                    <span className="rounded-md border border-line bg-panel px-2 py-0.5 font-semibold text-fg-2">
                      {bridge.badgeKo}
                    </span>
                  </div>
                  <p className="text-fg-2">{bridge.currentBehaviorKo}</p>
                  <p className="font-medium text-accent">{bridge.recommendedFlowKo}</p>
                </div>
              ))}
            </div>

            <div className="space-y-2 rounded-xl border border-line bg-card p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    data-testid="roundtrip-group-psd"
                    aria-pressed={activeRoundtripGroup === "psd-roundtrip"}
                    onClick={() => setActiveRoundtripGroup("psd-roundtrip")}
                    className={activeRoundtripGroup === "psd-roundtrip" ? CHIP_ACTIVE : CHIP_BTN}
                  >
                    <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
                    .psd 왕복 체크
                  </button>
                  <button
                    type="button"
                    data-testid="roundtrip-group-skp"
                    aria-pressed={activeRoundtripGroup === "skp-roundtrip"}
                    onClick={() => setActiveRoundtripGroup("skp-roundtrip")}
                    className={activeRoundtripGroup === "skp-roundtrip" ? CHIP_ACTIVE : CHIP_BTN}
                  >
                    <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
                    .skp 3D 배경 체크
                  </button>
                </div>

                <span
                  data-testid="roundtrip-progress-badge"
                  className="text-xs font-semibold text-fg-2 tabular-nums"
                >
                  필수 {activeProgress.requiredCheckedCount}/{activeProgress.requiredTotalCount}
                  {activeProgress.isReadyForHandoff ? " · 전달 준비 완료" : ""}
                </span>
              </div>

              <div className="space-y-1.5">
                {ROUNDTRIP_CHECKLIST_ITEMS.filter(
                  (item) => item.group === activeRoundtripGroup,
                ).map((item) => {
                  const checked = checkedChecklistIds.includes(item.id);
                  const checkboxId = `${roundtripIdPrefix}-${item.id}`;
                  return (
                    <label
                      key={item.id}
                      htmlFor={checkboxId}
                      aria-label={item.titleKo}
                      className="flex min-h-11 cursor-pointer items-start gap-2.5 rounded-lg border border-line bg-panel px-3 py-2 text-xs [word-break:keep-all]"
                    >
                      <input
                        id={checkboxId}
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleChecklistItem(item.id)}
                        className="mt-0.5 h-4 w-4 accent-accent"
                      />
                      <span className="min-w-0 space-y-0.5">
                        <span className="block font-semibold text-fg">
                          {item.titleKo}
                          {item.requiredForSafeHandoff ? " (필수)" : ""}
                        </span>
                        <span className="block text-fg-2">{item.detailKo}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        ) : null}

        {statusMessage ? (
          <p
            role="status"
            aria-live="polite"
            data-testid="pro-onboarding-status"
            className="rounded-lg border border-line bg-card px-3 py-2 text-xs font-medium text-fg-2 [word-break:keep-all]"
          >
            {statusMessage}
          </p>
        ) : null}
      </div>
    </details>
  );
}
