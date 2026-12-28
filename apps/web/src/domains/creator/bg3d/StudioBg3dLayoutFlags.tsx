import type { ReactNode } from "react";

import {
  Bg3dLayoutFlagsContext,
  useBg3dLayoutFlag,
  type Bg3dLayoutFlagName,
  type RegisterBg3dLayoutFlag,
} from "./studio-bg3d-layout-flags";

export function StudioBg3dLayoutFlagsProvider({
  register,
  children,
}: {
  readonly register: RegisterBg3dLayoutFlag;
  readonly children: ReactNode;
}) {
  return (
    <Bg3dLayoutFlagsContext.Provider value={register}>
      {children}
    </Bg3dLayoutFlagsContext.Provider>
  );
}

export function Bg3dLayoutFlag({ flag }: { readonly flag: Bg3dLayoutFlagName }) {
  useBg3dLayoutFlag(flag, true);
  return null;
}
