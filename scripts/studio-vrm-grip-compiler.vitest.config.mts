import { defineConfig, mergeConfig } from "vitest/config";

import { createWebReactCompilerPlugin } from "../apps/web/vite-react-compiler-filter";
import base from "../vitest.config";

// 손 자세를 기다리는 훅에 실제 웹 빌드의 React Compiler를 적용해 두 렌더 루트 사이의 캡처 순서를 검사한다.
export default defineConfig(async () => {
  const compiler = await createWebReactCompilerPlugin();
  const transform = compiler.transform;
  if (!transform || typeof transform === "function") {
    throw new Error("웹 빌드의 React Compiler 변환 필터를 확인할 수 없습니다.");
  }
  return mergeConfig(base, {
    plugins: [{
      ...compiler,
      transform: {
        ...transform,
        filter: { ...transform.filter, id: { include: /\/use-studio-vrm-grip-intent\.ts$/u } },
      },
    }],
  });
});
