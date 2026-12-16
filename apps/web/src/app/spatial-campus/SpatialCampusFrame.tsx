import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CampusObjectPublisherContext } from "@/shared/components/spatial-campus/campus-object-context";
import { CampusPaletteContext } from "@/shared/components/spatial-campus/campus-palette-context";
import { campusSceneObjects, type CampusObject } from "@/shared/lib/spatial-campus/campus-objects";
import { useLocation } from "react-router-dom";
import { useSession } from "@/domains/auth/public/session/auth-session-store";
import { useCreatorExperienceMode } from "@/shared/lib/creator-experience-mode";
import { useI18n } from "@/shared/lib/i18n-core";
import { campusDistrict, type CampusBinding, type CampusMode } from "@/shared/lib/spatial-campus/campus-model";
import { campusDocumentHref, campusSessionStorage, readCampusReturn, writeCampusReturn, CAMPUS_RETURN_TTL, type CampusReturnTarget } from "@/shared/lib/spatial-campus/campus-return";
import { CampusContext } from "@/shared/components/spatial-campus/campus-context";
import { CampusControls } from "@/shared/components/spatial-campus/CampusControls";
import { CampusSceneBoundary } from "@/shared/components/spatial-campus/CampusSceneBoundary";
import { CampusSceneRecovery } from "@/shared/components/spatial-campus/CampusSceneRecovery";
import { CampusPrivacyCurtain } from "@/shared/components/spatial-campus/CampusPrivacyCurtain";
import { WorkspaceTaskFrame } from "@/shared/components/workspace/WorkspaceTaskFrame";
import type { WorkspaceTaskRoute } from "@/shared/components/workspace/workspace-task-route";
import "@/shared/components/spatial-campus/campus.css";

const CampusRoom = lazy(() => import("./CampusRoom").then((module) => ({ default: module.CampusRoom })));

/** Presentation is independent from the page tree, document engine and domain authorities. */
export function SpatialCampusFrame({ binding, route, children }: {
  readonly binding: CampusBinding | null;
  readonly route: WorkspaceTaskRoute | null;
  readonly children: ReactNode;
}) {
  const { pathname, search, key: routeKey } = useLocation();
  const session = useSession();
  const lang = useI18n((state) => state.lang);
  const owner = session.data?.user.id ?? "local";
  const previousOwner = useRef(owner);
  const [memory, setMemory] = useState<CampusReturnTarget | null>(null);
  const preference = useCreatorExperienceMode((state) => state.mode);
  const setPreference = useCreatorExperienceMode((state) => state.setMode);
  const [focusPath, setFocusPath] = useState<string | null>(null);
  const [privacyMode, setPrivacyMode] = useState(false);
  const protectedRoute = binding?.surface === "protected";
  const districtId = binding?.districtId ?? null;
  const readerFocus = (pathname.startsWith("/create/") || pathname.startsWith("/showcase/work/"))
    && new URLSearchParams(search).get("view") === "reader";
  const privacySensitive = binding?.surface === "room" && binding.private;
  const privacyActive = Boolean(privacySensitive && privacyMode);
  const sceneObjectsAllowed = !protectedRoute
    && !readerFocus
    && binding?.surface === "room"
    && districtId !== null
    && districtId !== "observatory"
    && districtId !== "service";
  const scope = JSON.stringify([owner, routeKey]);
  const activeScope = useRef(scope);
  activeScope.current = scope;
  const paletteScope = JSON.stringify([owner, routeKey, districtId]);
  const activePaletteScope = useRef(paletteScope);
  activePaletteScope.current = paletteScope;
  const paletteLifetime = useRef<symbol | null>(null);
  useLayoutEffect(() => {
    paletteLifetime.current = Symbol("campus-palette");
    return () => { paletteLifetime.current = null; };
  }, []);
  const savePalette = useCallback(async (colors: readonly string[]) => {
    const requestedScope = paletteScope;
    const requestedLifetime = paletteLifetime.current;
    const { saveCampusPaletteToStudio } = await import("./campus-palette-adapter");
    return saveCampusPaletteToStudio(colors, () => {
      if (requestedLifetime === null || paletteLifetime.current !== requestedLifetime
        || activePaletteScope.current !== requestedScope) {
        throw new DOMException("Palette destination changed.", "AbortError");
      }
    });
  }, [paletteScope]);
  const [projection, setProjection] = useState<{
    scope: string;
    sources: Readonly<Record<string, readonly CampusObject[]>>;
  } | null>(null);
  const publishObjects = useCallback((sourceId: string, candidates: readonly CampusObject[]) => {
    if (!sceneObjectsAllowed || !districtId || activeScope.current !== scope) return () => undefined;
    const next = campusSceneObjects(candidates, districtId);
    setProjection((current) => ({
      scope,
      sources: {
        ...(current?.scope === scope ? current.sources : {}),
        [sourceId]: next,
      },
    }));
    return () => setProjection((current) => {
      if (current?.scope !== scope || !(sourceId in current.sources)) return current;
      const sources = { ...current.sources };
      delete sources[sourceId];
      return Object.keys(sources).length ? { scope, sources } : null;
    });
  }, [districtId, sceneObjectsAllowed, scope]);
  const objects = sceneObjectsAllowed && !privacyActive && districtId && projection?.scope === scope
    ? campusSceneObjects(Object.values(projection.sources).flat(), districtId)
    : [];
  useEffect(() => {
    const storage = campusSessionStorage();
    const changedOwner = previousOwner.current !== owner;
    previousOwner.current = owner;
    if (changedOwner) {
      writeCampusReturn(storage, null);
      setMemory(null);
      setPrivacyMode(false);
    }
    if (protectedRoute || !session.ready) return;
    const href = campusDocumentHref(pathname, search);
    if (href) {
      const target = { owner, href, savedAt: Date.now() };
      writeCampusReturn(storage, target);
      setMemory(target);
    } else {
      const stored = readCampusReturn(storage, owner);
      setMemory((current) => stored ?? (current?.owner === owner && Date.now() - current.savedAt < CAMPUS_RETURN_TTL ? current : null));
    }
  }, [owner, pathname, search, session.ready, protectedRoute]);
  useEffect(() => {
    if (!privacySensitive) setPrivacyMode(false);
  }, [privacySensitive]);
  const mode: CampusMode = readerFocus
    ? "focus"
    : focusPath === pathname
      ? "focus"
      : preference === "virtual-studio"
        ? "scene"
        : "task";
  const setMode = useCallback((next: CampusMode) => {
    setFocusPath(next === "focus" ? pathname : null);
    if (next !== "focus") setPreference(next === "scene" ? "virtual-studio" : "classic");
  }, [pathname, setPreference]);
  useEffect(() => {
    if (!memory) return;
    const remaining = CAMPUS_RETURN_TTL - (Date.now() - memory.savedAt);
    const expire = () => setMemory((current) => current === memory ? null : current);
    if (remaining <= 0) { expire(); return; }
    const timer = window.setTimeout(expire, remaining);
    const check = () => { if (Date.now() - memory.savedAt >= CAMPUS_RETURN_TTL) expire(); };
    document.addEventListener("visibilitychange", check);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", check); };
  }, [memory]);
  const returnHref = !protectedRoute && session.ready && memory?.owner === owner ? memory.href : null;
  const district = binding ? campusDistrict(binding.districtId) : null;
  const context = useMemo(
    () => (binding && district && !protectedRoute ? { binding, district, mode, privacyMode: privacyActive, privacySensitive, returnHref, setMode, setPrivacyMode } : null),
    [binding, district, mode, privacyActive, privacySensitive, protectedRoute, returnHref, setMode],
  );
  const ownsRoom = binding?.surface === "room";
  const activeDistrictId = context?.district.id;
  useEffect(() => {
    if (!activeDistrictId) return;
    const ds = document.documentElement.dataset;
    ds.campusDistrict = activeDistrictId;
    ds.campusMode = mode;
    return () => { delete ds.campusDistrict; delete ds.campusMode; };
  }, [activeDistrictId, mode]);
  const handleRevealPrivacy = useCallback(() => setPrivacyMode(false), []);
  const scene = ownsRoom && !readerFocus && mode === "scene" && district ? (
    <CampusSceneBoundary resetKey={district.id} fallback={<CampusSceneRecovery />}>
      <Suspense fallback={<div className="campus-room-loading" role="status">{lang.startsWith("en") ? district.label.en : district.label.ko}</div>}>
        <CampusRoom key={district.id} district={district} objects={objects} />
      </Suspense>
    </CampusSceneBoundary>
  ) : null;
  const campusControls = useMemo(() => (ownsRoom && !readerFocus ? <CampusControls /> : undefined), [ownsRoom, readerFocus]);
  const domain = privacySensitive ? (
    <CampusPrivacyCurtain key={owner} active={privacyActive} onReveal={handleRevealPrivacy}>{children}</CampusPrivacyCurtain>
  ) : children;
  const paletteProviderValue = !protectedRoute && districtId === "observatory" ? savePalette : null;
  const objectPublisherValue = sceneObjectsAllowed ? publishObjects : null;
  return (
    <CampusContext.Provider value={context}>
      <CampusPaletteContext.Provider value={paletteProviderValue}>
        <CampusObjectPublisherContext.Provider value={objectPublisherValue}>
          <WorkspaceTaskFrame route={route} owner={owner} campusMode={ownsRoom ? mode : undefined} campusControls={campusControls} campusScene={scene}>
            {domain}
          </WorkspaceTaskFrame>
        </CampusObjectPublisherContext.Provider>
      </CampusPaletteContext.Provider>
    </CampusContext.Provider>
  );
}
