import { useEffect, useRef, useState } from "react";

import { extractPalette } from "../../studio-color-palette";
import {
  normalizeReferenceColor,
  REFERENCE_PALETTE_MAX_REGIONS,
  validateReferencePaletteFile,
  type ReferencePaletteError,
} from "./studio-reference-palette";

interface ReferenceImage {
  readonly src: string;
  readonly name: string;
  readonly file: File;
}

/** 파일 교체·재시도·언마운트 뒤 오래된 결과를 버리고 객체 URL을 반환한다. */
export function useReferencePaletteImage() {
  const [image, setImage] = useState<ReferenceImage | null>(null);
  const [colors, setColors] = useState<readonly string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReferencePaletteError | "extractFailed" | null>(null);
  const requestRef = useRef(0);
  const objectUrlRef = useRef<string | null>(null);

  useEffect(() => () => {
    requestRef.current += 1;
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    objectUrlRef.current = null;
  }, []);

  async function extract(src: string) {
    const request = ++requestRef.current;
    setBusy(true);
    setError(null);
    setColors([]);
    try {
      const result = await extractPalette(src, REFERENCE_PALETTE_MAX_REGIONS);
      if (request !== requestRef.current) return;
      setColors([...new Set(result.map(normalizeReferenceColor).filter((value): value is string => value !== null))]);
    } catch {
      if (request === requestRef.current) setError("extractFailed");
    } finally {
      if (request === requestRef.current) setBusy(false);
    }
  }

  function selectFile(file: File | undefined) {
    if (!file) return;
    const invalid = validateReferencePaletteFile(file);
    if (invalid) { setError(invalid); return; }
    let src: string;
    try { src = URL.createObjectURL(file); }
    catch { setError("extractFailed"); return; }
    requestRef.current += 1;
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    objectUrlRef.current = src;
    setImage({ src, name: file.name, file });
    void extract(src);
  }

  function reset() {
    requestRef.current += 1;
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    objectUrlRef.current = null;
    setImage(null);
    setColors([]);
    setBusy(false);
    setError(null);
  }

  return { image, colors, busy, error, selectFile, reset, retry: () => image && void extract(image.src) };
}
