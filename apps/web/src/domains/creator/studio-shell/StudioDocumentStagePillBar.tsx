import { Box, Brush, Columns3, PanelsTopLeft, ScanEye } from "lucide-react";
import type { KeyboardEvent } from "react";

import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import type { StudioDocumentWorkspaceId } from "../project/document-workspace";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("StudioDocumentStagePillBar", ko, en);

export type StudioCanonicalStageId = "storyboard" | "3d" | "draw" | "comic" | "review";

interface StagePillDefinition {
  readonly id: StudioCanonicalStageId;
  readonly workspace: StudioDocumentWorkspaceId;
  readonly labelKo: string;
  readonly labelEn: string;
}

const STAGE_PILLS: readonly StagePillDefinition[] = [
  { id: "storyboard", workspace: "storyboard", labelKo: "콘티", labelEn: "Storyboard" },
  { id: "3d", workspace: "3d", labelKo: "3D 배경", labelEn: "3D scene" },
  { id: "draw", workspace: "draw", labelKo: "그리기·채색", labelEn: "Draw & color" },
  { id: "comic", workspace: "comic", labelKo: "웹툰 편집", labelEn: "Edit webtoon" },
  { id: "review", workspace: "review", labelKo: "검토·내보내기", labelEn: "Review & export" },
] as const;

const STAGE_ICONS = {
  storyboard: Columns3,
  "3d": Box,
  draw: Brush,
  comic: PanelsTopLeft,
  review: ScanEye,
} as const;

function moveWorkspaceFocus(event: KeyboardEvent<HTMLButtonElement>) {
  if (event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const buttons = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("[data-studio-stage-pill]");
  if (!buttons?.length) return;
  const index = Array.from(buttons).indexOf(event.currentTarget);
  const count = buttons.length;
  const next = event.key === "ArrowRight" ? (index + 1) % count
    : event.key === "ArrowLeft" ? (index + count - 1) % count
    : event.key === "Home" ? 0
    : event.key === "End" ? count - 1 : -1;
  if (next < 0) return;
  event.preventDefault();
  buttons[next]?.focus();
}

export function StudioDocumentStagePillBar({
  workspace,
  onSelectWorkspace,
  className,
}: {
  readonly workspace: StudioDocumentWorkspaceId;
  readonly onSelectWorkspace: (workspace: StudioDocumentWorkspaceId) => void;
  readonly className?: string;
}) {
  useBilingualI18nRevision();

  return (
    <nav
      aria-label={bi("작업공간 바로가기", "Workspace shortcuts")}
      data-studio-stage-pill-bar="true"
      className={cn("studio-document-shortcuts", className)}
    >
      <div>
        {STAGE_PILLS.map((stage) => {
          // 작업공간은 문서 종류다. 이를 실제 회차 공정이나 진행 상태로 추정하지 않는다.
          const active = stage.workspace === workspace;
          const Icon = STAGE_ICONS[stage.id];
          return (
            <button
              key={stage.id}
              type="button"
              aria-pressed={active}
              data-studio-stage-pill={stage.id}
              data-studio-allow-press-feedback="true"
              onClick={() => onSelectWorkspace(stage.workspace)}
              onKeyDown={moveWorkspaceFocus}
              className="inline-flex min-h-11 items-center justify-center gap-2 px-2 text-sm font-bold"
            >
              <Icon size={17} aria-hidden="true" />
              {bi(stage.labelKo, stage.labelEn)}
            </button>
          );
        })}
      </div>
    </nav>
  );
}
