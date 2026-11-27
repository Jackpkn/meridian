"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Activity,
  BookOpen,
  Moon,
  Plus,
  ShieldCheck,
  Sun,
  Users,
  MessageSquare,
  X,
} from "lucide-react";
import type { AdvisorRole, ResearchThread } from "@/core/domain/conversation";
import type { InvestorProfile } from "@/core/domain/investor";
import { useUiStore } from "@/store/ui-store";
import { cn } from "@/lib/cn";
import { BrandLogo } from "./brand-logo";

export interface InvestorSummaryItem {
  profile: InvestorProfile;
  threads: ResearchThread[];
}

interface SidebarProps {
  investors: InvestorSummaryItem[];
  runtimeProvider: string;
  onRefresh: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export function Sidebar({
  investors,
  runtimeProvider,
  onRefresh,
  mobileOpen = false,
  onCloseMobile,
}: SidebarProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, toggleTheme, role, setRole } = useUiStore();

  const urlMatch = pathname.match(/^\/investors\/([^/]+)/);
  const activeInvestorId =
    urlMatch?.[1] ?? investors[0]?.profile.investorId ?? "";
  const activeItem =
    investors.find(
      (i) =>
        i.profile.investorId === activeInvestorId ||
        i.profile.slug === activeInvestorId
    ) ?? investors[0];

  const handleNewThread = async () => {
    if (!activeItem || role === "VIEWER") return;
    const res = await fetch(
      `/api/investors/${activeItem.profile.investorId}/threads`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-advisor-role": role,
        },
        body: JSON.stringify({ title: "New research session" }),
      }
    );
    if (res.ok) {
      const data = (await res.json()) as { thread: ResearchThread };
      onRefresh();
      router.push(
        `/investors/${activeItem.profile.investorId}/threads/${data.thread.id}`
      );
    }
  };

  const navLinks = [
    { label: "Investors", href: "/investors", icon: Users, badge: investors.length },
    { label: "Track Record", href: "/track-record", icon: ShieldCheck },
    { label: "Playbooks", href: "/playbooks", icon: BookOpen },
    { label: "Activity", href: "/activity", icon: Activity },
  ];

  return (
    <>
      {mobileOpen && (
        <div
          aria-hidden="true"
          onClick={onCloseMobile}
          className="fixed inset-0 z-40 bg-ink/40 backdrop-blur-xs sm:hidden"
        />
      )}
      <aside
        className={cn(
          "flex w-64 shrink-0 flex-col justify-between border-r border-rule bg-linen/95 sm:bg-linen/60 select-none transition-transform duration-200",
          "fixed inset-y-0 left-0 z-50 sm:static sm:z-auto sm:translate-x-0",
          mobileOpen ? "translate-x-0 shadow-xl" : "-translate-x-full sm:translate-x-0"
        )}
      >
      <div className="flex flex-col min-h-0 flex-1">
        {/* Brand Header */}
        <div className="flex h-14 items-center justify-between border-b border-rule px-4">
          <Link
            href="/investors"
            aria-label="Meridian"
            onClick={onCloseMobile}
            className="flex items-center"
          >
            <BrandLogo />
          </Link>
          {mobileOpen && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="rounded-lg p-1 text-muted-ink hover:bg-paper hover:text-ink sm:hidden"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Primary Nav */}
        <nav aria-label="Primary" className="p-2.5 space-y-0.5">
          {navLinks.map((item) => {
            const Icon = item.icon;
            const active = pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onCloseMobile}
                className={cn(
                  "flex items-center justify-between rounded-xl px-3 py-2 text-xs font-medium transition-colors",
                  active
                    ? "bg-accent text-accent-fg shadow-2xs"
                    : "text-ink/80 hover:bg-paper hover:text-ink"
                )}
              >
                <span className="flex items-center gap-2">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[10px] font-mono",
                      active
                        ? "bg-accent-fg/20 text-accent-fg"
                        : "bg-paper border border-rule text-muted-ink"
                    )}
                  >
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Investor Switcher & Threads */}
        <div className="flex-1 overflow-y-auto border-t border-rule p-2.5 space-y-3">
          <div>
            <div className="px-2 pb-1 text-[10px] font-mono uppercase tracking-wider text-muted-ink">
              Investor Profiles
            </div>
            <div className="space-y-1">
              {investors.map(({ profile, threads }) => {
                const isSelected = activeItem?.profile.investorId === profile.investorId;
                const targetHref = threads[0]
                  ? `/investors/${profile.investorId}/threads/${threads[0].id}`
                  : `/investors/${profile.investorId}`;
                return (
                  <Link
                    key={profile.investorId}
                    href={targetHref}
                    onClick={onCloseMobile}
                    className={cn(
                      "block rounded-xl px-3 py-2 text-xs transition-colors",
                      isSelected
                        ? "bg-paper border border-accent/35 font-semibold text-ink shadow-2xs"
                        : "text-ink/80 hover:bg-paper/70"
                    )}
                  >
                    <div className="truncate">{profile.displayName}</div>
                    <div className="text-[11px] font-normal text-muted-ink truncate">
                      {profile.riskProfile}
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>

          {activeItem && (
            <div>
              <div className="flex items-center justify-between px-2 pb-1">
                <span className="text-[10px] font-mono uppercase tracking-wider text-muted-ink">
                  Research Threads
                </span>
                {role !== "VIEWER" && (
                  <button
                    type="button"
                    onClick={handleNewThread}
                    title="New research thread"
                    className="rounded-md p-1 text-muted-ink hover:bg-paper hover:text-ink"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <div className="space-y-0.5">
                {activeItem.threads.map((t) => {
                  const href = `/investors/${activeItem.profile.investorId}/threads/${t.id}`;
                  const active = pathname === href;
                  return (
                    <Link
                      key={t.id}
                      href={href}
                      onClick={onCloseMobile}
                      className={cn(
                        "flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs truncate transition-colors",
                        active
                          ? "bg-accent-soft font-medium text-accent shadow-2xs"
                          : "text-muted-ink hover:bg-paper/60 hover:text-ink"
                      )}
                    >
                      <MessageSquare className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{t.title}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Footer: Role Switcher + Theme + Runtime Status */}
      <div className="border-t border-rule p-3 space-y-2 text-xs">
        <div className="truncate font-mono text-[10px] text-muted-ink" title={runtimeProvider}>
          {runtimeProvider}
        </div>
        <div className="flex items-center gap-1.5">
          <select
            aria-label="Active workspace role"
            value={role}
            onChange={(e) => setRole(e.target.value as AdvisorRole)}
            className="flex-1 rounded-lg border border-rule bg-paper px-2 py-1.5 text-xs font-medium text-ink"
          >
            <option value="ADMIN">Role: Admin</option>
            <option value="ADVISOR">Role: Advisor</option>
            <option value="VIEWER">Role: Viewer (Read-Only)</option>
          </select>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle color theme"
            className="rounded-lg border border-rule bg-paper p-1.5 text-ink hover:bg-linen"
          >
            {theme === "light" ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>
    </aside>
    </>
  );
}
