"use client"; // Error boundaries must be Client Components

import { ErrorScreen } from "@/components/error-screen";

export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <ErrorScreen error={error} retry={retry} title="This page ran into a problem">
      <p>Something went wrong while showing this page. Your projects are stored separately and are not affected.</p>
    </ErrorScreen>
  );
}
