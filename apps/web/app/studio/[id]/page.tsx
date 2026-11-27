"use client";

import { useParams } from "next/navigation";
import { Studio } from "@/features/editor/Studio";

export default function StudioPage() {
  const params = useParams<{ id: string }>();
  return <Studio key={params.id} projectId={params.id} />;
}
