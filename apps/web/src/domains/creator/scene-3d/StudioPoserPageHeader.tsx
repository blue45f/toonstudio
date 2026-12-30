import { ArrowDownToLine, BookOpen, Download, ImageIcon, Redo2, Share2, Undo2, Upload } from "lucide-react";
import type { ComponentProps, ReactElement, ReactNode } from "react";

import { ModalStatusSlot } from "@/shared/components/modal-status-slot";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { cn } from "@/shared/lib/utils";

import { frozenStatus2Text } from "../status-i18n/studio-collaboration-publish-status-i18n";
import { StudioPoserToolRow } from "./StudioPoserToolRow";
import { StudioMannequinEngineStatusBadge } from "./StudioMannequinEngineReadiness";
import type { StudioMannequinPersistenceStatus, StudioPoserPageChrome } from "./poser/studio-mannequin-poser-contracts";

function saveNotice(status: StudioMannequinPersistenceStatus): string {
  if (status === "loading") return frozenStatus2Text("studio.frozenStatus2.mannequin.sqliteLoading", "포즈 상태 불러오는 중");
  if (status === "saving") return frozenStatus2Text("studio.frozenStatus2.mannequin.sqliteSaving", "포즈 상태 저장 중");
  if (status === "memory-only") return frozenStatus2Text("studio.frozenStatus2.mannequin.memoryOnlyTab", "현재 탭 메모리 임시");
  return "";
}

/** 머리 줄의 저장 알림. 방금 찍은 결과 알림이 있으면 그것을 먼저 보인다. */
export function StudioPoserSaveNotice({ status, notice }: {
  readonly status: StudioMannequinPersistenceStatus;
  readonly notice: string | null;
}): ReactElement {
  return (
    <span aria-live="polite" className={cn("sr-only max-w-[14rem] truncate whitespace-nowrap text-xs sm:not-sr-only sm:inline-block", status === "memory-only" ? "text-warn" : "text-fg-3")}>
      {notice ?? saveNotice(status)}
    </span>
  );
}

/** 독립 포즈 화면의 머리 한 줄: 돌아가기, 상태, 할 일 하나, ⋯. */
export function StudioPoserPageHeader({ chrome, titleId, engineState, saveStatus, notice, download, busy, copiedLink, isKo, onCapture, onPhotoPose, onExportJson, onImportJson, onCopyLink }: {
  readonly chrome: StudioPoserPageChrome;
  readonly titleId: string;
  readonly engineState: ComponentProps<typeof StudioMannequinEngineStatusBadge>["state"];
  readonly saveStatus: StudioMannequinPersistenceStatus;
  readonly notice: string | null;
  /** 컷이 아니라 그림 파일로 받는 화면. */
  readonly download: boolean;
  readonly busy: boolean;
  readonly copiedLink: boolean;
  readonly isKo: boolean;
  readonly onCapture: () => void;
  readonly onPhotoPose: () => void;
  readonly onExportJson: () => void;
  readonly onImportJson: () => void;
  readonly onCopyLink: () => void;
}): ReactElement {
  const choose = download ? undefined : chrome.onChooseDestination;
  const Icon = download ? Download : choose ? BookOpen : ArrowDownToLine;
  const label = download ? (isKo ? "PNG 저장" : "Save PNG")
    : choose ? (isKo ? "원고 선택" : "Choose manuscript")
    : (isKo ? "컷에 넣기" : "Add to cut");
  const compactLabel = isKo ? label : download ? "PNG" : choose ? "Choose" : "Add to cut";
  return (
    <header data-studio-mannequin-header="true" data-poser-page-header="" className="flex min-h-14 shrink-0 items-center gap-1 border-b border-line/70 px-2 sm:gap-2 [&_[data-testid=studio-3d-mode-switcher]]:shrink-0">
      {chrome.leading}
      <h2 id={titleId} className="sr-only">3D 데생 인형</h2>
      <span className={engineState === "ready" ? "sr-only" : undefined}><StudioMannequinEngineStatusBadge state={engineState} /></span>
      <StudioPoserSaveNotice status={saveStatus} notice={notice} />
      <ModalStatusSlot className="ml-auto flex min-w-0 items-center justify-end [&>[data-service-status-placement]]:max-h-11 [&_button]:size-11 max-sm:[&_[data-service-status-placement]>.truncate]:sr-only max-sm:[&_[data-service-status-placement]]:gap-0 max-sm:[&_[data-service-status-placement]]:pr-0 max-sm:[&_[data-service-status-placement]]:pl-1.5" />
      <button type="button" onClick={choose ?? onCapture} disabled={busy} title={label} aria-label={label} aria-haspopup={choose ? "dialog" : undefined}
        className="fx-press inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1 rounded-xl bg-accent px-2 max-[379px]:flex-col max-[379px]:gap-0.5 max-[379px]:px-1 min-[430px]:gap-2 sm:px-4 text-sm font-bold text-on-accent disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        <Icon size={18} aria-hidden />
        <span className="whitespace-nowrap text-xs min-[480px]:hidden">{compactLabel}</span>
        <span className="hidden whitespace-nowrap min-[480px]:inline">{label}</span>
      </button>
      <MoreMenu label={isKo ? "포즈 더보기" : "More for this pose"} items={[
        ...chrome.more,
        { label: isKo ? "사진에서 포즈" : "Pose from photo", icon: ImageIcon, onSelect: onPhotoPose },
        { label: isKo ? "포즈 파일 저장" : "Save pose file", icon: Download, onSelect: onExportJson },
        { label: isKo ? "포즈 파일 열기" : "Open pose file", icon: Upload, onSelect: onImportJson },
        { label: copiedLink ? (isKo ? "링크 복사됨" : "Link copied") : (isKo ? "링크 복사" : "Copy link"), icon: Share2, onSelect: onCopyLink },
      ]} />
    </header>
  );
}

/** 도구를 접어 인형만 보일 때 그림 귀퉁이에 두는 되돌리기·다시 실행. 되돌릴 것이 없으면 자리도 없다. */
export function StudioPoserHistoryCorner({ canUndo, canRedo, isKo, onStep }: {
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly isKo: boolean;
  readonly onStep: (direction: "undo" | "redo") => void;
}): ReactElement | null {
  if (!canUndo && !canRedo) return null;
  const steps = [
    ["undo", isKo ? "되돌리기" : "Undo", Undo2, canUndo],
    ["redo", isKo ? "다시 실행" : "Redo", Redo2, canRedo],
  ] as const;
  return (
    <div className="absolute right-3 top-3 z-10 flex gap-1">
      {steps.map(([direction, label, Icon, ready]) => (
        <button key={direction} type="button" aria-label={label} disabled={!ready} onClick={() => onStep(direction)}
          className="grid size-11 place-items-center rounded-xl border border-line bg-panel/95 text-fg disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-accent">
          <Icon size={18} aria-hidden />
        </button>
      ))}
    </div>
  );
}

/** 인형 아래에 펼치는 넓은 도구와 이름표 줄. 접어도 고른 값이 남도록 붙여 둔 채 가리기만 한다. */
export function StudioPoserPageTools({ chrome, tool, fallback, isKo, onChoose }: {
  readonly chrome: StudioPoserPageChrome;
  readonly tool: string | null;
  /** 도구에 내용이 없을 때 놓는 빠른 조절 막대. */
  readonly fallback: ReactNode;
  readonly isKo: boolean;
  readonly onChoose: (next: string | null) => void;
}): ReactElement {
  return (
    <>
      {chrome.tools.map((item) => {
        const shown = tool === item.id || (tool === null && Boolean(item.defaultOpen));
        return (<div key={item.id} hidden={!shown} data-poser-page-tool={item.id} className="max-h-[46%] shrink-0 overflow-y-auto overscroll-contain border-t border-line/70 p-3">{item.lazy && !shown ? null : item.content ?? fallback}</div>);
      })}
      <StudioPoserToolRow tool={tool} tools={chrome.tools} isKo={isKo} onChoose={onChoose} />
    </>
  );
}
