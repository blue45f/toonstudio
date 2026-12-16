import { BrowserRouter } from "react-router-dom";

import { AdminConsoleRouter } from "../AdminConsoleRouter";

export function AdminConsoleMount() {
  return (
    <BrowserRouter>
      <AdminConsoleRouter />
    </BrowserRouter>
  );
}
