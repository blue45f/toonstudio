import { afterEach, describe, expect, it } from "vitest";

import { Studio3dGenerationService } from "./studio-3d-generation.service";
import { MESHY_3D_PROVIDER_ID, type Meshy3dFetch } from "./studio-meshy-provider";
import { TRIPO_3D_PROVIDER_ID } from "./studio-tripo3d-provider";
import { VARCO_3D_PROVIDER_ID } from "./studio-varco3d-provider";

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
});

function createValidGlbBytes(): Uint8Array {
  const buffer = new ArrayBuffer(28);
  const view = new DataView(buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, 28, true);
  view.setUint32(12, 8, true);
  view.setUint32(16, 0x4e4f534a, true);
  const bytes = new Uint8Array(buffer);
  bytes.set(new TextEncoder().encode('{"a":1} '), 20);
  return bytes;
}

function makeMeshyMockFetch(glbBytes: Uint8Array, capturedAuth: string[]): Meshy3dFetch {
  return async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const auth = new Headers(init?.headers).get("authorization");
    if (auth) capturedAuth.push(auth);
    if (url.endsWith("/openapi/v2/text-to-3d") && init?.method === "POST") {
      return new Response(JSON.stringify({ result: "svc-meshy-job-1" }), { status: 200 });
    }
    if (url.endsWith("/openapi/v2/text-to-3d/svc-meshy-job-1") && init?.method === "GET") {
      return new Response(
        JSON.stringify({
          id: "svc-meshy-job-1",
          status: "SUCCEEDED",
          progress: 100,
          model_urls: { glb: "https://assets.meshy.ai/models/svc-meshy-job-1.glb" },
        }),
        { status: 200 },
      );
    }
    if (url === "https://assets.meshy.ai/models/svc-meshy-job-1.glb") {
      return new Response(new Uint8Array(glbBytes), { status: 200, headers: { "Content-Type": "model/gltf-binary" } });
    }
    if (url.endsWith("/openapi/v2/text-to-3d/svc-meshy-job-1") && init?.method === "DELETE") {
      return new Response(null, { status: 204 });
    }
    return new Response("Not Found", { status: 404 });
  };
}

describe("Studio3dGenerationService Meshy integration", () => {
  it("exposes meshy-3d in supportedProviders and executes full BYOK lifecycle", async () => {
    delete process.env.DATABASE_URL;
    process.env.NODE_ENV = "test";
    process.env.STUDIO_3D_JOB_SECRET = "service-test-secret-for-meshy-byok-1234";
    const glbBytes = createValidGlbBytes();
    const capturedAuth: string[] = [];

    const service = new Studio3dGenerationService();
    service.setMeshy3dFetchForTesting(makeMeshyMockFetch(glbBytes, capturedAuth));

    expect(service.status().supportedProviders).toEqual([
      "hyper3d-rodin",
      VARCO_3D_PROVIDER_ID,
      TRIPO_3D_PROVIDER_ID,
      MESHY_3D_PROVIDER_ID,
    ]);

    const created = await service.create(
      "user-meshy-byok",
      "idem-meshy-byok-1",
      {
        mode: "text-to-3d",
        prompt: "traditional Korean celadon teapot",
        transport: "byok",
        options: { provider: MESHY_3D_PROVIDER_ID },
      },
      "meshy:user-byok-fixture",
    );
    expect(created.request.provider).toBe(MESHY_3D_PROVIDER_ID);
    expect(created.request.transport).toBe("byok");
    expect(created.state).toBe("generating-geometry");

    const ready = await service.advance("user-meshy-byok", created.id, "meshy:user-byok-fixture");
    expect(ready.state).toBe("ready");
    expect(ready.artifactRevision?.byteLength).toBe(glbBytes.byteLength);
    expect(capturedAuth[0]).toBe("Bearer user-byok-fixture");
  });

  it("supports operator-funded server transport with MESHY_API_KEY and remote cancellation", async () => {
    delete process.env.DATABASE_URL;
    delete process.env.HYPER3D_API_KEY;
    delete process.env.RODIN_API_KEY;
    delete process.env.VARCO_3D_API_KEY;
    delete process.env.OPENAPI_KEY;
    delete process.env.TRIPO_API_KEY;
    delete process.env.TRIPO_3D_API_KEY;
    process.env.NODE_ENV = "test";
    process.env.STUDIO_3D_JOB_SECRET = "service-test-secret-for-meshy-server-1234";
    process.env.MESHY_API_KEY = "server-meshy-fixture";

    const glbBytes = createValidGlbBytes();
    const capturedAuth: string[] = [];
    const service = new Studio3dGenerationService();
    service.setMeshy3dFetchForTesting(makeMeshyMockFetch(glbBytes, capturedAuth));

    expect(service.status().configured).toBe(true);

    const created = await service.create("user-meshy-srv", "idem-meshy-srv-1", {
      mode: "text-to-3d",
      prompt: "wooden bench",
      transport: "server",
      options: { provider: MESHY_3D_PROVIDER_ID },
    });
    expect(created.request.provider).toBe(MESHY_3D_PROVIDER_ID);
    expect(created.request.transport).toBe("server");
    expect(capturedAuth[0]).toBe("Bearer server-meshy-fixture");

    const cancelled = await service.cancel("user-meshy-srv", created.id);
    expect(cancelled.state).toBe("cancelled");
  });
});
