import { studioCrossOriginIsolationPlugin } from "../../apps/web/config/vite-studio-cross-origin-isolation";

import type { InlineConfig } from "vite";


/** Keep this verifier offline while serving the same document/worker isolation
 * headers as the shipped Studio. The full Vite config also configures API proxies. */
export function companionStaticPreviewOptions(port: number): InlineConfig {
  return {
    configFile: false,
    plugins: [studioCrossOriginIsolationPlugin()],
    preview: { host: "127.0.0.1", port, strictPort: true },
  };
}
