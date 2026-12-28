import type { CreatorMarketplaceResourceEngine } from "@/shared/lib/creator-marketplace-resource-contract";

type AuthorityTranslate = (
  key: string,
  fallback: string,
  values?: Readonly<Record<string, string | number>>,
) => string;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function resolveAuthoringEngines(
  value: unknown,
  translate: AuthorityTranslate,
): CreatorMarketplaceResourceEngine[] {
  const compatibility = isRecord(value) ? value : {};
  const engines: CreatorMarketplaceResourceEngine[] = [];
  if (compatibility.canvas2d === true) engines.push("canvas2d");
  if (compatibility.webgl2 === true) engines.push("webgl2");
  if (compatibility.webgpu === true) engines.push("webgpu");
  if (engines.length === 0) {
    if (compatibility.wasm === true) {
      throw new Error(
        translate(
          "market.authority.wasmEngineUnsupported",
          "WASM 전용 렌더링 설정은 마켓플레이스 패키지로 게시할 수 없어요. Canvas2D, WebGL2, WebGPU 중 하나 이상을 켜 주세요.",
        ),
      );
    }
    throw new Error(
      translate(
        "market.authority.engineRequired",
        "Canvas2D, WebGL2, WebGPU 중 하나 이상의 지원 백엔드를 활성화해 주세요.",
      ),
    );
  }
  return engines;
}

export function assertAuthoringCompatibilityValid(
  compatibility: Record<string, unknown>,
  translate: AuthorityTranslate,
): void {
  if (
    compatibility.mouse === false
    && compatibility.touch === false
    && compatibility.stylus === false
  ) {
    throw new Error(
      translate(
        "market.authority.inputDeviceRequired",
        "마우스, 터치, 스타일러스 중 하나 이상의 입력 장치를 지원해야 게시할 수 있어요.",
      ),
    );
  }
}

export function assertAuthoringBundleSupported(
  value: Record<string, unknown>,
  translate: AuthorityTranslate,
): void {
  if (Array.isArray(value.bundle) && value.bundle.length > 0) {
    throw new Error(
      translate(
        "market.authority.bundleDependenciesUnsupported",
        "번들 의존성이 포함된 저작 초안은 단일 서버 게시 명세서로 자동 변환할 수 없어요. 번들 항목을 비우거나 구성 요소를 개별 패키지로 게시해 주세요.",
      ),
    );
  }
}

export function assertBrushEngineNodesValid(
  brushValue: unknown,
  compatibility: Record<string, unknown>,
  translate: AuthorityTranslate,
): void {
  const brush = isRecord(brushValue) ? brushValue : {};
  if (!Array.isArray(brush.engineNodes)) return;
  const rawNodes = brush.engineNodes.filter(isRecord);
  const enabledNodes = rawNodes.filter((node) => node.enabled !== false);
  if (enabledNodes.length === 0) {
    throw new Error(
      translate(
        "market.authority.brushEngineDisabled",
        "브러시에는 하나 이상의 활성화된 엔진 노드가 필요해요.",
      ),
    );
  }
  if (enabledNodes.some((node) => text(node.engine) === "dual-brush") && enabledNodes.length < 2) {
    throw new Error(
      translate(
        "market.authority.dualBrushNeedsTwoNodes",
        "이중 브러시(dual-brush) 모드는 두 개 이상의 활성 엔진 노드가 필요해요.",
      ),
    );
  }
  for (const node of enabledNodes) {
    const backend = text(node.backend);
    if (backend === "wasm") {
      throw new Error(
        translate(
          "market.authority.wasmEngineUnsupported",
          "WASM 전용 렌더링 설정은 마켓플레이스 패키지로 게시할 수 없어요. Canvas2D, WebGL2, WebGPU 중 하나 이상을 켜 주세요.",
        ),
      );
    }
    if (backend === "webgpu" && compatibility.webgpu !== true) {
      throw new Error(
        translate(
          "market.authority.webgpuBackendDisabled",
          "WebGPU 백엔드 엔진 노드를 쓰려면 호환성에서 WebGPU를 켜 주세요.",
        ),
      );
    }
    if (backend === "webgl2" && compatibility.webgl2 !== true) {
      throw new Error(
        translate(
          "market.authority.webgl2BackendDisabled",
          "WebGL2 백엔드 엔진 노드를 쓰려면 호환성에서 WebGL2를 켜 주세요.",
        ),
      );
    }
    if (backend === "canvas2d" && compatibility.canvas2d !== true) {
      throw new Error(
        translate(
          "market.authority.canvas2dBackendDisabled",
          "Canvas2D 백엔드 엔진 노드를 쓰려면 호환성에서 Canvas2D를 켜 주세요.",
        ),
      );
    }
  }
}
