"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/orders", label: "Orders" },
  { href: "/admin/quotes", label: "Custom quotes" },
  { href: "/admin/rates", label: "Rates" },
  { href: "/admin/materials", label: "Materials" },
  { href: "/admin/services", label: "Services" },
];

export function AdminNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Admin"
      className="mb-8 flex gap-6 overflow-x-auto border-b border-line text-sm font-medium"
    >
      {LINKS.map(({ href, label }) => {
        const current = href === "/admin" ? pathname === href : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={current ? "page" : undefined}
            className="-mb-px border-b-2 border-transparent pb-3 whitespace-nowrap text-muted hover:text-foreground aria-[current]:border-accent aria-[current]:text-foreground"
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
