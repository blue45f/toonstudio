import { Bug, Command, HelpCircle, LifeBuoy, Scale, Stethoscope } from "lucide-react";

import type { StudioHelpCenterSection } from "../studio-help-center-channel";

export interface StudioHelpCenterDialogProps {
  readonly open: boolean;
  readonly section: StudioHelpCenterSection;
  readonly toolCommandId: string | null;
  readonly onSectionChange: (section: StudioHelpCenterSection) => void;
  readonly onClose: () => void;
}

export const SECTION_META: Readonly<
  Record<StudioHelpCenterSection, { label: readonly [ko: string, en: string]; icon: typeof HelpCircle }>
> = {
  "current-tool": { label: ["현재 도구", "Current tool"], icon: HelpCircle },
  terminology: { label: ["용어 사전", "Terminology"], icon: Command },
  diagnostics: { label: ["기기 진단", "Device check"], icon: Stethoscope },
  recovery: { label: ["복구 가이드", "Recovery guide"], icon: LifeBuoy },
  license: { label: ["라이선스 고지", "Licenses"], icon: Scale },
  "bug-report": { label: ["버그 리포트", "Bug report"], icon: Bug },
};

export const PANEL_TITLE: Readonly<Record<StudioHelpCenterSection, readonly [ko: string, en: string]>> = {
  "current-tool": ["현재 도구 도움말", "Current tool help"],
  terminology: ["다른 앱 용어 사전", "Terms from other apps"],
  diagnostics: ["기기 · 브라우저 진단", "Device and browser check"],
  recovery: ["복구 가이드", "Recovery guide"],
  license: ["라이선스 · 서드파티 고지", "Licenses and third-party notices"],
  "bug-report": ["버그 리포트 패키지", "Bug report"],
};
