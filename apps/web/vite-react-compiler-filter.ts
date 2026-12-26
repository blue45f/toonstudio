import path from "node:path";
import { fileURLToPath } from "node:url";

import babel from "@rolldown/plugin-babel";
import { reactCompilerPreset } from "@vitejs/plugin-react";

import type { Plugin, ResolvedConfig } from "vite";

type WebReactCompilerPlugin = Awaited<ReturnType<typeof babel>> & Pick<Plugin, "configResolved">;

export interface WebReactCompilerPluginOptions {
  /** 프로덕션 빌드에서는 소스맵 생성을 꺼 Babel 직렬화·힙 점유를 줄인다. */
  readonly sourceMap?: boolean;
  /** 구조 복제 가능한 디스크 프리셋으로 워커 스레드 병렬 변환을 켠다. */
  readonly parallel?: boolean | number;
}

const reactCompilerBabelPresetPath = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "vite-react-compiler-babel-preset.cjs",
);

const NON_JSX_SCRIPT_RE = /\.(?:[cm]?[jt]s)(?:$|\?)/u;
const NON_JSX_REACT_COMPILER_CODE_RE =
  /from\s+['"]react(?:\/[^'"]*)?['"]|require\(\s*['"]react(?:\/[^'"]*)?['"]\s*\)|['"]use memo['"]|\bReact\.(?:createElement|memo|forwardRef)\b|\b(?:jsx|jsxs)\s*\(|\bfunction\s+use[A-Z][A-Za-z0-9_]*\b|(?<!\.)\buse[A-Z][A-Za-z0-9_]*\s*\(/u;

function createTsxSafeReactCompilerPreset() {
  const base = reactCompilerPreset();
  const baseOptions = Array.isArray(base.preset) && base.preset[1] && typeof base.preset[1] === "object"
    ? (base.preset[1] as Record<string, unknown>)
    : {};
  return {
    ...base,
    preset: [reactCompilerBabelPresetPath, baseOptions] as unknown as typeof base.preset,
  };
}

/** 사용자 제외 규칙은 Babel 기본값을 덮어쓰므로 의존성과 가상 런타임 제외도 함께 보존한다. */
export const WEB_REACT_COMPILER_EXCLUDE = [
  /[/\\]node_modules[/\\]|^\0rolldown\/runtime\.js$/u,
  /programmatic-reload(?:-hmr)?\.ts(?:\?.*)?$/u,
];

function optimizedDependencyExclude(cacheDir: string): RegExp {
  const cachePath = cacheDir.replace(/\\/gu, "/").replace(/\/+$/u, "");
  const escaped = cachePath.split("/")
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"))
    .join("[/\\\\]");
  // deps・환경별 deps_*・임시 deps_temp_*만 제외해 cacheDir 아래의 앱 소스도 보존한다.
  return new RegExp(`^(?:[/\\\\]@fs[/\\\\]?)?${escaped}[/\\\\]deps(?:_[^/\\\\?]*)?(?:[/\\\\]|$)`, "u");
}

/** 실제 resolved cacheDir를 Babel의 선행 필터와 환경별 옵션에 함께 반영한다. */
export async function createWebReactCompilerPlugin(options: WebReactCompilerPluginOptions = {}) {
  const exclude = [...WEB_REACT_COMPILER_EXCLUDE];
  const plugin: WebReactCompilerPlugin = await babel({
    presets: [createTsxSafeReactCompilerPreset()],
    exclude,
    sourceMap: options.sourceMap ?? true,
    parallel: options.parallel ?? false,
  });
  const original = plugin.configResolved;
  const originalHandler = typeof original === "function" ? original : original?.handler;
  const wrapped = function (
    this: ThisParameterType<NonNullable<typeof originalHandler>>,
    config: ResolvedConfig,
  ) {
    exclude.splice(WEB_REACT_COMPILER_EXCLUDE.length, exclude.length, optimizedDependencyExclude(config.cacheDir));
    return originalHandler?.call(this, config);
  };
  plugin.configResolved = original && typeof original === "object"
    ? { ...original, handler: wrapped }
    : wrapped;

  const transformHook = plugin.transform;
  if (transformHook && typeof transformHook === "object" && typeof transformHook.handler === "function") {
    const originalTransform = transformHook.handler;
    transformHook.handler = function (code, id, opts) {
      if (NON_JSX_SCRIPT_RE.test(id) && !NON_JSX_REACT_COMPILER_CODE_RE.test(code)) {
        return undefined;
      }
      return originalTransform.call(this, code, id, opts);
    };
  }
  return plugin;
}
