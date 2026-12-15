import type { Dispatch, MutableRefObject, SetStateAction } from "react";

import type {
  BalloonStyle,
  PlacedBalloon,
} from "../balloon-sfx-placement-proposer";
import type { CameraFramingType } from "../camera-framing-continuity-coach";
import type {
  OneLineOrchestratorSession,
  ResolvedOrchestratorView,
} from "../oneline-multi-advisor-chain/oneline-orchestrator-engine";
import type { BubbleVariant } from "../studio-assets";
import type { Tool } from "../workspace/editor-tool-model";
import type { BubbleEl, El, TextEl } from "../studio-element-model";
import { uid } from "../workspace/studio-id";
import type { PageState } from "../project/page-state";
import { createStudioStickyNoteElement } from "../workspace/sticky-note";

const DIRECTOR_CANVAS_BASE_W = 800;
const DIRECTOR_CANVAS_BASE_H = 1200;
export const DIRECTOR_ELEMENT_NAME_PREFIX = "4대 연출 ";
const DIRECTOR_CUE_NOTE_NAME = "4대 연출 큐 노트";
const DIRECTOR_SFX_NAME = "4대 연출 효과음";
const DIRECTOR_NOTE_TAG_PREFIX = "[4대 원라인 연출]";

const BALLOON_STYLE_TO_VARIANT: Readonly<Record<BalloonStyle, BubbleVariant>> = {
  oval: "speech",
  "shout-burst": "shout",
  "whisper-dashed": "whisper",
  "thought-cloud": "thought",
  "tension-jagged": "angry",
};

const CAMERA_TYPE_TO_SHOT_TAGS: Readonly<Record<CameraFramingType, { readonly shotType: string; readonly cameraAngle: string }>> = {
  "low-angle-closeup": { shotType: "cu", cameraAngle: "low" },
  "over-the-shoulder": { shotType: "ots", cameraAngle: "over-shoulder" },
  "dutch-tilt": { shotType: "mcu", cameraAngle: "dutch" },
  "high-angle-wide": { shotType: "ws", cameraAngle: "high" },
  "rule-of-thirds-eye": { shotType: "ms", cameraAngle: "eye-level" },
  "eyeline-insert": { shotType: "insert", cameraAngle: "eye-level" },
};

function mapTailDirection(direction: PlacedBalloon["tailDirection"]): BubbleEl["tailDirection"] {
  if (direction === "top" || direction === "top-left" || direction === "top-right") return "top";
  if (direction === "left" || direction === "right" || direction === "bottom") return direction;
  return "bottom";
}

function resolveDirectorSlotFlags(session: OneLineOrchestratorSession): {
  readonly expression: boolean;
  readonly lighting: boolean;
  readonly camera: boolean;
  readonly balloon: boolean;
} {
  if (session.status === "applied") {
    return { expression: true, lighting: true, camera: true, balloon: true };
  }
  const hasAnyApplied = Boolean(
    session.applied.expression || session.applied.lighting || session.applied.camera || session.applied.balloon,
  );
  if (hasAnyApplied) {
    return {
      expression: Boolean(session.applied.expression),
      lighting: Boolean(session.applied.lighting),
      camera: Boolean(session.applied.camera),
      balloon: Boolean(session.applied.balloon),
    };
  }
  const latestSlot = session.history.at(-1)?.slot;
  if (latestSlot === "expression" || latestSlot === "lighting" || latestSlot === "camera" || latestSlot === "balloon") {
    return {
      expression: latestSlot === "expression",
      lighting: latestSlot === "lighting",
      camera: latestSlot === "camera",
      balloon: latestSlot === "balloon",
    };
  }
  return { expression: true, lighting: true, camera: true, balloon: true };
}

function mergeDirectorPageNote(existingNote: string | undefined, summaryLine: string): string {
  const retainedLines = (existingNote ?? "")
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0 && !line.startsWith(DIRECTOR_NOTE_TAG_PREFIX));
  return [...retainedLines, `${DIRECTOR_NOTE_TAG_PREFIX} ${summaryLine}`].join("\n");
}

function upsertNamedDirectorElements(
  existingElements: readonly El[],
  generated: readonly El[],
  replaceNames: ReadonlySet<string>,
): El[] {
  const kept = existingElements.filter((el) => !(el.name && replaceNames.has(el.name)));
  return [...kept, ...generated];
}

export interface PlannedOneLineDirectorPageUpdate {
  readonly nextPage: PageState;
  readonly primarySelectedId: string | null;
  readonly balloonCount: number;
  readonly sfxCount: number;
}

export function planOneLineDirectorPageUpdate(
  page: PageState,
  view: ResolvedOrchestratorView,
  session: OneLineOrchestratorSession,
  canvasWidth = DIRECTOR_CANVAS_BASE_W,
): PlannedOneLineDirectorPageUpdate {
  const flags = resolveDirectorSlotFlags(session);
  const existingByName = new Map<string, El>();
  for (const element of page.elements) {
    if (element.name) existingByName.set(element.name, element);
  }

  const safeCanvasW = Math.max(320, Math.round(canvasWidth));
  const targetHeight = Math.max(480, Math.min(page.canvasH, DIRECTOR_CANVAS_BASE_H));
  const scaleX = safeCanvasW / DIRECTOR_CANVAS_BASE_W;
  const scaleY = targetHeight / DIRECTOR_CANVAS_BASE_H;

  const replaceNames = new Set<string>([DIRECTOR_CUE_NOTE_NAME]);
  const generated: El[] = [];
  let primarySelectedId: string | null = null;
  let balloonCount = 0;
  let sfxCount = 0;

  if (flags.balloon) {
    for (const element of page.elements) {
      if (element.name?.startsWith(`${DIRECTOR_ELEMENT_NAME_PREFIX}대사 #`)) {
        replaceNames.add(element.name);
      }
    }
    replaceNames.add(DIRECTOR_SFX_NAME);

    view.balloon.proposal.balloons.forEach((balloon, index) => {
      const name = `${DIRECTOR_ELEMENT_NAME_PREFIX}대사 #${index + 1}`;
      replaceNames.add(name);
      const id = existingByName.get(name)?.id ?? uid();
      const width = Math.max(120, Math.round(balloon.box.width * scaleX));
      const height = Math.max(64, Math.round(balloon.box.height * scaleY));
      const x = Math.max(12, Math.min(safeCanvasW - width - 12, Math.round(balloon.box.x * scaleX)));
      const y = Math.max(12, Math.min(page.canvasH - height - 12, Math.round(balloon.box.y * scaleY)));
      const tailMidX = balloon.box.x + balloon.box.width * 0.5;
      const bubbleEl: BubbleEl & { name: string } = {
        id,
        type: "bubble",
        name,
        variant: BALLOON_STYLE_TO_VARIANT[balloon.style] ?? "speech",
        text: balloon.text,
        x,
        y,
        width,
        height,
        fill: "#ffffff",
        textFill: "#18181b",
        stroke: "#18181b",
        strokeWidth: 2,
        rotation: 0,
        fontSize: 22,
        align: "center",
        autoShrinkText: true,
        tail: balloon.tailTipX >= tailMidX ? "right" : "left",
        tailDirection: mapTailDirection(balloon.tailDirection),
        tailAnchorPoint: {
          x: Math.round(balloon.tailTipX * scaleX),
          y: Math.round(balloon.tailTipY * scaleY),
        },
      };
      if (primarySelectedId === null) primarySelectedId = id;
      generated.push(bubbleEl);
      balloonCount += 1;
    });

    const sfx = view.balloon.proposal.sfx;
    if (sfx && sfx.text.trim().length > 0) {
      const sfxId = existingByName.get(DIRECTOR_SFX_NAME)?.id ?? uid();
      const sfxWidth = Math.max(96, Math.round(sfx.box.width * scaleX));
      const sfxEl: TextEl & { name: string } = {
        id: sfxId,
        type: "text",
        name: DIRECTOR_SFX_NAME,
        text: sfx.text.trim(),
        x: Math.max(12, Math.min(safeCanvasW - sfxWidth - 12, Math.round(sfx.box.x * scaleX))),
        y: Math.max(12, Math.min(page.canvasH - 64, Math.round(sfx.box.y * scaleY))),
        width: sfxWidth,
        fontSize: Math.max(24, Math.min(72, Math.round(sfx.fontSize * Math.min(scaleX, 1)))),
        fill: "#18181b",
        stroke: "#ffffff",
        strokeWidth: 6,
        paintOrder: "stroke",
        fontStyle: "bold",
        align: "center",
        rotation: sfx.rotationDeg,
      };
      if (primarySelectedId === null) primarySelectedId = sfxId;
      generated.push(sfxEl);
      sfxCount = 1;
    }
  }

  const cueParts: string[] = [];
  if (flags.expression) cueParts.push(`[표정] ${view.expression.proposal.titleKo}`);
  if (flags.lighting) {
    cueParts.push(`[조명] ${view.lighting.proposal.titleKo} (${view.lighting.proposal.rig.keyLight.kelvin}K)`);
  }
  if (flags.camera) {
    cueParts.push(`[카메라] ${view.camera.proposal.titleKo} (${view.camera.proposal.cameraRig.focalLengthMm}mm)`);
  }
  if (flags.balloon) cueParts.push(`[말풍선·SFX] ${view.balloon.proposal.titleKo} · ${view.balloon.proposal.sfx.text}`);

  const noteId = existingByName.get(DIRECTOR_CUE_NOTE_NAME)?.id ?? uid();
  const noteCard = createStudioStickyNoteElement({
    id: noteId,
    x: 24,
    y: 24,
    width: Math.min(260, Math.max(180, Math.round(safeCanvasW * 0.34))),
    fontSize: 13,
    presetId: "lemon",
    text: `${view.recipeLabelKo}\n${cueParts.join("\n")}`,
  });
  const cueNoteEl: El = { ...noteCard, name: DIRECTOR_CUE_NOTE_NAME };
  if (primarySelectedId === null) primarySelectedId = noteId;
  generated.push(cueNoteEl);

  const cameraTags = flags.camera
    ? CAMERA_TYPE_TO_SHOT_TAGS[view.camera.proposal.framingType]
    : null;
  const nextPage: PageState = {
    ...page,
    ...(cameraTags ? { shotType: cameraTags.shotType, cameraAngle: cameraTags.cameraAngle } : {}),
    note: mergeDirectorPageNote(page.note, `${view.recipeLabelKo} · ${cueParts.join(" / ")}`),
    elements: upsertNamedDirectorElements(page.elements, generated, replaceNames),
  };

  return {
    nextPage,
    primarySelectedId,
    balloonCount,
    sfxCount,
  };
}

export function runStudioApplyOneLineDirectorBundle({
  view,
  session,
  canvasWidth,
  pages,
  pagesHistoryRef,
  pagesHiRef,
  currentPageId,
  currentPageIdRef,
  activePageMutationLocked,
  masterEditMode,
  markStudioDocumentChanged,
  commitPages,
  setSelectedId,
  setTool,
  setStatusNotice,
  announceDrawingShortcut,
  setError,
  setAiSuperSuiteOpen,
}: {
  readonly view: ResolvedOrchestratorView;
  readonly session: OneLineOrchestratorSession;
  readonly canvasWidth: number;
  readonly pages: PageState[];
  readonly pagesHistoryRef: MutableRefObject<PageState[][]>;
  readonly pagesHiRef: MutableRefObject<number>;
  readonly currentPageId: string;
  readonly currentPageIdRef: MutableRefObject<string>;
  readonly activePageMutationLocked: boolean;
  readonly masterEditMode: boolean;
  readonly markStudioDocumentChanged: () => boolean;
  readonly commitPages: (nextPages: PageState[]) => boolean;
  readonly setSelectedId: Dispatch<SetStateAction<string | null>>;
  readonly setTool: Dispatch<SetStateAction<Tool>>;
  readonly setStatusNotice: Dispatch<SetStateAction<string | null>>;
  readonly announceDrawingShortcut: (msg: string) => void;
  readonly setError: Dispatch<SetStateAction<string | null>>;
  readonly setAiSuperSuiteOpen: Dispatch<SetStateAction<boolean | null>>;
}): void {
  if (activePageMutationLocked) {
    const message = "잠긴 페이지에는 4대 원라인 연출을 적용할 수 없어요.";
    setError(message);
    throw new Error(message);
  }
  if (masterEditMode) {
    const message = "공통 마스터 편집 모드에서는 컷 연출을 적용할 수 없어요.";
    setError(message);
    throw new Error(message);
  }
  const latestPages = pagesHistoryRef.current[pagesHiRef.current] ?? pages;
  const targetPageId = currentPageIdRef.current || currentPageId;
  const targetPage = latestPages.find((page) => page.id === targetPageId);
  if (!targetPage) {
    const message = "현재 활성 컷을 찾지 못해 4대 원라인 연출을 적용할 수 없어요.";
    setError(message);
    throw new Error(message);
  }
  const planned = planOneLineDirectorPageUpdate(targetPage, view, session, canvasWidth);
  if (!markStudioDocumentChanged()) {
    const message = "저장 상태 준비에 실패해 4대 원라인 연출을 적용하지 못했어요.";
    setError(message);
    throw new Error(message);
  }
  const nextPages = latestPages.map((page) => (page.id === targetPage.id ? planned.nextPage : page));
  if (!commitPages(nextPages)) {
    const message = "현재 편집 잠금이나 동기화 조건으로 인해 컷 반영이 보류되었어요.";
    setError(message);
    throw new Error(message);
  }
  setError(null);
  if (planned.primarySelectedId) {
    setSelectedId(planned.primarySelectedId);
  }
  setTool("select");
  const notice = session.status === "applied"
    ? `4대 원라인 연출(${view.recipeLabelKo})을 컷에 반영했어요. (말풍선 ${planned.balloonCount}개 · 효과음 ${planned.sfxCount}개 · Ctrl+Z 되돌리기 가능)`
    : `선택한 연출 항목을 컷에 반영했어요. (${session.appliedSlotCount}/4 적용 · Ctrl+Z 되돌리기 가능)`;
  setStatusNotice(notice);
  announceDrawingShortcut(notice);
  if (session.status === "applied") {
    setAiSuperSuiteOpen(false);
  }
}
