import { Brush, Download, FileUp, SplitSquareHorizontal, Wand2 } from "lucide-react";
import { useRef } from "react";

import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { SceneAction } from "@/shared/components/scene/SceneAction";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { LayeredStageDocumentSession } from "./use-layered-stage-document";

type IllustrationPanel = "local" | "tools" | null;

interface ArtworkHeaderProps {
  readonly titleId: string;
  readonly documentId: string;
  readonly status: Pick<LayeredStageDocumentSession, "hydrating" | "storageError" | "saved">;
  readonly locked: boolean;
  readonly illustrationBusy: boolean;
  readonly onImport: (file: File) => void;
  readonly panel: IllustrationPanel;
  readonly onPanelChange: (value: IllustrationPanel) => void;
  readonly compare: boolean;
  readonly onCompare: () => void;
  readonly filesOpen: boolean;
  readonly onFiles: () => void;
}

export function LayeredStageArtworkHeader({
  titleId, documentId, status, locked, illustrationBusy, onImport, panel, onPanelChange, compare, onCompare, filesOpen, onFiles,
}: ArtworkHeaderProps) {
  const bt = useBilingual("StudioLayeredStageWorkbench");
  const chooser = useRef<HTMLInputElement>(null);
  const state = status.hydrating ? bt("원고 불러오는 중", "Loading")
    : status.storageError ? bt("자동 저장 확인 필요", "Check autosave")
      : status.saved ? bt("자동 저장됨", "Saved automatically") : bt("저장 중", "Saving");
  return (
    <header className="flex min-w-0 flex-wrap items-center gap-2">
      <h2 id={titleId} className="sr-only">{bt("레이어 작화", "Layered artwork")}</h2>
      <p role="status" aria-label={bt("원고 저장 상태", "Document save status")} className="m-0 min-w-0 flex-1 text-sm leading-snug text-fg-2">
        <span className="block sm:inline">{documentId === "local-layered-document" ? bt("기본 원고", "Default artwork") : bt("작품별 원고", "Project artwork")}</span>
        <span aria-hidden="true" className="hidden sm:inline"> · </span>{state}
      </p>
      <input
        ref={chooser}
        type="file"
        accept=".psd,.psb,image/png,image/jpeg,image/webp"
        hidden
        disabled={locked}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file && !locked) onImport(file);
        }}
      />
      <SceneAction
        label={bt("그림 불러오기", "Open artwork")}
        icon={FileUp}
        className="px-3! text-sm!"
        disabled={locked}
        onSelect={() => chooser.current?.click()}
      />
      <MoreMenu
        label={bt("원고 더보기", "More artwork options")}
        items={[
          { id: "local", label: bt("기기에서 작화", "On-device illustration"), icon: Brush, active: panel === "local", disabled: illustrationBusy, onSelect: () => onPanelChange(panel === "local" ? null : "local") },
          { id: "tools", label: bt("작화 도구 15종", "15 illustration tools"), icon: Wand2, active: panel === "tools", disabled: illustrationBusy, onSelect: () => onPanelChange(panel === "tools" ? null : "tools") },
          { id: "compare", label: bt("전후 비교", "Compare"), icon: SplitSquareHorizontal, active: compare, onSelect: onCompare },
          { id: "files", label: bt("내보내기·원고 되살리기", "Export and restore"), icon: Download, active: filesOpen, onSelect: onFiles },
        ]}
      />
    </header>
  );
}
