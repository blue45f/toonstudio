/**
 * 작은 점 그림 표(24칸). 색 없이 모양만으로 서로 갈린다 — 선은 글자색, 면은 글자색을 옅게 섞은 칠.
 * 표만 내보낸다(낱개 컴포넌트는 `SpotGlyph` 하나가 그린다).
 */
import type { Bi } from "../core/print-types";

/** 선 · 먹 채움 · 옅은 면(선 포함) · 점선. */
export type SpotTone = "line" | "ink" | "soft" | "dash";

export interface SpotPart {
  readonly d: string;
  readonly tone?: SpotTone;
}

export type SpotGroup = "save" | "link" | "condition" | "format" | "track" | "license" | "feature";

export interface SpotGlyphSpec {
  readonly group: SpotGroup;
  readonly label: Bi;
  readonly parts: readonly SpotPart[];
}

const PAPER = "M6 3h9l4 4v14H6Z";
const FOLD = "M15 3v4h4";

export const SPOT_GLYPHS = {
  // 저장 5
  "save-device": { group: "save", label: { ko: "이 기기에만 저장", en: "Saved on this device" }, parts: [{ d: PAPER, tone: "dash" }, { d: FOLD, tone: "dash" }] },
  "save-file": { group: "save", label: { ko: "파일로 저장", en: "Saved as a file" }, parts: [{ d: "M6 5h12v16H6Z", tone: "soft" }, { d: "M12 6.4v4", tone: "line" }, { d: "M12 1.8a2.3 2.3 0 1 1 0 4.6a2.3 2.3 0 1 1 0-4.6Z", tone: "ink" }] },
  "save-account": { group: "save", label: { ko: "계정에 저장", en: "Saved to account" }, parts: [{ d: "M9 2.5h11v15h-2", tone: "line" }, { d: "M4 6.5h11v15H4Z", tone: "soft" }] },
  "save-saving": { group: "save", label: { ko: "저장 중", en: "Saving" }, parts: [{ d: "M4 14v6h16v-6", tone: "line" }, { d: "M12 3v11M8 10l4 4 4-4", tone: "line" }] },
  "save-dirty": { group: "save", label: { ko: "바뀐 내용 있음", en: "Unsaved changes" }, parts: [{ d: PAPER, tone: "line" }, { d: FOLD, tone: "line" }, { d: "M9 11h5M9 14.5h3", tone: "line" }, { d: "M18 15a3 3 0 1 1 0 6a3 3 0 1 1 0-6Z", tone: "ink" }] },
  // 연결 3
  "link-connected": { group: "link", label: { ko: "연결됨", en: "Connected" }, parts: [{ d: "M2.5 6h6.5v12H2.5ZM15 6h6.5v12H15Z", tone: "soft" }, { d: "M7 12h10M14 9l3 3-3 3", tone: "line" }] },
  "link-broken": { group: "link", label: { ko: "연결 끊김", en: "Offline" }, parts: [{ d: "M2.5 6h6.5v12H2.5Z", tone: "line" }, { d: "M15.4 5.2l6.4 1.1-2 11.9-6.4-1.1Z", tone: "line" }, { d: "M10.6 10.2l2.4 3.6M13 10.2l-2.4 3.6", tone: "line" }] },
  "link-syncing": { group: "link", label: { ko: "동기화 중", en: "Syncing" }, parts: [{ d: "M4.8 11a7.2 7.2 0 0 1 12.6-4.6M17.8 2.8v3.8H14", tone: "line" }, { d: "M19.2 13a7.2 7.2 0 0 1-12.6 4.6M6.2 21.2v-3.8H10", tone: "line" }] },
  // 조건 5
  "condition-experiment": { group: "condition", label: { ko: "실험 기능", en: "Experimental" }, parts: [{ d: "M9.5 3h5M10.5 3v6L5.2 18.4A1.8 1.8 0 0 0 6.8 21h10.4a1.8 1.8 0 0 0 1.6-2.6L13.5 9V3", tone: "line" }, { d: "M7.3 15h9.4l1.3 3.3a.6.6 0 0 1-.6.8H6.6a.6.6 0 0 1-.6-.8Z", tone: "soft" }] },
  "condition-beta": { group: "condition", label: { ko: "베타", en: "Beta" }, parts: [{ d: "M4 4h16v16H4Z", tone: "line" }, { d: "M4 12l8 8M4 7l13 13M8 4l12 12", tone: "line" }] },
  "condition-login": { group: "condition", label: { ko: "로그인 필요", en: "Sign-in needed" }, parts: [{ d: "M7.5 8.5a4.5 4.5 0 1 1 0 9a4.5 4.5 0 1 1 0-9Z", tone: "soft" }, { d: "M12 13h9M18 13v3.5M21 13v2.5", tone: "line" }] },
  "condition-project": { group: "condition", label: { ko: "프로젝트 필요", en: "Project needed" }, parts: [{ d: "M3 6.5h6l2 2h10v11H3Z", tone: "soft" }, { d: "M7 12.5h10M7 16h6", tone: "line" }] },
  "condition-desktop": { group: "condition", label: { ko: "데스크톱 권장", en: "Desktop recommended" }, parts: [{ d: "M3 4.5h18v12H3Z", tone: "line" }, { d: "M9 20.5h6M12 16.5v4", tone: "line" }] },
  // 형식 4
  "format-vertical": { group: "format", label: { ko: "세로 웹툰", en: "Vertical scroll" }, parts: [{ d: "M9 1.5h6v21H9Z", tone: "soft" }, { d: "M9 8h6M9 15h6", tone: "line" }] },
  "format-cuttoon": { group: "format", label: { ko: "컷툰", en: "Cut toon" }, parts: [{ d: "M4 4h7v7H4ZM13 4h7v7h-7ZM4 13h7v7H4ZM13 13h7v7h-7Z", tone: "line" }] },
  "format-page": { group: "format", label: { ko: "페이지 만화", en: "Page comic" }, parts: [{ d: "M2.5 5.5 12 7v13l-9.5-1.5ZM21.5 5.5 12 7v13l9.5-1.5Z", tone: "soft" }] },
  "format-single": { group: "format", label: { ko: "한 컷", en: "Single panel" }, parts: [{ d: "M3 5h18v14H3Z", tone: "line" }, { d: "M5.5 16.5l4.5-5 3.5 3.5 2-2 3 3.5", tone: "line" }, { d: "M16 7.2a1.7 1.7 0 1 1 0 3.4a1.7 1.7 0 1 1 0-3.4Z", tone: "ink" }] },
  // 연재 트랙 5
  "track-all": { group: "track", label: { ko: "전체", en: "All" }, parts: [{ d: "M4 4h16v4H4ZM4 10h16v4H4ZM4 16h16v4H4Z", tone: "line" }] },
  "track-originals": { group: "track", label: { ko: "정기 연재", en: "Originals" }, parts: [{ d: "M4 6h16v14H4Z", tone: "line" }, { d: "M8 3.5v4M16 3.5v4M4 10h16", tone: "line" }, { d: "M14 13h3v3h-3Z", tone: "ink" }] },
  "track-canvas": { group: "track", label: { ko: "자유 연재", en: "Open series" }, parts: [{ d: "M12 2l5 9-5 11-5-11Z", tone: "soft" }, { d: "M12 11v5", tone: "line" }] },
  "track-wait-free": { group: "track", label: { ko: "기다리면 무료", en: "Wait free" }, parts: [{ d: "M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9", tone: "line" }, { d: "M9.6 19.4h4.8L12 16.6Z", tone: "ink" }] },
  "track-cuts-short": { group: "track", label: { ko: "짧은 영상", en: "Short clips" }, parts: [{ d: "M3 6h18v12H3Z", tone: "line" }, { d: "M10 9.2v5.6l4.8-2.8Z", tone: "ink" }] },
  // 사용권 4
  "license-commercial": { group: "license", label: { ko: "상업 이용", en: "Commercial use" }, parts: [{ d: "M12 3a9 9 0 1 1 0 18a9 9 0 1 1 0-18Z", tone: "line" }, { d: "M8 9l1.6 6 2.4-5 2.4 5L16 9M7.4 11.6h9.2", tone: "line" }] },
  "license-modify": { group: "license", label: { ko: "수정 가능", en: "Modify" }, parts: [{ d: "M4 4h11v16H4Z", tone: "line" }, { d: "M20.5 7.5 11 17l-3 1 1-3 9.5-9.5Z", tone: "soft" }] },
  "license-redistribute": { group: "license", label: { ko: "재배포", en: "Redistribute" }, parts: [{ d: "M5 10a2 2 0 1 1 0 4a2 2 0 1 1 0-4Z", tone: "ink" }, { d: "M7 12l10-6M7 12h10M7 12l10 6", tone: "line" }, { d: "M17 4h3.5v3.5H17ZM17 10.2h3.5v3.5H17ZM17 16.5h3.5V20H17Z", tone: "soft" }] },
  "license-attribution": { group: "license", label: { ko: "출처 표시", en: "Attribution" }, parts: [{ d: "M3 7h13l5 5-5 5H3Z", tone: "line" }, { d: "M6 10.5h6M6 13.5h4", tone: "line" }, { d: "M16.5 11a1 1 0 1 1 0 2a1 1 0 1 1 0-2Z", tone: "ink" }] },
  // 기능 9(서비스 상태)
  "feature-auth": { group: "feature", label: { ko: "로그인·세션", en: "Sign-in & sessions" }, parts: [{ d: "M5 11h14v10H5Z", tone: "soft" }, { d: "M8 11V7.5a4 4 0 0 1 8 0V11M12 14.5v3", tone: "line" }] },
  "feature-community-read": { group: "feature", label: { ko: "커뮤니티 조회", en: "Community browsing" }, parts: [{ d: "M4 5h16v11H10l-4 4v-4H4Z", tone: "line" }, { d: "M7.5 9h9M7.5 12h6", tone: "line" }] },
  "feature-community-write": { group: "feature", label: { ko: "커뮤니티 작성", en: "Community posting" }, parts: [{ d: "M3 5h12v9H8l-3 3v-3H3Z", tone: "line" }, { d: "M21 9l-8 8-2.5.5.5-2.5 8-8Z", tone: "soft" }] },
  "feature-market": { group: "feature", label: { ko: "마켓 리소스", en: "Market resources" }, parts: [{ d: "M3 9l2-5h14l2 5Z", tone: "soft" }, { d: "M3 9a3 3 0 0 0 6 0a3 3 0 0 0 6 0a3 3 0 0 0 6 0M5 12v8h14v-8", tone: "line" }] },
  "feature-project-load": { group: "feature", label: { ko: "서버 프로젝트 불러오기", en: "Loading server projects" }, parts: [{ d: "M3 6h6l2 2h10v12H3Z", tone: "line" }, { d: "M12 11v6M9.5 14.5 12 17l2.5-2.5", tone: "line" }] },
  "feature-cloud-save": { group: "feature", label: { ko: "클라우드 저장", en: "Cloud save" }, parts: [{ d: "M7 18a4 4 0 0 1-.6-8 5.5 5.5 0 0 1 10.6-1.2A4.2 4.2 0 0 1 17.5 18Z", tone: "soft" }, { d: "M12 16v-5M9.8 13.2 12 11l2.2 2.2", tone: "line" }] },
  "feature-realtime": { group: "feature", label: { ko: "실시간 협업", en: "Real-time collaboration" }, parts: [{ d: "M3 3l5 12 1.5-4.5L14 9Z", tone: "soft" }, { d: "M21 21l-5-12-1.5 4.5L10 15Z", tone: "line" }] },
  "feature-publish": { group: "feature", label: { ko: "게시", en: "Publishing" }, parts: [{ d: "M21 3 3 10.5l7 3 3 7.5Z", tone: "soft" }, { d: "M21 3 10 13.5", tone: "line" }] },
  "feature-server-ai": { group: "feature", label: { ko: "서버 AI", en: "Server AI" }, parts: [{ d: "M7 7h10v10H7Z", tone: "line" }, { d: "M10 10h4v4h-4Z", tone: "ink" }, { d: "M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4", tone: "line" }] },
} as const satisfies Readonly<Record<string, SpotGlyphSpec>>;

export type SpotGlyphId = keyof typeof SPOT_GLYPHS;
