import Link from "next/link";
import { AppHeader } from "@/components/app-header";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="flex h-full flex-col">
      <AppHeader />
      <main className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
        <div className="max-w-md space-y-1.5">
          <h1 className="text-lg font-semibold">Page not found</h1>
          <p className="text-muted-foreground">There is nothing at this address. It may have been typed wrongly, or the link is out of date.</p>
        </div>
        <Link href="/" className={buttonVariants()}>
          Back to projects
        </Link>
      </main>
    </div>
  );
}
