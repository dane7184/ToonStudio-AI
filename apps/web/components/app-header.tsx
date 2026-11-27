"use client";

import { Clapperboard, Film, FolderOpen, LayoutGrid, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/", label: "Projects", icon: LayoutGrid },
  { href: "/assets", label: "Asset library", icon: FolderOpen },
  { href: "/exports", label: "Exports", icon: Film },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function AppHeader({ children }: { children?: React.ReactNode }) {
  const pathname = usePathname();
  return (
    <header className="flex h-12 shrink-0 items-center gap-6 border-b bg-sidebar px-4">
      <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
        <span className="flex size-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
          <Clapperboard className="size-4" />
        </span>
        ToonStudio AI
      </Link>
      <nav className="flex items-center gap-1">
        {NAV.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-md px-2.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
              pathname === href && "bg-accent text-accent-foreground",
            )}
          >
            <Icon className="size-4" />
            {label}
          </Link>
        ))}
      </nav>
      <div className="ml-auto flex items-center gap-2">{children}</div>
    </header>
  );
}
