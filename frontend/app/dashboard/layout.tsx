import { ReactNode } from "react";
import Sidebar from "@/components/shell/Sidebar";
import { DrawerProvider } from "@/components/shell/DrawerContext";
import CommandPalette from "@/components/shell/CommandPalette";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <DrawerProvider>
      <div className="flex min-h-screen">
        <Sidebar />
        <div className="flex-1 min-w-0 flex flex-col">{children}</div>
      </div>
      <CommandPalette />
    </DrawerProvider>
  );
}
