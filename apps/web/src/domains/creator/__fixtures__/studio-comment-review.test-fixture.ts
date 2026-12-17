import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { vi } from "vitest";

import {
  readStudioPageCompositionSource,
} from "../studio-cuttoon-editor/read-studio-cuttoon-editor-source";
import { type StudioCommentsPanelProps } from "../StudioCommentsPanel";

import type { StudioCommentActor, StudioCommentThread, StudioCommentsDocument } from "../review/comments";

export const source = [
  "apps/web/src/domains/creator/StudioCommentsPanel.tsx",
  "apps/web/src/domains/creator/review/comments-panel-helpers.ts",
]
  .map((path) => readFileSync(resolve(path), "utf8"))
  .join("\n");
export const studioPageSource = readStudioPageCompositionSource();
// 의도된 변경(2026-08, B-06): 전역 keydown 디스패처(⇧C·tool-comment·Esc 캐스케이드)가
// studio-page-shortcut-dispatcher.ts 로 추출되어, 단축키 분기 검증은 그 파일을 스캔한다.
export const studioShortcutDispatcherSource = readFileSync(
  resolve("apps/web/src/domains/creator/studio-page-shortcut-dispatcher.ts"),
  "utf8"
);
// 의도된 변경(2026-08, B-06): 라이브 새로고침 큐 본문(queueStudioTeamCommentLiveRefresh)은
// studio-page-comments-runtime.ts 로 추출 — StudioPage 는 팩토리 배선과 handler ref 대입만 가진다.
export const studioCommentsRuntimeSource = readFileSync(
  resolve("apps/web/src/domains/creator/project/page-comments-runtime.ts"),
  "utf8"
);
// Intentional change: the live-room comment subscription moved into the extracted
// collaboration wiring hook, so the comment-changed gate is pinned against that file.
export const studioCollaborationWiringSource = readFileSync(
  resolve("apps/web/src/domains/creator/live/studio-collaboration-wiring.ts"),
  "utf8"
);
const studioEditorViewSource = [
  "StudioCuttoonEditorView.tsx",
  "StudioCuttoonEditorHosts.tsx",
  "StudioCuttoonEditorDialogs.tsx",
  "StudioCuttoonEditorChrome.tsx",
  "StudioCuttoonEditorWorkspace.tsx",
  "StudioCuttoonEditorCanvasColumn.tsx",
  "StudioCuttoonEditorInspectorColumn.tsx",
  "StudioCuttoonEditorPanels.tsx",
  "StudioCuttoonEditorSessionDialogs.tsx",
  "StudioCuttoonEditorContextMenu.tsx",
].map((name) =>
  readFileSync(resolve(`apps/web/src/domains/creator/studio-cuttoon-editor/${name}`), "utf8"),
).join("\n");
export const studioShellSource = `${studioPageSource}\n${studioEditorViewSource}`;
export const studioLazyPanelStackSource = readFileSync(
  resolve("apps/web/src/domains/creator/StudioLazyPanelStack.tsx"),
  "utf8"
);
export const studioCommentsPanelSessionSource = readFileSync(
  resolve("apps/web/src/domains/creator/StudioCommentsPanelSession.tsx"),
  "utf8"
);
export const studioCanvasOverlaySource = [
  "apps/web/src/domains/creator/live/StudioLiveCanvasOverlay.tsx",
  "apps/web/src/domains/creator/live/StudioCommentPinPreviewPortal.tsx",
]
  .map((path) => readFileSync(resolve(path), "utf8"))
  .join("\n");
export const studioPointCommentComposerSource = readFileSync(
  resolve("apps/web/src/domains/creator/StudioPointCommentComposer.tsx"),
  "utf8"
);
export const studioPageLazyUiSource = readFileSync(
  resolve("apps/web/src/domains/creator/studio-page-lazy-ui.ts"),
  "utf8"
);

export const NOW = "2026-07-26T00:00:00.000Z";
export const CURRENT_ACTOR: StudioCommentActor = { id: "actor-self", displayName: "김작가" };
export const REVIEWER: StudioCommentActor = { id: "actor-reviewer", displayName: "검토자" };

export function makeThread(
  overrides: Partial<StudioCommentThread> = {}
): StudioCommentThread {
  return {
    id: "thread-1",
    author: REVIEWER,
    body: "말풍선 줄바꿈과 오탈자를 확인해 주세요.",
    mentions: [],
    createdAt: NOW,
    updatedAt: NOW,
    anchor: { type: "frame", pageId: "page-1", frameId: "frame-2" },
    replies: [],
    resolved: false,
    ...overrides,
  };
}

export function renderedThread(threadId: string): HTMLElement {
  const element = globalThis.document.querySelector<HTMLElement>(
    `[data-studio-comment-thread-id="${threadId}"]`
  );
  if (!element) throw new Error(`thread ${threadId} is not rendered`);
  return element;
}

export function makeDocument(
  threads: readonly StudioCommentThread[] = [makeThread()]
): StudioCommentsDocument {
  return { version: 1, threads: [...threads] };
}

export function makePanelProps(
  overrides: Partial<StudioCommentsPanelProps> = {}
): StudioCommentsPanelProps {
  return {
    open: true,
    onClose: vi.fn(),
    document: makeDocument(),
    onChange: vi.fn().mockResolvedValue(true),
    activeAnchor: null,
    currentActor: CURRENT_ACTOR,
    anchorOptions: [
      {
        anchor: { type: "frame", pageId: "page-1", frameId: "frame-2" },
        label: "1페이지 · 2컷",
      },
    ],
    ...overrides,
  };
}
