import { redirect } from "next/navigation";
import { loadContext } from "@/lib/data/context";
import { BottomNav } from "@/components/shell/bottom-nav";

/**
 * The signed-in shell.
 *
 * Every page under this layout can assume a household exists; anyone without
 * one is sent to onboarding here rather than each page handling the empty case.
 */
export default async function AppLayout({ children }: LayoutProps<"/">) {
  const context = await loadContext();
  if (!context) redirect("/onboarding");

  return (
    <div className="flex min-h-dvh flex-col">
      <div className="mx-auto w-full max-w-lg flex-1 pb-6">{children}</div>
      <BottomNav />
    </div>
  );
}
