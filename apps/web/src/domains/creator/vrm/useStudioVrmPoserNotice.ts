/**
 * Studio VRM poser notice slice — a single non-blocking notice banner shared by the
 * poser runtime slices. Replaces the blocking `alert()` calls that used to interrupt
 * pose library, share, and runtime flows.
 */
import {
  useCallback,
  useState,
} from "react";

import type { StudioVrmPoserInitialHost } from "./StudioVrmPoserHost";

export type StudioVrmPoserNoticeVariant = "success" | "error" | "info";

export interface StudioVrmPoserNotice {
  readonly message: string;
  readonly variant: StudioVrmPoserNoticeVariant;
}

export type StudioVrmPoserNotify = (
  message: string,
  variant?: StudioVrmPoserNoticeVariant,
) => void;

export function useStudioVrmPoserNotice(h: StudioVrmPoserInitialHost) {
  const [notice, setNotice] = useState<StudioVrmPoserNotice | null>(null);

  const notify = useCallback<StudioVrmPoserNotify>((message, variant = "info") => {
    setNotice({ message, variant });
  }, []);

  const dismissNotice = useCallback(() => {
    setNotice(null);
  }, []);

  /** 자세가 또 바뀌면 지난 안내는 맞지 않는다. 오류 알림은 사용자가 닫을 때까지 둔다. */
  const dismissInfoNotice = useCallback(() => {
    setNotice((current) => (current?.variant === "info" ? null : current));
  }, []);

  return Object.assign(h, {
    notice,
    notify,
    dismissNotice,
    dismissInfoNotice,
  });
}
