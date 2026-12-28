import { useEffect, useReducer } from "react";

type CameraPermission = PermissionState | "unsupported";

/** 권한 상태만 관찰한다. 영상 요청은 사용자가 동의한 추적 세션에서만 한다. */
export function useStudioVrmCameraPermission(active: boolean, notify: (state: CameraPermission) => void) {
  const [revision, recheck] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    let current = true;
    let status: PermissionStatus | undefined;
    const report = () => {
      if (current && status) notify(status.state);
    };
    const check = async () => {
      try {
        if (typeof navigator === "undefined" || !navigator.permissions?.query) {
          notify("unsupported");
          return;
        }
        const result = await navigator.permissions.query({ name: "camera" as PermissionName });
        if (!current) return;
        status = result;
        status.addEventListener?.("change", report);
        report();
      } catch {
        // 브라우저가 다른 권한 조회를 지원하더라도 카메라 항목은 거절할 수 있다.
        if (current) notify("unsupported");
      }
    };
    void check();
    return () => {
      current = false;
      status?.removeEventListener?.("change", report);
    };
  }, [active, notify, revision]);
  return recheck;
}
