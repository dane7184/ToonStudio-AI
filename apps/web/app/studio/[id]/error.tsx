"use client"; // Error boundaries must be Client Components

import { useParams } from "next/navigation";
import { ErrorScreen } from "@/components/error-screen";
import { RestoreAfterCrash } from "@/features/backup/RestoreAfterCrash";

// A crash anywhere in the studio (stage, timeline, panels) lands here instead of a blank page.
// The studio stores unsaved changes when it closes, which includes closing because of an error.
export default function StudioError({ error, retry }: { error: unknown; retry: () => void }) {
  const params = useParams<{ id: string }>();
  return (
    <ErrorScreen error={error} retry={retry} title="The editor ran into a problem" extra={params.id ? <RestoreAfterCrash projectId={params.id} onRestored={retry} /> : null}>
      <p>The editor had to close. It saves as you work and stores the latest changes when it closes, so opening the project again should bring you back to where you were.</p>
    </ErrorScreen>
  );
}
