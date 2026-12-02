"use client";

import { useQuery } from "@tanstack/react-query";
import { ServerOff } from "lucide-react";
import { AppHeader } from "@/components/app-header";
import { ExportList } from "@/features/export/ExportList";
import { backendAvailable } from "@/services/api";

export default function ExportsPage() {
  const online = useQuery({ queryKey: ["backend"], queryFn: () => backendAvailable(true), staleTime: 10_000 });
  return (
    <div className="flex h-full flex-col">
      <AppHeader />
      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-4xl px-6 py-6">
          <h1 className="mb-1 text-lg font-semibold">Exports</h1>
          <p className="mb-5 text-muted-foreground">Videos rendered on this computer, newest first. The files are in the data/exports folder; deleting a project keeps its exported videos.</p>
          {online.isLoading ? null : online.data ? (
            <ExportList showProject />
          ) : (
            <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-6 text-center">
              <ServerOff className="size-6 text-muted-foreground" />
              <p className="font-medium">The local server is not running</p>
              <p className="text-muted-foreground">Videos are rendered and kept by the local server. Start ToonStudio with scripts/start, then reload this page.</p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
