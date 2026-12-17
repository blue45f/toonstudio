import { Cpu, Layers, MonitorSmartphone } from "lucide-react";

import { PictureGrid, PictureTile } from "@/shared/components/scene/PictureTile";
import type { SceneId } from "@/shared/components/scene/scene-media";

import type { DeviceFocusGroup } from "./multi-device-guide-catalog";

const FOCUS_TABS: readonly { readonly id: DeviceFocusGroup; readonly label: string; readonly scene: SceneId }[] = [
  { id: "all", label: "전체", scene: "desk" },
  { id: "draw", label: "페달·노브", scene: "adjust" },
  { id: "mobile", label: "폰·E-Ink", scene: "scroll" },
  { id: "vrm", label: "카메라", scene: "select" },
];

const FLOW_STEPS = [
  { icon: MonitorSmartphone, title: "1. 외부 기기 입력", body: "페달 · MIDI 노브 · 폰 QR · 웹캠 신호 수집" },
  { icon: Cpu, title: "2. 브라우저 안전 매핑", body: "로컬 세션 서명 · 데드존 필터 · 키 충돌 스왑" },
  { icon: Layers, title: "3. 작업 캔버스 반영", body: "지우개 클러치 · 투명도 조절 · 대사 립싱크 적용" },
] as const;

/**
 * `/devices` 기기 그림 타일(집중 보기 필터)과 접힌 3단계 흐름 도해.
 * 타일은 누르는 즉시 아래 기기 카드를 해당 묶음으로 좁힌다.
 */
export function DeviceWorkflowTopologyBanner({
  focusGroup,
  onSelectGroup,
}: {
  readonly focusGroup: DeviceFocusGroup;
  readonly onSelectGroup: (group: DeviceFocusGroup) => void;
}) {
  return (
    <section id="devices-focus-filters" aria-label="보조 기기 연결 흐름과 보기 필터" className="scroll-mt-20 space-y-3">
      <PictureGrid label="기기 종류별 집중 보기" min="7rem">
        {FOCUS_TABS.map((tab) => (
          <PictureTile
            key={tab.id}
            label={tab.label}
            scene={tab.scene}
            ratio="wide"
            selected={focusGroup === tab.id}
            onSelect={() => onSelectGroup(tab.id)}
          />
        ))}
      </PictureGrid>
      <details className="devices-fold">
        <summary>연결 흐름</summary>
        <ol className="devices-fold__body devices-flow">
          {FLOW_STEPS.map(({ icon: Icon, title, body }) => (
            <li key={title}>
              <Icon size={18} strokeWidth={1.7} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
              <div className="min-w-0">
                <strong className="block text-sm font-semibold text-fg [word-break:keep-all]">{title}</strong>
                <span className="mt-0.5 block text-xs leading-5 text-fg-2 [word-break:keep-all]">{body}</span>
              </div>
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}
