/** 도움말 센터가 보여 주는 표와 목록의 영어 짝. 한국어는 진단·복구·버그 리포트·엔진 표에서 온다. */
import type { StudioRecoveryAction } from "../storage/recovery-guide";
import type { StudioCapabilityTier } from "../studio-capability-tier";

type Bilingual = (ko: string, en: string) => string;

const RECOVERY_EN: Readonly<Record<string, readonly [title: string, body: string]>> = {
  "restore-autosave": ["Continue your last drawing", "Press “Continue drawing” above the canvas. What is open now is kept in the save history first. To get the last drawing as a file, choose “Other options”, then “Download backup file”."],
  "open-checkpoints": ["Open an earlier version from the save history", "Open saved versions again from Save history in the File menu. This device keeps the latest 10."],
  "export-now": ["Export to a file now", "A backup (.json) or archive from the File menu is the only copy that doesn't depend on browser storage. If you see a save warning, do this first."],
  "reclaim-storage": ["Free up storage", "Deletes recovery records you no longer need. The status bar shows how much space you got back."],
  "exit-safe-mode": ["Turn off safe mode", "If the cause is gone, use “Turn off safe mode” in the status bar to restore full quality. If it fails again, safe mode comes back by itself."],
};

const BUG_REPORT_EN: Readonly<Record<string, string>> = {
  "브라우저 이름·버전·운영체제와 앱 빌드 번호": "Browser name and version, operating system, and app build number",
  "WebGPU 지원 여부·어댑터 한계·능력 티어 같은 기기 진단 실측치": "Device measurements such as WebGPU support, adapter limits, and capability tier",
  "저장소 사용량과 OPFS·SQLite 사용 가능 여부": "Storage used, and whether OPFS and SQLite work",
  "저장·GPU·저장소 신뢰성 신호와 안전 모드 상태": "Save, GPU, and storage status, and safe mode",
  "이 세션에서 발생한 오류의 종류와 메시지(최대 20건, 마스킹 후)": "Types and messages of errors in this session (up to 20, with private details hidden)",
  "접속한 사이트 주소의 도메인": "The domain of the site you are on",
  "그림·레이어·대사 등 원고 내용 일체": "Anything in your work, such as drawings, layers, and dialogue",
  "레이어 이름·파일 이름·작품 제목": "Layer names, file names, and titles",
  "계정 정보, 사용자 id, 작품 id, 공유 링크": "Account details, user IDs, work IDs, and share links",
  "주소의 경로·질의 문자열(도메인만 남깁니다)": "The rest of the address (only the domain is kept)",
  "이메일 주소, 접근 토큰, 파일 경로 — 오류 메시지에 섞여 있어도 가립니다": "Email addresses, access tokens, and file paths, hidden even inside error messages",
  "쿠키·로컬 저장소 값": "Cookies and local storage values",
};

const ENGINE_AREAS_EN: Readonly<Record<string, string>> = {
  E01: "General 2D, filters, text, output", E02: "Large moving vector scenes", E03: "Paths on the CPU, drawing on the GPU", E04: "Exact vector reference and checks",
  E05: "2D curves and path geometry", E06: "Paint, gradients, images, blending, color", E07: "Advanced text layout", E08: "Glyph cache and render resources",
  E09: "Advanced freehand inking", E10: "Lightweight inking and tessellation", E11: "Proven natural media brushes", E12: "Rust/WASM natural media",
  E13: "SVG, Lottie, light vector animation", E14: "SVG and Lottie in Vello scenes", E15: "Exact SVG and CPU reference rendering", E16: "Selection, morphology, edges, geometry, analysis",
  E17: "Large images, batches, pyramids", E18: "Large creative and repair filters", E19: "Image processing that keeps the original", E20: "Color management",
  E21: "3D, VRM, ray casting", E22: "Physics and mesh math", E23: "Video and audio", E24: "Collaboration and versioned documents",
  E25: "Local saving, recovery, search", E26: "Web interface access and state", E27: "Optional Rust native interface", E28: "ToonStudio's own GPU add-ons",
};

const TIERS_EN: Readonly<Record<StudioCapabilityTier, string>> = { full: "Full", standard: "Standard", lite: "Light", unsupported: "Not supported" };

/** 화면 언어로 보여 줄 기기 능력 등급. 한국어는 capability-messages.ts의 표에서 온다. */
export function capabilityTierName(bt: Bilingual, tier: StudioCapabilityTier, label: string): string {
  return bt(label, TIERS_EN[tier]);
}

export function recoveryActionCopy(bt: Bilingual, { id, title, body }: StudioRecoveryAction): Pick<StudioRecoveryAction, "title" | "body"> {
  const english = RECOVERY_EN[id];
  return english === undefined ? { title, body } : { title: bt(title, english[0]), body: bt(body, english[1]) };
}

export function bugReportLine(bt: Bilingual, line: string): string {
  const english = BUG_REPORT_EN[line];
  return english === undefined ? line : bt(line, english);
}

/** 엔진 이름은 대부분 고유한 이름이라 두 언어가 같다. */
export function engineName(bt: Bilingual, name: string): string {
  return name === "Yjs 또는 Loro" ? bt("Yjs 또는 Loro", "Yjs or Loro") : name;
}

export function engineAreaName(bt: Bilingual, id: string, area: string): string {
  const english = ENGINE_AREAS_EN[id];
  return english === undefined ? area : bt(area, english);
}
