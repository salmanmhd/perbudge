"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { UserButton } from "@clerk/nextjs"
import { useTheme } from "next-themes"
import {
  LayoutDashboard,
  Lightbulb,
  Sparkles,
  PlusCircle,
  List,
  Settings,
  FileUp,
  Moon,
  Sun,
  CreditCard,
  Landmark,
  Users,
  PiggyBank,
  Receipt,
  MoreHorizontal,
  X,
} from "lucide-react"
import { useState } from "react"
import { useIsClient } from "@/hooks/use-media-query"
import { QuickAddDrawer } from "@/components/dashboard/quick-add-drawer"
import { Drawer, DrawerContent } from "@/components/ui/drawer"
import { InstallAppButton } from "@/components/pwa/install-app-button"
import { DebugToggle } from "@/components/pwa/debug-strip"
import { AccountCard } from "@/components/dashboard/account-card"
import { AI_NAME } from "@/lib/ai/persona";
import { LogoMark } from "@/components/brand/logo";

type NavItem = {
  href: string
  label: string
  icon: typeof LayoutDashboard
}

const PRIMARY: NavItem[] = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/dashboard/transactions", label: "Transactions", icon: List },
]

const MONEY: NavItem[] = [
  { href: "/dashboard/accounts", label: "Accounts & Cards", icon: CreditCard },
  { href: "/dashboard/loans", label: "EMIs & Loans", icon: Landmark },
  { href: "/dashboard/owed", label: "Money Owed", icon: Users },
  { href: "/dashboard/budget", label: "Budget", icon: PiggyBank },
  { href: "/dashboard/bills", label: "Bills", icon: Receipt },
]

const AI: NavItem[] = [
  { href: "/dashboard/insights", label: "Insights", icon: Lightbulb },
  { href: "/dashboard/ask-ai", label: `Ask ${AI_NAME}`, icon: Sparkles },
]


function useIsActive() {
  const pathname = usePathname()
  return (href: string) =>
    href === "/dashboard"
      ? pathname === "/dashboard"
      : pathname.startsWith(href)
}

export function DashboardNavigation() {
  const isActive = useIsActive()
  const pathname = usePathname()
  const mounted = useIsClient()
  // The "More" drawer is open for the page it was opened on; navigating closes it.
  const [moreOpenOn, setMoreOpenOn] = useState<string | null>(null)
  const moreOpen = moreOpenOn === pathname
  const setMoreOpen = (open: boolean) => setMoreOpenOn(open ? pathname : null)
  const { resolvedTheme, setTheme } = useTheme()


  const renderLink = (item: NavItem, expandLabel = true) => (
    <Link
      key={item.href}
      href={item.href}
      className={`flex h-11 w-full shrink-0 items-center gap-3 rounded-full px-3 text-sm font-medium transition-colors duration-150 ${
        isActive(item.href)
          ? "bg-primary text-primary-foreground shadow-sm"
          : "text-muted-foreground hover:bg-muted hover:text-foreground"
      }`}
    >
      <item.icon className="h-5 w-5 shrink-0" />
      <span
        className={
          expandLabel
            ? "whitespace-nowrap opacity-0 transition-opacity duration-150 group-hover:delay-75 group-has-[:focus-visible]:opacity-100 group-hover:opacity-100"
            : "whitespace-nowrap"
        }
      >
        {item.label}
      </span>
    </Link>
  )

  return (
    <>
      {/* ── Desktop Sidebar (Hover Expand) ── */}
      <aside className="group z-50 hidden w-16 shrink-0 flex-col overflow-hidden rounded-[2rem] bg-card/90 shadow-(--card-shadow) ring-1 ring-border/70 backdrop-blur-xl transition-[width] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] will-change-[width] has-[:focus-visible]:w-60 hover:w-60 md:fixed md:top-3 md:bottom-3 md:left-3 md:flex">
        <div className="flex h-16 w-60 shrink-0 items-center px-3.5">
          <Link href="/dashboard" className="flex w-full items-center gap-3">
            <LogoMark className="h-9 w-9 shrink-0" />
            <span className="text-xl font-bold tracking-tight whitespace-nowrap opacity-0 transition-opacity duration-150 group-hover:delay-75 group-has-[:focus-visible]:opacity-100 group-hover:opacity-100">
              Perbudge
            </span>
          </Link>
        </div>

        <nav className="flex w-16 flex-1 flex-col gap-1 overflow-x-hidden overflow-y-auto px-2.5 py-2 [scrollbar-width:none] group-has-[:focus-visible]:w-60 group-hover:w-60">
          {PRIMARY.map((i) => renderLink(i))}

          <div className="mx-3 my-1 shrink-0 border-t border-border/60" />
          {MONEY.map((i) => renderLink(i))}
          <div className="mx-3 my-1 shrink-0 border-t border-border/60" />
          {AI.map((i) => renderLink(i))}
        </nav>

        <div className="flex w-16 shrink-0 flex-col gap-1 px-2.5 py-2.5 group-has-[:focus-visible]:w-60 group-hover:w-60">
          {renderLink({ href: "/dashboard/import", label: "Import", icon: FileUp })}
          {renderLink({
            href: "/dashboard/settings",
            label: "Settings",
            icon: Settings,
          })}
          <InstallAppButton className="flex h-11 w-full shrink-0 items-center gap-3 rounded-full px-3 text-sm font-medium text-primary transition-colors duration-150 hover:bg-primary/10 [&>span]:whitespace-nowrap [&>span]:opacity-0 [&>span]:transition-opacity [&>span]:duration-150 group-hover:[&>span]:opacity-100" />
          {mounted && (
            <button
              onClick={() =>
                setTheme(resolvedTheme === "dark" ? "light" : "dark")
              }
              className="flex h-11 w-full shrink-0 items-center gap-3 rounded-full px-3 text-sm font-medium text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground"
            >
              {resolvedTheme === "dark" ? (
                <Sun className="h-5 w-5 shrink-0" />
              ) : (
                <Moon className="h-5 w-5 shrink-0" />
              )}
              <span className="whitespace-nowrap opacity-0 transition-opacity duration-150 group-hover:delay-75 group-has-[:focus-visible]:opacity-100 group-hover:opacity-100">
                {resolvedTheme === "dark" ? "Light mode" : "Dark mode"}
              </span>
            </button>
          )}
          <div className="flex h-11 shrink-0 items-center gap-3 px-2">
            <div className="shrink-0">
              {mounted && <UserButton />}
            </div>
            <span className="text-sm font-medium whitespace-nowrap text-muted-foreground opacity-0 transition-opacity duration-150 group-hover:delay-75 group-has-[:focus-visible]:opacity-100 group-hover:opacity-100">
              Account
            </span>
          </div>
        </div>
      </aside>

      {/* Spacer for desktop since sidebar is fixed */}
      <div className="hidden w-[76px] shrink-0 md:block" />

      {/* ── Desktop floating Add button (A or N also opens it) ── */}
      <div className={`fixed right-6 bottom-6 z-40 hidden ${["/dashboard/ask-ai", "/dashboard/import"].includes(pathname) ? "" : "md:block"}`}>
        <QuickAddDrawer triggerShortcut>
          <button
            aria-label="Add transaction"
            title="Add transaction (A)"
            className="group flex h-14 items-center gap-2 rounded-full bg-primary pr-5 pl-4 text-primary-foreground shadow-lg shadow-primary/30 transition-all hover:-translate-y-0.5 hover:shadow-xl hover:shadow-primary/40 active:translate-y-0"
          >
            <PlusCircle className="h-6 w-6" />
            <span className="text-sm font-semibold">Add transaction</span>
          </button>
        </QuickAddDrawer>
      </div>

      {/* ── Mobile Bottom Tab Bar ── */}
      <div className="pb-safe fixed right-0 bottom-0 left-0 z-50 border-t border-border/40 bg-background/95 backdrop-blur-md md:hidden">
        <nav className="flex h-16 items-center justify-around">
          <MobileTab item={PRIMARY[0]} isActive={isActive} />
          <MobileTab item={PRIMARY[1]} isActive={isActive} />

          {/* Center Add */}
          <QuickAddDrawer>
            <button className="flex h-full flex-1 flex-col items-center justify-center gap-1 text-[10px] font-medium">
              <div className="-mt-6 flex h-12 w-12 items-center justify-center rounded-full bg-primary shadow-[0_0_15px_-3px_var(--primary)] ring-4 ring-background">
                <PlusCircle className="h-6 w-6 text-primary-foreground" />
              </div>
              <span className="mt-0.5">Add</span>
            </button>
          </QuickAddDrawer>

          <MobileTab item={MONEY[3]} isActive={isActive} />

          {/* More */}
          <button
            onClick={() => setMoreOpen(true)}
            className="flex h-full flex-1 flex-col items-center justify-center gap-1 text-[10px] font-medium text-muted-foreground transition-colors hover:text-foreground"
          >
            <MoreHorizontal className="h-5 w-5" />
            <span>More</span>
          </button>
        </nav>
      </div>

      {/* Mobile "More" sheet */}
      <Drawer open={moreOpen} onOpenChange={setMoreOpen}>
        <DrawerContent className="rounded-t-3xl px-4 pt-4 pb-8 md:hidden">
          <div className="mx-auto mb-4 h-1.5 w-12 rounded-full bg-muted" />
          <div className="mb-3 flex items-center justify-between px-1">
            <h2 className="text-lg font-semibold">Menu</h2>
            <button
              onClick={() => setMoreOpen(false)}
              className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {[
              ...MONEY,
              ...AI,
              { href: "/dashboard/import", label: "Import", icon: FileUp },
              {
                href: "/dashboard/settings",
                label: "Settings",
                icon: Settings,
              },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMoreOpen(false)}
                className={`flex flex-col items-center gap-2 rounded-2xl border p-4 text-center transition-colors ${
                  isActive(item.href)
                    ? "border-primary/40 bg-primary/10 text-primary"
                    : "border-border/50 text-foreground hover:bg-muted/50"
                }`}
              >
                <span
                  className={`flex h-10 w-10 items-center justify-center rounded-xl transition-colors ${
                    isActive(item.href)
                      ? "bg-primary text-primary-foreground"
                      : "bg-primary/10 text-primary"
                  }`}
                >
                  <item.icon className="h-5 w-5" />
                </span>
                <span className="text-xs leading-tight font-medium">
                  {item.label}
                </span>
              </Link>
            ))}
          </div>
          <InstallAppButton className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border border-primary/40 bg-primary/10 p-3 text-sm font-semibold text-primary" />
          {mounted && (
            <button
              onClick={() => {
                setTheme(resolvedTheme === "dark" ? "light" : "dark")
              }}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-2xl border border-border/50 py-3 text-sm font-medium text-muted-foreground hover:bg-muted/50"
            >
              {resolvedTheme === "dark" ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
              {resolvedTheme === "dark" ? "Light mode" : "Dark mode"}
            </button>
          )}
          {/* The desktop sidebar has the Clerk account button; a phone needs this. */}
          {mounted && <AccountCard className="mt-3" />}
          <DebugToggle className="mt-3 w-full rounded-2xl border border-dashed border-border/50 py-2 text-xs text-muted-foreground hover:bg-muted/50" />
        </DrawerContent>
      </Drawer>
    </>
  )
}

function MobileTab({
  item,
  isActive,
}: {
  item: NavItem
  isActive: (href: string) => boolean
}) {
  const active = isActive(item.href)
  return (
    <Link
      href={item.href}
      className={`flex h-full flex-1 flex-col items-center justify-center gap-1 text-[10px] font-medium transition-colors ${
        active ? "text-primary" : "text-muted-foreground hover:text-foreground"
      }`}
    >
      <item.icon className="h-5 w-5" />
      <span className="whitespace-nowrap">{item.label}</span>
    </Link>
  )
}
