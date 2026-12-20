import { useEffect, useRef, useState } from "react";

export function useLocalStoryCutEdit(scope: string, disabled: boolean) {
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => () => {
    request.current?.abort();
    request.current = null;
  }, [scope, disabled]);
  useEffect(() => { setBusy(false); }, [scope, disabled]);

  const run = (operation: (signal: AbortSignal) => unknown) => {
    if (disabled || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const clear = () => {
      if (request.current !== controller) return;
      request.current = null;
      setBusy(false);
    };
    try {
      const result = operation(controller.signal);
      if (result && typeof (result as Promise<unknown>).then === "function") {
        setBusy(true);
        void (result as Promise<unknown>).then(clear, clear);
      } else clear();
    } catch (cause) {
      clear();
      throw cause;
    }
  };
  const cancel = () => {
    request.current?.abort();
    request.current = null;
    setBusy(false);
  };
  return { busy, run, cancel };
}
