"use client";

// Site navigation (redesign, Dec 2026): Start a project · Get a part made ·
// Shop parts · Prices for everyone. On the end side: the language switch and
// cart (children), Sign in or the account menu, and the one dark button.
// Under 1024 px the links move into a menu panel.

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown, LogOut, Menu, User, X } from "lucide-react";

import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { useAuth } from "@/components/auth/auth-provider";
import { track } from "@/lib/analytics";
import { loadSupabase } from "@/lib/supabase/lazy";
import { cn } from "@/lib/utils";

type Session = { kind: "none" | "guest" | "account"; email?: string | null };

export function HeaderNav({ isRtl, children }: { isRtl: boolean; children?: React.ReactNode }) {
  const t = useTranslations("Nav");
  const tAuth = useTranslations("Auth");
  const pathname = usePathname();
  const router = useRouter();
  // Who is asking comes from the shared <AuthProvider> (one read for the whole page).
  const { user: authUser } = useAuth();
  const session: Session = !authUser
    ? { kind: "none" }
    : authUser.is_anonymous
      ? { kind: "guest" }
      : { kind: "account", email: authUser.email };
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);

  // Close menus on navigation and on outside click / Escape.
  useEffect(() => {
    setMenuOpen(false);
    setAccountOpen(false);
  }, [pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && (setMenuOpen(false), setAccountOpen(false));
    const onClick = (e: MouseEvent) => {
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) setAccountOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onClick);
    };
  }, []);

  async function signOut() {
    await (await loadSupabase()).auth.signOut();
    router.push("/");
    router.refresh();
  }

  const primary = [
    { href: "/projects/new", label: t("pathIdea"), path: "plan" as const },
    { href: "/design", label: t("pathMake"), path: "make" as const },
    { href: "/store", label: t("pathBuy"), path: "shop" as const },
    { href: "/pricing", label: t("prices"), path: "prices" as const },
  ];
  const accountLinks = [
    { href: "/projects", label: t("myProjects") },
    { href: "/orders", label: t("myOrders") },
    { href: "/my-inventory", label: t("myInventory") },
    { href: "/dashboard", label: t("dashboard") },
  ];
  const active = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const linkClass = (href: string) =>
    cn(
      "rounded-lg px-3 py-2 text-[15px] font-medium transition-colors hover:text-navy",
      active(href) ? "bg-tint text-signal" : "text-steel",
    );
  const quiet = "inline-flex min-h-11 items-center gap-1 rounded-lg px-3 text-sm font-semibold text-navy hover:bg-canvas";
  const panelLink = "flex min-h-11 items-center rounded-lg px-3 text-[15px] text-navy hover:bg-canvas";

  return (
    <>
      <nav className="ms-2 hidden items-center gap-1 lg:flex" aria-label={t("menu")}>
        {primary.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            onClick={() => track("path_chosen", { path: l.path })}
            className={linkClass(l.href)}
            aria-current={active(l.href) ? "page" : undefined}
          >
            {l.label}
          </Link>
        ))}
      </nav>

      <div className="ms-auto flex shrink-0 items-center gap-1 sm:gap-2">
        {children}
        {/* Account: Sign in, or a menu with the visitor's own pages + Sign out. */}
        <div className="hidden lg:block" ref={accountRef}>
          {session.kind === "account" ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setAccountOpen((o) => !o)}
                aria-expanded={accountOpen}
                aria-haspopup="menu"
                className={quiet}
              >
                <User className="h-4 w-4" aria-hidden />
                {t("account")}
                <ChevronDown className="h-3.5 w-3.5" aria-hidden />
              </button>
              {accountOpen && (
                <div role="menu" className="g-card absolute end-0 top-full z-50 mt-2 w-56 space-y-1 p-2 shadow-lg">
                  {session.email && <p className="truncate px-3 py-1 text-xs text-steel">{session.email}</p>}
                  {accountLinks.map((l) => (
                    <Link key={l.href} role="menuitem" href={l.href} className="block rounded-lg px-3 py-2 text-sm text-navy hover:bg-canvas">
                      {l.label}
                    </Link>
                  ))}
                  <button
                    role="menuitem"
                    type="button"
                    onClick={signOut}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-sm text-navy hover:bg-canvas"
                  >
                    <LogOut className={cn("h-3.5 w-3.5", isRtl && "rotate-180")} aria-hidden />
                    {tAuth("signOut")}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <Link href="/sign-in" className={quiet}>
              {t("signIn")}
            </Link>
          )}
        </div>

        {/* The one dark button. Hidden on the brief itself, where Next is the main action. */}
        {!active("/projects/new") && (
          <Link
            href="/projects/new"
            onClick={() => track("path_chosen", { path: "plan" })}
            className="hidden min-h-10 items-center rounded-lg bg-navy px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1a2b4d] sm:inline-flex"
          >
            {t("startProject")}
          </Link>
        )}

        {/* Phones and tablets: one button, one panel. */}
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          aria-expanded={menuOpen}
          aria-controls="mobile-menu"
          aria-label={menuOpen ? t("closeMenu") : t("menu")}
          className="flex h-11 w-11 items-center justify-center rounded-lg border border-line text-navy lg:hidden"
        >
          {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {menuOpen && (
        <div
          id="mobile-menu"
          className="g-card absolute inset-x-4 top-full z-50 mt-2 max-h-[calc(100dvh-6rem)] space-y-1 overflow-y-auto p-3 shadow-lg lg:hidden"
        >
          {primary.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              onClick={() => track("path_chosen", { path: l.path })}
              aria-current={active(l.href) ? "page" : undefined}
              className={cn(panelLink, "font-semibold", active(l.href) && "bg-tint text-signal")}
            >
              {l.label}
            </Link>
          ))}
          <div className="my-1 border-t border-line" />
          {session.kind === "account" ? (
            <>
              {accountLinks.map((l) => (
                <Link key={l.href} href={l.href} className={panelLink}>
                  {l.label}
                </Link>
              ))}
              <button type="button" onClick={signOut} className={cn(panelLink, "w-full gap-2 text-start")}>
                <LogOut className={cn("h-4 w-4", isRtl && "rotate-180")} aria-hidden />
                {tAuth("signOut")}
              </button>
            </>
          ) : (
            <Link href="/sign-in" className={panelLink}>
              {t("signIn")}
            </Link>
          )}
        </div>
      )}
    </>
  );
}
