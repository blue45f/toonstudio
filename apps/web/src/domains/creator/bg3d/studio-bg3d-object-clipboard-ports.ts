import type { RefObject } from "react";
import type * as THREE from "three";
import type { BgPrimitive } from "../studio-background-3d-primitives";
import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import type { StudioBg3dSceneDocument, StudioBg3dModelAttachment } from "./studio-bg3d-scene-document";
import type { StudioBg3dCanonicalDocumentSnapshot, StudioBg3dCanonicalDocumentMutation } from "./useStudioBg3dCanonicalDocumentState";
import type { StudioBg3dHistorySnapshot } from "./studio-bg3d-editor-derivations";
import type { StudioBg3dModalSession } from "./studio-bg3d-modal-operation-coordinator";
import type { StudioBg3dModelRootCacheEntry } from "./studio-bg3d-model-runtime-admission";
import type { StudioBg3dMaterialBackend } from "./studio-bg3d-model-material-variant";
import type { StudioBg3dResolvedDeviceQuality } from "./studio-bg3d-device-quality";
import type { StudioBg3dKtx2Renderer } from "./studio-bg3d-ktx2-renderer-runtime";
import type { StudioBg3dSmartPlacementPort, StudioBg3dSmartPlacementBounds, StudioBg3dPlacementMatrix } from "./studio-bg3d-smart-placement-types";

export interface StudioBg3dObjectClipboardHost {
  readonly planRemoval?: typeof import("./studio-bg3d-scene-removal").planStudioBg3dSceneEntityRemoval;
  readonly open: boolean;
  readonly session: RefObject<StudioBg3dModalSession | null>;
  readonly live: RefObject<StudioBg3dCanonicalDocumentSnapshot>;
  readonly selectedIds: ReadonlySet<string>;
  readonly attachments: RefObject<Map<string, StudioBg3dModelAttachment>>;
  readonly storageIds: RefObject<Map<string, string>>;
  readonly cache: Map<string, StudioBg3dModelRootCacheEntry>;
  readonly pending: Map<string, Promise<StudioBg3dModelRootCacheEntry>>;
  readonly renderer: StudioBg3dKtx2Renderer | null;
  readonly materialBackend: StudioBg3dMaterialBackend;
  readonly quality: StudioBg3dResolvedDeviceQuality;
  readonly viewport: RefObject<HTMLElement | null> & { subscribe?(listener: () => void): () => void };
  readonly scope: RefObject<HTMLElement | null>;
  readonly smartPlacement: StudioBg3dSmartPlacementPort | undefined;
  isAvailable(ownedPlacementId?: string): boolean;
  isSessionCurrent(session: StudioBg3dModalSession): boolean;
  replace(value: StudioBg3dCanonicalDocumentMutation): StudioBg3dCanonicalDocumentSnapshot;
  commitHistory(primitives: readonly BgPrimitive[], models: readonly BgCustomModelInstance[], document: StudioBg3dSceneDocument,
    before: StudioBg3dHistorySnapshot, options: { commandId: string; label: string; source: "menu" }): void;
  select(ids: ReadonlySet<string>): void;
  notify(): void;
}
export interface StudioBg3dObjectClipboardPreview {
  readonly id: string;
  readonly document: StudioBg3dSceneDocument;
  readonly primitives: readonly BgPrimitive[];
  readonly models: readonly BgCustomModelInstance[];
  readonly sources: ReadonlyMap<string, THREE.Object3D>;
  readonly attachmentHashes: ReadonlyMap<string, string>;
  readonly cache: ReadonlyMap<string, StudioBg3dModelRootCacheEntry>;
  readonly backend: StudioBg3dMaterialBackend;
  readonly bounds: StudioBg3dSmartPlacementBounds;
  readonly worldDelta: StudioBg3dPlacementMatrix;
  ready(value: boolean, error?: string): void;
}
export interface StudioBg3dObjectClipboardState {
  readonly busy: boolean;
  readonly preview: StudioBg3dObjectClipboardPreview | null;
  readonly message: string | null;
  readonly error: string | null;
}
export type StudioBg3dPropSources = ReadonlyMap<string, import("./bg3d-model-library").Bg3dVerifiedStoredRecord>;
export interface StudioBg3dPropSelection {
  readonly document: StudioBg3dSceneDocument;
  isCurrent(): boolean;
  prepare(signal: AbortSignal): Promise<StudioBg3dPropSources>;
}
export interface StudioBg3dPropPlacement {
  readonly document: StudioBg3dSceneDocument;
  readonly label: string;
  reportFailure?(): string;
  isCurrent(): boolean;
  verify(sources: StudioBg3dPropSources): void;
}
export interface StudioBg3dObjectClipboardActions {
  captureSelection(): StudioBg3dPropSelection;
  placeSelection(input: StudioBg3dPropPlacement): Promise<boolean>;
  copy(cut?: boolean): Promise<void>;
  paste(text?: string): Promise<void>;
  duplicate(): Promise<void>;
  writeEvent(event: ClipboardEvent, cut: boolean): void;
  cancel(): void;
  dispose(): void;
}
export const EMPTY_STUDIO_BG3D_OBJECT_CLIPBOARD: StudioBg3dObjectClipboardState = Object.freeze({ busy: false, preview: null, message: null, error: null });
