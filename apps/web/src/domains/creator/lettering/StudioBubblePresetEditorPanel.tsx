import { Check, Copy, Plus, Redo2, Search, Star, Undo2, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";

import { useSession } from "@/domains/auth/public/session/auth-session-store";
import type { StudioUiPreferencesRepository } from "../studio-ui-preferences-sqlite";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import {
  buildSerialStudioBubbleTailSvgPath,
  cloneSerialStudioCanvasObjectWithOffset,
  computeSerialStudioAlignedObjectPosition,
  computeSerialStudioClipFramePolygon,
  createEmptySerialStudioCanvasHistory,
  filterSerialStudioBubbleOrEffectTemplates,
  SERIAL_STUDIO_BUBBLE_TEMPLATES,
  SERIAL_STUDIO_CANVAS_ALIGNMENTS,
  SERIAL_STUDIO_CANVAS_BASE_WIDTH,
  SERIAL_STUDIO_CLIP_FRAMES,
  SERIAL_STUDIO_DEFAULT_ITEXT_FONT,
  SERIAL_STUDIO_EFFECT_TEMPLATES,
  partitionSerialStudioFontsByFavorite,
  pushSerialStudioCanvasHistorySnapshot,
  redoSerialStudioCanvasHistory,
  toggleSerialStudioFavoriteFont,
  undoSerialStudioCanvasHistory,
  type SerialStudioBubbleAssetTemplate,
  type SerialStudioCanvasLayerObject,
  type SerialStudioClipFrameType,
} from "./bubble-preset-editor-engine";
import { ALIGN_NAMES, FRAME_NAMES, LINE_NAMES, TAIL_NAMES } from "./studio-bubble-preset-copy";
import { StudioBubbleVariantGlyph } from "./StudioBubbleVariantGlyph";

import { findStudioGoogleFont } from "../workspace/google-fonts";
import { buildStudioPresetFontsCss2Url, findStudioPresetFont } from "../workspace/preset-font-loading";
import { segmentGraphemes } from "./studio-kinsoku-line-break";
import { makePresetBalloon, PRESET_LINES, PRESET_SAMPLE_FONT_SIZE, PRESET_SHAPES, presetIllustration, presetLineStyle } from "./studio-bubble-preset-shape";
import type { StudioShapedBalloon } from "./studio-shaped-balloon";

import "./studio-bubble-preset-editor.css";

export interface StudioBubblePresetEditorPanelProps {
  readonly onInsertBubble?: (balloon: StudioShapedBalloon) => boolean;
  readonly dialogue?: string;
  readonly insertionDisabled?: boolean;
}

type Category = SerialStudioBubbleAssetTemplate["category"];
type Tail = keyof typeof TAIL_NAMES;

const TAILS = ["bottom-left", "none", "bottom-right"] as const;
const CATEGORIES = ["bubble", "effect"] as const;

function Sample({ template, tail, font, text }: {
  template: SerialStudioBubbleAssetTemplate;
  tail: Tail;
  font?: string;
  text?: string;
}) {
  const { path, line, pattern, weight, fill, stroke, textFill } = presetIllustration(template, tail);
  return (
    <svg viewBox="0 0 144 86" className="bubble-sample" aria-hidden="true" data-line={line}>
      <path data-testid={text ? "ggumtoon-tail-svg-path" : undefined} d={path}
        fill={text ? fill : undefined} stroke={text ? stroke : undefined} strokeWidth={text ? weight : weight * 1.6} strokeDasharray={pattern?.join(" ")} />
      {text && <text x="72" y="34" dominantBaseline="central" fontFamily={font} fontWeight="bold" fill={textFill} fontSize={PRESET_SAMPLE_FONT_SIZE} textAnchor="middle">{text}</text>}
    </svg>
  );
}

function FrameIcon({ frame }: { frame: SerialStudioClipFrameType }) {
  return (
    <svg aria-hidden="true" viewBox="-12 -12 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
      {frame === "none" ? <path d="M-8 8 8 -8" /> : frame === "roundRect" ? (
        <rect x="-10" y="-9" width="20" height="18" rx="5" />
      ) : (
        <polygon points={computeSerialStudioClipFramePolygon(frame).map(({ x, y }) => `${20 * x},${20 * y}`).join(" ")} />
      )}
    </svg>
  );
}

const INITIAL_LAYER: SerialStudioCanvasLayerObject = {
  id: "sample",
  dataType: "speech-text",
  left: 220,
  top: 430,
  width: 160,
  height: 60,
  scaleX: 1,
  scaleY: 1,
  opacity: 1,
  flipX: false,
  flipY: false,
};

function PositionPreview() {
  const bt = useBilingual("studio.bubblePreset");
  const [history, setHistory] = useState(() => createEmptySerialStudioCanvasHistory(JSON.stringify(INITIAL_LAYER)));
  // 이 컴포넌트가 아래에서 기록한 위치만 되돌린다. 원고 편집 기록과는 분리한다.
  const layer: SerialStudioCanvasLayerObject = JSON.parse(history.snapshots[history.currentIndex] ?? JSON.stringify(INITIAL_LAYER));
  const move = (next: SerialStudioCanvasLayerObject) => {
    if (layer.left !== next.left || layer.top !== next.top) {
      setHistory(pushSerialStudioCanvasHistorySnapshot(history, JSON.stringify(next)));
    }
  };
  return (
    <details>
      <summary>{bt("위치와 복제 미리보기", "Preview placement and copies")}</summary>
      <div className="bubble-position">
        <svg viewBox={`0 0 ${SERIAL_STUDIO_CANVAS_BASE_WIDTH} 900`} aria-hidden="true">
          <rect x={layer.left} y={layer.top} width={layer.width} height={layer.height} rx="18" fill="currentColor" />
        </svg>
        <div className="bubble-toolbar">
          {SERIAL_STUDIO_CANVAS_ALIGNMENTS.map(({ id }, index) => {
            const label = bt(...ALIGN_NAMES[id]);
            return (
              <button key={id} type="button" data-testid={`ggumtoon-align-${id}`} aria-label={label} title={label}
                onClick={() => move({ ...layer, ...computeSerialStudioAlignedObjectPosition({ object: layer, align: id }) })}>
                <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
                  <g transform={index >= 3 ? "rotate(90 12 12)" : undefined} fill="currentColor">
                    <path d="M2 2 V22 M22 2 V22" stroke="currentColor" strokeWidth="1.5" />
                    <rect x={4 + (index % 3) * 4} y="5" width="8" height="14" rx="2" />
                  </g>
                </svg>
              </button>
            );
          })}
        </div>
      </div>
      <div className="bubble-toolbar">
        <button type="button" data-testid="ggumtoon-history-undo" disabled={!history.canUndo}
          onClick={() => setHistory(undoSerialStudioCanvasHistory(history).state)}>
          <Undo2 size={16} aria-hidden />{bt("되돌리기", "Undo")}
        </button>
        <button type="button" data-testid="ggumtoon-history-redo" disabled={!history.canRedo}
          onClick={() => setHistory(redoSerialStudioCanvasHistory(history).state)}>
          <Redo2 size={16} aria-hidden />{bt("다시 실행", "Redo")}
        </button>
        <button type="button" data-testid="ggumtoon-layer-clone"
          onClick={() => move(cloneSerialStudioCanvasObjectWithOffset(layer, `sample-${history.snapshots.length}`))}>
          <Copy size={16} aria-hidden />{bt("복제", "Copy")}
        </button>
      </div>
      <p role="status" data-testid="ggumtoon-active-layer-coords" className="tabular-nums">
        {bt("예시 위치", "Sample position")} ({layer.left}, {layer.top}) · {bt("복제", "Copy")} +20 px
      </p>
    </details>
  );
}

// 목록의 이름은 즐겨찾기 키로 보존하고 원고와 미리보기에는 렌더러가 아는 이름을 쓴다.
function fontName(key: string): string {
  if (key === "NanumGothic") return "Nanum Gothic";
  if (key === "NanumMyeongjo") return "Nanum Myeongjo";
  return key;
}

function fontSource(key: string) {
  const name = fontName(key);
  return findStudioPresetFont(name) ?? findStudioGoogleFont(name);
}

function FontPreview({ font, onChange, ownerId, ownerReady }: {
  font: string;
  onChange: (font: string) => void;
  ownerId: string | null;
  ownerReady: boolean;
}) {
  const bt = useBilingual("studio.bubblePreset");
  const [favorites, setFavorites] = useState<readonly string[]>([]);
  const favoritesRef = useRef<readonly string[]>([]);
  const repositoryRef = useRef<StudioUiPreferencesRepository | null>(null);
  const revision = useRef(0);
  const mounted = useRef(false);
  const [loading, setLoading] = useState(true);
  const [temporary, setTemporary] = useState(false);
  const [unavailable, setUnavailable] = useState<string>();
  useEffect(() => {
    mounted.current = true;
    if (!ownerReady) return () => { mounted.current = false; };
    let cancelled = false;
    void import("../studio-ui-preferences-sqlite")
      .then(({ acquireProductStudioUiPreferencesRepository }) => acquireProductStudioUiPreferencesRepository())
      .then(async (repository) => {
        const loaded = await repository.loadFavoriteFonts(ownerId);
        if (cancelled) return;
        repositoryRef.current = repository;
        favoritesRef.current = loaded;
        setFavorites(loaded);
      }).catch(() => {
        if (!cancelled) setTemporary(true);
      }).finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; mounted.current = false; };
  }, [ownerId, ownerReady]);
  const preset = fontSource(font);
  const source = preset && buildStudioPresetFontsCss2Url([preset]);
  const builtIn = font === SERIAL_STUDIO_DEFAULT_ITEXT_FONT;
  const { favorites: pinned, others } = partitionSerialStudioFontsByFavorite(favorites);
  const groups = [
    { label: bt("즐겨찾기", "Favorites"), fonts: pinned },
    { label: bt("웹 글꼴", "Web fonts"), fonts: others.filter(({ family }) => fontSource(family)) },
    { label: bt("기기 글꼴", "Device fonts"), fonts: others.filter(({ family }) => !fontSource(family)) },
  ];
  const favorite = favorites.includes(font);
  const toggle = () => {
    if (loading) return;
    const next = toggleSerialStudioFavoriteFont(favoritesRef.current, font);
    favoritesRef.current = next;
    setFavorites(next);
    const current = ++revision.current;
    const repository = repositoryRef.current;
    if (!repository) { setTemporary(true); return; }
    void repository.saveFavoriteFonts(ownerId, next).then(() => {
      if (mounted.current && revision.current === current) setTemporary(false);
    }).catch(() => {
      if (mounted.current && revision.current === current) setTemporary(true);
    });
  };
  const favoriteLabel = favorite
    ? bt("즐겨찾기에서 빼기", "Remove font from favorites")
    : bt("즐겨찾기에 추가", "Add font to favorites");
  return (
    <>
      {source && (
        <link key={source} rel="stylesheet" href={source}
          onError={() => setUnavailable(font)} onLoad={() => setUnavailable(undefined)} />
      )}
      <div className="bubble-row">
        <select aria-label={bt("대사 글꼴", "Dialogue font")} data-testid="ggumtoon-font-select"
          value={font} onChange={(event) => onChange(event.target.value)}>
          <option value={SERIAL_STUDIO_DEFAULT_ITEXT_FONT}>{bt("기본 글꼴", "Default font")}</option>
          {groups.map(({ label, fonts }) => fonts.length > 0 && (
            <optgroup key={label} label={label}>
              {fonts.map(({ label: name, family }) => (
                <option key={family} value={family}>{bt(name, family)}</option>
              ))}
            </optgroup>
          ))}
        </select>
        {!builtIn && (
          <button type="button" data-testid="ggumtoon-toggle-fav-font-btn"
            aria-label={favoriteLabel} title={favoriteLabel} aria-pressed={favorite} disabled={loading} onClick={toggle}>
            <Star size={18} fill={favorite ? "currentColor" : "none"} aria-hidden />
          </button>
        )}
      </div>
      {!builtIn && (!source || unavailable === font) && <p role="status">
        {source ? bt("글꼴을 불러오지 못해 기기 글꼴로 표시해요.", "This font didn’t load. Your device will substitute a font.")
          : bt("이 글꼴이 설치된 기기에서만 같은 모양으로 보여요.", "This font must be installed to look the same on another device.")}
      </p>}
      {temporary && <p role="status">{bt("즐겨찾기는 이 창에서만 유지돼요.", "Favorites will last until this panel closes.")}</p>}
    </>
  );
}

export function StudioBubblePresetEditorPanel({
  onInsertBubble,
  insertionDisabled = false,
  dialogue,
}: StudioBubblePresetEditorPanelProps) {
  const bt = useBilingual("studio.bubblePreset");
  const session = useSession();
  const ownerId = session.data?.user.id ?? null;
  const id = useId();
  const search = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState<Category>("bubble");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState(1);
  const [font, setFont] = useState<string>(SERIAL_STUDIO_DEFAULT_ITEXT_FONT);
  const [frame, setFrame] = useState<SerialStudioClipFrameType>("none");
  const [tail, setTail] = useState<Tail>("bottom-left");
  const lineIndex = Math.floor((selectedId - 1) / PRESET_SHAPES);
  const templates = useMemo(() => {
    const items = filterSerialStudioBubbleOrEffectTemplates(category, query);
    if (category === "effect" || query.trim()) return items;
    return items.slice(lineIndex * PRESET_SHAPES, (lineIndex + 1) * PRESET_SHAPES);
  }, [category, query, lineIndex]);
  const selected = templates.find((item) => item.id === selectedId);
  const isEffect = category === "effect";
  const [failedChoice, setFailedChoice] = useState<string>();
  const choice = [category, selectedId, font, tail, dialogue].join("/");
  const glyphs = useMemo(() => segmentGraphemes(dialogue ?? ""), [dialogue]);
  const example = glyphs.length ? glyphs.slice(0, 5).join("") + (glyphs.length > 5 ? "…" : "")
    : isEffect ? bt("쾅!", "BAM!") : bt("잠깐만!", "Wait!");
  const categoryName = (key: Category) => key === "effect" ? bt("효과", "Effects") : bt("말풍선", "Balloons");
  const templateName = (item: SerialStudioBubbleAssetTemplate) => formatI18nTemplate(
    isEffect ? bt("효과 예시 {number}", "Effect sample {number}") : bt("말풍선 예시 {number}", "Balloon sample {number}"),
    { number: item.id },
  );
  const chooseCategory = (next: Category) => {
    if (category === next) return;
    setCategory(next);
    setQuery("");
    setSelectedId(1);
  };
  const handleTabKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    let next: Category;
    if (event.key === "Home") next = "bubble";
    else if (event.key === "End") next = "effect";
    else if (event.key === "ArrowRight" || event.key === "ArrowLeft") next = isEffect ? "bubble" : "effect";
    else return;
    event.preventDefault();
    chooseCategory(next);
    document.getElementById(`${id}-${next}`)?.focus();
  };
  const filterByNumber = (value: string) => {
    setQuery(value);
    const matches = filterSerialStudioBubbleOrEffectTemplates(category, value);
    if (matches[0] && !matches.some((item) => item.id === selectedId)) setSelectedId(matches[0].id);
  };
  const clearQuery = () => {
    setQuery("");
    search.current?.focus();
  };
  const title = bt("말풍선 프리셋 미리보기", "Balloon preset preview");
  const hint = !onInsertBubble
    ? bt("모양과 글꼴은 여기서만 미리 볼 수 있어요.", "Shapes and fonts are for preview only.")
    : insertionDisabled
      ? bt("원고가 잠겨 있어 미리보기만 할 수 있어요.", "The page is locked. Preview only.")
      : dialogue
        ? bt("입력한 대사 한 줄과 함께 넣어요.", "Your line will go inside the balloon.")
        : bt("원고에 넣으면 바로 대사를 쓸 수 있어요.", "Start typing on the page after insertion.");
  const insert = () => {
    if (!selected || insertionDisabled || !onInsertBubble) return;
    const balloon = makePresetBalloon(selected, tail, fontName(font));
    const accepted = onInsertBubble(dialogue ? { ...balloon, text: dialogue } : balloon);
    setFailedChoice(accepted ? undefined : choice);
  };

  return (
    <section aria-label={title} data-testid="ggumtoon-bubble-editor-panel" className="bubble-presets" data-studio-shortcut-boundary="true">
      {!onInsertBubble && <h4 className="font-semibold">{title}</h4>}
      <div role="tablist" aria-label={bt("미리보기 종류", "Preview type")} className="bubble-tabs">
        {CATEGORIES.map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            id={`${id}-${key}`}
            aria-selected={key === category}
            aria-controls={`${id}-panel`}
            tabIndex={key === category ? 0 : -1}
            data-testid={`ggumtoon-asset-tab-${key}`}
            onClick={() => chooseCategory(key)}
            onKeyDown={handleTabKey}
          >
            <StudioBubbleVariantGlyph className="w-6 shrink-0" variant={key === "bubble" ? "speech" : "shout"} />
            {categoryName(key)} {key === "bubble" ? SERIAL_STUDIO_BUBBLE_TEMPLATES.length : SERIAL_STUDIO_EFFECT_TEMPLATES.length}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${category}`} className="bubble-panel">
        <div className="bubble-row">
          <label className="bubble-search">
            <Search size={16} aria-hidden />
            <input
              type="search"
              inputMode="numeric"
              ref={search}
              data-testid="ggumtoon-bubble-number-search"
              aria-label={isEffect ? bt("효과 번호 검색", "Find effect by number") : bt("말풍선 번호 검색", "Find balloon by number")}
              placeholder={bt("번호 검색", "Search by number")}
              value={query}
              onChange={(event) => filterByNumber(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) {
                  event.stopPropagation();
                  return;
                }
                if (event.key === "Escape" && query) {
                  event.preventDefault();
                  event.stopPropagation();
                  clearQuery();
                }
              }}
            />
          </label>
          {query && (
            <button type="button" aria-label={bt("검색 지우기", "Clear search")} onClick={clearQuery}>
              <X size={18} aria-hidden />
            </button>
          )}
        </div>
        <div role="radiogroup" aria-label={bt("모양 미리보기", "Preview shapes")} className="bubble-gallery" key={category}>
          {templates.map((item) => (
            <label key={item.id} className="bubble-choice">
              <input
                type="radio"
                name={id}
                aria-label={templateName(item)}
                data-testid={`ggumtoon-tpl-${category}-${item.id}`}
                checked={selected?.id === item.id}
                onChange={() => setSelectedId(item.id)}
              />
              <Sample template={item} tail={tail} />
              <span>{item.id}</span>
              {selected?.id === item.id && <Check className="bubble-check" size={14} aria-hidden />}
            </label>
          ))}
        </div>
        {!isEffect && !query.trim() && (
          <div role="group" aria-label={bt("선 모양", "Line style")} className="bubble-lines">
            {PRESET_LINES.map((line, index) => {
              const { pattern, weight } = presetLineStyle(line);
              const label = bt(...LINE_NAMES[line]);
              return (
                <button key={line} type="button" title={label} aria-label={label}
                  aria-pressed={lineIndex === index}
                  onClick={() => setSelectedId(index * PRESET_SHAPES + (selectedId - 1) % PRESET_SHAPES + 1)}>
                  <svg aria-hidden viewBox="0 0 34 14">
                    {line === "solid" ? <rect x="2" y="2" width="30" height="10" rx="4" fill="currentColor" />
                      : <path d="M2 7H32" stroke="currentColor" strokeWidth={weight} strokeDasharray={pattern?.join(" ")} />}
                  </svg>
                </button>
              );
            })}
          </div>
        )}
        <div role="status" aria-atomic="true" className="bubble-preview">
          {selected ? (
            <>
              <Sample template={selected} tail={tail} font={fontName(font)} text={example} />
              <div>
                <strong>{templateName(selected)}</strong>
                <p>{bt(...LINE_NAMES[presetIllustration(selected, tail).line])}</p>
              </div>
            </>
          ) : (
            <p>{bt("일치하는 번호가 없어요. 다른 번호를 입력해 보세요.", "No matches. Try another number.")}</p>
          )}
        </div>
      </div>

      <FontPreview key={session.ready ? JSON.stringify(ownerId) : "loading"} font={font} onChange={setFont} ownerId={ownerId} ownerReady={session.ready} />
      <div role="group" aria-label={bt("꼬리 방향", "Tail direction")} className="bubble-toolbar">
        {TAILS.map((direction) => (
          <button key={direction} type="button" data-testid={`ggumtoon-tail-${direction}`}
            aria-pressed={tail === direction} onClick={() => setTail(direction)}>
            <svg aria-hidden="true" width="36" height="22" viewBox="0 0 136 78">
              <path d={buildSerialStudioBubbleTailSvgPath({ x: 8, y: 6, w: 120, h: 48, tail: direction })}
                fill="none" stroke="currentColor" strokeWidth="6" strokeLinejoin="round" />
            </svg>
            {bt(...TAIL_NAMES[direction])}
          </button>
        ))}
      </div>
      <p id={`${id}-hint`}>{hint}</p>
      {onInsertBubble && (
        <button type="button" className="bubble-insert" aria-describedby={`${id}-hint`}
          disabled={insertionDisabled || !selected} onClick={insert}>
          {selected ? <Sample template={selected} tail={tail} /> : <Plus size={16} aria-hidden />}
          {dialogue ? bt("대사와 함께 넣기", "Insert with dialogue")
            : isEffect ? bt("이 효과로 대사 쓰기", "Insert effect and type") : bt("이 모양으로 대사 쓰기", "Insert balloon and type")}
        </button>
      )}
      {selected && failedChoice === choice && !insertionDisabled && <p role="alert">
        {bt("넣지 못했어요. 원고의 잠금 상태를 확인해 주세요.", "Could not insert. Check whether the page is locked.")}
      </p>}
      <details>
        <summary>
          {bt("프레임 미리보기", "Preview frame")}
          <FrameIcon frame={frame} />
          {bt(...FRAME_NAMES[frame])}
        </summary>
        <div role="group" aria-label={bt("프레임 모양", "Frame shape")} className="bubble-frames">
          {SERIAL_STUDIO_CLIP_FRAMES.map(({ id: key }) => (
            <button key={key} type="button" data-testid={`ggumtoon-clip-frame-${key}`}
              title={bt(...FRAME_NAMES[key])} aria-label={bt(...FRAME_NAMES[key])}
              aria-pressed={frame === key} onClick={() => setFrame(key)}>
              <FrameIcon frame={key} />
            </button>
          ))}
        </div>
      </details>
      <PositionPreview />
    </section>
  );
}
