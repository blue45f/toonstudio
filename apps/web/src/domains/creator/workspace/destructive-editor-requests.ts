/** 편집기가 원고를 바꾸거나 지우기 전에 묻는 말. 나머지 화면의 것은 `destructive-command-catalog.ts`에 있다. */

import { destructiveEditorText as text } from "./destructive-editor-i18n";
import { recordStudioDestructiveOutcome, withObjectParticle } from "./destructive-action-preview";
import type { StudioDestructiveActionRequest } from "./destructive-action-preview";

/** ① 빠른 웹툰 결과로 현재 페이지 교체 — commit() 경유, ⌘Z 가능. */
export function studioQuickComicReplaceRequest(
  elementCount: number,
): StudioDestructiveActionRequest {
  return {
    id: "studio.quick-comic.replace-page",
    title: text("quickComic.title"),
    losses: [{ label: text("pageElements"), count: elementCount }],
    gains: [text("quickComic.gain")],
    reversibility: "undoable",
  };
}

/** ② 장면 스냅샷으로 페이지 교체 — commitPages() 경유, ⌘Z 가능. */
export function studioSceneSnapshotReplaceRequest(input: {
  readonly pageName: string;
  readonly sceneName: string;
  readonly currentElementCount: number;
  readonly incomingElementCount: number;
}): StudioDestructiveActionRequest {
  return {
    id: "studio.scene-snapshot.replace-page",
    title: text("snapshot.title", { page: withObjectParticle(input.pageName), scene: input.sceneName }),
    losses: [
      { label: text("snapshot.loss", { page: input.pageName }), count: input.currentElementCount },
    ],
    gains: [text("snapshot.gain", { scene: input.sceneName, count: input.incomingElementCount })],
    reversibility: "undoable",
  };
}

/** ③ 예시 작품 불러오기 — commit() 경유, ⌘Z 가능. */
export function studioStartFromExampleRequest(
  elementCount: number,
): StudioDestructiveActionRequest {
  return {
    id: "studio.example.replace-page",
    title: text("example.title"),
    losses: [{ label: text("pageElements"), count: elementCount }],
    gains: [text("example.gain")],
    reversibility: "undoable",
  };
}

/** ④ 이메레스 밑그림 일괄 삭제 — commit() 경유, ⌘Z 가능. */
export function studioRemoveEmeresUnderlaysRequest(
  underlayCount: number,
): StudioDestructiveActionRequest {
  return {
    id: "studio.emeres.remove-underlays",
    title: text("emeres.title"),
    losses: [
      {
        label: text("emeres.loss"),
        count: underlayCount,
        note: text("emeres.note"),
      },
    ],
    reversibility: "undoable",
  };
}

/** ⑤ 템플릿 적용 — commit() 경유, ⌘Z 가능. */
export function studioApplyTemplateRequest(input: {
  readonly elementCount: number;
  readonly frameCount: number;
}): StudioDestructiveActionRequest {
  return {
    id: "studio.template.apply",
    title: text("template.title"),
    losses: [{ label: text("pageElements"), count: input.elementCount }],
    gains: [text("template.gain", { count: input.frameCount })],
    reversibility: "undoable",
  };
}

/** ⑥ 컷 레이아웃 프리셋 적용 — commit() 경유, ⌘Z 가능. */
export function studioApplyPanelLayoutRequest(input: {
  readonly layoutName: string;
  readonly elementCount: number;
}): StudioDestructiveActionRequest {
  return {
    id: "studio.panel-layout.apply",
    title: text("layout.title", { name: input.layoutName }),
    losses: [{ label: text("pageElements"), count: input.elementCount }],
    gains: [text("layout.gain")],
    reversibility: "undoable",
  };
}

/** ⑦ 콜라주 적용(교체 모드) — commit() 경유, ⌘Z 가능. */
export function studioApplyCollageRequest(input: {
  readonly elementCount: number;
  readonly frameCount: number;
}): StudioDestructiveActionRequest {
  return {
    id: "studio.collage.apply",
    title: text("collage.title"),
    losses: [{ label: text("pageElements"), count: input.elementCount }],
    gains: [text("collage.gain", { count: input.frameCount })],
    reversibility: "undoable",
  };
}

/**
 * ⑧ 명명 체크포인트로 문서 복원 — 페이지는 히스토리 스냅샷으로 되돌아오지만
 * 제목·설명·마스터·캐릭터 바이블·댓글 등 사이드 문서는 히스토리에 들어가지 않는다.
 * 그래서 `undoNote` 로 되돌림 범위를 정확히 밝힌다.
 */
export function studioRestoreCheckpointRequest(input: {
  readonly checkpointName: string;
  readonly currentPageCount: number;
}): StudioDestructiveActionRequest {
  return {
    id: "studio.checkpoint.restore",
    title: text("restore.title", { name: input.checkpointName }),
    losses: [
      { label: text("restore.pages"), count: input.currentPageCount },
      {
        label: text("restore.info"),
        note: text("restore.infoNote"),
      },
    ],
    gains: [text("restore.gain", { name: input.checkpointName })],
    reversibility: "undoable",
    undoNote:
      text("restore.undoNote"),
  };
}

/**
 * ⑨ 복구 지점 삭제 — **되돌릴 수 없다.** 브라우저 저장소의 스냅샷 레코드를 지우며
 * 히스토리 커밋이 전혀 없다. confirm 을 유지하되 무엇이 영구히 사라지는지 명시한다.
 */
export function studioDeleteCheckpointRequest(input: {
  readonly checkpointName: string;
  readonly savedAtLabel?: string;
}): StudioDestructiveActionRequest {
  return {
    id: "studio.checkpoint.delete",
    title: text("checkpoint.title", { name: input.checkpointName }),
    losses: [
      {
        label: text("checkpoint.loss", { name: input.checkpointName }),
        ...(input.savedAtLabel ? { note: text("checkpoint.note", { time: input.savedAtLabel }) } : {}),
      },
    ],
    reversibility: "irreversible",
  };
}

/** ⑩ 페이지 전체의 수채 번짐 레이어 지우기 — commit() 경유, ⌘Z 가능. */
export function studioClearLivingInkRequest(): StudioDestructiveActionRequest {
  return {
    id: "studio.living-ink.clear-page",
    title: text("ink.title"),
    losses: [
      {
        label: text("ink.loss"),
        note: text("ink.note"),
      },
    ],
    reversibility: "undoable",
  };
}

/**
 * ㉚ 복구 배너의 "비우기" — **되돌릴 수 없다.** 이 명령이 지우는 임시저장본은 브라우저가
 * 죽었을 때 남은 **유일한 사본**이고, `localStorage`/OPFS/SQLite 레코드를 직접 지우므로
 * 히스토리 커밋이 전혀 없다(⌘Z 로도 돌아오지 않는다). 같은 앱의 페이지 삭제(⌘Z 가능)보다
 * 훨씬 위험한데 확인이 없던 자리다 — 무엇이 몇 개 사라지는지 preview 에 명시한다.
 */
export function studioClearAutosaveRequest(input: {
  readonly pageCount: number;
  readonly elementCount: number;
  readonly savedAtLabel?: string;
}): StudioDestructiveActionRequest {
  return {
    id: "studio.autosave.clear",
    title: text("autosave.title"),
    intro: text("autosave.intro"),
    losses: [
      {
        label: text("autosave.loss"),
        note:
          text("autosave.counts", { pages: input.pageCount, elements: input.elementCount })
          + (input.savedAtLabel ? ` ${text("autosave.saved", { time: input.savedAtLabel })}` : ""),
      },
    ],
    reversibility: "irreversible",
    confirmLabel: text("autosave.confirm"),
    cancelLabel: text("autosave.cancel"),
  };
}

/**
 * 커밋 결과를 원장에 남기고 그대로 돌려준다.
 *
 * 감사가 찾아낸 조용한 실패: 파괴 승인 뒤의 `commit(...)` 다섯 곳이 반환값을 버려서,
 * 문서 잠금·저장 중 거절이 **아무 표시 없이** 사라졌다. 승인은 했는데 아무 일도 일어나지
 * 않는 것은 사용자에게 가장 나쁜 실패다. 이 함수를 지나면 성공도 거절도 반드시 남는다.
 */
export function settleStudioDestructiveCommit(
  request: StudioDestructiveActionRequest,
  committed: boolean,
  undo?: () => void,
): boolean {
  recordStudioDestructiveOutcome({
    request,
    outcome: committed ? "committed" : "refused",
    ...(committed && undo ? { undo } : {}),
  });
  return committed;
}
