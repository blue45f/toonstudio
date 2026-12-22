import { ArrowRight, HardDrive, Layers, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";

import { PictureTile } from "@/shared/components/scene/PictureTile";
import type { WorkflowVisual } from "@/shared/components/site-experience/workflow-illustration";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export type StudioFastStartId = "webtoon-vertical" | "four-cut-classic" | "bg3d-stage" | "psd-image-import";

export interface StudioFormatVisualItem {
  readonly id: StudioFastStartId;
  readonly href: string;
  readonly kind: WorkflowVisual;
  readonly artSrc: string;
  readonly labelKo: string;
  readonly labelEn: string;
  /** 화면 읽기에만 들려주는 한마디. 눈에는 그림이 말한다. */
  readonly hintKo: string;
  readonly hintEn: string;
}

const STUDIO_FORMAT_VISUAL_ITEMS: readonly StudioFormatVisualItem[] = [
  {
    id: "webtoon-vertical", kind: "create",
    href: "/studio/new?kind=webtoon&template=webtoon-vertical",
    artSrc: "/brand/ink-tide/formats/scroll.webp",
    labelKo: "세로 웹툰", labelEn: "Webtoon", hintKo: "세로 스크롤 원고 시작", hintEn: "Start a vertical scroll",
  },
  {
    id: "four-cut-classic", kind: "storyboard",
    href: "/studio/new?kind=four-cut&template=four-cut-classic",
    artSrc: "/brand/ink-tide/formats/four-cut.webp",
    labelKo: "4컷 만화", labelEn: "4-panel", hintKo: "정사각 4컷 시작", hintEn: "Start a 4-panel comic",
  },
  {
    id: "bg3d-stage", kind: "spatial",
    href: "/studio/bg3d",
    artSrc: "/brand/ink-tide/formats/stage.webp",
    labelKo: "3D 장면", labelEn: "3D scene", hintKo: "공간과 구도 잡기", hintEn: "Stage space and camera",
  },
  {
    id: "psd-image-import", kind: "recovery",
    href: "/studio/import",
    artSrc: "/brand/ink-tide/formats/import.webp",
    labelKo: "파일 열기", labelEn: "Open file", hintKo: "PSD · ORA · PNG 원고", hintEn: "PSD, ORA, or PNG",
  },
] as const;

/** 시작 형식 하나. 그림이 칸을 채우고 이름만 남는다. */
export function StudioFormatVisualCard({ item }: { readonly item: StudioFormatVisualItem }) {
  const bt = useBilingual("StudioProjectLibraryFastStartStrip");
  return (
    <PictureTile
      to={item.href}
      label={bt(item.labelKo, item.labelEn)}
      description={bt(item.hintKo, item.hintEn)}
      ratio="square"
      className="min-h-11"
      art={<img src={item.artSrc} alt="" width={560} height={560} loading="lazy" decoding="async" data-visual-purpose={item.kind} />}
    />
  );
}

/** 네 가지 시작 그림(세로 웹툰 · 4컷 만화 · 3D 장면 · 파일 열기). */
export function StudioFormatVisualCardsGrid() {
  return (
    <>
      {STUDIO_FORMAT_VISUAL_ITEMS.map((item) => (
        <StudioFormatVisualCard key={item.id} item={item} />
      ))}
    </>
  );
}

const STORAGE_FLOW_NODES = [
  { id: "autosave", domain: "draw", icon: HardDrive, titleKo: "임시 저장", titleEn: "Autosave", subKo: "기기 자동 보관", subEn: "Kept on device" },
  { id: "manuscript", domain: "3d", icon: Layers, titleKo: "내 원고", titleEn: "Manuscripts", subKo: "정식 저장·버전", subEn: "Save & versions" },
  { id: "backup", domain: "market", icon: ShieldCheck, titleKo: "안전 백업", titleEn: "Safe backup", subKo: "백업·게시 분리", subEn: "Backup & publish" },
] as const;

/** 저장·관리 서랍의 3단락 장문을 3노드 시각 흐름 칩으로 압축한다. */
export function StudioStorageFlowStrip({ showActiveSummary }: { readonly showActiveSummary: boolean }) {
  const bt = useBilingual("StudioProjectLibraryManagementContent");
  return (
    <div className="mb-3 space-y-2" data-studio-storage-flow="true">
      <ol aria-label={bt("저장 흐름 3단계", "3-step storage flow")} className="atelier-visual-strip" data-spectrum-domain="3d">
        {STORAGE_FLOW_NODES.map((node, index) => {
          const Icon = node.icon;
          return (
            <li key={node.id} className="flex min-w-0 items-center gap-1.5">
              <div className="atelier-visual-strip__step flex-1" data-spectrum-domain={node.domain}>
                <span className="atelier-visual-strip__index" aria-hidden="true">{index + 1}</span>
                <Icon size={15} strokeWidth={1.7} className="shrink-0 text-fg-2" aria-hidden="true" />
                <span className="min-w-0">
                  <strong className="block truncate text-xs font-semibold text-fg [word-break:keep-all]">{bt(node.titleKo, node.titleEn)}</strong>
                  <span className="block truncate text-xs text-fg-3 [word-break:keep-all]">{bt(node.subKo, node.subEn)}</span>
                </span>
              </div>
              {index < STORAGE_FLOW_NODES.length - 1 ? <ArrowRight size={14} className="hidden shrink-0 text-fg-3 sm:block" aria-hidden="true" /> : null}
            </li>
          );
        })}
      </ol>
      {showActiveSummary ? (
        <div className="space-y-0.5 text-xs leading-5 text-fg-3 [word-break:keep-all]">
          <p>{bt("저장 설정이 있는 프로젝트예요. 실제 저장 위치와 완료 시각은 원고에서 확인하세요.", "These projects have save settings. Check the manuscript for the actual destination and completed save time.")}</p>
          <p>{bt("휴지통의 완전 삭제만 되돌릴 수 없어요.", "Only permanent deletion from Trash cannot be undone.")}</p>
        </div>
      ) : null}
    </div>
  );
}

const EMPTY_STATE_ART = {
  search: "/brand/ink-tide/states/search.webp",
  archived: "/brand/ink-tide/states/shelf.webp",
  trash: "/brand/ink-tide/states/trash.webp",
  active: "/brand/ink-tide/states/blank.webp",
} as const;

/** 검색 결과 없음·빈 보관함·빈 휴지통: 그림 한 장과 할 일. */
export function StudioEmptyEmblemLauncher({
  state, title, description, actions,
}: {
  readonly state: "search" | "archived" | "trash" | "active";
  readonly title: string;
  readonly description: string;
  readonly actions: ReactNode;
}) {
  return (
    <section data-studio-empty-state={state} className="px-5 py-8 text-center sm:py-10">
      <img src={EMPTY_STATE_ART[state]} alt="" width={560} height={560} loading="lazy" decoding="async" className="mx-auto block size-44 rounded-2xl object-cover sm:size-56" />
      <h2 className="mt-4 text-xl font-semibold text-fg [word-break:keep-all]">{title}</h2>
      <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-fg-2 [word-break:keep-all]">{description}</p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{actions}</div>
    </section>
  );
}
