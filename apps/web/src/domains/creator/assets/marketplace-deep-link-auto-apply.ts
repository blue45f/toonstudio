import { resolveJosa } from "@/shared/lib/resolve-josa";
import { normalizeStudioMarketplaceInstallColor } from "./marketplace-deep-link";
import type { StudioSavedBrush } from "../brush/studio-brush-library";
import type { StudioFilterDraft, StudioFilterKind } from "../filter/studio-filter-menu";
import type { StudioCreatorPackDefinition } from "../workspace/creator-pack-catalog";

export interface StudioMarketplacePackApplyActions {
  readonly applySavedBrush: (brush: StudioSavedBrush) => void;
  readonly applyColor: (hex: string, paletteName: string) => void;
  readonly openStudioFilter: (
    kind: StudioFilterKind,
    initialDraft?: StudioFilterDraft,
  ) => Promise<boolean | void> | boolean | void;
}

export interface StudioMarketplacePackApplyResult {
  readonly status: "applied" | "missing" | "skipped" | "error";
  readonly message: string;
}

export interface StudioMarketplacePackApplyOptions {
  readonly entryId?: string;
  readonly colorHex?: string;
}

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/iu;

function runtimeItemId(packageId: string, entryId: string): string {
  return `creator-pack:${packageId}:${entryId}`;
}

export function isDirectlyApplicablePackKind(
  kind: StudioCreatorPackDefinition["resourceKind"],
): boolean {
  return kind === "brush" || kind === "palette" || kind === "filter";
}

export async function applyInstalledStudioCreatorPackNow(
  pack: StudioCreatorPackDefinition,
  actions: StudioMarketplacePackApplyActions,
  options?: StudioMarketplacePackApplyOptions,
): Promise<StudioMarketplacePackApplyResult> {
  const targetEntry = options?.entryId
    ? (pack.entries.find((entry) => entry.id === options.entryId) ?? pack.entries[0])
    : pack.entries[0];
  if (!targetEntry) {
    return { status: "missing", message: "패키지에 적용할 항목이 없어요." };
  }
  const expectedId = runtimeItemId(pack.metadata.id, targetEntry.id);

  try {
    if (pack.resourceKind === "brush") {
      const { openProductBrushLibraryRepository } = await import(
        "../brush/studio-brush-library-sqlite-repository"
      );
      const product = await openProductBrushLibraryRepository();
      const saved = await product.repository.getById(expectedId);
      if (!saved) {
        return {
          status: "missing",
          message: `“${pack.metadata.name}” 브러시를 기기 저장소에서 찾지 못했어요. 먼저 설치를 완료해 주세요.`,
        };
      }
      actions.applySavedBrush(saved);
      return {
        status: "applied",
        message: `“${saved.name}” 브러시를 펜 도구에 바로 적용했어요. 캔버스에 그어 확인해 보세요.`,
      };
    }

    if (pack.resourceKind === "palette") {
      const { getProductStudioPaletteSqliteRepository } = await import(
        "../color/palette-sqlite-repository"
      );
      const repository = await getProductStudioPaletteSqliteRepository();
      const palettes = await repository.list();
      const palette = palettes.find((candidate) => candidate.id === expectedId);
      if (!palette) {
        return {
          status: "missing",
          message: `“${pack.metadata.name}” 팔레트를 기기 저장소에서 찾지 못했어요. 먼저 설치를 완료해 주세요.`,
        };
      }
      const requestedHex = normalizeStudioMarketplaceInstallColor(options?.colorHex);
      if (requestedHex) {
        const matchedColor = palette.colors.find(
          (hex) => hex.toLowerCase() === requestedHex,
        );
        const chosenColor = (matchedColor ?? requestedHex).toLowerCase();
        actions.applyColor(chosenColor, palette.name);
        return {
          status: "applied",
          message: `“${palette.name}” 팔레트 색상(${chosenColor.toUpperCase()})을 현재 그리기 색에 바로 적용했어요.`,
        };
      }
      const firstColor = palette.colors.find((hex) => HEX_COLOR_RE.test(hex));
      if (!firstColor) {
        return {
          status: "missing",
          message: `“${palette.name}” 팔레트에 유효한 색상 값이 없어요.`,
        };
      }
      actions.applyColor(firstColor.toLowerCase(), palette.name);
      return {
        status: "applied",
        message: `“${palette.name}” 팔레트의 첫 색(${firstColor.toUpperCase()})을 현재 색상에 적용했어요. 색상 패널에서 전체 색을 고를 수 있어요.`,
      };
    }

    if (pack.resourceKind === "filter") {
      const { openProductFilterLibraryRepository } = await import(
        "../filter/studio-filter-library-sqlite-repository"
      );
      const product = await openProductFilterLibraryRepository();
      const preset = await product.repository.getById(expectedId);
      if (!preset) {
        return {
          status: "missing",
          message: `“${pack.metadata.name}” 필터를 기기 저장소에서 찾지 못했어요. 먼저 설치를 완료해 주세요.`,
        };
      }
      const opened = await actions.openStudioFilter(preset.engine, {
        kind: preset.engine,
        values: { ...preset.values },
      });
      if (opened === false) {
        return { status: "skipped", message: "" };
      }
      return {
        status: "applied",
        message: `“${preset.name}” 필터 설정을 열었어요. 미리보기를 보고 적용하세요.`,
      };
    }

    return {
      status: "missing",
      message: "이 종류는 카탈로그 열기로 바로 사용할 수 있어요.",
    };
  } catch (caught: unknown) {
    const detail = caught instanceof Error && caught.message.trim()
      ? caught.message
      : "저장소 상태를 확인해 주세요.";
    return {
      status: "error",
      message: resolveJosa`“${pack.metadata.name}”을(를) 바로 적용하지 못했어요. ${detail}`,
    };
  }
}

export async function loadOfficialStarterMarketplaceRecordFallback(
  resourceId: string,
) {
  const { findStarterMarketplaceResourceById } = await import(
    "@toonstudio/contracts/creator-marketplace-starter-catalog"
  );
  return findStarterMarketplaceResourceById(resourceId) ?? null;
}
