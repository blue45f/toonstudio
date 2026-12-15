import { Cpu, Layers, MonitorSmartphone } from "lucide-react";

import type { DeviceFocusGroup } from "./multi-device-guide-catalog";

const FOCUS_TABS: readonly { readonly id: DeviceFocusGroup; readonly label: string }[] = [
  { id: "all", label: "전체 5종" },
  { id: "draw", label: "페달 · MIDI 다이얼" },
  { id: "mobile", label: "스마트폰 · E-Ink" },
  { id: "vrm", label: "카메라 · 립싱크" },
];

/**
 * `/devices` 상단 3단계 하드웨어 -> 브라우저 -> 캔버스 흐름 도해 및 집중 보기 필터.
 */
export function DeviceWorkflowTopologyBanner({
  focusGroup,
  onSelectGroup,
}: {
  readonly focusGroup: DeviceFocusGroup;
  readonly onSelectGroup: (group: DeviceFocusGroup) => void;
}) {
  return (
    <section
      id="devices-focus-filters"
      aria-label="보조 기기 연결 흐름과 보기 필터"
      className="mt-5 scroll-mt-20 rounded-xl border border-line bg-panel p-4"
    >
      <div className="grid gap-3 md:grid-cols-[1fr_auto_1fr_auto_1fr] md:items-center">
        <div className="flex items-start gap-2.5 rounded-lg border border-line bg-card p-3">
          <MonitorSmartphone size={18} strokeWidth={1.7} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
          <div className="min-w-0">
            <strong className="block text-sm font-semibold text-fg [word-break:keep-all]">
              1. 외부 기기 입력
            </strong>
            <span className="mt-0.5 block text-xs leading-5 text-fg-2 [word-break:keep-all]">
              페달 · MIDI 노브 · 폰 QR · 웹캠 신호 수집
            </span>
          </div>
        </div>

        <svg viewBox="0 0 28 16" className="mx-auto hidden h-4 w-7 text-fg-3 md:block" aria-hidden="true">
          <path d="M2 8h22m-5-5 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>

        <div className="flex items-start gap-2.5 rounded-lg border border-line bg-card p-3">
          <Cpu size={18} strokeWidth={1.7} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
          <div className="min-w-0">
            <strong className="block text-sm font-semibold text-fg [word-break:keep-all]">
              2. 브라우저 안전 매핑
            </strong>
            <span className="mt-0.5 block text-xs leading-5 text-fg-2 [word-break:keep-all]">
              로컬 세션 서명 · 데드존 필터 · 키 충돌 스왑
            </span>
          </div>
        </div>

        <svg viewBox="0 0 28 16" className="mx-auto hidden h-4 w-7 text-fg-3 md:block" aria-hidden="true">
          <path d="M2 8h22m-5-5 5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>

        <div className="flex items-start gap-2.5 rounded-lg border border-line bg-card p-3">
          <Layers size={18} strokeWidth={1.7} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
          <div className="min-w-0">
            <strong className="block text-sm font-semibold text-fg [word-break:keep-all]">
              3. 작업 캔버스 반영
            </strong>
            <span className="mt-0.5 block text-xs leading-5 text-fg-2 [word-break:keep-all]">
              지우개 클러치 · 투명도 조절 · 대사 립싱크 적용
            </span>
          </div>
        </div>
      </div>

      <div className="mt-3 flex scroll-mt-20 flex-wrap items-center gap-2 border-t border-line pt-3" role="group" aria-label="기기 종류별 집중 보기">
        <span className="mr-1 text-xs font-medium text-fg-3 [word-break:keep-all]">집중 보기:</span>
        {FOCUS_TABS.map((tab) => {
          const active = focusGroup === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={active}
              onClick={() => onSelectGroup(tab.id)}
              className={`min-h-11 min-w-11 rounded-lg border px-3 py-1.5 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color] duration-150 ${
                active
                  ? "border-accent bg-accent text-on-accent"
                  : "border-line bg-card text-fg-2 hover:border-line-strong hover:text-fg"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
    </section>
  );
}
