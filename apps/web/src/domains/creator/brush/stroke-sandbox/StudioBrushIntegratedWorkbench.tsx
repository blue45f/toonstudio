import { loadBrushStudioSavedMaterial } from "./brush-studio-saved-material-loader";
import { serializeBrushStudioV6Authoring } from "./brush-studio-authoring-document";
import { downloadBrushStudioSource } from "./brush-studio-source-download";
import { createBrushStudioV6ProductBrush } from "./brush-studio-product-bridge";
import type { BrushStudioV6Program } from "./brush-studio-engine";
import { DEFAULT_STUDIO_BRUSH_SNAPSHOT, sanitizeBrushSnapshot } from "../studio-brush-library";
import { LoaderCircle } from "lucide-react";
import { useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { translateNow, useT } from "@/shared/lib/i18n";

import "../../studio-brush-canvas-status-i18n";

import { MarketplaceBrushStudioBridge } from "../../assets/MarketplaceBrushStudioBridge";
import { StudioBrushRecipeDecision } from "./StudioBrushRecipeDecision";
import { StudioBrushV6Workbench } from "./StudioBrushWorkbench";
import {
  brushStudioV6StorageKey,
  isStudioBrushWorkOrRemixScope,
  resolveBrushStudioRequestedRecipe,
  type BrushStudioRequestedRecipe,
} from "./brush-studio-version-integration";

const BRUSH_V6_PROGRAM_EVENT = "toonspectrum:brush-v6-program";

function isBrushV6Program(value: unknown): value is BrushStudioV6Program {
  return value !== null && typeof value === "object" && "slots" in value && "tuning" in value && "input" in value;
}

function toMarketplaceBrushSnapshot(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (!isBrushV6Program(value)) return value;
  const safePresetId = value.id.trim() ? `v6--${value.id.trim().replaceAll(":", "--")}` : undefined;
  try {
    const product = createBrushStudioV6ProductBrush(value);
    const { snapshot } = sanitizeBrushSnapshot({
      ...product,
      ...(safePresetId ? { sourcePresetId: safePresetId } : {}),
    });
    return { ...snapshot, name: value.name };
  } catch {
    const { snapshot } = sanitizeBrushSnapshot({
      ...DEFAULT_STUDIO_BRUSH_SNAPSHOT,
      brushId: "brush",
      ...(safePresetId ? { sourcePresetId: safePresetId } : {}),
      sourcePresetName: value.name,
      strokeWidth: value.tuning.size,
      brushOpacity: value.tuning.opacity,
      color: value.tuning.primaryColor,
      tiltEnabled: value.input.tiltEnabled,
    });
    return { ...snapshot, name: value.name };
  }
}

type PendingRecipe = Readonly<{
  requested: BrushStudioRequestedRecipe;
  stored: string | null;
  next: string;
  issue: "changed" | "storage" | null;
}>;

/** Connects product brushes, V6 editing and marketplace publishing on one Brush Editor route. */
export function StudioBrushIntegratedWorkbench({ scope }: { readonly scope: string }) {
  const t = useT();
  const location = useLocation();
  const navigate = useNavigate();
  const navigation = useNavigationType();
  const params = new URLSearchParams(location.search);
  params.delete("brushTask");
  const requestSearch = params.toString();
  const request = useRef({ sourceKey: location.key, sourceSearch: location.search, requestSearch, key: location.key });
  if (request.current.sourceKey !== location.key) {
    const taskOnly = request.current.sourceSearch !== location.search && request.current.requestSearch === requestSearch
      && (navigation === "POP" || new URLSearchParams(location.search).has("brushTask"));
    request.current = { sourceKey: location.key, sourceSearch: location.search, requestSearch, key: taskOnly ? request.current.key : location.key };
  }
  const requestKey = request.current.key;
  const [ready, setReady] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [snapshot, setSnapshot] = useState<unknown>(null);
  const [notice, setNotice] = useState("");
  const [loadError, setLoadError] = useState("");
  const [initialProgram, setInitialProgram] = useState<BrushStudioV6Program>();
  const [pendingMigration, setPendingMigration] = useState<Awaited<ReturnType<typeof loadBrushStudioSavedMaterial>> | null>(null);
  const [pendingRecipe, setPendingRecipe] = useState<PendingRecipe | null>(null);
  const marketplaceSnapshot = useMemo(() => toMarketplaceBrushSnapshot(snapshot), [snapshot]);
  const scopedRecipe = isStudioBrushWorkOrRemixScope(scope);
  const storageKey = brushStudioV6StorageKey(scope);

  const consumeRecipe = (choice?: "keep" | "replace") => {
    const query = new URLSearchParams(requestSearch);
    query.delete("applyRecipe");
    if (choice === "keep") {
      query.delete("recipe");
      query.delete("productBrush");
    }
    query.set("brushTask", "edit");
    const previousState: unknown = location.state;
    const state = choice ? {
      ...(previousState && typeof previousState === "object" ? previousState : {}),
      focusBrushEditor: true,
    } : previousState;
    void navigate({ pathname: location.pathname, search: query.toString(), hash: location.hash }, {
      replace: true, preventScrollReset: true, state,
    });
  };
  const consumeFirstRecipe = useEffectEvent(() => consumeRecipe());
  const storeRecipe = (next: string) => window.localStorage.setItem(storageKey, next);
  const storeFirstRecipe = useEffectEvent(storeRecipe);

  const [engineProbeBusy, setEngineProbeBusy] = useState(false);
  const [engineProbeSummary, setEngineProbeSummary] = useState<string | null>(null);

  const runBrushEngineProbe = async () => {
    setEngineProbeBusy(true);
    try {
      const [pigmentMod, runtimeMod, dryMediaMod] = await Promise.all([
        import("./pigment/toonstudio-pigment"),
        import("./brush-lab-runtime"),
        import("../studio-dry-media-union-continuation-worker-client"),
      ]);
      const shaderSource = pigmentMod.toonstudioPigment.glsl();
      const baseDoc = runtimeMod.createInitialBrushLabDocument();
      const maxKb = Math.round(runtimeMod.BRUSH_LAB_MAX_IMPORT_BYTES / 1024);
      setEngineProbeSummary(
        `잠재 안료 GLSL ${shaderSource.length}자 · 기본 캐리어 ${baseDoc.carrierId}(최대 ${maxKb}KB) · 건식 미디어 워커(${dryMediaMod.createStudioDryMediaUnionContinuationWorkerClient.name})`,
      );
    } finally {
      setEngineProbeBusy(false);
    }
  };

  useLayoutEffect(() => {
    let cancelled = false;
    setReady(false); setLoadError(""); setInitialProgram(undefined); setSnapshot(null); setPendingMigration(null); setPendingRecipe(null);
    const capture = (event: Event) => {
      if (!(event instanceof CustomEvent) || !event.detail || typeof event.detail !== "object") return;
      setSnapshot(event.detail);
    };
    window.addEventListener(BRUSH_V6_PROGRAM_EVENT, capture);

    const requested = resolveBrushStudioRequestedRecipe(requestSearch);
    if (requested) {
      try {
        const next = serializeBrushStudioV6Authoring(requested.program);
        const stored = scopedRecipe ? window.localStorage.getItem(storageKey) : null;
        if (stored !== null && stored !== next) {
          setPendingRecipe({ requested, stored, next, issue: null });
        } else {
          if (stored !== next) storeFirstRecipe(next);
          setSnapshot(requested.program);
          setGeneration((current) => current + 1);
          setNotice(requested.productBrushId
            ? `${requested.productBrushId} 제품 브러시의 특성을 참고한 새 레시피를 열었어요. 원본 엔진·설정을 그대로 편집하는 기능은 아니에요.`
            : `${requested.program.name} 레시피를 열었어요.`);
          if (scopedRecipe) consumeFirstRecipe();
        }
      } catch {
        if (scopedRecipe) setLoadError(translateNow("studio.brushCanvasStatus.brushLab.storageCheckFailed", "편집 저장소를 확인하지 못했어요. 원본은 변경하지 않았어요."));
        else {
          setInitialProgram(requested.program);
          setSnapshot(requested.program);
          setNotice("브라우저 저장소를 사용할 수 없어 이번 세션에서만 레시피를 열어요.");
        }
      }
    } else {
      try {
        const stored = window.localStorage.getItem(storageKey);
        if (stored !== null) { /* The guarded editor decodes and preserves the original text. */ }
        else if (scope.startsWith("brush:")) {
          void loadBrushStudioSavedMaterial(scope.slice("brush:".length)).then((loaded) => {
            if (cancelled) return;
            try {
              if (window.localStorage.getItem(storageKey) === null) {
                if (loaded.migration) setPendingMigration(loaded);
                else {
                  setInitialProgram(loaded.program); setSnapshot(loaded.program);
                  setNotice(`‘${loaded.program.name}’의 실제 재료 설정을 열었어요. 원본은 보존하고 저장 시 새 브러시로 추가해요.${loaded.persistent ? "" : " 현재 라이브러리는 세션 전용이에요."}`);
                }
              } else {
                setNotice(translateNow("studio.brushCanvasStatus.brushLab.changedDuringLoad", "불러오는 동안 편집 내용이 변경되어 가장 최근의 저장된 편집 내용을 유지했어요."));
              }
              setGeneration((current) => current + 1);
            } catch {
              setLoadError(translateNow("studio.brushCanvasStatus.brushLab.storageCheckFailed", "편집 저장소를 확인하지 못했어요. 원본은 변경하지 않았어요."));
            }
            setReady(true);
          }, (error: unknown) => {
            if (cancelled) return;
            setLoadError(error instanceof Error ? error.message : translateNow("studio.brushCanvasStatus.brushLab.originalReadFailed", "브러시 원본을 읽지 못했어요."));
            setReady(true);
          });
          return () => { cancelled = true; window.removeEventListener(BRUSH_V6_PROGRAM_EVENT, capture); };
        }
      } catch {
        setLoadError(translateNow("studio.brushCanvasStatus.brushLab.savedReadFailed", "저장된 편집 내용을 읽지 못했어요. 기존 설정을 덮어쓰지 않았어요."));
      }
    }
    setReady(true);
    return () => { cancelled = true; window.removeEventListener(BRUSH_V6_PROGRAM_EVENT, capture); };
  }, [requestKey, requestSearch, scope, scopedRecipe, storageKey]);

  if (!ready) {
    return (
      <div className="flex min-h-32 items-center justify-center rounded-2xl border border-line bg-card/55 text-sm text-fg-3" role="status">
        <LoaderCircle size={16} className="mr-2 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        {t("studio.brushCanvasStatus.brushLab.connecting", "브러시 프로그램 연결 중")}
      </div>
    );
  }

  if (loadError) return <section role="alert" className="space-y-3 rounded-xl border border-warning p-4">
    <h2 className="font-bold">브러시 원본을 변경하지 않았어요</h2><p>{loadError}</p>
    <a href="/studio/assets/brushes" className="inline-flex min-h-11 items-center">브러시 목록으로</a>
  </section>;

  if (pendingRecipe) {
    const { requested, stored, next, issue } = pendingRecipe;
    return <StudioBrushRecipeDecision
      name={requested.program.name}
      issue={issue}
      onKeep={() => consumeRecipe("keep")}
      onDownload={stored === null ? null : () => downloadBrushStudioSource(stored, "brush-draft.json")}
      onReplace={() => {
        try {
          const current = window.localStorage.getItem(storageKey);
          if (current !== stored) {
            setPendingRecipe({ ...pendingRecipe, stored: current, issue: "changed" });
            return;
          }
          storeRecipe(next);
          consumeRecipe("replace");
        } catch {
          setPendingRecipe({ ...pendingRecipe, issue: "storage" });
        }
      }}
    />;
  }

  if (pendingMigration?.migration) {
    const source = pendingMigration.migration.sourceSavedBrush;
    return <section role="alert" className="space-y-3 rounded-xl border border-warning p-4">
      <h2 className="font-bold">이전 Mixbox 브러시의 원본을 보존했어요</h2>
      <p className="text-sm">자체 잠재 안료로 가져오면 팁·입력·질감 설정은 보존하며 색 결과가 달라질 수 있어요. 라이브러리 원본과 기존 원고 데이터를 수정하지 않고 저장 시 새 브러시로 추가해요.</p>
      <button type="button" className="min-h-11 rounded border px-3" onClick={() => downloadBrushStudioSource(source, "brush-original.json")}>원본 파일 내려받기</button>
      <button type="button" className="min-h-11 rounded border px-3" onClick={() => {
        try {
          if (window.localStorage.getItem(brushStudioV6StorageKey(scope)) === null) {
            setInitialProgram(pendingMigration.program); setSnapshot(pendingMigration.program);
            setNotice("이전 브러시를 자체 잠재 안료로 가져왔어요. 원본은 라이브러리에 보존되며 새 획의 색 결과는 달라질 수 있어요.");
          } else {
            setNotice("이주를 준비하는 동안 저장된 편집 내용이 변경되어 가장 최근의 초안을 유지했어요.");
          }
          setPendingMigration(null); setGeneration((current) => current + 1);
        } catch {
          setLoadError(t("studio.brushCanvasStatus.brushLab.storageCheckFailed", "편집 저장소를 확인하지 못했어요. 원본은 변경하지 않았어요."));
        }
      }}>자체 안료로 가져오기</button>
      <a href="/studio/assets/brushes" className="inline-flex min-h-11 items-center">브러시 목록으로</a>
    </section>;
  }

  return (
    <>
      {notice ? (
        <p className="rounded-xl border border-warning/35 bg-warning-soft/15 px-3 py-2 text-xs leading-5 text-warning" role="status">
          {notice}
        </p>
      ) : null}
      <StudioBrushV6Workbench key={`${scope}:${generation}`} scope={scope} initialProgram={initialProgram} />
      <div className="rounded-2xl border border-line bg-card/45 p-4">
        <p className="text-xs leading-5 text-fg-3">
          완성한 브러시는 ‘스튜디오에 브러시 저장’으로 라이브러리에 추가하세요.
          원고에서 사용한 재료 설정은 획마다 보존되며, 그리기와 내보내기에 같은 접촉 계산을 사용해요.
        </p>
        <div className="mt-3">
          <MarketplaceBrushStudioBridge snapshot={marketplaceSnapshot} visible={marketplaceSnapshot !== null} />
        </div>
        <details className="mt-3 rounded-xl border border-line bg-panel/60">
          <summary className="min-h-11 cursor-pointer px-3 py-2.5 text-xs font-semibold text-fg-2 hover:text-fg [word-break:keep-all]">
            잠재 안료 셰이더 · 브러시 런타임 · 건식 미디어 워커 점검
          </summary>
          <div className="space-y-2 border-t border-line p-3">
            <button
              type="button"
              disabled={engineProbeBusy}
              onClick={() => void runBrushEngineProbe()}
              className="inline-flex min-h-11 cursor-pointer items-center rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-semibold text-fg hover:border-accent hover:text-accent disabled:opacity-50"
            >
              {engineProbeBusy ? "브러시 엔진 구성 점검 중…" : "안료·런타임·건식 워커 점검 실행"}
            </button>
            {engineProbeSummary ? (
              <p role="status" className="text-xs tabular-nums text-fg-2">
                {engineProbeSummary}
              </p>
            ) : null}
          </div>
        </details>
      </div>
    </>
  );
}
