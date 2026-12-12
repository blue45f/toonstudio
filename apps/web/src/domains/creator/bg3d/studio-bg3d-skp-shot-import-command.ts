import { sha256HexPortable } from "../studio-sha256";
import { normalizeStudioBg3dDocumentText } from "./studio-bg3d-hierarchy";
import { sameStudioBg3dNavigationView } from "./studio-bg3d-camera-navigation-history";
import {
  parseStudioBg3dSceneDocument, serializeStudioBg3dSceneDocument,
  STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS, STUDIO_BG3D_SHOT_NAME_MAX_LENGTH,
} from "./studio-bg3d-scene-document";
import { readStudioBg3dSkpCameraSource } from "./studio-bg3d-skp-camera-restore-command";
import { sanitizeStudioBg3dSkpName } from "./studio-bg3d-skp-report-builder";
import { STUDIO_BG3D_SKP_MANIFEST_LIMITS } from "./studio-bg3d-skp-scene-manifest";

import type { StudioBg3dAtmosphereHost } from "./studio-bg3d-atmosphere-ports";
import type { StudioBg3dShot } from "./studio-bg3d-scene-document";
import type {
  StudioBg3dSkpCameraRestoreHost, StudioBg3dSkpShotImportRequest, StudioBg3dSkpShotImportResult,
} from "./studio-bg3d-skp-camera-restore-types";

type Host = StudioBg3dSkpCameraRestoreHost & StudioBg3dAtmosphereHost;
type Failure = Extract<StudioBg3dSkpShotImportResult, { readonly ok: false }>;

function uniqueShotName(raw: string, index: number, names: Set<string>): string {
  const max = STUDIO_BG3D_SHOT_NAME_MAX_LENGTH;
  // NFKC에서 말줄임표는 세 글자가 되므로 문서의 길이 제한 안에서 직접 줄인다.
  const normalized = raw.normalize("NFKC");
  const cleaned = sanitizeStudioBg3dSkpName(normalized, normalized.length);
  const safe = normalizeStudioBg3dDocumentText(cleaned, normalized.length, true) ?? `SKP 장면 ${index + 1}`;
  const points = Array.from(safe);
  const base = points.length <= max ? safe : points.slice(0, max - 3).join("").trimEnd() + "...";
  let name = base;
  for (let i = 2; names.has(name); i++) {
    const suffix = ` (${i})`;
    name = Array.from(base).slice(0, max - suffix.length).join("").trimEnd() + suffix;
  }
  names.add(name);
  return name;
}

function unavailable(host: Host): boolean {
  return !host.open || !host.cameraLensInteractionLocked || host.cameraLensInteractionLocked()
    || host.captureInFlightRef?.current !== false || Boolean(host.cameraLensGestureBeforeViewRef?.current
      || host.dollyZoom?.isActive() || host.isCapturing || host.isBatchRenderingShots || host.isRestoringScene
      || host.isTransforming || host.placementActive || host.isUploadingModel || host.hasPendingClone
      || host.physicsInteractionLocked || host.applyingTemplateId || (host.webXrSessionState && host.webXrSessionState.status !== "idle"));
}

const changed: Failure = { ok: false, code: "scene-changed", messageKo: "장면이나 카메라가 바뀌었어요. 원본 정보를 다시 확인해 주세요." };

/** 검증한 원본 순서대로 카메라만 추가한다. 태그 이름만으로 문서 전체의 가시성을 바꾸지 않는다. */
export function importStudioBg3dSkpSourceShots(
  host: Host,
  request: StudioBg3dSkpShotImportRequest,
  owns: () => boolean,
): StudioBg3dSkpShotImportResult {
  if (unavailable(host) || !host.readCurrentCanonicalSceneForShot || !host.commitAppliedShot || !host.viewportApiRef?.current) {
    return { ok: false, code: "unavailable", messageKo: "현재 컷을 추가할 수 없어요. 카메라 조작과 다른 작업을 마친 뒤 다시 시도하세요." };
  }
  const { pageKeys, scopeKey, expectedSource } = request;
  if (!Array.isArray(pageKeys) || !pageKeys.length || pageKeys.length > STUDIO_BG3D_SKP_MANIFEST_LIMITS.maxPages
    || new Set(pageKeys).size !== pageKeys.length) {
    return { ok: false, code: "invalid-request", messageKo: "가져올 장면을 중복 없이 선택하세요." };
  }
  if (!owns()) return changed;
  const context = readStudioBg3dSkpCameraSource(host, scopeKey);
  if (!context.ok) return context;
  if (expectedSource !== undefined && JSON.stringify(context.source) !== JSON.stringify(expectedSource)) return changed;
  const pages = context.source.manifest.pages.items;
  const wanted = new Set(pageKeys);
  if (pages.filter(({ key }) => wanted.has(key)).length !== wanted.size) return changed;
  const base = host.sceneBaseDocument, current = host.readCurrentCanonicalSceneForShot();
  if (!base || !current || !owns() || !context.isCurrent() || current.activeShotId !== base.activeShotId
    || !serializeStudioBg3dSceneDocument(current)) return changed;
  const live = host.viewportApiRef.current.readView();
  const settled = host.cameraNavigation
    ? host.cameraNavigation.controller.isSettledView(live, current.activeShotId ?? null)
    : sameStudioBg3dNavigationView(live, base.camera, 1e-8);
  if (!settled || !sameStudioBg3dNavigationView(current.camera, live, 1e-8)) return changed;
  // 뷰포트의 미세한 읽기 오차로 새 구도나 별도 실행 취소 항목을 만들지 않는다.
  const before = sameStudioBg3dNavigationView(current.camera, base.camera, 1e-8) ? { ...current, camera: base.camera } : current;
  const node = before.nodes.find(({ id }) => id === context.id);
  if (node?.kind !== "model") return changed;
  const attachment = before.attachments.find(({ id }) => id === node.attachmentId);
  if (!attachment) return changed;
  const existing = before.shots ?? [];
  const ids = new Set(existing.map(({ id }) => id)), names = new Set(existing.map(({ name }) => name));
  const additions: StudioBg3dShot[] = [];
  let estimated = 0;
  for (const [index, page] of pages.entries()) {
    if (!wanted.has(page.key)) continue;
    // 문서에 남는 모델 인스턴스와 원본 해시를 쓴다. 기기별 저장 키는 컷에 넣지 않는다.
    const id = `skp-${sha256HexPortable(new TextEncoder().encode(JSON.stringify([node.id, attachment.hash, page.key])))}`;
    if (ids.has(id)) continue;
    const camera = context.cameraFor(page, before.camera, request.allowPerspectiveVerticalFovEstimate === true);
    if (!camera) continue;
    if (existing.length + additions.length >= STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS) {
      return { ok: false, code: "budget-exceeded", messageKo: `장면당 최대 ${STUDIO_BG3D_SCENE_DOCUMENT_MAX_SHOTS}컷까지 저장할 수 있어요. 가져올 장면을 줄여 주세요.` };
    }
    additions.push({ id, name: uniqueShotName(page.name, index, names), camera });
    if (!page.parallel) estimated++;
  }
  if (!additions.length) {
    return { ok: false, code: "no-new-shots", messageKo: "추가할 새 카메라가 없어요. 이미 가져온 장면, 카메라가 없거나 지원되지 않는 장면, 원근 화각 추정 설정을 확인하세요." };
  }
  const after = parseStudioBg3dSceneDocument(JSON.stringify({ ...before, shots: [...existing, ...additions] }));
  if (!after) return { ok: false, code: "budget-exceeded", messageKo: "컷을 손실 없이 저장할 수 없어요. 문서 크기를 확인하거나 가져올 장면을 줄여 주세요." };
  if (!owns() || !context.isCurrent() || unavailable(host)) return changed;
  if (!host.commitAppliedShot(before, after, { preserveEditingState: true })) {
    return { ok: false, code: "commit-rejected", messageKo: "컷을 추가하지 못했어요. 현재 장면 상태를 확인해 주세요." };
  }
  return { ok: true, added: additions.length, skipped: wanted.size - additions.length, estimated, shotIds: additions.map(({ id }) => id) };
}
