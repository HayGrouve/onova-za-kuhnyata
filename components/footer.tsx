"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Authenticated } from "convex/react";
import { InstallPwaButton } from "./install-pwa-button";
import { PRIVACY_URL, TERMS_URL } from "@/lib/legal";

const links = [
  { href: "/about", label: "За кухнята" },
  // On the hub's shared legal pages, Кухнята's own sections
  { href: PRIVACY_URL, label: "Поверителност" },
  { href: TERMS_URL, label: "Условия" },
];

export function Footer() {
  const pathname = usePathname();
  // Cook mode is a full-screen view; a footer below it only invites stray scrolling
  if (pathname?.endsWith("/cook")) return null;
  return (
    <footer className="border-t bg-background">
      <div className="container mx-auto px-4 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-muted-foreground">
        <div className="flex flex-col items-center gap-1 sm:items-start">
          <p>&copy; {new Date().getFullYear()} Онова за кухнята</p>
          {/* The way back to the hub with the other онова за apps */}
          <a
            href="https://onovaza.com/"
            className="-mx-1 inline-flex min-h-8 items-center touch:min-h-11 rounded-sm px-1 underline decoration-muted-foreground/40 underline-offset-4 transition-colors hover:text-foreground hover:decoration-foreground/60 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            Още онова за… на onovaza.com
          </a>
        </div>
        {/* Wraps on narrow phones instead of running off the edge */}
        <nav className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
          {links.map(({ href, label }) => (
            <Link
              key={href}
              href={href}
              className="inline-flex items-center transition-colors hover:text-foreground touch:min-h-11"
            >
              {label}
            </Link>
          ))}
          {/* Your page and, later, your data; the account itself lives in the Акаунт */}
          <Authenticated>
            <Link href="/profile/edit" className="inline-flex items-center transition-colors hover:text-foreground touch:min-h-11">
              Настройки
            </Link>
          </Authenticated>
          <InstallPwaButton variant="ghost" className="h-auto p-0 font-normal text-muted-foreground hover:text-foreground hover:bg-transparent" />
        </nav>
      </div>
    </footer>
  );
}
