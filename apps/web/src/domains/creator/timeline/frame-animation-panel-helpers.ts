import type { ReactNode } from "react";
import type { OnionSkinSettings, StudioAnimFrame } from "./frame-animation";

// El의 구조 호환 최소 서브셋 — StudioPage.tsx의 ImageEl을 직접 import하지 않아 순환 의존을 피한다.
export interface StudioFrameAnimAnchorEl {
  id: string;
  src: string;
  width: number;
  height: number;
  rotation: number;
  frames?: StudioAnimFrame[];
  frameFps?: number;
  frameLoop?: boolean;
  activeFrameId?: string;
}

export interface StudioFrameAnimationPanelProps {
  element: StudioFrameAnimAnchorEl;
  children?: ReactNode;
  title: string; // work.title 상당 — 내보내기 파일명용
  onClose: () => void;
  onFramesChange: (frames: StudioAnimFrame[]) => void; // 내용 변화 — 항상 undo 1스텝
  onSettingsChange: (patch: { frameFps?: number; frameLoop?: boolean }) => void; // undo 1스텝
  onActiveFrameChange: (frameId: string) => void; // 탐색 — 상위가 coalesce 커밋 처리
  onCaptureFrame: () => void; // 래스터화는 상위(StudioPage) 책임
  captureDisabledReason?: string | null; // 있으면 캡처 버튼 비활성 + 안내
  onRemoveAnimation: () => void; // 애니메이션 해제(정지 이미지로 되돌림)
  onionSkin: OnionSkinSettings;
  onOnionSkinChange: (settings: OnionSkinSettings) => void;
}

export type StudioFrameAnimExportFormat = "apng" | "gif" | "webm" | "webp";

export const FRAME_ANIM_FORMAT_OPTIONS = [
  { id: "webm", label: "WebM 영상 (작은 용량)" },
  { id: "gif", label: "GIF 애니메이션 (어디서나 재생·256색)" },
  { id: "apng", label: "APNG (무손실·부드러운 투명)" },
  { id: "webp", label: "WebP 애니메이션 (투명·작은 용량)" },
] as const satisfies readonly { id: StudioFrameAnimExportFormat; label: string }[];

export function formatFrameAnimSeconds(sec: number): string {
  return sec <= 0 ? "0초" : `${Math.round(sec * 10) / 10}초`;
}
