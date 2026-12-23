import {
  parseStudioDocumentLocation,
  setStudioDocument3dTool,
  studioDocumentHref,
  studioDocumentWorkspaceToLegacySurface,
  type StudioDocumentWorkspaceId,
} from "./document-workspace";
import { studioBrushTaskLifecycleKey } from "../brush/stroke-sandbox/studio-brush-task-route";

export const STUDIO_DCC_WORKBENCH_MODES = [
  "model",
  "build",
  "cad",
  "sculpt",
  "material",
  "shot",
] as const;

export const STUDIO_2D_WORKSPACE_SURFACES = [
  "canvas",
  "comic",
  "animation",
  "brushes",
  "bg3d",
  "poser",
  "character",
] as const;

export const STUDIO_HOME_PATHNAME = "/studio" as const;
export const STUDIO_DRAFT_CANVAS_PATHNAME = "/studio/canvas" as const;
export const POSER_CUT_QUERY = "poserCut";

export type StudioDccWorkbenchMode =
  (typeof STUDIO_DCC_WORKBENCH_MODES)[number];

export type Studio2dWorkspaceSurface =
  (typeof STUDIO_2D_WORKSPACE_SURFACES)[number];

export type StudioWorkspaceSurface = Studio2dWorkspaceSurface | "dcc";

export type StudioWorkspacePresentation = "editor" | "publish";

export type StudioWorkspaceRouteErrorCode =
  | "identity-conflict"
  | "invalid-mode"
  | "invalid-path"
  | "invalid-remix-id"
  | "invalid-work-id"
  | "work-id-conflict";

export interface StudioWorkspaceRoute {
  readonly canonicalPathname: string;
  readonly dccMode: StudioDccWorkbenchMode | null;
  readonly documentId: string | null;
  readonly documentWorkspace: StudioDocumentWorkspaceId | null;
  readonly draftId: string | null;
  readonly legacyPublishQuery: boolean;
  readonly legacyRemixQuery: boolean;
  readonly legacyWorkIdQuery: boolean;
  readonly presentation: StudioWorkspacePresentation;
  readonly projectId: string | null;
  readonly remixSourceWorkId: string | null;
  readonly surface: StudioWorkspaceSurface;
  readonly valid: true;
  readonly workId: string | null;
}

export interface InvalidStudioWorkspaceRoute {
  readonly errorCode: StudioWorkspaceRouteErrorCode;
  readonly valid: false;
}

export type StudioWorkspaceRouteResolution =
  | StudioWorkspaceRoute
  | InvalidStudioWorkspaceRoute;

export interface StudioWorkspaceLocationInput {
  readonly pathname: string;
  readonly search?: string | URLSearchParams;
}

type StudioWorkspaceLocationLike = StudioWorkspaceLocationInput | string;

interface StudioWorkspaceHrefInput {
  readonly remixSourceWorkId?: string | null;
  readonly search?: string | URLSearchParams;
  readonly workId: string | null;
}

interface Studio2dWorkspaceHrefInput extends StudioWorkspaceHrefInput {
  readonly surface: Studio2dWorkspaceSurface;
}

interface StudioDccWorkspaceHrefInput extends StudioWorkspaceHrefInput {
  readonly mode: StudioDccWorkbenchMode;
}

interface StudioWorkspaceNavigationLocation {
  readonly key: string;
  readonly hash?: string;
  readonly pathname: string;
  readonly search: string;
}

interface StudioWorkspaceReturnReceipt {
  readonly entryKey: string;
  readonly hash?: string;
  readonly pathname: string;
  readonly remixSourceWorkId: string | null;
  readonly search: string;
  readonly version: 1;
  readonly workId: string | null;
}

export interface StudioDccNavigationState {
  readonly studioWorkspaceReturn: StudioWorkspaceReturnReceipt;
}

function invalidStudioWorkspaceRoute(
  errorCode: StudioWorkspaceRouteErrorCode,
): InvalidStudioWorkspaceRoute {
  return Object.freeze({ errorCode, valid: false });
}

function queryParams(search: string | URLSearchParams | undefined): URLSearchParams {
  if (search instanceof URLSearchParams) return new URLSearchParams(search);
  return new URLSearchParams(search ?? "");
}

function hasUnsafeStudioIdentityCharacter(value: string): boolean {
  if (value.includes("\\")) return true;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 31 || code === 127) return true;
  }
  return false;
}

function normalizeStudioIdentity(value: string | null): string | null | undefined {
  if (value === null) return null;
  if (
    value.length === 0
    || value.length > 160
    || value.trim() !== value
    || value === "."
    || value === ".."
    || hasUnsafeStudioIdentityCharacter(value)
  ) {
    return undefined;
  }
  return value;
}

function decodeStudioIdentity(segment: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    return null;
  }
  return normalizeStudioIdentity(decoded) ?? null;
}

function singleQueryIdentity(
  params: URLSearchParams,
  key: "id" | "remix",
): string | null | undefined {
  const values = params.getAll(key);
  if (values.length > 1) return undefined;
  return normalizeStudioIdentity(values[0] ?? null);
}

/** Return whether a pathname belongs to the Studio route namespace. */
export function isStudioRoutePathname(pathname: string): boolean {
  return pathname === STUDIO_HOME_PATHNAME || pathname.startsWith(`${STUDIO_HOME_PATHNAME}/`);
}

function studioWorkspaceLocation(
  location: StudioWorkspaceLocationLike,
): StudioWorkspaceLocationInput {
  return typeof location === "string" ? { pathname: location } : location;
}

/** True only for paths owned by a Studio editor workspace route. */
export function isStudioWorkspaceRoutePathname(pathname: string): boolean {
  return parseStudioWorkspaceRoute({ pathname }).valid;
}

/** Full location predicate, including query identity and mode validation. */
export function isStudioWorkspaceLocation(
  location: StudioWorkspaceLocationInput,
): boolean {
  return parseStudioWorkspaceRoute(location).valid;
}

export function isStudioUploadWorkspaceLocation(
  location: StudioWorkspaceLocationInput,
): boolean {
  const route = parseStudioWorkspaceRoute(location);
  return route.valid && route.presentation === "publish";
}

export function studioWorkspaceDocumentIdentity(
  route: Pick<StudioWorkspaceRoute, "remixSourceWorkId" | "workId">
    & Partial<Pick<StudioWorkspaceRoute, "documentId" | "draftId" | "projectId">>,
): string {
  if (route.projectId && route.documentId) {
    return `project:${encodeURIComponent(route.projectId)}:document:${encodeURIComponent(route.documentId)}`;
  }
  if (route.draftId) return `draft:${encodeURIComponent(route.draftId)}`;
  if (route.remixSourceWorkId !== null) {
    return `remix:${encodeURIComponent(route.remixSourceWorkId)}`;
  }
  return route.workId === null
    ? "draft"
    : `work:${encodeURIComponent(route.workId)}`;
}

/** 집필은 도구만, 생성 화면은 탭과 도구를 바꿔도 진행 중인 작업을 유지한다. */
export function studioGenerativeLifecycleKey(location: StudioWorkspaceLocationInput): string | null {
  const writing = location.pathname === "/studio/story-tools" || location.pathname === "/studio/story-tools/";
  if (!writing && location.pathname !== "/studio/generate" && location.pathname !== "/studio/generate/") return null;
  const params = queryParams(location.search);
  if (!writing) params.delete("view");
  params.delete("tool");
  return params.size ? `${location.pathname}?${params.toString()}` : location.pathname;
}

/** 가상 사무실의 장소 이동은 같은 경험을 유지하고 그 외 검색 조건은 상태를 분리한다. */
export function studioVirtualSpaceLifecycleKey(location: StudioWorkspaceLocationInput): string | null {
  const projectSpace = /^\/studio\/p\/([^/]+)\/space\/?$/u.exec(location.pathname);
  if (location.pathname !== "/studio/space" && location.pathname !== "/studio/space/"
    && (!projectSpace || !decodeStudioIdentity(projectSpace[1]))) return null;
  const params = queryParams(location.search);
  params.delete("place");
  const search = params.toString();
  return search ? `${location.pathname}?${search}` : location.pathname;
}

export function studioRouteStageKey(locationLike: StudioWorkspaceLocationLike): string {
  const location = studioWorkspaceLocation(locationLike);
  const brushTaskKey = studioBrushTaskLifecycleKey(location);
  if (brushTaskKey !== null) return brushTaskKey;
  const generativeKey = studioGenerativeLifecycleKey(location);
  if (generativeKey !== null) return generativeKey;
  const virtualSpaceKey = studioVirtualSpaceLifecycleKey(location);
  if (virtualSpaceKey !== null) return virtualSpaceKey;
  const route = parseStudioWorkspaceRoute(location);
  if (!route.valid) {
    const search = queryParams(location.search).toString();
    return isStudioRoutePathname(location.pathname) && search.length > 0
      ? `${location.pathname}?${search}`
      : location.pathname;
  }
  const presentation = route.presentation === "publish" ? "upload" : "editor";
  return `/studio/${studioWorkspaceDocumentIdentity(route)}/${presentation}`;
}

export function shouldPreserveStudioRouteLifecycle(
  previousLocationLike: StudioWorkspaceLocationLike,
  nextLocationLike: StudioWorkspaceLocationLike,
): boolean {
  const previousBrush = studioBrushTaskLifecycleKey(studioWorkspaceLocation(previousLocationLike));
  const nextBrush = studioBrushTaskLifecycleKey(studioWorkspaceLocation(nextLocationLike));
  if (previousBrush !== null || nextBrush !== null) return previousBrush !== null && previousBrush === nextBrush;
  const previousGenerative = studioGenerativeLifecycleKey(studioWorkspaceLocation(previousLocationLike));
  const nextGenerative = studioGenerativeLifecycleKey(studioWorkspaceLocation(nextLocationLike));
  if (previousGenerative !== null || nextGenerative !== null) return previousGenerative !== null && previousGenerative === nextGenerative;
  const previousRoute = parseStudioWorkspaceRoute(
    studioWorkspaceLocation(previousLocationLike),
  );
  const nextRoute = parseStudioWorkspaceRoute(studioWorkspaceLocation(nextLocationLike));
  if (!previousRoute.valid || !nextRoute.valid) return false;
  if (previousRoute.presentation !== "editor" || nextRoute.presentation !== "editor") {
    return false;
  }
  return studioWorkspaceDocumentIdentity(previousRoute)
    === studioWorkspaceDocumentIdentity(nextRoute);
}

export function isStudioDccWorkbenchMode(
  value: string,
): value is StudioDccWorkbenchMode {
  return (STUDIO_DCC_WORKBENCH_MODES as readonly string[]).includes(value);
}

export function isStudio2dWorkspaceSurface(
  value: string,
): value is Studio2dWorkspaceSurface {
  return (STUDIO_2D_WORKSPACE_SURFACES as readonly string[]).includes(value);
}

export function isValidStudioWorkspaceWorkId(value: unknown): value is string {
  return typeof value === "string" && normalizeStudioIdentity(value) === value;
}

function assertStudioHrefIdentity(
  workId: string | null,
  remixSourceWorkId: string | null,
): void {
  if (workId !== null && remixSourceWorkId !== null) {
    throw new Error("A Studio href cannot target work and remix identities together.");
  }
  if (workId !== null && !isValidStudioWorkspaceWorkId(workId)) {
    throw new Error("A Studio href requires a valid work identity.");
  }
  if (
    remixSourceWorkId !== null
    && !isValidStudioWorkspaceWorkId(remixSourceWorkId)
  ) {
    throw new Error("A Studio href requires a valid remix source identity.");
  }
}

/** Build the canonical 2D editor pathname for a draft, work, or remix identity. */
export function studio2dPathname(
  workId: string | null,
  surface: Studio2dWorkspaceSurface,
  remixSourceWorkId: string | null = null,
): string {
  assertStudioHrefIdentity(workId, remixSourceWorkId);
  if (remixSourceWorkId !== null) {
    return `/studio/remix/${encodeURIComponent(remixSourceWorkId)}/${surface}`;
  }
  if (workId !== null) {
    return `/studio/work/${encodeURIComponent(workId)}/${surface}`;
  }
  // /studio/poser는 독립 데생 인형 페이지다. 원고에서 연 VRM 포저는 같은 문서 호스트를 유지한다.
  if (surface === "poser") return "/studio/canvas/poser";
  return `/studio/${surface}`;
}

export function studioCanvasPathname(
  workId: string | null,
  remixSourceWorkId: string | null = null,
): string {
  return studio2dPathname(workId, "canvas", remixSourceWorkId);
}

export function studioDccPathname(
  workId: string | null,
  mode: StudioDccWorkbenchMode,
  remixSourceWorkId: string | null = null,
): string {
  assertStudioHrefIdentity(workId, remixSourceWorkId);
  const suffix = `3d/dcc/${mode}`;
  if (remixSourceWorkId !== null) {
    return `/studio/remix/${encodeURIComponent(remixSourceWorkId)}/${suffix}`;
  }
  return workId === null
    ? `/studio/${suffix}`
    : `/studio/work/${encodeURIComponent(workId)}/${suffix}`;
}

function workspaceQuery(search: string | URLSearchParams | undefined): string {
  const params = queryParams(search);
  params.delete("id");
  params.delete("mode");
  params.delete("remix");
  const serialized = params.toString();
  return serialized.length > 0 ? `?${serialized}` : "";
}

export function studio2dHref({
  remixSourceWorkId = null,
  search,
  surface,
  workId,
}: Studio2dWorkspaceHrefInput): string {
  return `${studio2dPathname(workId, surface, remixSourceWorkId)}${workspaceQuery(search)}`;
}

export function studioCanvasHref({
  remixSourceWorkId = null,
  search,
  workId,
}: StudioWorkspaceHrefInput): string {
  return studio2dHref({ remixSourceWorkId, search, surface: "canvas", workId });
}

/** Closing a document panel must return to its own canvas, not the shared new-draft slot. */
export function studioCanvasReturnHref(
  route: StudioWorkspaceRoute,
  search?: string | URLSearchParams,
): string {
  if (route.documentWorkspace !== null) {
    const params = queryParams(search);
    return studioDocumentHref({
      focus: params.get("focus"),
      language: params.get("language"),
      version: params.get("version"),
      projectId: route.projectId,
      documentId: route.documentId,
      draftId: route.draftId,
      workspace: route.surface === "canvas" ? route.documentWorkspace : "draw",
      search,
    });
  }
  return studioCanvasHref({
    workId: route.workId,
    remixSourceWorkId: route.remixSourceWorkId,
    search,
  });
}

/** Resolve 2D navigation outside the editor host while preserving document canvas identity. */
export function studio2dSurfaceNavigationHref(
  route: StudioWorkspaceRoute,
  surface: Studio2dWorkspaceSurface,
  search?: string | URLSearchParams,
): string {
  if (route.documentWorkspace !== null && (surface === "bg3d" || surface === "poser" || surface === "character")) {
    const params = queryParams(search);
    setStudioDocument3dTool(params, surface);
    return studioDocumentHref({
      focus: params.get("focus"),
      language: params.get("language"),
      version: params.get("version"),
      projectId: route.projectId,
      documentId: route.documentId,
      draftId: route.draftId,
      workspace: "3d",
      search: params,
    });
  }
  // 원고 주소에는 스토리보드·타임라인·브러시 스튜디오의 자리가 없다. 다른 주소로 옮기면 원고를 떠난다.
  return surface === "canvas" || route.documentWorkspace !== null
    ? studioCanvasReturnHref(route, search)
    : studio2dHref({
        remixSourceWorkId: route.remixSourceWorkId,
        search,
        surface,
        workId: route.workId,
      });
}

export function studioDccHref({
  mode,
  remixSourceWorkId = null,
  search,
  workId,
}: StudioDccWorkspaceHrefInput): string {
  return `${studioDccPathname(workId, mode, remixSourceWorkId)}${workspaceQuery(search)}`;
}

/** 원고 주소에서는 같은 원고의 3D 작업 공간에서, 작품 주소에서는 작품의 3D 세트장 주소에서 연다. */
export function studioDccNavigationHref(route: StudioWorkspaceRoute, input: StudioDccWorkspaceHrefInput): string {
  if (route.documentWorkspace === null) return studioDccHref(input);
  const params = queryParams(input.search);
  setStudioDocument3dTool(params, "dcc");
  params.set("dcc", input.mode);
  return studioDocumentHref({
    focus: params.get("focus"), language: params.get("language"), version: params.get("version"),
    projectId: route.projectId, documentId: route.documentId, draftId: route.draftId,
    workspace: "3d", search: params,
  });
}

export function studioWorkspaceCanonicalHref(
  route: StudioWorkspaceRoute,
  search?: string | URLSearchParams,
): string {
  if (route.documentWorkspace !== null) {
    const params = queryParams(search);
    params.delete("id");
    params.delete("mode");
    params.delete("remix");
    params.delete("project");
    params.delete("draft");
    params.delete("workspace");
    params.set("workspace", route.documentWorkspace);
    if (route.documentWorkspace === "3d" && (route.surface === "poser" || route.surface === "character" || route.surface === "dcc")) {
      setStudioDocument3dTool(params, route.surface);
      if (route.surface === "dcc") params.set("dcc", route.dccMode ?? "model");
    } else {
      setStudioDocument3dTool(params, "canvas");
    }
    params.sort();
    const serialized = params.toString();
    return serialized.length > 0
      ? `${route.canonicalPathname}?${serialized}`
      : route.canonicalPathname;
  }
  return `${route.canonicalPathname}${workspaceQuery(search)}`;
}

function sortStudioHrefQuery(href: string): string {
  const queryIndex = href.indexOf("?");
  if (queryIndex < 0) return href;
  const params = new URLSearchParams(href.slice(queryIndex + 1));
  params.sort();
  const serialized = params.toString();
  return serialized.length > 0
    ? `${href.slice(0, queryIndex)}?${serialized}`
    : href.slice(0, queryIndex);
}

/**
 * Canonical equality is about parameter content, not serialization order. Runtime
 * writers that append a parameter after the editor has mounted (the document layout
 * publishing its live `?room=` id) must not read as a canonical violation: treating
 * order as a difference makes the document route swap the mounted editor for a
 * redirect and mount the whole editor a second time.
 */
export function isStudioCanonicalHref(currentHref: string, canonicalHref: string): boolean {
  return sortStudioHrefQuery(currentHref) === sortStudioHrefQuery(canonicalHref);
}

interface ParsedPathIdentity {
  readonly remixSourceWorkId: string | null;
  readonly tail: readonly string[];
  readonly workId: string | null;
}

function parsePathIdentity(
  segments: readonly string[],
): ParsedPathIdentity | InvalidStudioWorkspaceRoute {
  if (segments[1] !== "work" && segments[1] !== "remix") {
    return { remixSourceWorkId: null, tail: segments.slice(1), workId: null };
  }
  const identityKind = segments[1];
  if (segments.length < 3) {
    return invalidStudioWorkspaceRoute(
      identityKind === "work" ? "invalid-work-id" : "invalid-remix-id",
    );
  }
  const identity = decodeStudioIdentity(segments[2]);
  if (identity === null) {
    return invalidStudioWorkspaceRoute(
      identityKind === "work" ? "invalid-work-id" : "invalid-remix-id",
    );
  }
  return {
    remixSourceWorkId: identityKind === "remix" ? identity : null,
    tail: segments.slice(3),
    workId: identityKind === "work" ? identity : null,
  };
}

interface ParsedSurface {
  readonly dccMode: StudioDccWorkbenchMode | null;
  readonly surface: StudioWorkspaceSurface;
}

/** Parse the optional workspace surface suffix from a Studio route tail. */
function parseSurface(tail: readonly string[]): ParsedSurface | null {
  // Work/remix routes may omit the surface and still mean their primary canvas.
  if (tail.length === 0) return { dccMode: null, surface: "canvas" };
  if (tail.length === 1 && isStudio2dWorkspaceSurface(tail[0])) {
    return { dccMode: null, surface: tail[0] };
  }
  if (tail[0] !== "3d") return null;
  if (tail.length === 2 && tail[1] === "stage") {
    return { dccMode: null, surface: "bg3d" };
  }
  if (tail.length === 1 || (tail.length === 2 && tail[1] === "dcc")) {
    return { dccMode: "model", surface: "dcc" };
  }
  if (
    tail.length === 3
    && tail[1] === "dcc"
    && isStudioDccWorkbenchMode(tail[2])
  ) {
    return { dccMode: tail[2], surface: "dcc" };
  }
  return null;
}

/** Parse and validate a Studio workspace location into its canonical route identity. */
export function parseStudioWorkspaceRoute({
  pathname,
  search,
}: StudioWorkspaceLocationInput): StudioWorkspaceRouteResolution {
  if (!isStudioRoutePathname(pathname)) {
    return invalidStudioWorkspaceRoute("invalid-path");
  }

  const documentRoute = parseStudioDocumentLocation({ pathname, search });
  if (documentRoute.kind === "invalid-document") {
    return invalidStudioWorkspaceRoute("invalid-path");
  }
  if (documentRoute.kind === "document") {
    const documentSurface = studioDocumentWorkspaceToLegacySurface(documentRoute.workspace, search);
    const documentDccMode = queryParams(search).get("dcc");
    return Object.freeze({
      canonicalPathname: documentRoute.canonicalPathname,
      dccMode: documentSurface !== "dcc" ? null
        : documentDccMode !== null && isStudioDccWorkbenchMode(documentDccMode) ? documentDccMode : "model",
      documentId: documentRoute.documentId,
      documentWorkspace: documentRoute.workspace,
      draftId: documentRoute.draftId,
      legacyPublishQuery: false,
      legacyRemixQuery: false,
      legacyWorkIdQuery: false,
      presentation: "editor",
      projectId: documentRoute.projectId,
      remixSourceWorkId: null,
      surface: documentSurface,
      valid: true,
      workId: documentRoute.documentId,
    });
  }

  const rawSegments = pathname.split("/");
  if (rawSegments[0] !== "") return invalidStudioWorkspaceRoute("invalid-path");
  const segments = rawSegments.slice(1);
  if (segments.at(-1) === "") segments.pop();
  if (segments.some((segment) => segment.length === 0) || segments[0] !== "studio") {
    return invalidStudioWorkspaceRoute("invalid-path");
  }

  // Bare /studio is the product front door. Editor workspaces always have an explicit surface.
  if (segments.length === 1) return invalidStudioWorkspaceRoute("invalid-path");

  const pathIdentity = parsePathIdentity(segments);
  if ("valid" in pathIdentity) return pathIdentity;
  const parsedSurface = segments.join("/") === "studio/canvas/poser"
    ? { dccMode: null, surface: "poser" as const }
    : parseSurface(pathIdentity.tail);
  if (parsedSurface === null) return invalidStudioWorkspaceRoute("invalid-path");

  const params = queryParams(search);
  const queryWorkId = singleQueryIdentity(params, "id");
  if (queryWorkId === undefined) return invalidStudioWorkspaceRoute("invalid-work-id");
  const queryRemixId = singleQueryIdentity(params, "remix");
  if (queryRemixId === undefined) return invalidStudioWorkspaceRoute("invalid-remix-id");

  if (queryWorkId !== null && queryRemixId !== null) {
    return invalidStudioWorkspaceRoute("identity-conflict");
  }
  if (pathIdentity.workId !== null) {
    if (queryRemixId !== null) return invalidStudioWorkspaceRoute("identity-conflict");
    if (queryWorkId !== null && pathIdentity.workId !== queryWorkId) {
      return invalidStudioWorkspaceRoute("work-id-conflict");
    }
  }
  if (pathIdentity.remixSourceWorkId !== null) {
    if (queryWorkId !== null) return invalidStudioWorkspaceRoute("identity-conflict");
    if (
      queryRemixId !== null
      && pathIdentity.remixSourceWorkId !== queryRemixId
    ) {
      return invalidStudioWorkspaceRoute("identity-conflict");
    }
  }

  const workId = pathIdentity.workId ?? queryWorkId;
  const remixSourceWorkId = pathIdentity.remixSourceWorkId ?? queryRemixId;
  const modes = params.getAll("mode");
  if (modes.length > 1) return invalidStudioWorkspaceRoute("invalid-mode");
  const mode = modes[0] ?? null;
  if (mode !== null && mode !== "upload") {
    return invalidStudioWorkspaceRoute("invalid-mode");
  }
  const legacyPublishQuery = mode === "upload";
  if (
    legacyPublishQuery
    && (parsedSurface.surface !== "canvas" || remixSourceWorkId !== null)
  ) {
    return invalidStudioWorkspaceRoute("invalid-mode");
  }

  const canonicalPathname = parsedSurface.surface === "dcc"
    ? studioDccPathname(workId, parsedSurface.dccMode ?? "model", remixSourceWorkId)
    : studio2dPathname(workId, parsedSurface.surface, remixSourceWorkId);

  return Object.freeze({
    canonicalPathname,
    dccMode: parsedSurface.dccMode,
    documentId: null,
    documentWorkspace: null,
    draftId: null,
    legacyPublishQuery,
    legacyRemixQuery:
      pathIdentity.remixSourceWorkId === null && queryRemixId !== null,
    legacyWorkIdQuery: pathIdentity.workId === null && queryWorkId !== null,
    presentation: legacyPublishQuery ? "publish" : "editor",
    projectId: null,
    remixSourceWorkId,
    surface: parsedSurface.surface,
    valid: true,
    workId,
  });
}

function studioLegacyWorkIdentity(
  route: Pick<StudioWorkspaceRoute, "documentId" | "workId">,
): string | null {
  return route.workId ?? route.documentId;
}

export function createStudioDccNavigationState(
  route: StudioWorkspaceRoute,
  location: StudioWorkspaceNavigationLocation,
): StudioDccNavigationState {
  if (route.surface === "dcc") {
    throw new Error("Studio DCC navigation must start from a 2D workspace route.");
  }
  return Object.freeze({
    studioWorkspaceReturn: Object.freeze({
      entryKey: location.key,
      ...(location.hash ? { hash: location.hash } : {}),
      pathname: location.pathname,
      remixSourceWorkId: route.remixSourceWorkId,
      search: location.search,
      version: 1,
      workId: studioLegacyWorkIdentity(route),
    }),
  });
}

function ownData(value: object, key: PropertyKey): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && "value" in descriptor ? descriptor.value : undefined;
}

/** Resolve a safe return URL from Studio navigation state with a canonical fallback. */
export function studioWorkspaceReturnHref(
  state: unknown,
  currentRoute: StudioWorkspaceRoute,
): string | null {
  const documentTool = currentRoute.documentWorkspace === "3d";
  if ((!documentTool && currentRoute.surface !== "dcc") || !state || typeof state !== "object") return null;
  const receipt = ownData(state, "studioWorkspaceReturn");
  if (!receipt || typeof receipt !== "object") return null;
  if (ownData(receipt, "version") !== 1) return null;
  const entryKey = ownData(receipt, "entryKey");
  const pathname = ownData(receipt, "pathname");
  const search = ownData(receipt, "search");
  const hash = ownData(receipt, "hash");
  const workId = ownData(receipt, "workId");
  const rawRemixSourceWorkId = ownData(receipt, "remixSourceWorkId");
  const remixSourceWorkId = rawRemixSourceWorkId === undefined
    ? null
    : rawRemixSourceWorkId;
  if (
    typeof entryKey !== "string"
    || entryKey.length === 0
    || typeof pathname !== "string"
    || (hash !== undefined && (typeof hash !== "string" || !hash.startsWith("#")))
    || typeof search !== "string"
    || (workId !== null && typeof workId !== "string")
    || (remixSourceWorkId !== null && typeof remixSourceWorkId !== "string")
    || workId !== studioLegacyWorkIdentity(currentRoute)
    || remixSourceWorkId !== currentRoute.remixSourceWorkId
  ) {
    return null;
  }

  // Older draft sessions stored /studio as the return path. Canonicalize them to /studio/canvas.
  const normalizedPathname = pathname === STUDIO_HOME_PATHNAME
    ? STUDIO_DRAFT_CANVAS_PATHNAME
    : pathname;
  const returnRoute = parseStudioWorkspaceRoute({ pathname: normalizedPathname, search });
  if (!returnRoute.valid || returnRoute.surface === "dcc") return null;
  if (
    studioLegacyWorkIdentity(returnRoute) !== studioLegacyWorkIdentity(currentRoute)
    || returnRoute.remixSourceWorkId !== currentRoute.remixSourceWorkId
  ) {
    return null;
  }
  if (documentTool && (returnRoute.documentWorkspace === null || returnRoute.documentWorkspace === "3d"
    || studioWorkspaceDocumentIdentity(returnRoute) !== studioWorkspaceDocumentIdentity(currentRoute))) return null;
  return studioWorkspaceCanonicalHref(returnRoute, search) + (typeof hash === "string" ? hash : "");
}

/** 원고에서 연 3D 도구는 실제 원고 방문 기록으로 돌아간다. 직접 연 주소에는 이 기록이 없다. */
export function studioDocumentToolNavigation(
  route: StudioWorkspaceRoute,
  target: Studio2dWorkspaceSurface,
  location: StudioWorkspaceNavigationLocation & { readonly state: unknown },
) {
  const opening = route.documentWorkspace !== null && (target === "bg3d" || target === "poser" || target === "character");
  const returnHref = route.documentWorkspace === "3d" ? studioWorkspaceReturnHref(location.state, route) : null;
  let state: StudioDccNavigationState | null = null;
  if (opening && route.documentWorkspace !== "3d") {
    state = createStudioDccNavigationState(route, location);
  } else if (opening && returnHref !== null) {
    // 검증한 원고의 복귀 기록만 다음 도구에 전달한다. 이전 배경의 편집 대상은 넘기지 않는다.
    state = { studioWorkspaceReturn: (location.state as StudioDccNavigationState).studioWorkspaceReturn };
  }
  // In-place panel close events can force a canvas navigation even though the canvas never left.
  // Do not replace the existing history entry (and discard its state) in that case.
  const stay = route.documentWorkspace !== null && route.documentWorkspace !== "3d"
    && !opening && (target !== "canvas" || route.surface === "canvas");
  return {
    back: target === "canvas" && returnHref !== null,
    stay,
    switchTool: opening && route.documentWorkspace === "3d",
    state,
    href: (stay
      ? location.pathname + location.search
      : studio2dSurfaceNavigationHref(route, target, location.search)) + (location.hash ?? ""),
  };
}

export function executeStudioDocumentBackNavigation(
  navigate: (delta: number) => void | Promise<void>,
): void {
  void navigate(-1);
}
