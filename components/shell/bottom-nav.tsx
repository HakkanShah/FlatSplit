"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, MessageSquare, Receipt, Scale, Sun } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Bottom navigation.
 *
 * At the bottom because this is a phone app used one-handed, usually while
 * standing in a kitchen. Five destinations is the ceiling for a thumb-width
 * target row: Statement lives inside Month and Balances, and Settings is
 * reached from the header rather than spending a slot on a screen people open
 * once a month.
 */

const LINKS = [
  { href: "/", label: "Today", icon: Sun },
  { href: "/chat", label: "Assistant", icon: MessageSquare },
  { href: "/month", label: "Month", icon: CalendarDays },
  { href: "/bills", label: "Bills", icon: Receipt },
  { href: "/balances", label: "Balances", icon: Scale },
] as const;

export function BottomNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Main"
      className="sticky bottom-0 z-40 border-t bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80"
      // Clear of the iOS home indicator without hardcoding a magic number.
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <ul className="mx-auto flex max-w-lg items-stretch">
        {LINKS.map(({ href, label, icon: Icon }) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);

          return (
            <li key={href} className="flex-1">
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "tap flex h-full flex-col items-center justify-center gap-1 px-1 py-2 text-[0.6875rem] font-medium transition-colors",
                  active ? "text-primary" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon
                  className="size-5"
                  strokeWidth={active ? 2.25 : 1.75}
                  aria-hidden="true"
                />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
