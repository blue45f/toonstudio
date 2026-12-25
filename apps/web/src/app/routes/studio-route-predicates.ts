/**
 * Pure, dependency-free Studio route predicates for the App Shell (`main.tsx`).
 *
 * Mirrors the exact path, query, lifecycle, and title-ownership rules of
 * `workspace-route.ts`, `document-workspace.ts`, `studio-production-scope.ts`,
 * and `studio-route-manifest.ts` without pulling creator domain modules into
 * public entry bundles.
 */

export const STUDIO_HOME_PATHNAME = "/studio" as const;
export const STUDIO_DRAFT_CANVAS_PATHNAME = "/studio/canvas" as const;

export type StudioPredicateSurface =
  | "canvas"
  | "comic"
  | "animation"
  | "brushes"
  | "bg3d"
  | "poser"
  | "character"
  | "dcc";

export type StudioPredicateRouteKind =
  | "assets"
  | "companion"
  | "composition"
  | "editor"
  | "invalid"
  | "lift3d"
  | "placeholder"
  | "production"
  | "publish"
  | "stories"
  | "storyworld";

export interface StudioRouteLocationLike {
  readonly pathname: string;
  readonly search?: string | URLSearchParams;
}

export interface StudioRouteStageMeta {
  readonly kind: StudioPredicateRouteKind;
  readonly lifecycleKey: string;
  readonly ownsDocumentTitle: boolean;
  readonly workspaceSurface?: StudioPredicateSurface;
}

const STUDIO_2D_SURFACES = new Set<string>([
  "canvas", "comic", "animation", "brushes", "bg3d", "poser", "character",
]);
const STUDIO_DCC_MODES = new Set<string>([
  "model", "build", "cad", "sculpt", "material", "shot",
]);
const STUDIO_DOCUMENT_LEGACY_SURFACE: Readonly<Record<string, StudioPredicateSurface>> = {
  draw: "canvas",
  comic: "canvas",
  image: "canvas",
  design: "canvas",
  slides: "canvas",
  storyboard: "comic",
  whiteboard: "canvas",
  "3d": "bg3d",
  animation: "animation",
  motion: "animation",
  audio: "animation",
  localization: "comic",
  review: "canvas",
};
const STUDIO_COMPANION_SURFACES = new Set<string>([
  "workspace", "navigator", "review", "reference",
]);
const STUDIO_PRODUCTION_ROUTES = new Set<string>([
  "join", "present", "projects", "review", "share", "versions",
]);
const STUDIO_WORK_SCOPED_PRODUCTION = new Set<string>([
  "present", "review", "versions",
]);

function toParams(search: string | URLSearchParams | undefined): URLSearchParams {
  return search instanceof URLSearchParams
    ? new URLSearchParams(search)
    : new URLSearchParams(search ?? "");
}

function toLocation(location: StudioRouteLocationLike | string): StudioRouteLocationLike {
  return typeof location === "string" ? { pathname: location } : location;
}

function hasUnsafeChar(value: string): boolean {
  if (value.includes("\\")) return true;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 31 || code === 127) return true;
  }
  return false;
}

function normalizeIdentity(value: string | null): string | null | undefined {
  if (value === null) return null;
  if (
    value.length === 0
    || value.length > 160
    || value.trim() !== value
    || value === "."
    || value === ".."
    || hasUnsafeChar(value)
  ) {
    return undefined;
  }
  return value;
}

function decodeIdentity(segment: string): string | null {
  try {
    return normalizeIdentity(decodeURIComponent(segment)) ?? null;
  } catch {
    return null;
  }
}

function singleParam(params: URLSearchParams, key: string): string | null | undefined {
  const values = params.getAll(key);
  if (values.length > 1) return undefined;
  return values[0] ?? null;
}

function singleIdentityParam(params: URLSearchParams, key: string): string | null | undefined {
  const value = singleParam(params, key);
  if (value === undefined) return undefined;
  return normalizeIdentity(value);
}

function normalizedStudioSegments(pathname: string): readonly string[] | null {
  if (pathname !== STUDIO_HOME_PATHNAME && !pathname.startsWith(`${STUDIO_HOME_PATHNAME}/`)) {
    return null;
  }
  const segments = pathname.split("/").slice(1);
  if (segments.at(-1) === "") segments.pop();
  if (segments.some((segment) => segment.length === 0)) return null;
  return segments;
}

function formatHref(pathname: string, params: URLSearchParams): string {
  const serialized = params.toString();
  return serialized.length > 0 ? `${pathname}?${serialized}` : pathname;
}

/** Return whether a pathname belongs to the Studio route namespace. */
export function isStudioRoutePathname(pathname: string): boolean {
  return pathname === STUDIO_HOME_PATHNAME || pathname.startsWith(`${STUDIO_HOME_PATHNAME}/`);
}

interface ParsedWorkspaceInfo {
  readonly identityKey: string;
  readonly presentation: "editor" | "publish";
  readonly remixSourceWorkId: string | null;
  readonly surface: StudioPredicateSurface;
  readonly workId: string | null;
}

function parseDocumentWorkspace(
  segments: readonly string[],
  search: string | URLSearchParams | undefined,
): ParsedWorkspaceInfo | "invalid" | null {
  let projectId: string | null = null;
  let documentId: string | null = null;
  let draftId: string | null = null;
  if (segments.length === 5 && segments[1] === "p" && segments[3] === "d") {
    projectId = decodeIdentity(segments[2] ?? "");
    documentId = decodeIdentity(segments[4] ?? "");
    if (!projectId || !documentId) return "invalid";
  } else if (segments.length === 3 && segments[1] === "draft") {
    draftId = decodeIdentity(segments[2] ?? "");
    if (!draftId) return "invalid";
  } else {
    return null;
  }

  const params = toParams(search);
  const workspace = singleParam(params, "workspace");
  if (
    workspace === undefined
    || (workspace !== null && !Object.hasOwn(STUDIO_DOCUMENT_LEGACY_SURFACE, workspace))
  ) {
    return "invalid";
  }
  const focus = singleParam(params, "focus");
  if (
    focus === undefined
    || (focus !== null && (focus.length === 0 || focus.length > 256 || hasUnsafeChar(focus)))
  ) {
    return "invalid";
  }
  const language = singleParam(params, "language");
  if (
    language === undefined
    || (language !== null && !/^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u.test(language))
  ) {
    return "invalid";
  }
  const version = singleIdentityParam(params, "version");
  if (version === undefined) return "invalid";

  const resolvedWorkspace = workspace ?? "draw";
  let surface: StudioPredicateSurface = STUDIO_DOCUMENT_LEGACY_SURFACE[resolvedWorkspace] ?? "canvas";
  if (resolvedWorkspace === "3d") {
    const tools = params.getAll("tool3d");
    const tool = tools.length === 1 ? tools[0] : null;
    if (tool === "poser" || tool === "character" || tool === "dcc") surface = tool;
  }
  const identityKey = projectId && documentId
    ? `project:${encodeURIComponent(projectId)}:document:${encodeURIComponent(documentId)}`
    : `draft:${encodeURIComponent(draftId ?? "")}`;
  return {
    identityKey,
    presentation: "editor",
    remixSourceWorkId: null,
    surface,
    workId: documentId,
  };
}

function parseWorkspaceSurface(tail: readonly string[]): StudioPredicateSurface | null {
  if (tail.length === 0) return "canvas";
  if (tail.length === 1 && STUDIO_2D_SURFACES.has(tail[0]!)) {
    return tail[0] as StudioPredicateSurface;
  }
  if (tail[0] !== "3d") return null;
  if (tail.length === 2 && tail[1] === "stage") return "bg3d";
  if (tail.length === 1 || (tail.length === 2 && tail[1] === "dcc")) return "dcc";
  if (tail.length === 3 && tail[1] === "dcc" && STUDIO_DCC_MODES.has(tail[2]!)) return "dcc";
  return null;
}

function parseWorkspaceInfo({
  pathname,
  search,
}: StudioRouteLocationLike): ParsedWorkspaceInfo | null {
  const segments = normalizedStudioSegments(pathname);
  if (segments === null) return null;

  const doc = parseDocumentWorkspace(segments, search);
  if (doc === "invalid") return null;
  if (doc !== null) return doc;

  if (segments.length === 1) return null;

  let pathWorkId: string | null = null;
  let pathRemixId: string | null = null;
  let tail: readonly string[];
  if (segments[1] === "work" || segments[1] === "remix") {
    if (segments.length < 3) return null;
    const identity = decodeIdentity(segments[2] ?? "");
    if (identity === null) return null;
    if (segments[1] === "work") pathWorkId = identity;
    else pathRemixId = identity;
    tail = segments.slice(3);
  } else {
    tail = segments.slice(1);
  }

  const surface = segments.join("/") === "studio/canvas/poser"
    ? "poser"
    : parseWorkspaceSurface(tail);
  if (surface === null) return null;

  const params = toParams(search);
  const queryWorkId = singleIdentityParam(params, "id");
  const queryRemixId = singleIdentityParam(params, "remix");
  if (queryWorkId === undefined || queryRemixId === undefined) return null;
  if (queryWorkId !== null && queryRemixId !== null) return null;
  if (pathWorkId !== null && (queryRemixId !== null || (queryWorkId !== null && pathWorkId !== queryWorkId))) {
    return null;
  }
  if (pathRemixId !== null && (queryWorkId !== null || (queryRemixId !== null && pathRemixId !== queryRemixId))) {
    return null;
  }

  const workId = pathWorkId ?? queryWorkId;
  const remixSourceWorkId = pathRemixId ?? queryRemixId;
  const mode = singleParam(params, "mode");
  if (mode === undefined || (mode !== null && mode !== "upload")) return null;
  const legacyPublish = mode === "upload";
  if (legacyPublish && (surface !== "canvas" || remixSourceWorkId !== null)) return null;

  const identityKey = remixSourceWorkId !== null
    ? `remix:${encodeURIComponent(remixSourceWorkId)}`
    : workId === null
      ? "draft"
      : `work:${encodeURIComponent(workId)}`;

  return {
    identityKey,
    presentation: legacyPublish ? "publish" : "editor",
    remixSourceWorkId,
    surface,
    workId,
  };
}

/** True only for paths owned by a Studio editor workspace route. */
export function isStudioWorkspaceRoutePathname(pathname: string): boolean {
  return parseWorkspaceInfo({ pathname }) !== null;
}

/** Full location predicate, including query identity and mode validation. */
export function isStudioWorkspaceLocation(location: StudioRouteLocationLike): boolean {
  return parseWorkspaceInfo(location) !== null;
}

function brushTaskLifecycleKey({ pathname, search }: StudioRouteLocationLike): string | null {
  const canonical = /^\/studio\/assets\/brushes\/(?:new|[^/]+\/edit)\/?$/u.test(pathname);
  const scoped = /^\/studio\/(?:work|remix)\/[^/]+\/brush-lab\/?$/u.test(pathname);
  if (!canonical && !scoped) return null;
  const params = toParams(search);
  params.delete("brushTask");
  return formatHref(pathname, params);
}

function generativeLifecycleKey({ pathname, search }: StudioRouteLocationLike): string | null {
  const writing = pathname === "/studio/story-tools" || pathname === "/studio/story-tools/";
  if (!writing && pathname !== "/studio/generate" && pathname !== "/studio/generate/") return null;
  const params = toParams(search);
  if (!writing) params.delete("view");
  params.delete("tool");
  return formatHref(pathname, params);
}

function virtualSpaceLifecycleKey({ pathname, search }: StudioRouteLocationLike): string | null {
  const projectSpace = /^\/studio\/p\/([^/]+)\/space\/?$/u.exec(pathname);
  if (
    pathname !== "/studio/space"
    && pathname !== "/studio/space/"
    && (!projectSpace || !decodeIdentity(projectSpace[1] ?? ""))
  ) {
    return null;
  }
  const params = toParams(search);
  params.delete("place");
  return formatHref(pathname, params);
}

function invalidLifecycleKey(pathname: string, search: string | URLSearchParams | undefined): string {
  const params = toParams(search);
  return brushTaskLifecycleKey({ pathname, search: params })
    ?? generativeLifecycleKey({ pathname, search: params })
    ?? virtualSpaceLifecycleKey({ pathname, search: params })
    ?? formatHref(pathname, params);
}

export function studioRouteStageKey(locationLike: StudioRouteLocationLike | string): string {
  const location = toLocation(locationLike);
  const brushKey = brushTaskLifecycleKey(location);
  if (brushKey !== null) return brushKey;
  const genKey = generativeLifecycleKey(location);
  if (genKey !== null) return genKey;
  const spaceKey = virtualSpaceLifecycleKey(location);
  if (spaceKey !== null) return spaceKey;
  const parsed = parseWorkspaceInfo(location);
  if (!parsed) {
    const search = toParams(location.search).toString();
    return isStudioRoutePathname(location.pathname) && search.length > 0
      ? `${location.pathname}?${search}`
      : location.pathname;
  }
  const presentation = parsed.presentation === "publish" ? "upload" : "editor";
  return `/studio/${parsed.identityKey}/${presentation}`;
}

export function shouldPreserveStudioRouteLifecycle(
  previousLocationLike: StudioRouteLocationLike | string,
  nextLocationLike: StudioRouteLocationLike | string,
): boolean {
  const prev = toLocation(previousLocationLike);
  const next = toLocation(nextLocationLike);
  const prevBrush = brushTaskLifecycleKey(prev);
  const nextBrush = brushTaskLifecycleKey(next);
  if (prevBrush !== null || nextBrush !== null) return prevBrush !== null && prevBrush === nextBrush;
  const prevGen = generativeLifecycleKey(prev);
  const nextGen = generativeLifecycleKey(next);
  if (prevGen !== null || nextGen !== null) return prevGen !== null && prevGen === nextGen;
  const prevRoute = parseWorkspaceInfo(prev);
  const nextRoute = parseWorkspaceInfo(next);
  if (!prevRoute || !nextRoute) return false;
  if (prevRoute.presentation !== "editor" || nextRoute.presentation !== "editor") return false;
  return prevRoute.identityKey === nextRoute.identityKey;
}

function resolveProductionScopeKey(
  segments: readonly string[],
  search: string | URLSearchParams | undefined,
): string | null {
  const params = toParams(search);
  const scopes = params.getAll("scope");
  if (scopes.length > 1) return null;
  const pathScoped = segments.length === 4 && (segments[1] === "work" || segments[1] === "remix");
  const probePath = pathScoped ? `/${segments.slice(0, 3).join("/")}/canvas` : STUDIO_DRAFT_CANVAS_PATHNAME;
  const pathInfo = parseWorkspaceInfo({ pathname: probePath, search: params });
  if (!pathInfo) return null;
  const pathKey = pathInfo.workId !== null
    ? `work:${pathInfo.workId}`
    : pathInfo.remixSourceWorkId !== null
      ? `remix:${pathInfo.remixSourceWorkId}`
      : "draft";
  const explicit = scopes[0];
  if (explicit === undefined) return pathKey;
  let explicitKey: string;
  if (explicit === "draft") {
    explicitKey = "draft";
  } else {
    const sep = explicit.indexOf(":");
    const kind = explicit.slice(0, sep);
    const id = explicit.slice(sep + 1);
    if (sep < 0 || (kind !== "work" && kind !== "remix")) return null;
    let encoded: string;
    try {
      encoded = encodeURIComponent(id);
    } catch {
      return null;
    }
    const check = parseWorkspaceInfo({ pathname: `/studio/${kind}/${encoded}/canvas` });
    if (!check) return null;
    explicitKey = `${kind}:${id}`;
  }
  const hasOther = pathScoped || params.has("id") || params.has("remix");
  if (hasOther && explicitKey !== pathKey) return null;
  return explicitKey;
}

function productionLifecycleKey(surface: string, scopeKey: string): string {
  if (scopeKey === "draft") return `/studio/${surface}`;
  const sep = scopeKey.indexOf(":");
  return `/studio/${scopeKey.slice(0, sep)}:${encodeURIComponent(scopeKey.slice(sep + 1))}/${surface}`;
}

function validCompositionSessionId(segment: string): string | null {
  try {
    const decoded = decodeURIComponent(segment);
    return /^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/u.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

/** Lightweight equivalent of `resolveStudioRoute` for App Shell title/stage/fallback checks. */
export function resolveStudioRouteStageMeta({
  pathname,
  search,
}: StudioRouteLocationLike): StudioRouteStageMeta {
  const invalid = (): StudioRouteStageMeta => ({
    kind: "invalid",
    lifecycleKey: invalidLifecycleKey(pathname, search),
    ownsDocumentTitle: false,
  });
  const segments = normalizedStudioSegments(pathname);
  if (segments === null) return invalid();

  // composition
  if (segments.length === 3 && segments[1] === "compose") {
    const sessionId = validCompositionSessionId(segments[2] ?? "");
    if (!sessionId) return invalid();
    return {
      kind: "composition",
      lifecycleKey: `/studio/draft/composition:${encodeURIComponent(sessionId)}`,
      ownsDocumentTitle: true,
    };
  }
  if (
    segments.length === 5
    && (segments[1] === "work" || segments[1] === "remix")
    && segments[3] === "compose"
  ) {
    const sessionId = validCompositionSessionId(segments[4] ?? "");
    if (!sessionId) return invalid();
    const ws = parseWorkspaceInfo({ pathname: `/studio/${segments[1]}/${segments[2]}/canvas` });
    if (!ws || ws.presentation !== "editor") return invalid();
    return {
      kind: "composition",
      lifecycleKey: `/studio/${ws.identityKey}/composition:${encodeURIComponent(sessionId)}`,
      ownsDocumentTitle: true,
    };
  }

  // publish / upload
  if (segments.length === 2 && (segments[1] === "publish" || segments[1] === "upload")) {
    const params = toParams(search);
    if (params.has("remix")) return invalid();
    const ws = parseWorkspaceInfo({ pathname: STUDIO_DRAFT_CANVAS_PATHNAME, search });
    if (!ws) return invalid();
    const idKey = ws.workId === null ? "draft" : `work:${encodeURIComponent(ws.workId)}`;
    return { kind: "publish", lifecycleKey: `/studio/${idKey}/publish`, ownsDocumentTitle: true };
  }
  if (
    segments.length === 4
    && segments[1] === "work"
    && (segments[3] === "publish" || segments[3] === "upload")
  ) {
    const ws = parseWorkspaceInfo({ pathname: `/studio/work/${segments[2]}/canvas`, search });
    if (!ws || ws.workId === null) return invalid();
    return {
      kind: "publish",
      lifecycleKey: `/studio/work:${encodeURIComponent(ws.workId)}/publish`,
      ownsDocumentTitle: true,
    };
  }

  // companion
  if (segments.length === 2 && segments[1] === "tools-companion") {
    const views = toParams(search).getAll("view");
    if (views.length > 1 || (views.length === 1 && !STUDIO_COMPANION_SURFACES.has(views[0]!))) {
      return invalid();
    }
    const surface = views.length === 1 ? views[0]! : "workspace";
    return { kind: "companion", lifecycleKey: `/studio/companion/${surface}`, ownsDocumentTitle: true };
  }
  if (segments.length === 3 && segments[1] === "companion" && STUDIO_COMPANION_SURFACES.has(segments[2]!)) {
    const views = toParams(search).getAll("view");
    if (views.length > 1 || (views.length === 1 && views[0] !== segments[2])) return invalid();
    return { kind: "companion", lifecycleKey: `/studio/companion/${segments[2]}`, ownsDocumentTitle: true };
  }

  // lift3d
  if (segments.length === 2 && segments[1] === "lift3d") {
    return { kind: "lift3d", lifecycleKey: "/studio/lift3d", ownsDocumentTitle: true };
  }

  // stories / storyworld
  const tailKind = segments.at(-1);
  if (
    (tailKind === "stories" || tailKind === "storyworld")
    && (segments.length === 2 || (segments.length === 4 && (segments[1] === "work" || segments[1] === "remix")))
  ) {
    const ws = parseWorkspaceInfo({ pathname: `/${segments.slice(0, -1).join("/")}/canvas`, search });
    if (!ws || ws.presentation !== "editor") return invalid();
    return {
      kind: tailKind,
      lifecycleKey: `/studio/${ws.identityKey}/${tailKind}`,
      ownsDocumentTitle: true,
    };
  }

  // production
  if (segments.length === 2 && STUDIO_PRODUCTION_ROUTES.has(segments[1]!)) {
    const scopeKey = resolveProductionScopeKey(segments, search);
    if (scopeKey === null) return invalid();
    return {
      kind: "production",
      lifecycleKey: productionLifecycleKey(segments[1]!, scopeKey),
      ownsDocumentTitle: true,
    };
  }
  if (
    segments.length === 4
    && (segments[1] === "work" || segments[1] === "remix")
    && STUDIO_WORK_SCOPED_PRODUCTION.has(segments[3]!)
  ) {
    const scopeKey = resolveProductionScopeKey(segments, search);
    if (scopeKey === null) return invalid();
    return {
      kind: "production",
      lifecycleKey: productionLifecycleKey(segments[3]!, scopeKey),
      ownsDocumentTitle: true,
    };
  }

  // placeholder / work-scoped assets
  if (segments.length === 2 && segments[1] === "assets") {
    return { kind: "placeholder", lifecycleKey: "/studio/assets", ownsDocumentTitle: false };
  }
  if (
    segments.length === 4
    && (segments[1] === "work" || segments[1] === "remix")
    && segments[3] === "assets"
  ) {
    const ws = parseWorkspaceInfo({ pathname: `/studio/${segments[1]}/${segments[2]}/canvas` });
    if (ws) {
      return {
        kind: "assets",
        lifecycleKey: `/studio/${ws.identityKey}/assets`,
        ownsDocumentTitle: true,
      };
    }
  }

  // Bare /studio with legacy editor query or PWA draw-app launch params
  const params = toParams(search);
  const workspacePathname = pathname === STUDIO_HOME_PATHNAME
    && (
      params.has("id")
      || params.has("remix")
      || params.has("mode")
      || params.get("drawingShell") === "app"
      || params.get("startTool") === "draw"
    )
    ? STUDIO_DRAFT_CANVAS_PATHNAME
    : pathname;
  const ws = parseWorkspaceInfo({ pathname: workspacePathname, search });
  if (!ws) return invalid();
  if (ws.presentation === "publish") {
    return {
      kind: "publish",
      lifecycleKey: `/studio/${ws.identityKey}/publish`,
      ownsDocumentTitle: true,
    };
  }
  return {
    kind: "editor",
    lifecycleKey: `/studio/${ws.identityKey}/editor`,
    ownsDocumentTitle: true,
    workspaceSurface: ws.surface,
  };
}

export function studioRouteOwnsDocumentTitle(location: StudioRouteLocationLike): boolean {
  return resolveStudioRouteStageMeta(location).ownsDocumentTitle;
}
