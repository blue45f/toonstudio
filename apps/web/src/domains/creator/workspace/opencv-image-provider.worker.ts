import { installStudioOpenCvImageWorkerHost } from "./opencv-image-worker-host";

import type { StudioOpenCvImageWorkerHostScope } from "./opencv-image-worker-host";

installStudioOpenCvImageWorkerHost(
  globalThis as unknown as StudioOpenCvImageWorkerHostScope,
);
