import { Clapperboard, Download, FileJson, PenTool, Play, Share2 } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

import { WorkbenchSheet } from "../studio-shell/WorkbenchSheet";
import type { EasyComicProject } from "./easy-comic-catalog";
import type { EasyComicLibraryController } from "./easy-comic-project-controller";
import { stageEasyComicMotionSeed, stageEasyComicProHandoff } from "./easy-comic-director";
import { EasyComicPdfExportButton } from "./EasyComicPdfExportButton";
import { hasEasyComicDialogueOverflow } from "./easy-comic-svg-renderer";

const TILE = "fx-press flex min-h-24 w-full flex-col items-center justify-center gap-2 rounded-xl border border-line bg-panel p-3 text-sm font-semibold text-fg hover:bg-raised disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&_svg]:size-7 [&_svg]:text-accent";

export interface EasyComicExportSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly project: EasyComicProject;
  readonly assetDataUrls: Readonly<Record<string, string>>;
  readonly controller: EasyComicLibraryController;
  readonly exportingPng: boolean;
  readonly sharing: boolean;
  readonly locked: boolean;
  readonly status: string;
  readonly promoUrl: string;
  readonly proStudioUrl: string;
  readonly onStatus: (message: string) => void;
  readonly onPng: () => void;
  readonly onJson: () => void;
  readonly onShare: () => void;
}

/** 다 만든 뒤에 하는 일: 파일로 받기 셋, 다른 화면으로 이어 가기 넷. */
export function EasyComicExportSheet({
  open, onClose, project, assetDataUrls, controller, exportingPng, sharing, locked, status, promoUrl, proStudioUrl, onStatus, onPng, onJson, onShare,
}: EasyComicExportSheetProps) {
  const bt = useBilingual("EasyComicExportSheet");
  const overflow = open && hasEasyComicDialogueOverflow(project);
  const overflowMessage = bt("대사가 말풍선에 다 들어가지 않아요. 줄바꿈을 줄이거나 컷을 나눈 뒤 그림을 내보내 주세요. JSON 저장은 가능해요.", "Some dialogue does not fit. Reduce line breaks or split the panel before exporting images. JSON export is still available.");
  return (
    <WorkbenchSheet title={bt("내보내기", "Export")} open={open} onClose={onClose}>
      {overflow ? <p role="status" data-testid="easy-comic-export-dialogue-overflow" className="mb-2 rounded-lg border border-line bg-panel p-2 text-sm text-fg">{overflowMessage}</p> : null}
      <fieldset disabled={locked} className="m-0 grid min-w-0 grid-cols-3 gap-2 border-0 p-0" aria-label={bt("파일로 받기", "Download")}>
        <button type="button" disabled={exportingPng || overflow} onClick={onPng} className={TILE}>
          <Download aria-hidden="true" />{exportingPng ? bt("PNG 준비 중…", "Preparing PNG…") : bt("PNG 저장", "Save PNG")}
        </button>
        <EasyComicPdfExportButton project={project} assetDataUrls={assetDataUrls} controller={controller} onStatus={onStatus} className={TILE} disabled={overflow} />
        <button type="button" onClick={onJson} className={TILE}><FileJson aria-hidden="true" />{bt("JSON 저장", "Save JSON")}</button>
      </fieldset>
      <nav aria-label={bt("이어서 만들기", "Continue in")} className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Link href="/studio/motion-webtoon" data-testid="easy-comic-open-motion-link" className={TILE}
          aria-disabled={overflow}
          onClick={(event) => {
            if (overflow) { event.preventDefault(); onStatus(overflowMessage); return; }
            stageEasyComicMotionSeed(project, assetDataUrls);
          }}><Play aria-hidden="true" />{bt("움직이기", "Animate")}</Link>
        <Link href={proStudioUrl} className={TILE} onClick={() => stageEasyComicProHandoff(project)}>
          <PenTool aria-hidden="true" />{bt("직접 그리기", "Draw it")}</Link>
        <Link href={promoUrl} className={TILE}><Clapperboard aria-hidden="true" />{bt("예고편", "Trailer")}</Link>
        <button type="button" disabled={sharing || locked || overflow} onClick={onShare} className={TILE}>
          <Share2 aria-hidden="true" />{sharing ? bt("준비 중…", "Preparing…") : bt("그룹 보드", "Group board")}
        </button>
      </nav>
      <p role="status" className="mt-3 min-h-5 text-sm text-fg-2">{status}</p>
    </WorkbenchSheet>
  );
}
