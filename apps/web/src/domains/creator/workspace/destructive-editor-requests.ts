/** 편집기가 원고를 바꾸거나 지우기 전에 묻는 말. 나머지 화면의 것은 `destructive-command-catalog.ts`에 있다. */

import { destructiveWords as words, recordStudioDestructiveOutcome, withObjectParticle } from "./destructive-action-preview";
import type { StudioDestructiveActionRequest } from "./destructive-action-preview";

import { getLang } from "@/shared/lib/i18n";

const pageElementsLabel = () => words("현재 페이지의 요소", "Items on this page");

/** ① 빠른 웹툰 결과로 현재 페이지 교체 — commit() 경유, ⌘Z 가능. */
export function studioQuickComicReplaceRequest(
  elementCount: number,
): StudioDestructiveActionRequest {
  return {
    id: "studio.quick-comic.replace-page",
    title: words("빠른 웹툰 결과로 현재 페이지 교체", "Replace this page with the quick comic"),
    losses: [{ label: pageElementsLabel(), count: elementCount }],
    gains: [words("빠른 웹툰이 조립한 컷과 말풍선", "Panels and balloons from the quick comic")],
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
    title: words("{page} “{scene}” 장면으로 교체", "Replace {page} with the scene “{scene}”", { page: getLang().startsWith("ko") ? withObjectParticle(input.pageName) : input.pageName, scene: input.sceneName }),
    losses: [
      { label: words("{page}의 요소", "Items on {page}", { page: input.pageName }), count: input.currentElementCount },
    ],
    gains: [words("“{scene}” 장면 레이어 {count}개", "Layers from “{scene}”: {count}", { scene: input.sceneName, count: input.incomingElementCount })],
    reversibility: "undoable",
  };
}

/** ③ 예시 작품 불러오기 — commit() 경유, ⌘Z 가능. */
export function studioStartFromExampleRequest(
  elementCount: number,
): StudioDestructiveActionRequest {
  return {
    id: "studio.example.replace-page",
    title: words("예시 작품 불러오기", "Load the example"),
    losses: [{ label: pageElementsLabel(), count: elementCount }],
    gains: [words("예시 웹툰 한 페이지", "One page of the example webtoon")],
    reversibility: "undoable",
  };
}

/** ④ 이메레스 밑그림 일괄 삭제 — commit() 경유, ⌘Z 가능. */
export function studioRemoveEmeresUnderlaysRequest(
  underlayCount: number,
): StudioDestructiveActionRequest {
  return {
    id: "studio.emeres.remove-underlays",
    title: words("이메레스 밑그림 전부 지우기", "Remove all pose templates"),
    losses: [
      {
        label: words("이메레스 밑그림", "Pose templates"),
        count: underlayCount,
        note: words("그 위에 그린 펜 선은 지워지지 않아요", "The pen lines you drew over them stay"),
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
    title: words("템플릿 적용", "Apply a template"),
    losses: [{ label: pageElementsLabel(), count: input.elementCount }],
    gains: [words("템플릿 컷 {count}개", "Panels from the template: {count}", { count: input.frameCount })],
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
    title: words("컷 템플릿 “{layout}” 적용", "Apply the panel layout “{layout}”", { layout: input.layoutName }),
    losses: [{ label: pageElementsLabel(), count: input.elementCount }],
    gains: [words("선택한 컷 배치", "The panel layout you picked")],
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
    title: words("콜라주로 현재 페이지 교체", "Replace this page with the collage"),
    losses: [{ label: pageElementsLabel(), count: input.elementCount }],
    gains: [words("콜라주 컷 {count}개와 배치한 사진", "Collage panels: {count}, with your photos", { count: input.frameCount })],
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
    title: words("'{name}' 시점으로 문서 복원", "Go back to “{name}”", { name: input.checkpointName }),
    losses: [
      { label: words("현재 페이지", "Your current pages"), count: input.currentPageCount },
      {
        label: words("현재 제목·설명·마스터·캐릭터 설정", "Your current title, description, masters, and characters"),
        note: words("체크포인트에 담긴 값으로 덮어써져요", "Replaced with what the checkpoint has"),
      },
    ],
    gains: [words("'{name}' 시점의 문서 전체", "The whole document as of “{name}”", { name: input.checkpointName })],
    reversibility: "undoable",
    undoNote:
      words("다만 실행 취소는 페이지에만 적용돼요. 제목, 설명, 마스터 같은 문서 정보는 되돌아오지 않아요.", "Undo only brings back pages. The title, description, masters, and other document info don't come back."),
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
    title: words("'{name}' 복구 지점 삭제", "Delete the recovery point “{name}”", { name: input.checkpointName }),
    losses: [
      {
        label: words("복구 지점 '{name}'", "The recovery point “{name}”", { name: input.checkpointName }),
        ...(input.savedAtLabel ? { note: words("{time}에 저장된 스냅샷", "Saved {time}", { time: input.savedAtLabel }) } : {}),
      },
    ],
    reversibility: "irreversible",
  };
}

/** ⑩ 페이지 전체의 수채 번짐 레이어 지우기 — commit() 경유, ⌘Z 가능. */
export function studioClearLivingInkRequest(): StudioDestructiveActionRequest {
  return {
    id: "studio.living-ink.clear-page",
    title: words("현재 페이지의 수채 번짐 레이어 지우기", "Clear this page's watercolor layer"),
    losses: [
      {
        label: words("이 페이지의 수채 번짐 레이어", "This page's watercolor layer"),
        note: words("펜 선과 다른 레이어는 그대로 남아요", "Pen lines and other layers stay"),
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
    title: words("이전 그림을 삭제할까요?", "Delete the previous drawing?"),
    intro: words("이 기기에 남겨 둔 이전 그림만 삭제해요. 지금 화면의 그림과 서버에 저장한 작품을 지우는 기능이 아니에요. 삭제하면 되돌릴 수 없으니, 필요하다면 취소하고 백업 파일을 먼저 받아 주세요.", "This deletes only the previous drawing kept on this device, not what's on screen or saved on the server. It can't be undone, so cancel and download a backup first if you need one."),
    losses: [
      {
        label: words("이 기기에 남겨 둔 이전 그림", "The previous drawing kept on this device"),
        note:
          words("페이지 {pages}개 · 요소 {items}개", "Pages: {pages} · items: {items}", { pages: input.pageCount, items: input.elementCount })
          + (input.savedAtLabel ? words(" ({time} 저장)", " (saved {time})", { time: input.savedAtLabel }) : ""),
      },
    ],
    reversibility: "irreversible",
    confirmLabel: words("이전 그림 영구 삭제", "Delete it for good"),
    cancelLabel: words("그대로 두기", "Keep it"),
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
