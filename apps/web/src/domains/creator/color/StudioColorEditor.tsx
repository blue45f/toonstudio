import { ActionIcon } from "@/shared/components/icons/ActionIcon";
import { StudioColorSwatches } from "./StudioColorSwatches";
import {
  COLOR_VISION_SOFTPROOF_MODES,
  type ColorVisionSoftProofMode,
} from "./oklch-colorblind-softproof";
import {
  SCENE_TEMPERATURE_KELVIN_RANGE,
  generateOklchThreeTonePalette,
} from "./oklch-scene-temperature-palette";
import { StudioToolHintTarget } from "../inspector/StudioToolHint";
import { Copy, Pipette } from "lucide-react";
import { Suspense, useEffect, useLayoutEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { getTintsAndShades } from "../studio-color-harmony-engine";
import { normalizeHexColor } from "./color-utils";
import { createPalette } from "./palette-library";
import { getProductStudioPaletteSqliteRepository } from "./palette-sqlite-repository";
import { StudioColorQuickPicker } from "./StudioColorQuickPicker";
import { StudioScreenColorPicker } from "./StudioScreenColorPicker";
import { StudioColorDiscPicker } from "./StudioColorDiscPicker";
import { StudioColorSlidersPanel } from "./StudioColorSlidersPanel";
import { StudioColorHarmoniesPanel } from "./StudioColorHarmoniesPanel";
import { StudioWebtoonCelShadePanel } from "../workspace/StudioWebtoonCelShadePanel";
import type { StudioColorSession } from "./studio-color-session";
import { useT } from "@/shared/lib/i18n";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import "../studio-brush-canvas-status-i18n";
import type { StudioPalette } from "./color-palettes";
import { studioPaletteFamilyHint } from "../studio-color-popover-hints";
import { colorVisionName, paletteInLanguage } from "./color-window-names";

const PaletteLibrary = lazyRetry(
  () => import("../StudioPaletteLibraryPanel").then((module) => ({ default: module.StudioPaletteLibraryPanel })),
  "StudioColorEditorPaletteLibraryPanel",
);
const tabs = [{ id: "select", label: ["선택", "Pick"] }, { id: "palettes", label: ["팔레트", "Palettes"] }, { id: "harmony", label: ["배색", "Harmony"] }] as const;
type Tab = (typeof tabs)[number]["id"];
const button = "min-h-11 rounded-lg border border-line px-3 text-xs text-fg hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50";

export interface StudioColorEditorProps {
  readonly session: StudioColorSession;
  readonly onChange: (raw: string) => void;
  readonly onGestureCommit: () => void;
  readonly onApplyRequest: () => void;
  readonly onCancelRequest: () => void;
  readonly recentColors: readonly string[];
  readonly documentColors?: readonly string[];
  readonly initialView?: string;
  readonly libraryContent?: ReactNode;
  readonly compact?: boolean;
  readonly error?: string;
  readonly historyStatus?: "loading" | "saving" | "saved" | "session-only";
  readonly onRetryHistory?: () => void;
  readonly onRequestCanvasEyedropper?: () => void;
  readonly onOpenManuscriptColors?: () => void;
}

function uniqueColors(colors: readonly string[], max = 24): string[] {
  const normalized = colors.map((color) => normalizeHexColor(color)).filter((color): color is string => color !== null);
  return [...new Set(normalized)].slice(0, max);
}

export function StudioColorEditor({ session, onChange: publishRaw, onGestureCommit, onApplyRequest, onCancelRequest,
  recentColors, documentColors = [], initialView = "quick", libraryContent, compact = false, error,
  historyStatus = "saved", onRetryHistory, onRequestCanvasEyedropper, onOpenManuscriptColors,
}: StudioColorEditorProps) {
  const t = useT();
  const bt = useBilingual("StudioColorEditor");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const id = useId();
  const initialTab: Tab = initialView === "palettes" || initialView === "library" ? "palettes"
    : initialView === "harmonies" || initialView === "cel-shade" ? "harmony" : "select";
  const [tab, setTab] = useState<Tab>(initialTab);
  const [focusedTab, setFocusedTab] = useState<Tab>(initialTab);
  const [picker, setPicker] = useState(initialView === "wheel" ? "wheel" : "rectangle");
  const [harmony, setHarmony] = useState(initialView === "cel-shade" ? "cel" : "harmony");
  const [sceneKelvin, setSceneKelvin] = useState<number>(SCENE_TEMPERATURE_KELVIN_RANGE.defaultKelvin);
  const [cvdSoftProof, setCvdSoftProof] = useState<ColorVisionSoftProofMode>("none");
  const [paletteId, setPaletteId] = useState("");
  const [palettes, setPalettes] = useState<StudioPalette[]>([]);
  const [paletteFailure, setPaletteFailure] = useState(false);
  const [paletteRetry, setPaletteRetry] = useState(0);
  const [notice, setNotice] = useState<{ readonly text: string; readonly failed: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const [showInvalid, setShowInvalid] = useState(false);
  const saveRef = useRef(false);
  const aliveRef = useRef(true);
  const ownerRef = useRef(session.targetKey);
  const gestureRef = useRef<{ id: number; raw: string; ending?: boolean } | null>(null);
  const recent = useMemo(() => uniqueColors(recentColors), [recentColors]);
  const authored = useMemo(() => uniqueColors(documentColors), [documentColors]);
  const shades = useMemo(() => uniqueColors(getTintsAndShades(session.color, 9)), [session.color]);
  const oklchThreeTone = useMemo(
    () => generateOklchThreeTonePalette(session.color, { kelvin: sceneKelvin }),
    [session.color, sceneKelvin],
  );
  const shownPalettes = palettes.map((palette) => paletteInLanguage(bt, palette));
  const activePalette = shownPalettes.find((palette) => palette.id === paletteId) ?? shownPalettes[0];
  useLayoutEffect(() => { ownerRef.current = session.targetKey; gestureRef.current = null; }, [session.targetKey]);
  useEffect(() => { aliveRef.current = true; return () => { aliveRef.current = false; }; }, []);
  useEffect(() => {
    if (tab !== "palettes") return;
    let active = true;
    setPaletteFailure(false);
    void import("./color-palettes").then((module) => {
      if (active) setPalettes(module.STUDIO_PALETTES);
    }).catch(() => { if (active) setPaletteFailure(true); });
    return () => { active = false; };
  }, [tab, paletteRetry]);

  const onChange = (raw: string) => { if (aliveRef.current && ownerRef.current === session.targetKey) publishRaw(raw); };
  const choose = (raw: string) => { onChange(raw); setShowInvalid(false); onGestureCommit(); };
  const save = async (name: string, colors: readonly string[]) => {
    if (saveRef.current) return;
    const key = session.targetKey;
    saveRef.current = true; setSaving(true); setNotice(null);
    try {
      await getProductStudioPaletteSqliteRepository().save(createPalette(name, uniqueColors(colors)));
      if (aliveRef.current && ownerRef.current === key) setNotice({ text: bt("이 기기의 내 팔레트에 저장했어요. 다른 기기와 동기화되지 않아요.", "Saved to my palettes on this device. It doesn't sync to other devices."), failed: false });
    } catch {
      if (aliveRef.current && ownerRef.current === key) setNotice({ text: t("studio.brushCanvasStatus.color.paletteSaveFailed", "팔레트를 저장하지 못했어요. 다시 시도해 주세요."), failed: true });
    } finally { saveRef.current = false; if (aliveRef.current) setSaving(false); }
  };
  const swatches = (title: string, colors: readonly string[], emptyMessage?: string) => <StudioColorSwatches
    key={title} title={title} colors={colors} value={session.color} onChoose={choose} emptyMessage={emptyMessage} />;

  return <div role="presentation" data-studio-color-editor="true" data-studio-shortcut-boundary="true"
    data-studio-color-editor-compact={compact || undefined} className="space-y-3 text-[13px]"
    onKeyDown={(event) => {
      if (event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancelRequest(); }
    }}>
    <div className="flex items-center gap-2 text-xs text-fg-2">
      <button type="button" aria-label={say("이전 색상 {color}(으)로 되돌리기", "Before: go back to {color}", { color: session.initialColor })} onClick={() => choose(session.initialColor)}
        className="flex min-h-11 items-center gap-1 rounded-md px-1 focus-visible:ring-2 focus-visible:ring-accent">
        <span className="size-6 rounded border border-line-strong" style={{ background: session.initialColor }} aria-hidden />{bt("이전", "Before")}
      </button>
      <span className="size-6 rounded border border-line-strong" style={{ background: session.color }} aria-hidden />
      <output className="font-mono text-xs text-fg" aria-label={bt("선택 중인 색상", "Color being picked")}>{session.color.toUpperCase()}</output>
      <span className="ml-auto">{session.color !== session.initialColor ? bt("미리보기", "Preview") : bt("현재 색", "Current color")}</span>
    </div>
    <div role="tablist" aria-label={bt("색상 작업 방식", "Color tools")} className="grid grid-cols-3 gap-1 border-b border-line pb-1">
      {tabs.map((item, index) => <button key={item.id} type="button" role="tab" id={`${id}-tab-${item.id}`}
        aria-controls={`${id}-panel-${item.id}`} aria-selected={tab === item.id} tabIndex={focusedTab === item.id ? 0 : -1}
        onClick={() => { setTab(item.id); setFocusedTab(item.id); }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault(); event.stopPropagation();
          const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1
            : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
          const target = tabs[next]!.id; setFocusedTab(target); document.getElementById(`${id}-tab-${target}`)?.focus();
        }} className={`${button} ${tab === item.id ? "border-accent bg-accent-soft text-accent" : "border-transparent"}`}>
        {bt(item.label[0], item.label[1])}
      </button>)}
    </div>
    <div id={`${id}-panel-select`} role="tabpanel" aria-labelledby={`${id}-tab-select`} hidden={tab !== "select"} className="space-y-3">
      {tab === "select" ? <>
        <label className="flex items-center justify-between gap-2 text-xs text-fg-2">{bt("색상 선택 방식", "Picker shape")}
          <select aria-label={bt("색상 선택 방식", "Picker shape")} value={picker} onChange={(event) => setPicker(event.currentTarget.value)} className={`${button} bg-card`}>
            <option value="rectangle">{bt("사각형", "Square")}</option><option value="wheel">{bt("색상환", "Wheel")}</option>
          </select>
        </label>
        <div role="presentation" className={compact ? "[&_[data-studio-quick-color-picker]>button]:h-24" : ""}
          onPointerDownCapture={(event) => {
            if (event.button !== 0) return;
            if (gestureRef.current && gestureRef.current.id !== event.pointerId) { event.preventDefault(); event.stopPropagation(); return; }
            gestureRef.current = { id: event.pointerId, raw: session.raw };
          }}
          onPointerMoveCapture={(event) => { if (gestureRef.current && gestureRef.current.id !== event.pointerId) event.stopPropagation(); }}
          onPointerUp={(event) => { if (gestureRef.current?.id === event.pointerId) { gestureRef.current = null; onGestureCommit(); } }}
          onPointerCancel={(event) => { if (gestureRef.current?.id === event.pointerId) { const original = gestureRef.current.raw; gestureRef.current = null; onChange(original); } }}
          onLostPointerCapture={(event) => { if (gestureRef.current?.id === event.pointerId && !gestureRef.current.ending) { const original = gestureRef.current.raw; gestureRef.current = null; onChange(original); } }}
          onPointerUpCapture={(event) => { if (gestureRef.current?.id === event.pointerId) gestureRef.current.ending = true; }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === "Enter" && event.target instanceof HTMLInputElement && event.target.type === "number") {
              event.preventDefault(); event.stopPropagation(); onGestureCommit();
            }
          }}
          onKeyUp={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"].includes(event.key)) onGestureCommit();
          }}
          onBlur={(event) => {
            if (event.relatedTarget instanceof Element && event.relatedTarget.closest('[data-studio-color-cancel], [data-studio-screen-color]')) return;
            if (event.target instanceof HTMLInputElement && ["number", "range"].includes(event.target.type)) onGestureCommit();
          }}>
          {picker === "wheel" ? <StudioColorDiscPicker value={session.color} onChange={onChange} size={compact ? 168 : 224} />
            : <StudioColorQuickPicker value={session.color} onPreview={onChange} onCommit={() => onGestureCommit()} />}
          <details className="mt-2 rounded-lg border border-line p-2" open={initialView === "sliders" ? true : undefined}>
            <summary className="min-h-9 cursor-pointer text-xs font-semibold">{bt("정밀 수치 · RGB / HSV / HSL", "Exact values · RGB / HSV / HSL")}</summary>
            <StudioColorSlidersPanel value={session.color} onChange={onChange} />
          </details>
        </div>
      </> : null}
    </div>
    <div id={`${id}-panel-palettes`} role="tabpanel" aria-labelledby={`${id}-tab-palettes`} hidden={tab !== "palettes"} className="space-y-3">
      {tab === "palettes" ? <>
        {swatches(bt("이 페이지에서 쓴 색", "Colors on this page"), authored, t("studio.brushCanvasStatus.color.swatchesAuthoredEmpty", "이 페이지에 지정된 색상이 없어요. 이미지의 색상 추출 결과는 별도로 표시돼요."))}
        {onOpenManuscriptColors ? <button type="button" className={`${button} w-full`} onClick={onOpenManuscriptColors}>
          {bt("원고 전체에서 쓴 색·붓 보기", "See colors and brushes across the manuscript")}
        </button> : null}
        <details className="rounded-lg border border-line p-2">
          <summary className="min-h-9 cursor-pointer text-xs font-semibold">{bt("추천 팔레트", "Suggested palettes")}</summary>
          {paletteFailure ? <p role="alert" className="text-xs text-warn">{t("studio.brushCanvasStatus.color.paletteLoadFailed", "추천 팔레트를 불러오지 못했어요.")} <button type="button" className={button} onClick={() => setPaletteRetry((value) => value + 1)}>{t("studio.brushCanvasStatus.color.reload", "다시 불러오기")}</button></p>
            : !palettes.length ? <p role="status" className="text-xs">{t("studio.brushCanvasStatus.color.palettesLoading", "추천 팔레트를 불러오는 중…")}</p> : <>
              {activePalette ? <StudioToolHintTarget
                hint={studioPaletteFamilyHint(activePalette.label, activePalette.tip, activePalette.id)}
                preferredSide="bottom" className="w-full"
              >
                <select aria-label={bt("추천 팔레트 종류", "Suggested palette")} value={activePalette.id} className={`${button} mb-2 w-full bg-card`}
                  onChange={(event) => setPaletteId(event.currentTarget.value)}>{shownPalettes.map((palette) => <option key={palette.id} value={palette.id}>{palette.label}</option>)}</select>
              </StudioToolHintTarget> : null}
              {swatches(bt("추천 색", "Suggested colors"), activePalette?.colors ?? [])}
            </>}
        </details>
        <section aria-label={bt("이 기기의 내 팔레트", "My palettes on this device")} className="space-y-2">
          <h4 className="text-xs font-semibold">{bt("이 기기의 내 팔레트 · 이름 / 가져오기 / 내보내기", "My palettes on this device · name, import, export")}</h4>
          <p className="text-xs text-fg-3">{bt("다른 기기와 동기화되지 않아요. 내보내기로 백업해 두세요.", "They don't sync to other devices. Export them as a backup.")}</p>
          <button type="button" className={button} disabled={saving}
            onClick={() => void save(say("작업 색 {color}", "Working colors {color}", { color: session.color }), [session.color, ...recent])}>{bt("현재 색 모음을 이 기기의 내 팔레트에 저장", "Save these colors to my palettes on this device")}</button>
          {libraryContent ?? <Suspense fallback={<p role="status" className="text-xs">{t("studio.brushCanvasStatus.color.myPalettesLoading", "내 팔레트를 불러오는 중…")}</p>}>
            <PaletteLibrary onPickColor={choose} seedColors={[session.color, ...recent]} />
          </Suspense>}
        </section>
      </> : null}
    </div>
    <div id={`${id}-panel-harmony`} role="tabpanel" aria-labelledby={`${id}-tab-harmony`} hidden={tab !== "harmony"} className="space-y-3">
      {tab === "harmony" ? <>
        <select aria-label={bt("배색 방식", "Harmony type")} value={harmony} onChange={(event) => setHarmony(event.currentTarget.value)} className={`${button} w-full bg-card`}>
          <option value="harmony">{bt("색상 조화", "Color harmony")}</option><option value="cel">{bt("웹툰 음영", "Webtoon shading")}</option>
        </select>
        {harmony === "harmony" ? <StudioColorHarmoniesPanel saveFeedbackExternally value={session.color} onSelectColor={choose} onSaveAsPalette={(name, colors) => { void save(name, colors); }} />
          : <StudioWebtoonCelShadePanel saveFeedbackExternally value={session.color} onSelectColor={choose} onSaveAsPalette={(name, colors) => { void save(name, colors); }} />}
        <section className="space-y-2 rounded-lg border border-line p-2" aria-label={bt("장면 색온도 OKLCH 3-톤", "Scene light")}>
          <div className="flex items-center justify-between gap-2 text-xs text-fg-2">
            <label htmlFor={`${id}-scene-kelvin`} className="font-semibold">{bt("조명 색온도", "Light temperature")}</label>
            <output htmlFor={`${id}-scene-kelvin`} className="font-mono tabular-nums">{sceneKelvin}K</output>
          </div>
          <input id={`${id}-scene-kelvin`} type="range" aria-label={bt("장면 조명 색온도", "Light temperature")}
            min={SCENE_TEMPERATURE_KELVIN_RANGE.min} max={SCENE_TEMPERATURE_KELVIN_RANGE.max} step={SCENE_TEMPERATURE_KELVIN_RANGE.step}
            value={sceneKelvin} onChange={(event) => setSceneKelvin(Number(event.currentTarget.value))}
            style={{
              backgroundSize: "100% 8px",
              backgroundPosition: "center",
              backgroundRepeat: "no-repeat",
              backgroundImage: "linear-gradient(to right, #fb923c, #fef3c7, #93c5fd)",
            }}
            className="h-6 w-full cursor-pointer appearance-none rounded-full bg-transparent accent-accent" />
          <div className="flex justify-between text-[11px] text-fg-3">
            <span>{say("← 따뜻한 빛 ({kelvin}K)", "← Warm light ({kelvin}K)", { kelvin: SCENE_TEMPERATURE_KELVIN_RANGE.min })}</span>
            <span>{say("차가운 빛 ({kelvin}K) →", "Cool light ({kelvin}K) →", { kelvin: SCENE_TEMPERATURE_KELVIN_RANGE.max })}</span>
          </div>
          <label className="flex items-center justify-between gap-2 text-xs text-fg-2">{bt("색약 미리보기", "Color-blind preview")}
            <select aria-label={bt("색약 소프트프루프 모드", "Color-blind preview")} value={cvdSoftProof}
              onChange={(event) => setCvdSoftProof(event.currentTarget.value as ColorVisionSoftProofMode)}
              className={`${button} bg-card`}>
              {COLOR_VISION_SOFTPROOF_MODES.map((mode) => (
                <option key={mode.id} value={mode.id}>{colorVisionName(bt, mode)}</option>
              ))}
            </select>
          </label>
          <StudioColorSwatches title={bt("조명별 명암 색 (밝음·중간·그림자·반사광)", "Light and shadow colors (light, middle, shadow, bounce)")} colors={oklchThreeTone.orderedHexSwatches}
            value={session.color} onChoose={choose} softProofMode={cvdSoftProof} showContrastAudit />
        </section>
        <StudioColorSwatches title={bt("밝기와 음영 단계", "Lighter and darker steps")} colors={shades} value={session.color} onChoose={choose} softProofMode={cvdSoftProof} />
      </> : null}
    </div>
    <div className="space-y-1 border-t border-line pt-3">
      <label htmlFor={`${id}-hex`} className="block text-xs font-semibold text-fg-2">{bt("HEX 색상 코드", "HEX color code")}</label>
      <div className="flex items-center gap-1.5">
        <input id={`${id}-hex`} data-studio-color-hex="true" type="text" value={session.raw}
          aria-label={bt("헥스 색상 코드", "HEX color code")} aria-invalid={!session.valid || undefined} aria-describedby={!session.valid ? `${id}-invalid` : undefined}
          spellCheck={false} autoComplete="off" autoCapitalize="off" maxLength={40}
          onFocus={(event) => {
            const input = event.currentTarget;
            requestAnimationFrame(() => {
              const scroller = input.closest<HTMLElement>('[data-studio-color-scroll]');
              if (!scroller || !input.isConnected) return;
              const box = input.getBoundingClientRect(); const visible = scroller.getBoundingClientRect();
              if (box.bottom > visible.bottom - 8) scroller.scrollTop += box.bottom - visible.bottom + 8;
              else if (box.top < visible.top + 8) scroller.scrollTop -= visible.top - box.top + 8;
            });
          }}
          onChange={(event) => { onChange(event.currentTarget.value); setShowInvalid(false); }}
          onBlur={(event) => {
            if (event.relatedTarget instanceof Element && event.relatedTarget.closest('[data-studio-color-cancel], [data-studio-screen-color]')) return;
            setShowInvalid(!session.valid); if (session.valid) onGestureCommit();
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === "Enter") { event.preventDefault(); event.stopPropagation(); setShowInvalid(!session.valid); onApplyRequest(); }
          }} className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-card px-3 font-mono text-sm text-fg focus-visible:ring-2 focus-visible:ring-accent" />
        <button type="button" className={`${button} grid size-11 shrink-0 place-items-center p-0`} disabled={!session.valid} aria-label={bt("색상 코드 복사", "Copy the color code")} onClick={() => {
          const key = session.targetKey;
          if (!navigator.clipboard) { setNotice({ text: t("studio.brushCanvasStatus.color.clipboardUnavailable", "이 브라우저에서는 복사를 사용할 수 없어요."), failed: false }); return; }
          void navigator.clipboard.writeText(session.color).then(() => {
            if (aliveRef.current && ownerRef.current === key) setNotice({ text: bt("색상 코드를 복사했어요.", "Copied the color code."), failed: false });
          }).catch(() => { if (aliveRef.current && ownerRef.current === key) setNotice({ text: t("studio.brushCanvasStatus.color.copyCodeFailed", "색상 코드 복사에 실패했어요."), failed: true }); });
        }}><Copy size={16} aria-hidden /></button>
        {onRequestCanvasEyedropper ? <button type="button" className={`${button} grid size-11 shrink-0 place-items-center p-0`} aria-label={bt("캔버스에서 정밀 색 가져오기", "Pick a color from the canvas")}
          onClick={onRequestCanvasEyedropper}><ActionIcon icon={Pipette} glyph="dropper" size={18} /></button> : null}
      </div>
      {!session.valid ? <p id={`${id}-invalid`} role={showInvalid || error ? "alert" : undefined} className="text-xs text-warn">{bt("#RGB 또는 #RRGGBB 형식으로 입력하세요. 입력 내용은 유지돼요.", "Enter it as #RGB or #RRGGBB. What you typed is kept.")}</p> : null}
      {error && session.valid ? <p role="alert" className="text-xs text-warn">{error}</p> : null}
      {tab === "select" ? <StudioScreenColorPicker session={session} onPick={choose} /> : null}
    </div>
    {historyStatus === "loading" && recent.length === 0 ? null : swatches(bt("최근 선택 색", "Recent colors"), recent, t("studio.brushCanvasStatus.color.swatchesRecentEmpty", "확정한 색상이 없어요. 색을 적용하면 이곳에 쌓여요."))}
    {historyStatus === "loading" ? <p role="status" className="text-xs text-fg-2">{t("studio.brushCanvasStatus.color.recentLoading", "최근 색을 불러오는 중…")}</p>
      : historyStatus === "saving" ? <p role="status" className="text-xs text-fg-2">{t("studio.brushCanvasStatus.color.recentSaving", "최근 색 저장 중…")}</p>
        : historyStatus === "session-only" ? <div className="space-y-2 rounded-lg border border-line p-2">
          <p role="status" aria-label={bt("최근 색 저장 상태", "Recent color status")} className="text-xs text-warn">{t("studio.brushCanvasStatus.color.recentSaveFailed", "최근 색을 저장하지 못했어요. 현재 세션에서만 사용할 수 있으며 창을 닫으면 사라질 수 있어요.")}</p>
          <details><summary className="min-h-9 cursor-pointer text-xs font-semibold">{bt("저장 문제 해결", "Fix saving")}</summary>
            <p className="text-xs leading-relaxed text-fg-2">{bt("다른 Studio 탭의 저장 작업, 기기 저장 공간, 브라우저의 저장 제한을 확인하세요. 제한된 창에서는 일반 창을 사용해 보세요. 중요한 색상 코드는 먼저 복사해 두세요. 사이트 데이터를 삭제하기 전에 중요한 원고를 백업하세요.", "Check for other Studio tabs that are saving, free space on this device, and your browser's storage limits. In a private window, try a normal one. Copy important color codes first, and back up your work before clearing site data.")}</p>
          </details>
          {onRetryHistory ? <button type="button" className={button} onClick={onRetryHistory}>{t("studio.brushCanvasStatus.color.retrySave", "저장 다시 시도")}</button> : null}
        </div> : null}
    <details className="rounded-lg border border-line p-2">
      <summary className="min-h-9 cursor-pointer text-xs font-semibold">{bt("시스템 색상 선택기", "System color picker")}</summary>
      <p className="mb-2 text-xs text-fg-2">{bt("시스템 창에서 고른 뒤 색 적용으로 확정해요.", "Pick in the system window, then press Use color.")}</p>
      <div className="flex items-center gap-2"><input type="color" aria-label={bt("시스템 색상 선택", "System color")} value={session.color}
        onChange={(event) => onChange(event.currentTarget.value)} className="h-11 w-16 cursor-pointer" />
        <button type="button" className={button} onClick={onApplyRequest}>{bt("색 적용", "Use color")}</button></div>
    </details>
    {notice ? <p role="status" aria-label={bt("색상 작업 결과", "Color result")} className={notice.failed ? "text-xs text-warn" : "text-xs text-fg-2"}>{notice.text}</p> : null}
  </div>;
}
