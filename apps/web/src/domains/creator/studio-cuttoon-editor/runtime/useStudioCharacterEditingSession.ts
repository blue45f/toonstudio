import { useCallback, useEffect, useState } from "react";

export function useStudioCharacterEditingSession() {
  const [poserVrmOpen, setPoserVrmOpen] = useState(false);
  // 캐릭터 작업실과 관절 편집기는 같은 VRM 원본을 편집한다.
  const [characterShaperOpen, setCharacterShaperOpen] = useState(false);
  const [poserInitialDataUrl, setPoserInitialDataUrl] = useState<string | undefined>(undefined);
  const [poserInitialElementId, setPoserInitialElementId] = useState<string | undefined>(undefined);
  // 보관함에서 고른 소품은 처음 열 때 한 번만 전달한다.
  const [poserSeedPropId, setPoserSeedPropId] = useState<string | null>(null);

  const clearTarget = useCallback(() => {
    setPoserInitialDataUrl(undefined);
    setPoserInitialElementId(undefined);
    setPoserSeedPropId(null);
  }, []);

  // 두 창 사이를 이동할 때는 원본을 유지하고, 둘 다 닫힌 뒤에만 연결을 해제한다.
  useEffect(() => {
    if (!characterShaperOpen && !poserVrmOpen) clearTarget();
  }, [characterShaperOpen, poserVrmOpen, clearTarget]);

  const openCharacterShaperFromMenu = useCallback(() => {
    clearTarget();
    setCharacterShaperOpen(true);
  }, [clearTarget]);

  return {
    poserVrmOpen, setPoserVrmOpen, characterShaperOpen, setCharacterShaperOpen,
    poserInitialDataUrl, setPoserInitialDataUrl, poserInitialElementId, setPoserInitialElementId,
    poserSeedPropId, setPoserSeedPropId, openCharacterShaperFromMenu,
  };
}
