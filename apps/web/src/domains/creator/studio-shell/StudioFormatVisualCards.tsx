import { ArrowRight, ArrowUpRight, HardDrive, Layers, ShieldCheck } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

import type { WorkflowVisual } from "@/shared/components/site-experience/workflow-illustration";
import { usePointerTilt } from "@/shared/hooks/use-pointer-tilt";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import Link from "@/shared/navigation/router-link";

export type StudioFastStartTone = "draw" | "character" | "3d" | "market";
export type StudioFastStartId = "webtoon-vertical" | "four-cut-classic" | "bg3d-stage" | "psd-image-import";

export interface StudioFormatVisualItem {
  readonly id: StudioFastStartId;
  readonly tone: StudioFastStartTone;
  readonly href: string;
  readonly kind: WorkflowVisual;
  readonly emblemSrc: string;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly tagKo: string;
  readonly tagEn: string;
}

const STUDIO_FORMAT_VISUAL_ITEMS: readonly StudioFormatVisualItem[] = [
  {
    id: "webtoon-vertical", tone: "draw", kind: "create",
    href: "/studio/new?kind=webtoon&template=webtoon-vertical",
    emblemSrc: "/brand/toonstudio-premium-icons/canvas.webp",
    labelKo: "세로 웹툰 시작", labelEn: "Start a webtoon", tagKo: "세로 스크롤", tagEn: "Vertical scroll",
  },
  {
    id: "four-cut-classic", tone: "character", kind: "storyboard",
    href: "/studio/new?kind=four-cut&template=four-cut-classic",
    emblemSrc: "/brand/toonstudio-premium-icons/story.webp",
    labelKo: "4컷 만화 시작", labelEn: "Start a 4-panel comic", tagKo: "정사각 4컷", tagEn: "4-panel grid",
  },
  {
    id: "bg3d-stage", tone: "3d", kind: "spatial",
    href: "/studio/bg3d",
    emblemSrc: "/brand/toonstudio-premium-icons/background.webp",
    labelKo: "3D 장면 만들기", labelEn: "Build a 3D scene", tagKo: "공간·구도", tagEn: "3D staging",
  },
  {
    id: "psd-image-import", tone: "market", kind: "recovery",
    href: "/studio/import",
    emblemSrc: "/brand/toonstudio-premium-icons/assets.webp",
    labelKo: "원고 파일 불러오기", labelEn: "Import a manuscript", tagKo: "PSD · ORA · PNG", tagEn: "PSD · ORA · PNG",
  },
] as const;

function pigmentVars(tone: StudioFastStartTone): CSSProperties {
  const fallback = tone === "3d" ? "var(--color-cool)" : tone === "market" ? "var(--color-good)" : "var(--color-accent)";
  return {
    "--spectrum-domain-pigment": `var(--spectrum-pigment-${tone}, ${fallback})`,
    "--spectrum-domain-pigment-soft": `var(--spectrum-pigment-${tone}-soft, var(--color-accent-soft))`,
    "--spectrum-domain-pigment-border": `var(--spectrum-pigment-${tone}-border, var(--color-line-strong))`,
  } as CSSProperties;
}

/** 4대 포맷 미니 3D 판형 SVG 다이어그램(원시 색상 0건, OKLCH 의미 토큰 전용). */
function StudioFormatMiniDiagram({ id }: { readonly id: StudioFastStartId }) {
  if (id === "webtoon-vertical") {
    return (
      <svg viewBox="0 0 40 44" className="h-9 w-8 shrink-0" aria-hidden="true">
        <rect x="11" y="4" width="22" height="36" rx="4" fill="var(--color-raised)" opacity="0.7" />
        <rect x="7" y="2" width="22" height="36" rx="4" fill="var(--color-card)" stroke="var(--spectrum-domain-pigment, var(--color-accent))" strokeWidth="1.5" />
        <rect x="10" y="6" width="16" height="7" rx="1.5" fill="var(--spectrum-domain-pigment-soft, var(--color-accent-soft))" />
        <rect x="10" y="15.5" width="16" height="11" rx="1.5" fill="var(--spectrum-domain-pigment, var(--color-accent))" opacity="0.82" />
        <rect x="10" y="29" width="16" height="5.5" rx="1.5" fill="var(--color-raised)" stroke="var(--color-line-strong)" strokeWidth="0.9" />
      </svg>
    );
  }
  if (id === "four-cut-classic") {
    return (
      <svg viewBox="0 0 42 42" className="h-9 w-9 shrink-0" aria-hidden="true">
        <rect x="7" y="6" width="30" height="30" rx="4.5" fill="var(--color-raised)" opacity="0.65" />
        <rect x="4" y="4" width="30" height="30" rx="4.5" fill="var(--color-card)" stroke="var(--spectrum-domain-pigment, var(--color-accent))" strokeWidth="1.5" />
        <rect x="7.5" y="7.5" width="10.5" height="10.5" rx="2" fill="var(--spectrum-domain-pigment, var(--color-accent))" opacity="0.82" />
        <rect x="20" y="7.5" width="10.5" height="10.5" rx="2" fill="var(--spectrum-domain-pigment-soft, var(--color-accent-soft))" />
        <rect x="7.5" y="20" width="10.5" height="10.5" rx="2" fill="var(--color-raised)" stroke="var(--color-line-strong)" strokeWidth="0.9" />
        <rect x="20" y="20" width="10.5" height="10.5" rx="2" fill="var(--spectrum-domain-pigment-soft, var(--color-accent-soft))" />
      </svg>
    );
  }
  if (id === "bg3d-stage") {
    return (
      <svg viewBox="0 0 44 42" className="h-9 w-9 shrink-0" aria-hidden="true">
        <polygon points="22,4 38,13 22,22 6,13" fill="var(--spectrum-domain-pigment-soft, var(--color-accent-soft))" stroke="var(--spectrum-domain-pigment, var(--color-cool))" strokeWidth="1.4" />
        <polygon points="6,13 22,22 22,38 6,29" fill="var(--color-card)" stroke="var(--spectrum-domain-pigment, var(--color-cool))" strokeWidth="1.4" />
        <polygon points="38,13 22,22 22,38 38,29" fill="var(--spectrum-domain-pigment, var(--color-cool))" opacity="0.28" stroke="var(--spectrum-domain-pigment, var(--color-cool))" strokeWidth="1.4" />
        <line x1="14" y1="8.5" x2="30" y2="17.5" stroke="var(--spectrum-domain-pigment, var(--color-cool))" strokeWidth="0.9" opacity="0.65" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 44 42" className="h-9 w-9 shrink-0" aria-hidden="true">
      <rect x="11" y="13" width="26" height="22" rx="4" fill="var(--color-raised)" stroke="var(--color-line-strong)" strokeWidth="1.2" />
      <rect x="6" y="7" width="26" height="22" rx="4" fill="var(--color-card)" stroke="var(--spectrum-domain-pigment, var(--color-good))" strokeWidth="1.5" />
      <path d="M19 23V12m0 0l-4 4m4-4l4 4" fill="none" stroke="var(--spectrum-domain-pigment, var(--color-good))" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** 3D 틸트 + 도메인 안료 림 + 미니 판형 SVG + 3D 엠블럼이 결합된 개별 시작 카드. */
export function StudioFormatVisualCard({ item }: { readonly item: StudioFormatVisualItem }) {
  const bt = useBilingual("StudioProjectLibraryFastStartStrip");
  const tilt = usePointerTilt<HTMLAnchorElement>({ maxTilt: 4.4, perspectivePx: 880, enableSpecularRim: true });

  return (
    <Link
      ref={tilt.ref}
      href={item.href}
      data-studio-fast-start-item={item.id}
      data-fast-start-tone={item.tone}
      style={pigmentVars(item.tone)}
      {...tilt.handlers}
      className="atelier-chromatic-card studio-vivid-start-tile fx-press group min-h-11 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <span data-visual-purpose={item.kind} aria-hidden="true" className="atelier-emblem-stage size-12 p-1.5 sm:size-14">
        <img src={item.emblemSrc} alt="" width={44} height={44} loading="lazy" decoding="async" className="size-full object-contain" />
      </span>
      <span className="studio-vivid-start-copy min-w-0 flex-1">
        <span className="studio-vivid-start-label [word-break:keep-all]">{bt(item.labelKo, item.labelEn)}</span>
        <span className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-fg-2 [word-break:keep-all]">
          <StudioFormatMiniDiagram id={item.id} />
          <span className="truncate">{bt(item.tagKo, item.tagEn)}</span>
        </span>
      </span>
      <ArrowUpRight size={16} aria-hidden="true" className="studio-vivid-start-arrow" />
    </Link>
  );
}

/** 4대 포맷 비주얼 카드 묶음(세로 웹툰 · 4컷 만화 · 3D 장면 · 원고 불러오기). */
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

/** 검색 결과 없음·빈 보관함·빈 휴지통을 3D 엠블럼 입체 런처로 격상한다. */
export function StudioEmptyEmblemLauncher({
  state, title, description, actions,
}: {
  readonly state: "search" | "archived" | "trash" | "active";
  readonly title: string;
  readonly description: string;
  readonly actions: ReactNode;
}) {
  const tilt = usePointerTilt<HTMLDivElement>({ maxTilt: 6, perspectivePx: 760, enableSpecularRim: true });
  const domain = state === "search" ? "3d" : state === "archived" ? "collab" : "market";
  const emblemSrc = state === "search"
    ? "/brand/toonstudio-premium-icons/projects.webp"
    : state === "archived"
      ? "/brand/toonstudio-premium-icons/assets.webp"
      : "/assets/studio/vibrant-sprites/emblem-studio.webp";

  return (
    <section data-studio-empty-state={state} data-spectrum-domain={domain} className="atelier-chromatic-card px-5 py-10 text-center sm:py-12">
      <div ref={tilt.ref} {...tilt.handlers} aria-hidden="true" className="atelier-emblem-stage mx-auto size-20 p-2.5 sm:size-24">
        <img src={emblemSrc} alt="" width={80} height={80} loading="lazy" decoding="async" className="size-full object-contain" />
      </div>
      <h2 className="mt-4 text-xl font-semibold text-fg [word-break:keep-all]">{title}</h2>
      <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-fg-2 [word-break:keep-all]">{description}</p>
      <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{actions}</div>
    </section>
  );
}
