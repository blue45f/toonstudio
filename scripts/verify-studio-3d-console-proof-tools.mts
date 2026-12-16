

/**
 * Exercises the first Magic Layer production boundary end to end. The live Three camera starts at
 * the unadjusted 320x180 viewport state and the shipped capture-frame wrapper applies the crop.
 * Its RGBA result then crosses the shipped LT Worker and exact shipped DOM PNG encoder before the
 * decoded silhouette is compared with Babylon's adjusted-camera object-ID mask.
 */
export type ProductionLtColorLayer = {
  readonly data: Uint8ClampedArray;
  readonly height: number;
  readonly role: "color";
  readonly width: number;
};

export function createProofTools({ ltWorkerUrl, ltWorkerProtocolVersion }: { ltWorkerUrl: string; ltWorkerProtocolVersion: number }) {
  type AlignmentStats = {
    readonly bbox: {
      readonly maxX: number;
      readonly maxY: number;
      readonly minX: number;
      readonly minY: number;
    };
    readonly centroidX: number;
    readonly centroidY: number;
    readonly count: number;
    readonly directionX: number;
    readonly directionY: number;
  };
  type BinaryTransform = "direct" | "flip-x" | "flip-y" | "rotate-180";
  const absentOwnData = Symbol("absent-own-data");

  function ownDataValue(
    value: unknown,
    key: string,
  ): unknown | typeof absentOwnData {
    if ((typeof value !== "object" && typeof value !== "function") || value === null) {
      return absentOwnData;
    }
    try {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return descriptor && "value" in descriptor
        ? descriptor.value
        : absentOwnData;
    } catch {
      return absentOwnData;
    }
  }

  function boundedOwnString(
    value: unknown | typeof absentOwnData,
    maximumLength: number,
    fallback: string,
  ): string {
    return typeof value === "string" ? value.slice(0, maximumLength) : fallback;
  }

  function safeDisplayValue(
    value: unknown,
    key: "message" | "name",
  ): unknown | typeof absentOwnData {
    if ((typeof value !== "object" && typeof value !== "function") || value === null) {
      return absentOwnData;
    }
    try {
      return Reflect.get(value, key);
    } catch {
      return absentOwnData;
    }
  }

  function boundedReceiptString(
    value: unknown | typeof absentOwnData,
    maximumLength: number,
    fallback: string,
  ): string {
    return boundedOwnString(value, maximumLength, fallback)
      .replace(/[^a-z0-9-]/giu, "?");
  }

  function atomicAttemptsReceipt(value: unknown): string {
    const attemptsValue = ownDataValue(value, "attempts");
    if (attemptsValue === absentOwnData) return "";
    try {
      if (!Array.isArray(attemptsValue)) return "";
      const lengthValue = ownDataValue(attemptsValue, "length");
      if (
        typeof lengthValue !== "number" ||
        !Number.isSafeInteger(lengthValue) ||
        lengthValue < 0
      ) {
        return "";
      }
      const receipts: string[] = [];
      const attemptCount = Math.min(lengthValue, 4);
      for (let index = 0; index < attemptCount; index += 1) {
        const attempt = ownDataValue(attemptsValue, String(index));
        const runtimeId = boundedReceiptString(
          ownDataValue(attempt, "runtimeId"),
          128,
          "unknown",
        );
        const outcome = boundedReceiptString(
          ownDataValue(attempt, "outcome"),
          32,
          "unknown",
        );
        const rawErrorCode = ownDataValue(attempt, "errorCode");
        const errorCode = typeof rawErrorCode === "string"
          ? boundedReceiptString(rawErrorCode, 64, "unknown")
          : null;
        receipts.push(JSON.stringify({ runtimeId, outcome, errorCode }));
      }
      return ` attempts=[${receipts.join(",")}]`;
    } catch {
      return "";
    }
  }

  function errorChain(cause: unknown): string {
    const seen = new Set<unknown>();
    const entries: string[] = [];
    let current: unknown = cause;
    for (let depth = 0; depth < 8 && current !== undefined; depth += 1) {
      if (seen.has(current)) {
        entries.push("[circular cause]");
        break;
      }
      seen.add(current);
      if (typeof current !== "object" || current === null) {
        try {
          entries.push(String(current).slice(0, 512));
        } catch {
          entries.push("[unprintable cause]");
        }
        break;
      }
      const name = boundedOwnString(safeDisplayValue(current, "name"), 128, "Error");
      const rawCode = ownDataValue(current, "code");
      const code = typeof rawCode === "string" ? `[${rawCode.slice(0, 128)}]` : "";
      const message = boundedOwnString(
        safeDisplayValue(current, "message"),
        512,
        "[object]",
      );
      entries.push(
        `${name}${code}: ${message}${atomicAttemptsReceipt(current)}`.slice(0, 2_048),
      );
      const nextCause = ownDataValue(current, "cause");
      if (nextCause === absentOwnData) break;
      current = nextCause;
    }
    return entries.join(" <- ").slice(0, 4_096);
  }

  function statsForMask(
    mask: Uint8Array,
    width: number,
    height: number,
    label: string,
  ): AlignmentStats {
    let count = 0;
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    let sumX = 0;
    let sumY = 0;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (mask[y * width + x] === 0) continue;
        count += 1;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
        sumX += x;
        sumY += y;
      }
    }
    if (count === 0) throw new Error(`${label} produced an empty silhouette`);
    const centroidX = sumX / count;
    const centroidY = sumY / count;
    return {
      bbox: { maxX, maxY, minX, minY },
      centroidX,
      centroidY,
      count,
      directionX: centroidX - (width - 1) / 2,
      directionY: centroidY - (height - 1) / 2,
    };
  }
  function transformedIndex(
    x: number,
    y: number,
    width: number,
    height: number,
    transform: BinaryTransform,
  ): number {
    switch (transform) {
      case "direct":
        return y * width + x;
      case "flip-x":
        return y * width + (width - x - 1);
      case "flip-y":
        return (height - y - 1) * width + x;
      case "rotate-180":
        return (height - y - 1) * width + (width - x - 1);
    }
  }
  function intersectionOverUnion(
    left: Uint8Array,
    right: Uint8Array,
    width: number,
    height: number,
    transform: BinaryTransform,
  ): number {
    let intersection = 0;
    let union = 0;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const leftSet = left[y * width + x] !== 0;
        const rightSet =
          right[transformedIndex(x, y, width, height, transform)] !== 0;
        if (leftSet && rightSet) intersection += 1;
        if (leftSet || rightSet) union += 1;
      }
    }
    return union > 0 ? intersection / union : 0;
  }
  function renderLtColorInProductionWorker(
    rgba: Uint8Array | Uint8ClampedArray,
    width: number,
    height: number,
    requestId: number,
  ): Promise<ProductionLtColorLayer> {
    return new Promise((resolve, reject) => {
      const worker = new Worker(ltWorkerUrl, {
        name: `magic-lt-production-${requestId}`,
        type: "module",
      });
      let settled = false;
      let timeout: ReturnType<typeof globalThis.setTimeout> | null = null;
      const finish = (callback: () => void) => {
        if (settled) return;
        settled = true;
        if (timeout !== null) globalThis.clearTimeout(timeout);
        worker.terminate();
        callback();
      };
      timeout = globalThis.setTimeout(() => {
        finish(() => reject(new Error("the production LT Worker timed out")));
      }, 30_000);
      worker.addEventListener("error", (event) => {
        finish(() => reject(new Error(
          `the production LT Worker failed: ${event.message || "unknown error"}`,
        )));
      });
      worker.addEventListener("messageerror", () => {
        finish(() => reject(new Error(
          "the production LT Worker response could not be cloned",
        )));
      });
      worker.addEventListener("message", (event: MessageEvent<unknown>) => {
        const message = event.data;
        if (
          typeof message !== "object" ||
          message === null ||
          Reflect.get(message, "version") !== ltWorkerProtocolVersion ||
          Reflect.get(message, "requestId") !== requestId
        ) {
          finish(() => reject(new Error(
            "the production LT Worker returned a foreign envelope",
          )));
          return;
        }
        if (Reflect.get(message, "kind") === "error") {
          finish(() => reject(new Error(
            `the production LT Worker rejected the request: ${String(
              Reflect.get(message, "code"),
            )}`,
          )));
          return;
        }
        const layers = Reflect.get(message, "layers");
        if (
          Reflect.get(message, "kind") !== "result" ||
          Reflect.get(message, "width") !== width ||
          Reflect.get(message, "height") !== height ||
          !Array.isArray(layers) ||
          layers.length !== 1
        ) {
          finish(() => reject(new Error(
            "the production LT Worker result is malformed: " + JSON.stringify({
              height: Reflect.get(message, "height"),
              kind: Reflect.get(message, "kind"),
              layerCount: Array.isArray(layers) ? layers.length : null,
              width: Reflect.get(message, "width"),
            }),
          )));
          return;
        }
        const layer = layers[0] as Record<string, unknown>;
        const dataBuffer = layer?.dataBuffer;
        if (
          layer?.role !== "color" ||
          layer?.width !== width ||
          layer?.height !== height ||
          !(dataBuffer instanceof ArrayBuffer) ||
          dataBuffer.byteLength !== width * height * 4
        ) {
          finish(() => reject(new Error(
            "the production LT Worker did not return one exact color layer",
          )));
          return;
        }
        finish(() => resolve({
          data: new Uint8ClampedArray(dataBuffer),
          height,
          role: "color",
          width,
        }));
      });

      const transferredRgba = new Uint8Array(rgba.byteLength);
      transferredRgba.set(rgba);
      const rgbaBuffer = transferredRgba.buffer;
      worker.postMessage({
        version: ltWorkerProtocolVersion,
        kind: "render",
        requestId,
        input: {
          width,
          height,
          rgbaBuffer,
        },
        settings: {
          line: {
            enabled: false,
            layerType: "raster",
            color: "#000000",
            widthPx: 1,
            strength: 0,
            accuracy: 0.5,
            scaleAwareAccuracy: true,
            exteriorOutlineStrength: 1,
            depthEnabled: false,
            depthStrength: 0,
            depthOutlineOnly: false,
            smoothing: 0,
            textureLineEnabled: false,
            textureLineStrength: 0,
            creaseAngleDegrees: 45,
            hiddenLineRemoval: true,
          },
          tone: {
            mode: "flat",
            type: "color",
            pattern: "dot",
            levels: 4,
            opacity: 1,
            frequency: 60,
            angleDegrees: 45,
          },
        },
      }, [rgbaBuffer]);
    });
  }
  async function decodePngDataUrl(
    dataUrl: string,
    width: number,
    height: number,
    label: string,
  ): Promise<Uint8ClampedArray> {
    if (!dataUrl.startsWith("data:image/png;base64,")) {
      throw new Error(`${label} is not a PNG data URL`);
    }
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.addEventListener("load", () => resolve(), { once: true });
      image.addEventListener(
        "error",
        () => reject(new Error(`${label} could not be decoded`)),
        { once: true },
      );
      image.src = dataUrl;
    });
    if (image.naturalWidth !== width || image.naturalHeight !== height) {
      throw new Error(
        `${label} decoded as ${image.naturalWidth}x${image.naturalHeight}, ` +
          `expected ${width}x${height}`,
      );
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error(`${label} has no 2D decode context`);
    context.drawImage(image, 0, 0);
    return new Uint8ClampedArray(
      context.getImageData(0, 0, width, height).data,
    );
  }
  function countAlphaDifferences(
    left: Uint8Array | Uint8ClampedArray,
    right: Uint8Array | Uint8ClampedArray,
  ): number {
    if (left.length !== right.length) return Number.POSITIVE_INFINITY;
    let differences = 0;
    for (let index = 3; index < left.length; index += 4) {
      if (left[index] !== right[index]) differences += 1;
    }
    return differences;
  }

  return { statsForMask, intersectionOverUnion, renderLtColorInProductionWorker, decodePngDataUrl,
    countAlphaDifferences, errorChain };
}
