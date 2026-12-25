import { AlertTriangle, ChevronRight, RotateCcw, Settings2 } from "lucide-react";
import { useMemo, type ReactElement } from "react";

import {
  STUDIO_SHORTCUT_ACTIONS,
  formatStudioShortcutChord,
  type StudioAppSettings,
  type StudioShortcutActionId,
} from "../studio-app-settings";
import { studioSearchTextMatches, tokenizeStudioSearchQuery } from "../workspace/search-text";
import {
  STUDIO_SHORTCUT_CONTEXT_RULES,
  autoResolveStudioShortcutConflicts,
  resolveStudioShortcutConflictDetails,
  resolveStudioShortcutRowConflictStatus,
} from "./studio-shortcut-conflict-guide";
import { StudioShortcutProfileManagerSection } from "./StudioShortcutProfileManagerSection";
import { useShortcutActionName } from "./use-studio-shortcut";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

export function StudioShortcutConflictBanner({
  shortcuts,
  isKo = true,
  onAutoResolve,
  onOpenShortcutSettings,
}: {
  shortcuts: Partial<Record<StudioShortcutActionId, string>> | Record<string, string> | undefined;
  isKo?: boolean;
  onAutoResolve?: () => void;
  onOpenShortcutSettings?: () => void;
}): ReactElement | null {
  const nameOf = useShortcutActionName();
  const conflicts = useMemo(
    () => resolveStudioShortcutConflictDetails(shortcuts),
    [shortcuts],
  );
  if (conflicts.length === 0) return null;

  return (
    <section
      role="status"
      aria-live="polite"
      data-studio-shortcut-conflict-banner="true"
      className="mb-3 rounded-xl border border-warn/40 bg-warn/10 p-3 text-xs text-fg"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
          <div className="min-w-0">
            <p className="font-bold text-fg">
              {isKo
                ? `단축키 충돌 ${conflicts.length}건 · 실제 실행 동작과 대체 경로 안내`
                : `${conflicts.length} shortcut conflict${conflicts.length === 1 ? "" : "s"} · active winner & alternative path`}
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-fg-2">
              {isKo
                ? "같은 키에 여러 기능이 배정되면 우선순위가 앞선 기능만 실행돼요. 가려진 기능은 아래 보이는 메뉴, 도구막대, ⌘K 명령 검색으로 바로 실행하거나 중복을 해제하세요."
                : "When two actions share one chord, only the higher-priority action runs. Trigger shadowed actions from the visible toolbar/menu/⌘K search below or clear the duplicate."}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {onAutoResolve ? (
            <button
              type="button"
              data-testid="studio-shortcut-conflict-autoresolve"
              onClick={onAutoResolve}
              className="inline-flex min-h-11 touch-manipulation items-center gap-1.5 rounded-xl border border-warn/40 bg-card px-3 py-2 text-xs font-semibold text-fg hover:bg-raised"
            >
              <RotateCcw className="size-3.5 text-warn" aria-hidden />
              {isKo ? "중복 자동 정리" : "Auto-resolve duplicates"}
            </button>
          ) : null}
          {onOpenShortcutSettings ? (
            <button
              type="button"
              data-testid="studio-shortcut-conflict-open-settings"
              onClick={onOpenShortcutSettings}
              className="inline-flex min-h-11 touch-manipulation items-center gap-1.5 rounded-xl border border-line bg-card px-3 py-2 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg"
            >
              <Settings2 className="size-3.5" aria-hidden />
              {isKo ? "단축키 설정에서 변경" : "Edit in Shortcut Settings"}
            </button>
          ) : null}
        </div>
      </div>

      <ul className="mt-2.5 space-y-1.5 border-t border-warn/25 pt-2.5">
        {conflicts.map((group) => (
          <li
            key={group.chordKey}
            data-studio-shortcut-conflict-chord={group.chordKey}
            className="rounded-lg bg-panel/85 px-2.5 py-2"
          >
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <kbd className="rounded border border-warn/45 bg-canvas px-1.5 py-0.5 font-mono text-xs font-bold text-fg">
                {group.formattedChord}
              </kbd>
              <span className="rounded bg-good/15 px-1.5 py-0.5 text-xs font-semibold text-good">
                {isKo ? "우선 실행" : "Runs"}
              </span>
              <span className="font-semibold text-fg">{nameOf(group.winner.actionId)}</span>
            </div>
            {group.shadowed.map((shadowed) => (
              <div
                key={shadowed.actionId}
                className="mt-1 flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs leading-relaxed text-fg-2"
              >
                <span className="rounded bg-warn/20 px-1.5 py-0.5 text-xs font-semibold text-fg">
                  {isKo ? "충돌로 가려짐" : "Shadowed"}
                </span>
                <span className="font-semibold text-fg">{nameOf(shadowed.actionId)}</span>
                <span className="text-fg-3">
                  → {isKo ? "보이는 대체 경로:" : "Visible path:"}{" "}
                  <strong className="font-medium text-fg-2">
                    {isKo ? shadowed.visibleAlternativeKo : shadowed.visibleAlternativeEn}
                  </strong>
                </span>
              </div>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function StudioShortcutContextComparisonSection({
  isKo = true,
  searchQuery = "",
  compact = false,
}: {
  isKo?: boolean;
  searchQuery?: string;
  compact?: boolean;
}): ReactElement | null {
  const searching = tokenizeStudioSearchQuery(searchQuery).length > 0;
  const visibleRules = useMemo(
    () =>
      STUDIO_SHORTCUT_CONTEXT_RULES.filter((rule) =>
        !searching
          ? true
          : studioSearchTextMatches(searchQuery, [
              rule.keysLabelKo,
              rule.canvasBehaviorKo,
              rule.canvasBehaviorEn,
              rule.textEditBehaviorKo,
              rule.textEditBehaviorEn,
              rule.visibleAlternativeKo,
              rule.visibleAlternativeEn,
              ...rule.searchAliases,
            ]),
      ),
    [searchQuery, searching],
  );

  if (visibleRules.length === 0) return null;

  return (
    <section
      aria-labelledby="studio-shortcut-context-guide-title"
      data-studio-shortcut-context-guide="true"
      className={cn(
        "rounded-xl border border-line/80 bg-card/65 px-3 py-2 [word-break:keep-all]",
        compact ? "mb-2" : "mt-3",
      )}
    >
      <details open={!compact || searching} className="group">
        <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-2 rounded-lg text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
          <h3 id="studio-shortcut-context-guide-title" className="text-xs font-bold text-fg">
            {isKo
              ? "캔버스 조작 vs 텍스트·말풍선 편집 중 같은 키의 실제 동작"
              : "Same key behavior: Canvas mode vs Text / Balloon editing"}
          </h3>
          <span className="inline-flex items-center gap-1.5">
            <span className="rounded-full bg-panel px-2 py-0.5 text-xs font-semibold tabular-nums text-fg-2">
              {isKo ? `${visibleRules.length}가지 규칙` : `${visibleRules.length} rules`}
            </span>
            <ChevronRight className="size-3.5 shrink-0 text-fg-3 transition-transform group-open:rotate-90" aria-hidden />
          </span>
        </summary>
        <div className="mt-2 border-t border-line/60 pt-2.5 pb-1">
          <p className="text-xs leading-relaxed text-fg-3">
            {isKo
              ? "대사나 텍스트를 편집하는 동안에는 한 글자짜리 도구 키가 글자로 입력돼서 도구가 잘못 바뀌지 않아요. 도구 단축키로 돌아가려면 ⌘Enter(완료)나 Esc(취소), 또는 상단 편집 바 버튼을 누르세요."
              : "While editing dialogue or text, single-key tool shortcuts type characters instead of switching tools. Press ⌘Enter (Finish), Esc (Cancel), or the visible top edit bar buttons to return to canvas tools."}
          </p>
          <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
            {visibleRules.map((rule) => (
              <article
                key={rule.id}
                data-studio-shortcut-context-rule={rule.id}
                className="rounded-lg bg-panel/85 px-2.5 py-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <kbd className="rounded border border-line bg-canvas px-1.5 py-0.5 font-mono text-xs font-semibold text-accent">
                    {isKo ? rule.keysLabelKo : rule.keysLabelEn}
                  </kbd>
                </div>
                <dl className="mt-1.5 space-y-1 leading-snug">
                  <div className="flex gap-1.5">
                    <dt className="shrink-0 font-semibold text-fg-2">
                      {isKo ? "캔버스:" : "Canvas:"}
                    </dt>
                    <dd className="text-fg">{isKo ? rule.canvasBehaviorKo : rule.canvasBehaviorEn}</dd>
                  </div>
                  <div className="flex gap-1.5">
                    <dt className="shrink-0 font-semibold text-accent">
                      {isKo ? "텍스트 편집:" : "Text edit:"}
                    </dt>
                    <dd className="text-fg">{isKo ? rule.textEditBehaviorKo : rule.textEditBehaviorEn}</dd>
                  </div>
                  <div className="flex gap-1.5 text-fg-3">
                    <dt className="shrink-0 font-semibold">
                      {isKo ? "보이는 경로:" : "Visible UI:"}
                    </dt>
                    <dd>{isKo ? rule.visibleAlternativeKo : rule.visibleAlternativeEn}</dd>
                  </div>
                </dl>
              </article>
            ))}
          </div>
        </div>
      </details>
    </section>
  );
}

export function StudioShortcutSettingsTabContent({
  settings,
  isKo,
  recordingAction,
  setRecordingAction,
  onPatchShortcuts,
}: {
  settings: StudioAppSettings;
  isKo: boolean;
  recordingAction: StudioShortcutActionId | null;
  setRecordingAction: (next: StudioShortcutActionId | null) => void;
  onPatchShortcuts: (nextShortcuts: StudioAppSettings["shortcuts"]) => void;
}): ReactElement {
  const t = useT();
  const nameOf = useShortcutActionName();
  const conflicts = useMemo(
    () => resolveStudioShortcutConflictDetails(settings.shortcuts),
    [settings.shortcuts],
  );

  return (
    <>
      <h3 className="text-xs font-bold text-fg-3 [word-break:keep-all]">
        {t("studio.settings.section.shortcuts")}
      </h3>
      <p className="text-xs leading-relaxed text-fg-3">
        {t("studio.settings.shortcuts.recordingHint")}
      </p>
      <p className="text-xs leading-relaxed text-fg-3">
        {isKo
          ? "도구 키를 누르고 있으면 그동안만 그 도구를 쓰고, 떼면 쓰던 도구로 돌아와요. ‘기타’ 탭에서 끌 수 있어요."
          : "Hold a tool key to use that tool only while the key is down, then return to the one you were using. You can turn this off in the Other tab."}
      </p>

      <StudioShortcutConflictBanner
        shortcuts={settings.shortcuts}
        isKo={isKo}
        onAutoResolve={
          conflicts.length > 0
            ? () => onPatchShortcuts(autoResolveStudioShortcutConflicts(settings.shortcuts))
            : undefined
        }
      />

      <StudioShortcutContextComparisonSection isKo={isKo} compact />

      <StudioShortcutProfileManagerSection
        shortcuts={settings.shortcuts}
        onApplyShortcuts={onPatchShortcuts}
        onRecordStart={() => setRecordingAction(null)}
      />

      <ul className="divide-y divide-line/60 rounded-xl border border-line">
        {STUDIO_SHORTCUT_ACTIONS.map((action) => {
          const chord = settings.shortcuts[action.id] ?? "";
          const recording = recordingAction === action.id;
          const rowConflict = resolveStudioShortcutRowConflictStatus(settings.shortcuts, action.id);
          const hasConflict = rowConflict !== null;
          const peerLabels = rowConflict ? rowConflict.peerIds.map(nameOf).join(", ") : "";
          return (
            <li key={action.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span className="min-w-0 flex-1 text-xs text-fg">
                <span className="block font-medium">{nameOf(action.id)}</span>
                {rowConflict ? (
                  <span
                    className="mt-0.5 block text-xs leading-relaxed text-warn"
                    title={
                      peerLabels
                        ? t("studio.settings.shortcuts.conflictPeers").replace("{peers}", peerLabels)
                        : t("studio.settings.shortcuts.noConflictHint")
                    }
                  >
                    <strong className="font-semibold">
                      {rowConflict.role === "winner"
                        ? isKo
                          ? "중복 · 우선 실행됨"
                          : "Conflict · Runs first"
                        : isKo
                          ? `중복 · ${nameOf(rowConflict.winnerId)}에 가려짐`
                          : `Conflict · Shadowed by ${nameOf(rowConflict.winnerId)}`}
                    </strong>
                    {peerLabels ? ` (${peerLabels})` : ""}
                    {" · "}
                    {isKo
                      ? `대체 경로: ${rowConflict.visibleAlternativeKo}`
                      : `Fallback: ${rowConflict.visibleAlternativeEn}`}
                  </span>
                ) : null}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {rowConflict ? (
                  <>
                    {rowConflict.canRestoreDefaultWithoutConflict &&
                    chord !== rowConflict.defaultKeys ? (
                      <button
                        type="button"
                        className={cn(
                          buttonClass({ size: "sm", variant: "quiet" }),
                          "min-h-10 text-xs max-lg:min-h-11 pointer-coarse:min-h-11",
                        )}
                        onClick={() =>
                          onPatchShortcuts({
                            ...settings.shortcuts,
                            [action.id]: rowConflict.defaultKeys,
                          })
                        }
                      >
                        {isKo
                          ? `기본키(${rowConflict.formattedDefaultChord})`
                          : `Default (${rowConflict.formattedDefaultChord})`}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className={cn(
                        buttonClass({ size: "sm", variant: "quiet" }),
                        "min-h-10 text-xs text-warn max-lg:min-h-11 pointer-coarse:min-h-11",
                      )}
                      onClick={() =>
                        onPatchShortcuts({
                          ...settings.shortcuts,
                          [action.id]: "",
                        })
                      }
                    >
                      {isKo ? "키 비우기" : "Unbind"}
                    </button>
                  </>
                ) : null}
                <button
                  type="button"
                  className={cn(
                    buttonClass({ size: "sm", variant: recording ? "outline" : "quiet" }),
                    "min-h-10 min-w-[5.5rem] font-mono text-xs max-lg:min-h-11 pointer-coarse:min-h-11",
                    recording && "ring-2 ring-accent/40",
                    hasConflict && !recording && "ring-1 ring-warn/50",
                  )}
                  onClick={() => setRecordingAction(recording ? null : action.id)}
                >
                  {recording
                    ? t("studio.settings.shortcuts.recordingState")
                    : formatStudioShortcutChord(chord)}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      <button
        type="button"
        className={cn(
          buttonClass({ size: "sm", variant: "quiet" }),
          "min-h-10 max-lg:min-h-11 pointer-coarse:min-h-11",
        )}
        onClick={() =>
          onPatchShortcuts(
            Object.fromEntries(
              STUDIO_SHORTCUT_ACTIONS.map((a) => [a.id, a.defaultKeys]),
            ) as StudioAppSettings["shortcuts"],
          )
        }
      >
        <RotateCcw className="size-3.5" aria-hidden />
        {t("studio.settings.shortcuts.reset")}
      </button>
    </>
  );
}
