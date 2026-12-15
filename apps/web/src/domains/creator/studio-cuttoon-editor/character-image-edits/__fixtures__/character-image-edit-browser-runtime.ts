/** DEV 검증의 상태·문서 수신 경계·초기화 API. 제품 컴포넌트나 CSS를 대체하지 않는다. */
import { createElement, type ComponentType } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";

import { emitSession, getAuthSession, getAuthSessionRevision, getAuthUserId, type Session } from "@/domains/auth/public/session/auth-session-state";
import { getUserAiSnapshot, setUserAiConfiguration } from "@/shared/ai/user-ai-store";
import { EMPTY_AI_CONFIGURATION, type UserAiConfiguration } from "@/shared/ai/user-ai-types";
import { installAppearanceSync, setAppearanceScope, useTheme } from "@/shared/lib/theme";

import type { El } from "../../../studio-element-model";
import { parseStudioWorkspaceRoute } from "../../../project/workspace-route";
import type { CharacterImageEditHost } from "../character-image-edit-plan";

type CharacterImageLayer = Extract<El, { type: "image" }>;

const ENTRY_PATH = "/__character-image-edit-browser";
const OWNER = "character-browser-owner";
const OTHER_OWNER = "character-browser-other";
const PAGE_ID = "character-browser-page";
const IMAGE_ID = "character-browser-image";
const events = new Set<() => void>();
interface FixtureSnapshot {
  readonly generation: number;
  readonly elements: CharacterImageEditHost["elements"];
  readonly commitAttempts: number;
  readonly commitPages: readonly string[];
  readonly pixelSelectionResets: number;
}
interface MountedFixture {
  readonly root: Root;
  readonly original: CharacterImageLayer;
  readonly originalJson: string;
  readonly images: { readonly source: string; readonly edited: string; readonly alternate: string };
  readonly priorSession: Session;
  readonly priorAi: UserAiConfiguration;
  readonly releaseAppearance: () => void;
  readonly generationRef: { current: number };
  snapshot: FixtureSnapshot;
}
let mounted: MountedFixture | null = null;

function requireDev() {
  if (!import.meta.env.DEV || !["127.0.0.1", "localhost", "[::1]"].includes(location.hostname) || location.pathname !== ENTRY_PATH) {
    throw new Error("캐릭터 브라우저 fixture는 전용 loopback Vite 개발 경로에서만 사용할 수 있어요.");
  }
}
function active(): MountedFixture {
  requireDev();
  if (!mounted) throw new Error("캐릭터 브라우저 검증 화면을 먼저 열어 주세요.");
  return mounted;
}
const session = (id: string): NonNullable<Session> => ({ user: { id, name: "캐릭터 검증 계정", email: null, image: null, role: "user" }, token: null });

export const subscribeCharacterImageEditBrowserFixture = (listener: () => void) => {
  events.add(listener); return () => { events.delete(listener); };
};
export const getCharacterImageEditBrowserSnapshot = () => active().snapshot;

function publish(next: FixtureSnapshot) {
  const fixture = active(); fixture.snapshot = next; fixture.generationRef.current = next.generation;
  for (const listener of events) listener();
}

/** 고정 색 네 칸을 실제 브라우저 Canvas로 인코딩한다. AI 응답의 품질을 흉내 내지 않는다. */
function syntheticPng(width: number, height: number, colors: readonly string[]): string {
  const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context || colors.length !== 4) throw new Error("고정 PNG를 만들 실제 Canvas가 없어요.");
  try {
    for (const [index, color] of colors.entries()) {
      context.fillStyle = color;
      context.fillRect(index % 2 * width / 2, Math.floor(index / 2) * height / 2, width / 2, height / 2);
    }
    return canvas.toDataURL("image/png");
  } finally { canvas.width = 0; canvas.height = 0; }
}

function configureFixtureAi() {
  setUserAiConfiguration({ ...structuredClone(EMPTY_AI_CONFIGURATION),
    connections: [{ id: "character-browser-provider", label: "고정 PNG HTTP fixture · 실제 공급자 응답 아님",
      baseUrl: "https://api.openai.com/v1", apiKey: "explicit-character-browser-fixture-not-a-real-key",
      imageModel: "gpt-image-1", textModel: "", imageGenerationPath: "/images/generations", imageEditPath: "/images/edits",
      chatCompletionsPath: "/chat/completions", costPolicy: "user-funded-byok", enabled: true }],
    assignments: { text: null, image: "character-browser-provider", inference: null, "three-d": null },
    routing: { mode: "manual", allowPaidFallback: false, managedPoolPriority: 50, serverProviderOrder: [] },
  });
}

export function createCharacterImageEditBrowserHost(state: FixtureSnapshot): CharacterImageEditHost {
  const fixture = active();
  const route = parseStudioWorkspaceRoute({ pathname: "/studio/canvas" });
  if (!route.valid) throw new Error("캐릭터 검증용 Studio 경로가 올바르지 않아요.");
  return {
    studioAuthUserId: OWNER, saveIntentScope: { ownerId: OWNER, documentKey: "character-browser-document" }, studioRoute: route,
    studioRevisionProjectGenerationRef: fixture.generationRef, currentPageId: PAGE_ID, currentPageIdRef: { current: PAGE_ID },
    selected: state.elements.find((element) => element.id === IMAGE_ID) ?? null, elements: state.elements, groups: [],
    masterEditMode: false, activeSurfaceReviewLocked: false, pageEditLocked: false, collaborationDocumentLocked: false,
    collaborationDocumentUnavailable: false, sourceHydrationPending: false, workHydrationFailed: false, saving: false,
    commit(elements, _groups, targetPageId) {
      const latest = getCharacterImageEditBrowserSnapshot();
      if (getAuthUserId() !== OWNER || targetPageId !== PAGE_ID) {
        publish({ ...latest, commitAttempts: latest.commitAttempts + 1 }); return false;
      }
      publish({ ...latest, elements, commitAttempts: latest.commitAttempts + 1, commitPages: [...latest.commitPages, targetPageId] });
      return true;
    },
    // 이 fixture는 AI 적용 commit만 받는다. 전체 Studio 명령·Undo의 대체 구현을 만들지 않는다.
    patchEl: () => false,
    resetPixelSelectionHistoryState: () => {
      const latest = getCharacterImageEditBrowserSnapshot();
      publish({ ...latest, pixelSelectionResets: latest.pixelSelectionResets + 1 });
    },
  };
}

/** DEV HTML이 컴포넌트를 전달하므로 이 runtime은 view를 역참조하지 않는다. */
export function mountCharacterImageEditBrowserFixture(View: ComponentType) {
  requireDev();
  if (mounted) throw new Error("이전 캐릭터 검증 화면을 먼저 닫아 주세요.");
  const container = document.getElementById("root");
  if (!container || container.childNodes.length) throw new Error("비어 있는 DEV 전용 루트가 필요해요.");
  const theme = new URLSearchParams(location.search).get("theme") ?? "light";
  if (theme !== "light" && theme !== "dark" && theme !== "contrast") throw new Error("지원하는 검증 테마를 선택해 주세요.");
  const images = {
    source: syntheticPng(180, 270, ["#263b55", "#895d8f", "#69956e", "#b28b63"]),
    edited: syntheticPng(270, 180, ["#e4476d", "#3597ce", "#33a375", "#f0b73e"]),
    alternate: syntheticPng(270, 180, ["#6d50c7", "#d76e3b", "#2babb0", "#ac497c"]),
  };
  const original: CharacterImageLayer = { id: IMAGE_ID, type: "image", name: "검증 캐릭터", src: images.source,
    x: 20, y: 30, width: 180, height: 270, rotation: 0, characterImagePreset: { poseId: "sitting" } };
  const priorSession = getAuthSession(); const priorAi = structuredClone(getUserAiSnapshot().configuration);
  const root = createRoot(container);
  mounted = { root, original, originalJson: JSON.stringify(original), images, priorSession, priorAi,
    releaseAppearance: installAppearanceSync(), generationRef: { current: 1 },
    snapshot: { generation: 1, elements: [original], commitAttempts: 0, commitPages: [], pixelSelectionResets: 0 } };
  setAppearanceScope("studio"); useTheme.getState().setStudioPreference(theme);
  emitSession(session(OWNER)); configureFixtureAi();
  flushSync(() => root.render(createElement(View)));
}

export function readCharacterImageEditBrowserFixture() {
  const fixture = active();
  return structuredClone({ ...fixture.snapshot, images: fixture.images, selectedId: IMAGE_ID, ownerId: OWNER,
    sessionOwner: getAuthUserId(), authRevision: getAuthSessionRevision(), aiRevision: getUserAiSnapshot().revision,
    originalUnchanged: JSON.stringify(fixture.original) === fixture.originalJson,
    productionUndoTested: false, deviceOrServerPersistenceTested: false });
}

export function resetCharacterImageEditBrowserFixture() {
  const fixture = active();
  emitSession(session(OWNER)); configureFixtureAi();
  flushSync(() => publish({ generation: fixture.snapshot.generation + 1, elements: [fixture.original], commitAttempts: 0, commitPages: [], pixelSelectionResets: 0 }));
}

/** 문서 호스트가 아직 이전 소유자를 가리키는 순간에도 실제 인증 store의 변경이 늦은 결과를 막아야 한다. */
export function switchCharacterImageEditBrowserAccount() {
  active(); flushSync(() => emitSession(session(OTHER_OWNER)));
}

export async function serializeCharacterImageEditBrowserFixture() {
  const { serializeStudioProjectFile, parseStudioProjectFile } = await import("../../../project/project-file");
  const raw = serializeStudioProjectFile({ version: 2, currentPageId: PAGE_ID, pagesList: [{
    id: PAGE_ID, elements: getCharacterImageEditBrowserSnapshot().elements, bg: "#ffffff", bgGrad: null, canvasH: 540,
  }] });
  return { raw, restored: parseStudioProjectFile(JSON.parse(raw)) };
}

export function unmountCharacterImageEditBrowserFixture() {
  const fixture = active();
  try { flushSync(() => fixture.root.unmount()); }
  finally {
    mounted = null; events.clear(); fixture.releaseAppearance();
    emitSession(fixture.priorSession); setUserAiConfiguration(fixture.priorAi);
  }
}
