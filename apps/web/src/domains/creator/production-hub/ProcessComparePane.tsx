import { ProcessComparePaneEmptyArt } from "./process-compare-empty-art";
import {
  compareSourceKindLabel,
  groupProcessCompareItems,
  processComparePlaceholderArt,
  type ProcessCompareItem,
  type ProcessComparePaneSource,
} from "./process-compare-model";
import type { useProcessCompareViewport } from "./use-process-compare-viewport";
import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";

export interface ProcessComparePaneProps {
  readonly item: ProcessCompareItem | null;
  readonly badge: string;
  readonly groups: ReturnType<typeof groupProcessCompareItems>;
  readonly onSelect: (source: ProcessComparePaneSource) => void;
  /** 이 페인의 실제 변환 CSS (공유/개별 뷰포트 + 정렬 오프셋 + 반전 합성 결과). */
  readonly transformCss: string;
  readonly gestures: ReturnType<ReturnType<typeof useProcessCompareViewport>["gestureHandlers"]>;
  readonly viewportRef: (el: HTMLDivElement | null) => void;
  readonly onScrollSync: (el: HTMLDivElement) => void;
  readonly bt: (ko: string, en: string) => string;
}

/** 단일 비교 페인: 소스 피커 + 줌/스크롤 뷰포트. */
export function ProcessComparePane({
  item,
  badge,
  groups,
  onSelect,
  transformCss,
  gestures,
  viewportRef,
  onScrollSync,
  bt,
}: ProcessComparePaneProps) {
  const selectedValue = item ? `${item.processId}::${item.revisionId}` : "";
  const artSeed = item ? item.revisionIndex : 0;
  const imageSrc = item?.imageUrl ?? (item ? processComparePlaceholderArt(item.kind, item.processLabel, artSeed) : null);

  return (
    <section className="pcv-pane" aria-label={formatI18nTemplate(bt("비교 페인 {v0}", "Compare pane {v0}"), { v0: String(badge) })}>
      <div className="pcv-pane-head">
        <span className="pcv-pane-badge" aria-hidden="true">{badge}</span>
        <select
          className="pcv-picker"
          value={selectedValue}
          onChange={(event) => {
            const [processId, revisionId] = event.target.value.split("::");
            if (processId && revisionId) onSelect({ processId, revisionId });
          }}
          aria-label={bt("이 페인에 표시할 공정과 버전 선택", "Choose process and version for this pane")}
        >
          <option value="">{bt("선택…", "Select…")}</option>
          {groups.map((group) => (
            <optgroup key={group.processId} label={group.processLabel}>
              {group.items.map((candidate) => (
                <option key={candidate.id} value={`${candidate.processId}::${candidate.revisionId}`}>
                  {candidate.processLabel} · {candidate.revisionLabel}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
      <div
        className="pcv-viewport"
        ref={viewportRef}
        onScroll={(event) => onScrollSync(event.currentTarget)}
        onPointerDown={gestures.onPointerDown}
        onPointerMove={gestures.onPointerMove}
        onPointerUp={gestures.onPointerUp}
        onPointerCancel={gestures.onPointerCancel}
        onWheel={gestures.onWheel}
        data-testid={`pcv-viewport-${badge}`}
      >
        {item && imageSrc ? (
          <div className="pcv-zoomwrap" style={{ transform: transformCss }}>
            <img
              className="pcv-image"
              src={imageSrc}
              alt={`${item.processLabel} ${item.revisionLabel}`}
              draggable={false}
            />
          </div>
        ) : (
          <div className="pcv-empty">
            <ProcessComparePaneEmptyArt />
            <p>{bt("위에서 공정과 버전을 선택하세요", "Choose a process and version above")}</p>
          </div>
        )}
      </div>
      <div className="pcv-foot">
        <span className="pcv-status" data-tone={item ? item.statusTone : "ready"}>
          {item
            ? `${bt(compareSourceKindLabel(item.sourceKind).ko, compareSourceKindLabel(item.sourceKind).en)} · ${item.processLabel} · ${item.revisionLabel}`
            : bt("미선택", "Unselected")}
        </span>
        {item ? <time dateTime={item.createdAt}>{item.createdAt.slice(0, 10)}</time> : null}
      </div>
    </section>
  );
}
