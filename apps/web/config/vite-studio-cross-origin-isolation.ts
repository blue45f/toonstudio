import {
  STUDIO_CROSS_ORIGIN_ISOLATION_HEADERS,
  STUDIO_CROSS_ORIGIN_ISOLATION_WORKER_HEADERS,
  isStudioCrossOriginIsolationDocumentRequest,
  isStudioCrossOriginIsolationWorkerRequest,
} from "../src/app/studio-cross-origin-isolation";

import type { Plugin } from "vite";


export function studioCrossOriginIsolationPlugin(): Plugin {
  const applyHeaders = (
    request: {
      readonly url?: string;
      readonly method?: string;
      readonly headers: {
        readonly accept?: string;
        readonly "sec-fetch-dest"?: string;
      };
    },
    response: { setHeader(name: string, value: string): void },
  ) => {
    // The Service Worker script itself. `credentialless` matches the Studio
    // document's embedder policy: a worker may only control a client whose COEP
    // it is compatible with, and a non-isolated public page accepts it too.
    // `no-cache` keeps the field-recovery window short if a bad worker ships.
    if ((request.url ?? "").split("?")[0] === "/sw.js") {
      response.setHeader("Cache-Control", "no-cache");
      response.setHeader("Service-Worker-Allowed", "/");
      response.setHeader("Cross-Origin-Embedder-Policy", "credentialless");
    }
    if (isStudioCrossOriginIsolationWorkerRequest({
      url: request.url,
      method: request.method,
      accept: request.headers.accept,
      secFetchDest: request.headers["sec-fetch-dest"],
    })) {
      for (const [name, value] of Object.entries(
        STUDIO_CROSS_ORIGIN_ISOLATION_WORKER_HEADERS,
      )) {
        response.setHeader(name, value);
      }
    }
    if (
      !isStudioCrossOriginIsolationDocumentRequest({
        url: request.url,
        method: request.method,
        accept: request.headers.accept,
        secFetchDest: request.headers["sec-fetch-dest"],
      })
    ) {
      return;
    }
    for (const [name, value] of Object.entries(STUDIO_CROSS_ORIGIN_ISOLATION_HEADERS)) {
      response.setHeader(name, value);
    }
  };

  return {
    name: "toonstudio-studio-cross-origin-isolation",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        applyHeaders(request, response);
        next();
      });
    },
    configurePreviewServer(server) {
      server.middlewares.use((request, response, next) => {
        applyHeaders(request, response);
        next();
      });
    },
  };
}
