import { useLayoutEffect, useMemo, useRef, useState } from "react";

/** 원고 소재의 이용 허락과 외부 서비스로 보내는 권한은 구분한다. 파일이나 전송처가 바뀌면 다시 확인한다. */
export function useStudioAi3dArtworkReview(file: File | null, requestId: string | null, destination: string) {
  const source = useMemo(() => file && { file, requestId }, [file, requestId]);
  const target = useMemo(() => source && { source, destination }, [source, destination]);
  const [loaded, setLoaded] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const active = useRef<typeof target>(null);
  useLayoutEffect(() => { setLoaded(false); }, [source]);
  useLayoutEffect(() => {
    setConfirmed(false);
    return () => { active.current = null; };
  }, [target]);

  function confirm(checked: boolean) {
    active.current = loaded && checked ? target : null;
    setConfirmed(Boolean(active.current));
  }
  return {
    loaded, confirmed, confirm,
    onLoad: () => setLoaded(true),
    onError: () => { setLoaded(false); confirm(false); },
    // 인코딩을 기다리는 도중 선택이 바뀐 경우에도 이전 대상에 대한 확인만 유효하다.
    canSubmit: () => !target || active.current === target,
  };
}
