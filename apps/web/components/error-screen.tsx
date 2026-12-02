"use client";

import { RotateCcw, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { Button, buttonVariants } from "@/components/ui/button";

/** What a thrown value says about itself; a Client Component can throw anything, not only an Error. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  if (typeof error === "string") return error;
  return "";
}

/** Shown by the error boundaries (app/error.tsx, app/studio/[id]/error.tsx) in place of a page that crashed. */
export function ErrorScreen({ error, retry, title, children, extra }: { error: unknown; retry: () => void; title: string; children: React.ReactNode; extra?: React.ReactNode }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const message = errorMessage(error);
  return (
    <main role="alert" className="flex h-full flex-col items-center justify-center gap-4 overflow-y-auto p-6 text-center">
      <TriangleAlert className="size-8 text-destructive" />
      <div className="max-w-md space-y-1.5">
        <h1 className="text-lg font-semibold">{title}</h1>
        <div className="text-muted-foreground">{children}</div>
      </div>
      <div className="flex items-center gap-2">
        <Button onClick={() => retry()}>
          <RotateCcw />
          Try again
        </Button>
        <Link href="/" className={buttonVariants({ variant: "outline" })}>
          Back to projects
        </Link>
      </div>
      {extra}
      {message ? (
        <details className="max-w-xl text-left text-xs text-muted-foreground">
          <summary className="cursor-pointer text-center">Technical details</summary>
          <pre className="mt-2 max-h-40 overflow-auto rounded-md border bg-muted/40 p-3 whitespace-pre-wrap">{message}</pre>
        </details>
      ) : null}
    </main>
  );
}
