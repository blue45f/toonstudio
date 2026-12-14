import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, EyeOff, Map, SlidersHorizontal, X } from "lucide-react";
import { useI18n } from "@/shared/lib/i18n";
import { CAMPUS_DISTRICTS, type CampusMode } from "@/shared/lib/spatial-campus/campus-model";
import { WorkspaceContextPanel } from "../workspace/WorkspaceContextPanel";
import { resolvePageRoleJourney } from "../workspace/page-role-journey-map";
import { workspaceTaskRoute } from "../workspace/workspace-task-route";
import type { CampusContextValue } from "./campus-context";

export function CampusControlsView({ campus, compact }: { readonly campus: CampusContextValue; readonly compact: boolean }) {
  const locale = useI18n((state) => state.lang.startsWith("ko") ? "ko" : "en");
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const id = useId();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const viewOptions = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const menu = viewOptions.current;
    if (!menu) return undefined;
    // 떠서 열리는 보기 설정도 공간 안내·더보기처럼 바깥을 누르거나 Esc로 닫는다. Esc는 여는 단추로 초점을 돌려준다.
    const onPointerDown = (event: PointerEvent) => {
      if (menu.open && event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || !menu.open) return;
      menu.open = false;
      menu.querySelector("summary")?.focus();
      event.stopPropagation();
    };
    document.addEventListener("pointerdown", onPointerDown);
    menu.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      menu.removeEventListener("keydown", onKeyDown);
    };
  }, [compact]);
  const close = () => { setOpen(false); trigger.current?.focus(); };
  const districtLabel = campus.district.label[locale];
  // 음성 이름은 화면에 보이는 위치 이름(작업공간 위치 줄의 현재 화면 이름)으로 시작한다(WCAG 2.5.3).
  // 위치 줄이 없는 화면에서만 공간 이름을 쓴다.
  const taskRoute = workspaceTaskRoute(pathname, search);
  const pageRole = !taskRoute && pathname !== "/" ? resolvePageRoleJourney(pathname) : null;
  const matchedPageRole = pageRole && pageRole.pathPattern !== "/" ? pageRole : null;
  const locationLabel = taskRoute
    ? (locale === "ko" ? taskRoute.titleKo : taskRoute.titleEn)
    : matchedPageRole
      ? (locale === "ko" ? matchedPageRole.pageLabelKo : matchedPageRole.pageLabelEn)
      : districtLabel;
  const mapCaption = locale === "ko" ? "공간 지도" : "Space map";
  const openMapLabel = locale === "ko" ? "공간 지도 열기" : "Open space map";
  const modes: readonly [CampusMode, string, string][] = [["scene", "공간", "Space"], ["task", "업무", "Task"], ["focus", "집중", "Focus"]];
  return <div className="campus-controls" data-campus-controls={compact ? "compact" : "full"} data-campus-compact-bar="true">
    <button ref={trigger} type="button" className="campus-control min-h-11" onClick={() => setOpen(true)}
      aria-haspopup="dialog" aria-expanded={open} title={locationLabel} aria-label={compact ? openMapLabel : `${locationLabel} · ${openMapLabel}`}>
      <Map size={18} aria-hidden="true" /><span className="max-md:sr-only">{mapCaption}</span>
    </button>
    {!compact && campus.binding.surface === "room" && campus.privacySensitive ? <button
      type="button"
      className="campus-control campus-privacy-toggle min-h-11"
      aria-pressed={campus.privacyMode}
      aria-label={locale === "ko"
        ? campus.privacyMode ? "개인 화면 보기" : "공개 화면 모드 켜기"
        : campus.privacyMode ? "Show private view" : "Enable presentation privacy"}
      onClick={() => campus.setPrivacyMode(!campus.privacyMode)}
    >
      <EyeOff size={17} aria-hidden="true" />
      <span className="max-md:sr-only">{locale === "ko"
        ? campus.privacyMode ? "가림 해제" : "공개 화면"
        : campus.privacyMode ? "Reveal" : "Privacy"}</span>
    </button> : null}
    {!compact ? <details ref={viewOptions} className="campus-view-options">
      <summary className="campus-control min-h-11 min-w-11">
        <SlidersHorizontal size={17} aria-hidden="true" />
        <span className="max-md:sr-only">{locale === "ko" ? "보기" : "View"}: {modes.find(([mode]) => mode === campus.mode)?.[locale === "ko" ? 1 : 2]}</span>
      </summary>
      <div className="campus-view-options-body">
    {!compact && <><label className="sr-only" htmlFor={id}>{locale === "ko" ? "장소 바로 이동" : "Change place"}</label>
      <select id={id} className="campus-control" value={campus.district.id} onChange={(event) => {
        const destination = CAMPUS_DISTRICTS.find((item) => item.id === event.target.value);
        if (destination) navigate(destination.href);
      }}>{CAMPUS_DISTRICTS.map((item) => <option key={item.id} value={item.id}>{item.label[locale]}</option>)}</select></>}
    {!compact && campus.binding.surface === "room" && <div className="campus-modes" role="group" aria-label={locale === "ko" ? "보기 방식" : "View mode"}>
      {modes.map(([mode, ko, en]) => <button key={mode} type="button" aria-pressed={campus.mode === mode}
        onClick={() => campus.setMode(mode)}>{locale === "ko" ? ko : en}</button>)}
    </div>}
    {!compact && campus.returnHref && <Link className="campus-control" to={campus.returnHref}>
      <ArrowLeft size={16} aria-hidden="true" />{locale === "ko" ? "작업으로 돌아가기" : "Return to work"}
    </Link>}
      </div>
    </details> : null}
    <WorkspaceContextPanel open={open} title={locale === "ko" ? "창작 세계의 공간 지도" : "Creative space map"} onClose={close}>
      <p className="campus-map-description">{locale === "ko" ? "걷지 않아도 원하는 공간과 기능으로 바로 이동할 수 있어요." : "Open any place directly. Walking is optional."}</p>
      <nav className="campus-map" aria-label={locale === "ko" ? "모든 공간" : "All places"}>
        {CAMPUS_DISTRICTS.map((district) => <Link key={district.id} to={district.href}
          className="campus-place" aria-current={campus.district.id === district.id ? "location" : undefined} onClick={close}>
          <strong>{district.label[locale]}</strong><small>{district.description[locale]}</small>
        </Link>)}
      </nav>
      {campus.returnHref && <Link className="campus-control" to={campus.returnHref} onClick={close}>
        <ArrowLeft size={16} aria-hidden="true" />{locale === "ko" ? "원래 원고로 돌아가기" : "Return to manuscript"}
      </Link>}
      <button type="button" className="campus-control" onClick={close}><X size={16} aria-hidden="true" />{locale === "ko" ? "지도 닫기" : "Close map"}</button>
    </WorkspaceContextPanel>
  </div>;
}
