/**
 * 협업 기기 간 `.css` 단일 클래스 팔레트 + ComfyUI 생성 레시피 + 상업 권리(Provenance) 사이드카 번들 반출·복원.
 *
 * - `.css` 단일 클래스 팔레트(`exportCssClassPalette` / `importCssVariablePalette`)와
 *   레이어별 `ComfyProvenanceRecipeSnapshot` 및 상업 라이선스(`commercialRights`) 원장을 단일 서명 매니페스트로 묶는다.
 * - 이중 레인 64비트 FNV-1a 무결성 다이제스트(`integrityDigestHex`)로 시드·해시·권리 위변조를 즉시 탐지한다.
 */

import {
  validateComfyProvenanceRecipeSnapshot,
  type ComfyProvenanceRecipeSnapshot,
} from "../ai/studio-conti-layered-roundtrip-bridge";
import {
  exportCssClassPalette,
  importCssVariablePalette,
  type StudioPaletteInterchangeDocument,
} from "../studio-palette-interchange";
import {
  saveLayerComfyRecipe,
  type LayerComfyRecipeMap,
} from "./layered-stage-comfy-recipe-store";

export const STUDIO_COLLAB_BUNDLE_SCHEMA =
  "toonstudio.collab-palette-recipe-bundle/1" as const;

const MAX_COLLAB_BUNDLE_BYTES = 2 * 1024 * 1024;
const MAX_BUNDLE_LAYERS = 128;

export type CollabLayerLicenseStatus =
  | "owned"
  | "licensed"
  | "cc0"
  | "unknown";

export interface CollabLayerCommercialRightsEntry {
  readonly layerId: string;
  readonly layerName: string;
  readonly licenseStatus: CollabLayerLicenseStatus;
  readonly commercialUseAllowed: boolean;
  readonly attributionText?: string;
  readonly sourceModelOrPack?: string;
}

export interface StudioCollabPaletteRecipeBundlePayload {
  readonly schema: typeof STUDIO_COLLAB_BUNDLE_SCHEMA;
  readonly documentId: string;
  readonly documentTitle: string;
  readonly paletteName: string;
  readonly exportedAtIso: string;
  readonly cssClassPaletteText: string;
  readonly layerRecipes: LayerComfyRecipeMap;
  readonly commercialRightsLedger: readonly CollabLayerCommercialRightsEntry[];
  readonly integrityDigestHex: string;
}

export type StudioCollabBundleErrorCode =
  | "empty"
  | "too-large"
  | "invalid-json"
  | "invalid-schema"
  | "integrity-mismatch"
  | "invalid-palette"
  | "invalid-recipe";

export class StudioCollabBundleImportError extends Error {
  constructor(readonly code: StudioCollabBundleErrorCode) {
    super(code);
    this.name = "StudioCollabBundleImportError";
  }
}

export interface SerializedStudioCollabBundleResult {
  readonly jsonText: string;
  readonly cssClassPaletteText: string;
  readonly integrityDigestHex: string;
  readonly exportedColorCount: number;
  readonly exportedRecipeCount: number;
  readonly rightsBlockedLayerIds: readonly string[];
}

export interface ImportedStudioCollabBundleResult {
  readonly documentId: string;
  readonly documentTitle: string;
  readonly exportedAtIso: string;
  readonly palette: StudioPaletteInterchangeDocument;
  readonly cssClassPaletteText: string;
  readonly layerRecipes: LayerComfyRecipeMap;
  readonly commercialRightsLedger: readonly CollabLayerCommercialRightsEntry[];
  readonly rightsBlockedLayerIds: readonly string[];
  readonly integrityDigestHex: string;
}

function dualLaneFnv1a64Hex(canonical: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x84222325;
  for (let i = 0; i < canonical.length; i += 1) {
    const code = canonical.charCodeAt(i);
    const lo = code & 0xff;
    const hi = (code >>> 8) & 0xff;
    h1 ^= lo;
    h1 = Math.imul(h1, 0x01000193);
    h1 ^= hi;
    h1 = Math.imul(h1, 0x01000193);

    h2 ^= (lo + (i & 0xff)) & 0xff;
    h2 = Math.imul(h2, 0x01000193);
    h2 ^= hi;
    h2 = Math.imul(h2, 0x01000193);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0)
    .toString(16)
    .padStart(8, "0")}`;
}

function normalizeRecipes(
  raw: Readonly<Record<string, ComfyProvenanceRecipeSnapshot>> | undefined,
): LayerComfyRecipeMap {
  if (!raw) return {};
  const sortedIds = Object.keys(raw)
    .map((k) => k.trim().slice(0, 140))
    .filter(Boolean)
    .sort()
    .slice(0, MAX_BUNDLE_LAYERS);
  const out: Record<string, ComfyProvenanceRecipeSnapshot> = {};
  for (const id of sortedIds) {
    const candidate = raw[id];
    const validated = validateComfyProvenanceRecipeSnapshot(candidate);
    if (!validated) {
      throw new StudioCollabBundleImportError("invalid-recipe");
    }
    out[id] = validated;
  }
  return Object.freeze(out);
}

function isLicenseStatus(value: unknown): value is CollabLayerLicenseStatus {
  return (
    value === "owned" ||
    value === "licensed" ||
    value === "cc0" ||
    value === "unknown"
  );
}

function normalizeRightsLedger(
  entries: readonly CollabLayerCommercialRightsEntry[] | undefined,
): readonly CollabLayerCommercialRightsEntry[] {
  if (!entries || entries.length === 0) return Object.freeze([]);
  const normalized = entries
    .slice(0, MAX_BUNDLE_LAYERS)
    .map((entry): CollabLayerCommercialRightsEntry => ({
      layerId: entry.layerId.trim().slice(0, 140) || "layer",
      layerName: entry.layerName.trim().slice(0, 160) || "레이어",
      licenseStatus: isLicenseStatus(entry.licenseStatus)
        ? entry.licenseStatus
        : "unknown",
      commercialUseAllowed: Boolean(entry.commercialUseAllowed),
      ...(entry.attributionText?.trim()
        ? { attributionText: entry.attributionText.trim().slice(0, 240) }
        : {}),
      ...(entry.sourceModelOrPack?.trim()
        ? { sourceModelOrPack: entry.sourceModelOrPack.trim().slice(0, 160) }
        : {}),
    }))
    .sort((a, b) => a.layerId.localeCompare(b.layerId));
  return Object.freeze(normalized);
}

export function computeCollabBundleIntegrityDigestHex(params: {
  readonly documentId: string;
  readonly documentTitle: string;
  readonly paletteName: string;
  readonly cssClassPaletteText: string;
  readonly layerRecipes: LayerComfyRecipeMap;
  readonly commercialRightsLedger: readonly CollabLayerCommercialRightsEntry[];
}): string {
  const canonical = JSON.stringify({
    schema: STUDIO_COLLAB_BUNDLE_SCHEMA,
    documentId: params.documentId,
    documentTitle: params.documentTitle,
    paletteName: params.paletteName,
    cssClassPaletteText: params.cssClassPaletteText,
    layerRecipes: params.layerRecipes,
    commercialRightsLedger: params.commercialRightsLedger,
  });
  return dualLaneFnv1a64Hex(canonical);
}

function collectRightsBlockedLayerIds(
  ledger: readonly CollabLayerCommercialRightsEntry[],
): readonly string[] {
  return Object.freeze(
    ledger
      .filter(
        (item) => !item.commercialUseAllowed || item.licenseStatus === "unknown",
      )
      .map((item) => item.layerId),
  );
}

/**
 * 문서의 팔레트(`.css` 단일 클래스 포맷), 레이어별 ComfyUI 레시피, 상업 권리 원장을
 * 무결성 서명(`integrityDigestHex`)이 포함된 협업 사이드카 JSON 번들로 직렬화한다.
 */
export function serializeStudioCollabPaletteRecipeBundleJson(params: {
  readonly documentId: string;
  readonly documentTitle: string;
  readonly palette: StudioPaletteInterchangeDocument;
  readonly layerRecipes?: LayerComfyRecipeMap;
  readonly commercialRightsLedger?: readonly CollabLayerCommercialRightsEntry[];
  readonly exportedAtIso?: string;
}): SerializedStudioCollabBundleResult {
  const documentId = params.documentId.trim().slice(0, 120) || "default-doc";
  const documentTitle =
    params.documentTitle.trim().slice(0, 160) || "ToonStudio 협업 문서";
  const paletteName =
    params.palette.name.trim().slice(0, 120) || `${documentTitle} 팔레트`;
  const exportedCss = exportCssClassPalette({
    ...params.palette,
    name: paletteName,
  });
  const layerRecipes = normalizeRecipes(params.layerRecipes);
  const commercialRightsLedger = normalizeRightsLedger(
    params.commercialRightsLedger,
  );
  const integrityDigestHex = computeCollabBundleIntegrityDigestHex({
    documentId,
    documentTitle,
    paletteName,
    cssClassPaletteText: exportedCss.data,
    layerRecipes,
    commercialRightsLedger,
  });

  const payload: StudioCollabPaletteRecipeBundlePayload = {
    schema: STUDIO_COLLAB_BUNDLE_SCHEMA,
    documentId,
    documentTitle,
    paletteName,
    exportedAtIso: (params.exportedAtIso ?? new Date().toISOString()).slice(
      0,
      48,
    ),
    cssClassPaletteText: exportedCss.data,
    layerRecipes,
    commercialRightsLedger,
    integrityDigestHex,
  };

  const jsonText = `${JSON.stringify(payload, null, 2)}\n`;
  if (new TextEncoder().encode(jsonText).byteLength > MAX_COLLAB_BUNDLE_BYTES) {
    throw new StudioCollabBundleImportError("too-large");
  }

  return Object.freeze({
    jsonText,
    cssClassPaletteText: exportedCss.data,
    integrityDigestHex,
    exportedColorCount: exportedCss.exportedColors,
    exportedRecipeCount: Object.keys(layerRecipes).length,
    rightsBlockedLayerIds: collectRightsBlockedLayerIds(commercialRightsLedger),
  });
}

/**
 * 협업 사이드카 JSON 번들의 무결성 다이제스트·CSS 단일 클래스 팔레트·ComfyUI 레시피·상업 권리 원장을 검증해 복원한다.
 */
export function importStudioCollabPaletteRecipeBundleJson(
  jsonText: string,
  options: {
    readonly persistToDocumentId?: string;
    readonly actorId?: string | null;
  } = {},
): ImportedStudioCollabBundleResult {
  if (!jsonText || !jsonText.trim()) {
    throw new StudioCollabBundleImportError("empty");
  }
  if (new TextEncoder().encode(jsonText).byteLength > MAX_COLLAB_BUNDLE_BYTES) {
    throw new StudioCollabBundleImportError("too-large");
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new StudioCollabBundleImportError("invalid-json");
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new StudioCollabBundleImportError("invalid-schema");
  }
  const obj = parsed as Record<string, unknown>;
  if (
    obj.schema !== STUDIO_COLLAB_BUNDLE_SCHEMA ||
    typeof obj.documentId !== "string" ||
    typeof obj.documentTitle !== "string" ||
    typeof obj.paletteName !== "string" ||
    typeof obj.exportedAtIso !== "string" ||
    typeof obj.cssClassPaletteText !== "string" ||
    typeof obj.integrityDigestHex !== "string" ||
    !obj.layerRecipes ||
    typeof obj.layerRecipes !== "object" ||
    Array.isArray(obj.layerRecipes) ||
    !Array.isArray(obj.commercialRightsLedger)
  ) {
    throw new StudioCollabBundleImportError("invalid-schema");
  }

  const layerRecipes = normalizeRecipes(
    obj.layerRecipes as Record<string, ComfyProvenanceRecipeSnapshot>,
  );
  const rawRights: CollabLayerCommercialRightsEntry[] = [];
  for (const item of obj.commercialRightsLedger) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new StudioCollabBundleImportError("invalid-schema");
    }
    const r = item as Record<string, unknown>;
    if (
      typeof r.layerId !== "string" ||
      typeof r.layerName !== "string" ||
      !isLicenseStatus(r.licenseStatus) ||
      typeof r.commercialUseAllowed !== "boolean"
    ) {
      throw new StudioCollabBundleImportError("invalid-schema");
    }
    rawRights.push({
      layerId: r.layerId,
      layerName: r.layerName,
      licenseStatus: r.licenseStatus,
      commercialUseAllowed: r.commercialUseAllowed,
      ...(typeof r.attributionText === "string"
        ? { attributionText: r.attributionText }
        : {}),
      ...(typeof r.sourceModelOrPack === "string"
        ? { sourceModelOrPack: r.sourceModelOrPack }
        : {}),
    });
  }
  const commercialRightsLedger = normalizeRightsLedger(rawRights);

  const expectedDigest = computeCollabBundleIntegrityDigestHex({
    documentId: obj.documentId,
    documentTitle: obj.documentTitle,
    paletteName: obj.paletteName,
    cssClassPaletteText: obj.cssClassPaletteText,
    layerRecipes,
    commercialRightsLedger,
  });
  if (expectedDigest !== obj.integrityDigestHex) {
    throw new StudioCollabBundleImportError("integrity-mismatch");
  }

  let importedPalette;
  try {
    importedPalette = importCssVariablePalette(obj.cssClassPaletteText);
  } catch {
    throw new StudioCollabBundleImportError("invalid-palette");
  }

  if (options.persistToDocumentId) {
    for (const [layerId, recipe] of Object.entries(layerRecipes)) {
      saveLayerComfyRecipe(
        options.actorId,
        options.persistToDocumentId,
        layerId,
        recipe,
      );
    }
  }

  return Object.freeze({
    documentId: obj.documentId,
    documentTitle: obj.documentTitle,
    exportedAtIso: obj.exportedAtIso,
    palette: {
      name: obj.paletteName,
      colors: importedPalette.palette.colors,
    },
    cssClassPaletteText: obj.cssClassPaletteText,
    layerRecipes,
    commercialRightsLedger,
    rightsBlockedLayerIds: collectRightsBlockedLayerIds(commercialRightsLedger),
    integrityDigestHex: expectedDigest,
  });
}
