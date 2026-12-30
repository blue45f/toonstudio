import { useEffect, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import {
  readStudioLocalDatabaseReadyGeneration, subscribeStudioLocalDatabaseReady,
  type StudioLocalDatabaseReadyGeneration,
} from "../workspace/local-database-readiness";

/** 안내만을 위해 DB를 열거나 이전 자료를 현재 계정으로 복사하지 않는다. */
export function StudioBg3dLibraryAccountNotice() {
  const bt = useBilingual("StudioBg3dLibraryAccountNotice");
  const [present, setPresent] = useState(false);
  useEffect(() => {
    let active = true;
    const inspect = (generation: StudioLocalDatabaseReadyGeneration) => {
      void import("./studio-bg3d-libraries-sqlite-opfs-authority")
        .then(module => active && generation.isCurrent() && module.hasUnassignedStudioBg3dAssets(generation))
        .then(found => { if (active && generation.isCurrent()) setPresent(found); })
        .catch(() => { if (active && generation.isCurrent()) setPresent(false); });
    };
    const unsubscribe = subscribeStudioLocalDatabaseReady(inspect);
    const ready = readStudioLocalDatabaseReadyGeneration();
    if (ready) inspect(ready);
    return () => { active = false; unsubscribe(); };
  }, []);
  if (!present) return null;
  return <p className="my-2 rounded-lg bg-card px-3 py-2 text-xs leading-relaxed text-fg [word-break:keep-all]">
    {bt("이 기기에 계정 구분 전에 저장한 3D 자료가 있어요. 원본은 그대로 보관하고 있어요. 내 자료를 이 계정에서 쓰려면 원본 파일을 다시 가져오세요.",
      "This device has 3D assets saved before libraries were separated by account. They’re preserved. Import your original files to use them in this account.")}
  </p>;
}
