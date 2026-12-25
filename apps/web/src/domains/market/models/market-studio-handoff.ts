import { CREATOR_MARKETPLACE_PROCEDURAL_RECIPES } from "@toonstudio/contracts/creator-marketplace-procedural-recipes";

import type { CreatorMarketplaceInstallReceiptState } from "@/shared/lib/creator-marketplace-install-receipt";
import { campusDocumentHref } from "@/shared/lib/spatial-campus/campus-return";
import { buildReturnContextHref } from "@/shared/navigation/return-context";
import type {
  CreatorMarketplaceResourceKind,
  CreatorMarketplaceResourceRecord,
} from "@/shared/lib/creator-marketplace-resource-contract";

export type MarketStudioHandoffMode =
  | "insert-current-canvas"
  | "open-template-catalog"
  | "open-3d-background-catalog"
  | "open-3d-asset-library"
  | "prepare-3d-scene"
  | "install-tool-pack";

export interface MarketStudioHandoff {
  readonly href: string;
  readonly mode: MarketStudioHandoffMode;
  readonly actionLabel: string;
  readonly destinationLabel: string;
  readonly summary: string;
  readonly completionEvidence: string;
}

const HANDOFF_BY_KIND: Readonly<
  Record<CreatorMarketplaceResourceKind, Omit<MarketStudioHandoff, "href">>
> = {
  asset: {
    mode: "insert-current-canvas",
    actionLabel: "스튜디오 캔버스에 소재 삽입",
    destinationLabel: "현재 캔버스 · 소재 레이어",
    summary:
      "Studio 커뮤니티 마켓에서 이 릴리스를 확인한 뒤 지원되는 첫 소재를 현재 캔버스에 삽입해요.",
    completionEvidence:
      "캔버스 레이어 생성과 소재 배치가 성공해야 완료로 표시돼요.",
  },
  brush: {
    mode: "install-tool-pack",
    actionLabel: "스튜디오에 브러시 팩 설치",
    destinationLabel: "브러시 도구 라이브러리",
    summary:
      "이 릴리스의 브러시 정의를 검증해 로컬 도구 라이브러리에 설치하거나 최신 버전으로 갱신해요.",
    completionEvidence:
      "Studio 설치 영수증이 같은 패키지·버전·매니페스트 해시로 기록되어야 완료돼요.",
  },
  filter: {
    mode: "install-tool-pack",
    actionLabel: "스튜디오에 필터 팩 설치",
    destinationLabel: "필터 도구 라이브러리",
    summary:
      "이 릴리스의 필터 정의를 검증해 로컬 필터 라이브러리에 설치하거나 최신 버전으로 갱신해요.",
    completionEvidence:
      "Studio 설치 영수증이 같은 패키지·버전·매니페스트 해시로 기록되어야 완료돼요.",
  },
  palette: {
    mode: "install-tool-pack",
    actionLabel: "스튜디오에 팔레트 팩 설치",
    destinationLabel: "색상 팔레트 라이브러리",
    summary:
      "이 릴리스의 팔레트를 검증해 Studio 색상 라이브러리에 설치하거나 최신 버전으로 갱신해요.",
    completionEvidence:
      "Studio 설치 영수증이 같은 패키지·버전·매니페스트 해시로 기록되어야 완료돼요.",
  },
  template: {
    mode: "open-template-catalog",
    actionLabel: "장면 템플릿 카탈로그 열기",
    destinationLabel: "장면 템플릿 카탈로그",
    summary:
      "Studio의 장면 템플릿 카탈로그를 이 패키지 계열로 열며, 사용자가 장면 카드를 선택해야 현재 컷에 적용돼요.",
    completionEvidence:
      "카탈로그를 연 것과 컷에 템플릿을 적용한 것은 별도 상태로 처리돼요.",
  },
  "3d-preset": {
    mode: "open-3d-background-catalog",
    actionLabel: "3D 배경 카탈로그 열기",
    destinationLabel: "3D 배경·절차형 장면 카탈로그",
    summary:
      "Studio 3D 배경 카탈로그를 이 패키지 계열로 열며, 항목을 선택해야 현재 장면에 추가돼요.",
    completionEvidence:
      "카탈로그를 연 것과 3D 장면 노드를 추가한 것은 별도 상태로 처리돼요.",
  },
  "3d-asset": {
    mode: "open-3d-asset-library",
    actionLabel: "3D 소재 라이브러리 열기",
    destinationLabel: "3D 모델·소품 라이브러리",
    summary:
      "Studio 3D 소재 라이브러리를 이 릴리스로 열어 모델이나 소품을 현재 장면에 직접 배치할 수 있어요.",
    completionEvidence:
      "라이브러리를 연 것과 3D 오브젝트를 장면에 배치한 것은 별도 상태로 처리돼요.",
  },
};

export const MARKET_STUDIO_RETURN_QUERY = "marketReturn";

const SAFE_PROJECT_ID = /^[A-Za-z0-9][A-Za-z0-9_.~-]{0,127}$/u;

export interface MarketStudioHandoffOptions {
  readonly activeProjectId?: string | null;
  readonly returnTo?: string | null;
  readonly entryId?: string | null;
  readonly colorHex?: string | null;
}

function marketResourceReturnHref(resourceId: string): string {
  return `/market/resource/${encodeURIComponent(resourceId)}`;
}

function normalizedProjectId(value?: string | null): string | null {
  const trimmed = value?.trim();
  return trimmed && SAFE_PROJECT_ID.test(trimmed) ? trimmed : null;
}

function normalizedEntryId(value?: string | null): string | null {
  const trimmed = value?.trim();
  if (!trimmed || trimmed.length > 160) return null;
  for (const ch of trimmed) {
    const codePoint = ch.codePointAt(0);
    if (codePoint !== undefined && (codePoint <= 0x1f || codePoint === 0x7f)) return null;
  }
  return trimmed;
}

function normalizedColorHex(value?: string | null): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  const raw = trimmed.startsWith("#") ? trimmed.slice(1) : trimmed;
  if (/^[0-9a-f]{6}$/iu.test(raw)) return `#${raw.toLowerCase()}`;
  if (/^[0-9a-f]{3}$/iu.test(raw)) {
    const lower = raw.toLowerCase();
    return `#${lower[0]}${lower[0]}${lower[1]}${lower[1]}${lower[2]}${lower[2]}`;
  }
  return null;
}

export function marketProjectAssetShelfHref(
  resourceId: string,
  activeProjectId?: string | null,
): string {
  const projectId = normalizedProjectId(activeProjectId);
  if (projectId) {
    return `/studio/assets?project=${encodeURIComponent(projectId)}&view=library&resource=${encodeURIComponent(resourceId)}`;
  }
  return `/market/library?resource=${encodeURIComponent(resourceId)}`;
}

export function marketStudioResourceHref(
  resourceId: string,
  studioTargetHref?: string | null,
  options?: MarketStudioHandoffOptions,
): string {
  let safeDocumentTarget: string | null = null;
  if (studioTargetHref) {
    try {
      const target = new URL(studioTargetHref, "https://campus.invalid");
      if (target.origin === "https://campus.invalid" && !target.hash) {
        safeDocumentTarget = campusDocumentHref(target.pathname, target.search);
      }
    } catch {
      // Invalid or external targets fall back to the identity-free Studio entry.
    }
  }
  const projectId = normalizedProjectId(options?.activeProjectId);
  const baseHref = safeDocumentTarget ?? "/studio";
  const url = new URL(baseHref, "https://campus.invalid");
  if (safeDocumentTarget) {
    url.pathname = url.pathname.replace(
      /^(\/studio\/work\/[^/]+)\/(?:review|storyworld|bg3d)\/?$/u,
      "$1/canvas",
    );
  }
  if (!safeDocumentTarget && projectId) {
    url.searchParams.set("project", projectId);
  }
  url.searchParams.set("installMarketResource", resourceId);
  const entryId = normalizedEntryId(options?.entryId);
  if (entryId) {
    url.searchParams.set("installMarketEntry", entryId);
  }
  const colorHex = normalizedColorHex(options?.colorHex);
  if (colorHex) {
    url.searchParams.set("installMarketColor", colorHex);
  }
  url.searchParams.set("assetMarket", "community");
  const returnTo = options?.returnTo?.trim() || marketResourceReturnHref(resourceId);
  url.searchParams.set(MARKET_STUDIO_RETURN_QUERY, returnTo);
  const installHref = `${url.pathname}?${url.searchParams.toString()}`;
  // 복귀 맥락 계약 파일럿 (BLUEPRINT §2.4, S2-8): 레거시 marketReturn과 같은 대상을
  // 일반 계약(returnTo·intent)으로도 함께 싣는다. 도착 표면(에디터)은 계약이 있으면
  // 맥락 배너 + 복귀 행동을, 없으면 기존 복귀 알림을 제공한다.
  return buildReturnContextHref(installHref, {
    returnTo,
    intent: "apply-market-resource",
    ...(projectId ? { projectId } : {}),
  });
}

export function marketStudioHandoff(
  record: Pick<
    CreatorMarketplaceResourceRecord,
    "id" | "kind" | "resourceVersion"
  >,
  installState: CreatorMarketplaceInstallReceiptState = "no-verified-receipt",
  studioTargetHref?: string | null,
  options?: MarketStudioHandoffOptions,
): MarketStudioHandoff {
  const preparedScene = record.kind === "3d-preset"
    && CREATOR_MARKETPLACE_PROCEDURAL_RECIPES.some((recipe) => recipe.releaseId === record.id);
  const base: Omit<MarketStudioHandoff, "href"> = preparedScene ? {
    mode: "prepare-3d-scene",
    actionLabel: "Studio에서 3D 장면 준비",
    destinationLabel: "3D 편집기 · 컷 삽입",
    summary: "승인된 포즈·공간을 독립 3D 장면으로 준비해요. 구도를 확인한 뒤 컷에 삽입하세요.",
    completionEvidence: "3D 편집기에 장면을 준비한 것과 현재 컷에 삽입한 것은 별도 상태로 처리돼요.",
  } : HANDOFF_BY_KIND[record.kind];
  const actionLabel = base.mode !== "install-tool-pack"
    ? base.actionLabel
    : installState === "update-available"
      ? `Studio에서 v${record.resourceVersion} 업데이트`
      : installState === "installed-current"
        ? "Studio에서 설치 관리"
        : base.actionLabel;
  return {
    href: marketStudioResourceHref(record.id, studioTargetHref, options),
    ...base,
    actionLabel,
  };
}
