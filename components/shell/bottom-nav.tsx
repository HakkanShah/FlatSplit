"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, MessageSquare, Receipt, Scale, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Bottom navigation.
 *
 * At the bottom because this is a phone app used one-handed, usually standing
 * in a kitchen. Glass rather than a solid bar, so content visibly passes
 * underneath and the bar reads as floating above the desk rather than as the
 * page ending.
 *
 * The active destination gets a raised enamel tile -- the same material as the
 * primary button -- so "where am I" is answered by a physical highlight rather
 * than by a colour change alone. That also keeps it legible for anyone who
 * cannot separate the active blue from the inactive grey.
 */

const LINKS = [
  { href: "/", label: "Today", icon: Sun },
  { href: "/chat", label: "Ask", icon: MessageSquare },
  { href: "/month", label: "Month", icon: CalendarDays },
  { href: "/bills", label: "Bills", icon: Receipt },
  { href: "/balances", label: "Balance", icon: Scale },
] as const;

export function BottomNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Main"
      className="dock tray rounded-t-2xl border-x-0 border-b-0"
    >
      <ul className="mx-auto flex h-[var(--nav-h)] max-w-lg items-stretch gap-1 px-2 py-1.5">
        {LINKS.map(({ href, label, icon: Icon }) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);

          return (
            <li key={href} className="flex-1">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "tap flex h-full flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-[0.6875rem] font-semibold transition-colors",
                  active
                    ? "enamel"
                    : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                )}
              >
                <Icon className="size-[1.15rem]" strokeWidth={active ? 2.4 : 1.9} aria-hidden="true" />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
