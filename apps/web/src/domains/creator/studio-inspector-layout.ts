export const STUDIO_INSPECTOR_LAYOUT_STORAGE_KEY =
  "toonspectrum:studio:inspector-layout:v1";
export const STUDIO_INSPECTOR_PRIMARY_SECTIONS = [
  "properties", "layers", "document", "publish",
] as const;
export const STUDIO_INSPECTOR_PRIMARY_TABS = [
  "layers", "properties", "document",
] as const;
export const STUDIO_IMAGE_INSPECTOR_SECTIONS = [
  "quick", "fill", "transform", "retouch", "mask",
] as const;
export const STUDIO_DOCUMENT_INSPECTOR_SECTIONS = [
  "canvas", "grade", "navigator",
] as const;

export type StudioInspectorPrimarySection =
  (typeof STUDIO_INSPECTOR_PRIMARY_SECTIONS)[number];
export type StudioInspectorPrimaryTab =
  (typeof STUDIO_INSPECTOR_PRIMARY_TABS)[number];
export type StudioImageInspectorSection =
  (typeof STUDIO_IMAGE_INSPECTOR_SECTIONS)[number];
export type StudioDocumentInspectorSection =
  (typeof STUDIO_DOCUMENT_INSPECTOR_SECTIONS)[number];

export interface StudioInspectorLayout {
  primary: StudioInspectorPrimarySection;
  image: StudioImageInspectorSection;
  document: StudioDocumentInspectorSection;
}
export interface StudioInspectorRoute {
  primary: StudioInspectorPrimarySection;
  image?: StudioImageInspectorSection;
  document?: StudioDocumentInspectorSection;
}
export interface StudioInspectorStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * 기본 탭은 레이어다. 포토샵·클립스튜디오처럼 "지금 뭘 편집 중인지"(레이어)가
 * 패널을 열자마자 보여야 하고, 선택 항목 속성은 선택·도구 전환 동선이 명시적으로
 * 라우팅한다. 저장된 사용자 레이아웃은 normalize 가 그대로 보존하므로 이 기본값은
 * 신규·미저장 세션에만 적용된다.
 */
export const DEFAULT_STUDIO_INSPECTOR_LAYOUT: StudioInspectorLayout = {
  primary: "layers",
  image: "quick",
  document: "canvas",
};

function includesValue<Value extends string>(values: readonly Value[], value: unknown): value is Value {
  return typeof value === "string" && values.includes(value as Value);
}

export function normalizeStudioInspectorLayout(value: unknown): StudioInspectorLayout {
  if (!value || typeof value !== "object") return { ...DEFAULT_STUDIO_INSPECTOR_LAYOUT };
  const candidate = value as Partial<StudioInspectorLayout>;
  return {
    primary: includesValue(STUDIO_INSPECTOR_PRIMARY_SECTIONS, candidate.primary)
      ? candidate.primary : DEFAULT_STUDIO_INSPECTOR_LAYOUT.primary,
    image: includesValue(STUDIO_IMAGE_INSPECTOR_SECTIONS, candidate.image)
      ? candidate.image : DEFAULT_STUDIO_INSPECTOR_LAYOUT.image,
    document: includesValue(STUDIO_DOCUMENT_INSPECTOR_SECTIONS, candidate.document)
      ? candidate.document : DEFAULT_STUDIO_INSPECTOR_LAYOUT.document,
  };
}

export function loadStudioInspectorLayout(
  storage: StudioInspectorStorage | null | undefined,
): StudioInspectorLayout {
  if (!storage) return { ...DEFAULT_STUDIO_INSPECTOR_LAYOUT };
  try {
    const raw = storage.getItem(STUDIO_INSPECTOR_LAYOUT_STORAGE_KEY);
    return raw ? normalizeStudioInspectorLayout(JSON.parse(raw)) : { ...DEFAULT_STUDIO_INSPECTOR_LAYOUT };
  } catch {
    return { ...DEFAULT_STUDIO_INSPECTOR_LAYOUT };
  }
}

export function saveStudioInspectorLayout(
  storage: StudioInspectorStorage | null | undefined,
  layout: StudioInspectorLayout,
): void {
  if (!storage) return;
  try {
    storage.setItem(
      STUDIO_INSPECTOR_LAYOUT_STORAGE_KEY,
      JSON.stringify(normalizeStudioInspectorLayout(layout)),
    );
  } catch {
    // 작업공간 선호 저장이 막혀도 편집 자체는 계속되어야 한다.
  }
}

export function navigateStudioInspector(
  current: StudioInspectorLayout,
  route: StudioInspectorRoute,
): StudioInspectorLayout {
  return normalizeStudioInspectorLayout({
    ...current,
    primary: route.primary,
    ...(route.image ? { image: route.image } : {}),
    ...(route.document ? { document: route.document } : {}),
  });
}
