/**
 * 손그림 콘티 진입점 — 이미지 업로드 → 컷 분할 후보 → 조정 → 확정 변환.
 *
 * - 분할은 studio-sketch-storyboard의 규칙 기반 분석을 이 기기에서 돌린다.
 *   이미지를 서버로 보내지 않는다.
 * - 확정하면 장면 카드(onSceneCards)와 구조 지도(storageKey 저장)로 넘긴다.
 *   저장·병합의 최종 책임은 호출자와 기존 저장 경로에 있다.
 * - 대사 읽기 같은 서버 AI 분석은 아직 연결하지 않았다고 화면에 그대로 적는다.
 */
import { useEffect, useRef, useState } from "react";
import {
  appendSketchCutsToStoryMap,
  detectSketchCuts,
  mergeSketchCuts,
  moveSketchCut,
  removeSketchCut,
  resizeSketchCutEdge,
  sketchCutsToSceneCards,
  splitSketchCut,
  type SketchCutCandidate,
  type SketchGrayGrid,
} from "./studio-sketch-storyboard";
import type { StructureSceneCard } from "./studio-structure-scene-cards";
import {
  loadStoryStructureMap,
  saveStoryStructureMap,
} from "./story-structure-map-storage";

export interface StudioSketchStoryboardPanelProps {
  /** 확정 컷을 장면 카드로 넘긴다. 기존 목록 병합은 호출자 몫. */
  readonly onSceneCards?: (cards: readonly StructureSceneCard[]) => void;
  /** 주면 구조 지도 장면 노드로도 저장한다(이 기기 저장). */
  readonly structureMapStorageKey?: string;
  readonly workTitle?: string;
  /** 다중 페이지 손그림 콘티 · 캐릭터 시트 · 동반 대본 통합 분석 작업실로 바로 이동할 때 연결한다. */
  readonly onOpenStoryAtelierConti?: () => void;
}

/** 분석용 격자 최대 변 길이. 원본이 커도 이 크기로 줄여 분석한다. */
const ANALYSIS_MAX_SIDE = 640;
const buttonClass =
  "min-h-11 rounded-lg border border-line bg-panel px-3 text-sm text-fg disabled:opacity-40";
const smallButtonClass =
  "min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs text-fg disabled:opacity-40";

interface LoadedSketch {
  readonly name: string;
  readonly grid: SketchGrayGrid;
  readonly previewCanvas: HTMLCanvasElement;
  /** 같은 파일을 다시 확정해도 카드·노드가 겹치지 않게 하는 접두사. */
  readonly idPrefix: string;
}

const PREVIEW_MAX_SIDE = 1600;

function fileIdPrefix(file: File): string {
  const base = file.name.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9_-]+/g, "-");
  return `sketch-${base || "image"}-${file.size}`;
}

async function loadSketch(file: File): Promise<LoadedSketch> {
  const objectUrl = URL.createObjectURL(file);
  const image = new Image();
  try {
    image.src = objectUrl;
    await image.decode();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
  const naturalWidth = Math.max(1, image.naturalWidth);
  const naturalHeight = Math.max(1, image.naturalHeight);
  const previewScale = Math.min(
    1,
    PREVIEW_MAX_SIDE / Math.max(naturalWidth, naturalHeight),
  );
  const previewCanvas = document.createElement("canvas");
  previewCanvas.width = Math.max(1, Math.round(naturalWidth * previewScale));
  previewCanvas.height = Math.max(1, Math.round(naturalHeight * previewScale));
  const previewContext = previewCanvas.getContext("2d");
  if (!previewContext) throw new Error("canvas-unavailable");
  previewContext.drawImage(
    image,
    0,
    0,
    previewCanvas.width,
    previewCanvas.height,
  );

  const scale = Math.min(
    1,
    ANALYSIS_MAX_SIDE / Math.max(naturalWidth, naturalHeight),
  );
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("canvas-unavailable");
  context.drawImage(previewCanvas, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height).data;
  const data = new Uint8ClampedArray(width * height);
  for (let index = 0; index < width * height; index += 1) {
    const offset = index * 4;
    const alpha = (pixels[offset + 3] ?? 255) / 255;
    const gray =
      0.299 * (pixels[offset] ?? 255) +
      0.587 * (pixels[offset + 1] ?? 255) +
      0.114 * (pixels[offset + 2] ?? 255);
    // 투명한 부분은 흰 종이로 본다.
    data[index] = Math.round(gray * alpha + 255 * (1 - alpha));
  }
  return {
    name: file.name,
    grid: { width, height, data },
    previewCanvas,
    idPrefix: fileIdPrefix(file),
  };
}

/** 컷 영역만 잘라낸 미리보기. 실패하면 null — 목록은 숫자만으로 계속 보인다. */
function cutThumbnail(
  sketch: LoadedSketch,
  cut: SketchCutCandidate,
): string | null {
  try {
    const sourceWidth = sketch.previewCanvas.width;
    const sourceHeight = sketch.previewCanvas.height;
    const sx = Math.round(cut.rect.x * sourceWidth);
    const sy = Math.round(cut.rect.y * sourceHeight);
    const sw = Math.max(1, Math.round(cut.rect.width * sourceWidth));
    const sh = Math.max(1, Math.round(cut.rect.height * sourceHeight));
    const scale = Math.min(1, 240 / Math.max(sw, sh));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(sw * scale));
    canvas.height = Math.max(1, Math.round(sh * scale));
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(
      sketch.previewCanvas,
      sx,
      sy,
      sw,
      sh,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    return canvas.toDataURL("image/jpeg", 0.82);
  } catch {
    return null;
  }
}

export function StudioSketchStoryboardPanel(
  props: StudioSketchStoryboardPanelProps,
) {
  const [sketch, setSketch] = useState<LoadedSketch | null>(null);
  const [cuts, setCuts] = useState<readonly SketchCutCandidate[]>([]);
  const [sensitivity, setSensitivity] = useState(50);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [status, setStatus] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const target = previewCanvasRef.current;
    if (!sketch || !target) return;
    target.width = sketch.previewCanvas.width;
    target.height = sketch.previewCanvas.height;
    const context = target.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, target.width, target.height);
    context.drawImage(sketch.previewCanvas, 0, 0);
  }, [sketch]);

  const runDetect = (loaded: LoadedSketch, nextSensitivity: number) => {
    const result = detectSketchCuts(loaded.grid, {
      sensitivity: nextSensitivity,
    });
    setCuts(result.cuts);
    setSelectedId(result.cuts[0]?.id ?? null);
    setStatus(
      result.cuts.length > 0
        ? `컷 후보 ${result.cuts.length}개를 찾았어요. 나누기·합치기로 다듬은 뒤 확정해 주세요.`
        : "컷 후보를 찾지 못했어요. 선이 옅으면 민감도를 올려 다시 나눠 보세요.",
    );
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/") || file.type === "image/svg+xml") {
      setStatus("이미지 파일만 올릴 수 있어요.");
      return;
    }
    setBusy(true);
    try {
      const loaded = await loadSketch(file);
      setSketch(loaded);
      runDetect(loaded, sensitivity);
    } catch {
      setStatus("이미지를 읽지 못했어요. 다른 파일로 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  };

  const confirmSceneCards = () => {
    if (!sketch || cuts.length === 0) return;
    const cards = sketchCutsToSceneCards(cuts, { idPrefix: sketch.idPrefix });
    props.onSceneCards?.(cards);
    setStatus(
      `장면 카드 ${cards.length}장을 만들었어요. 목표·갈등·전환은 장면 카드에서 채워 주세요.`,
    );
  };

  const confirmStoryMap = () => {
    if (!sketch || cuts.length === 0 || !props.structureMapStorageKey) return;
    const current = loadStoryStructureMap(props.structureMapStorageKey);
    const next = appendSketchCutsToStoryMap(current, cuts, {
      idPrefix: sketch.idPrefix,
      workTitle: props.workTitle,
    });
    saveStoryStructureMap(props.structureMapStorageKey, next);
    setStatus(
      `구조 지도에 장면 노드 ${cuts.length}개를 넣었어요. 구조 지도 화면에서 이어서 편집할 수 있어요.`,
    );
  };

  const selected = cuts.find((cut) => cut.id === selectedId) ?? null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <h3 className="text-sm font-semibold">손그림 콘티</h3>
        <span className="text-xs text-fg-2">
          종이 콘티 사진을 올리면 여백을 보고 컷 후보를 나눠요. 이미지는 이
          기기에서만 분석해요.
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="sr-only"
          aria-label="손그림 콘티 이미지"
          onChange={(event) => {
            void onFile(event.target.files?.[0]);
            event.target.value = "";
          }}
        />
        <button
          type="button"
          className={buttonClass}
          disabled={busy}
          onClick={() => fileInputRef.current?.click()}
        >
          {busy ? "읽는 중…" : sketch ? "다른 이미지 올리기" : "콘티 이미지 올리기"}
        </button>
        {sketch ? (
          <>
            <label className="flex min-h-11 items-center gap-2 text-sm text-fg">
              선 민감도
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={sensitivity}
                aria-label="선 민감도"
                className="min-h-11 w-28"
                onChange={(event) => setSensitivity(Number(event.target.value))}
              />
              <span className="text-xs text-fg-2">{sensitivity}</span>
            </label>
            <button
              type="button"
              className={buttonClass}
              onClick={() => runDetect(sketch, sensitivity)}
            >
              다시 나누기
            </button>
          </>
        ) : null}
      </div>

      {status ? (
        <p className="text-xs text-fg-2" role="status">
          {status}
        </p>
      ) : null}

      {sketch ? (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="relative overflow-hidden rounded-lg border border-line bg-panel">
            <canvas
              ref={previewCanvasRef}
              width={sketch.previewCanvas.width}
              height={sketch.previewCanvas.height}
              role="img"
              aria-label={`${sketch.name} 손그림 콘티`}
              className="block h-auto w-full"
            />
            {cuts.map((cut) => (
              <button
                key={cut.id}
                type="button"
                aria-label={`컷 ${cut.order + 1} 고르기`}
                aria-pressed={selectedId === cut.id}
                className={`absolute border-2 text-left ${
                  selectedId === cut.id ? "border-fg" : "border-cool"
                }`}
                style={{
                  left: `${cut.rect.x * 100}%`,
                  top: `${cut.rect.y * 100}%`,
                  width: `${cut.rect.width * 100}%`,
                  height: `${cut.rect.height * 100}%`,
                }}
                onClick={() => setSelectedId(cut.id)}
              >
                <span className="bg-panel px-1.5 py-0.5 text-xs font-semibold text-fg">
                  {cut.order + 1}
                </span>
              </button>
            ))}
          </div>

          <div className="space-y-2">
            {cuts.length === 0 ? (
              <p className="text-sm text-fg-2">
                후보가 없어요. 민감도를 바꾸거나 칸 테두리가 또렷한 이미지로
                다시 올려 보세요.
              </p>
            ) : (
              <ol className="space-y-1.5" aria-label="컷 후보 목록">
                {cuts.map((cut) => {
                  const thumbnail = cutThumbnail(sketch, cut);
                  return (
                    <li
                      key={cut.id}
                      className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 ${
                        selectedId === cut.id
                          ? "border-fg bg-panel"
                          : "border-line bg-panel"
                      }`}
                    >
                      <button
                        type="button"
                        className="flex min-h-11 flex-1 items-center gap-2 text-left text-sm text-fg"
                        aria-pressed={selectedId === cut.id}
                        onClick={() => setSelectedId(cut.id)}
                      >
                        {thumbnail ? (
                          <img
                            src={thumbnail}
                            alt=""
                            className="h-11 w-14 shrink-0 rounded object-cover"
                          />
                        ) : null}
                        <span>
                          <span className="font-semibold">컷 {cut.order + 1}</span>
                          <span className="ml-1 text-xs text-fg-2">
                            {Math.round(cut.rect.width * 100)}×
                            {Math.round(cut.rect.height * 100)}%
                            {cut.inkRatio !== null
                              ? ` · 선 ${Math.round(cut.inkRatio * 100)}%`
                              : " · 직접 조정"}
                          </span>
                        </span>
                      </button>
                      <button
                        type="button"
                        className={smallButtonClass}
                        aria-label={`컷 ${cut.order + 1} 위로`}
                        disabled={cut.order === 0}
                        onClick={() => setCuts(moveSketchCut(cuts, cut.id, -1))}
                      >
                        위로
                      </button>
                      <button
                        type="button"
                        className={smallButtonClass}
                        aria-label={`컷 ${cut.order + 1} 아래로`}
                        disabled={cut.order === cuts.length - 1}
                        onClick={() => setCuts(moveSketchCut(cuts, cut.id, 1))}
                      >
                        아래로
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}

            {selected ? (
              <div
                className="flex flex-wrap gap-1.5"
                aria-label={`컷 ${selected.order + 1} 조정`}
              >
                <button
                  type="button"
                  className={smallButtonClass}
                  onClick={() =>
                    setCuts(splitSketchCut(cuts, selected.id, "horizontal"))
                  }
                >
                  위아래로 나누기
                </button>
                <button
                  type="button"
                  className={smallButtonClass}
                  onClick={() =>
                    setCuts(splitSketchCut(cuts, selected.id, "vertical"))
                  }
                >
                  좌우로 나누기
                </button>
                <button
                  type="button"
                  className={smallButtonClass}
                  disabled={selected.order >= cuts.length - 1}
                  onClick={() => {
                    const nextCut = cuts[selected.order + 1];
                    if (nextCut) {
                      setCuts(mergeSketchCuts(cuts, [selected.id, nextCut.id]));
                    }
                  }}
                >
                  다음 컷과 합치기
                </button>
                <button
                  type="button"
                  className={smallButtonClass}
                  onClick={() =>
                    setCuts(resizeSketchCutEdge(cuts, selected.id, "bottom", 0.02))
                  }
                >
                  아래로 넓히기
                </button>
                <button
                  type="button"
                  className={smallButtonClass}
                  onClick={() =>
                    setCuts(resizeSketchCutEdge(cuts, selected.id, "bottom", -0.02))
                  }
                >
                  아래 줄이기
                </button>
                <button
                  type="button"
                  className={smallButtonClass}
                  onClick={() => {
                    setCuts(removeSketchCut(cuts, selected.id));
                    setSelectedId(null);
                  }}
                >
                  이 컷 지우기
                </button>
              </div>
            ) : null}

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                className={buttonClass}
                disabled={cuts.length === 0 || !props.onSceneCards}
                onClick={confirmSceneCards}
              >
                장면 카드로 넣기
              </button>
              {props.structureMapStorageKey ? (
                <button
                  type="button"
                  className={buttonClass}
                  disabled={cuts.length === 0}
                  onClick={confirmStoryMap}
                >
                  구조 지도에 넣기
                </button>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-fg-2">
              <p>
                다중 페이지 콘티와 캐릭터 시트, 동반 대본을 묶어 장면별 시각 프롬프트와 이미지까지 생성하려면 대본·컷 아틀리에의 손그림 콘티 분석을 함께 활용하세요.
              </p>
              {props.onOpenStoryAtelierConti ? (
                <button
                  type="button"
                  className={smallButtonClass}
                  onClick={props.onOpenStoryAtelierConti}
                >
                  대본·컷 아틀리에에서 통합 분석 열기
                </button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
