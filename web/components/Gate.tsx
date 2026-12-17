import type { ReactNode } from "react";
import { authorStore } from "@/lib/sqlite/server";

export default async function Gate({ children }: { children: ReactNode }) {
  await authorStore();
  return <>{children}</>;
}
