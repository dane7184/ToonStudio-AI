"use client"; // Error boundaries must be Client Components

import { useEffect } from "react";
import "./globals.css";

// Replaces the root layout when the layout itself (or its providers) fails, so it brings its own
// <html> and <body> and uses nothing from the providers.
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <html lang="en" className="dark h-full antialiased">
      <body className="h-full">
        <title>ToonStudio AI</title>
        <main role="alert" className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
          <div className="max-w-md space-y-1.5">
            <h1 className="text-lg font-semibold">ToonStudio could not start</h1>
            <p className="text-muted-foreground">Something went wrong while loading the app. Your projects are stored separately and are not affected.</p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => retry()} className="h-8 rounded-lg bg-primary px-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/80">
              Try again
            </button>
            <button type="button" onClick={() => window.location.reload()} className="h-8 rounded-lg border px-2.5 text-sm font-medium hover:bg-muted">
              Reload the app
            </button>
          </div>
        </main>
      </body>
    </html>
  );
}
