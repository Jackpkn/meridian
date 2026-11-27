"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import Link from "next/link";
import { Menu } from "lucide-react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type { CashFlowCapacity, InvestorProfile } from "@/core/domain/investor";
import type { ResearchThread } from "@/core/domain/conversation";
import { useUiStore } from "@/store/ui-store";
import { BrandLogo } from "./brand-logo";
import { Sidebar } from "./sidebar";

export interface EnrichedInvestor {
  profile: InvestorProfile;
  cashFlow: CashFlowCapacity;
  threads: ResearchThread[];
}

interface WorkspaceContextValue {
  investors: EnrichedInvestor[];
  runtimeProvider: string;
  isLoading: boolean;
  refresh: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue>({
  investors: [],
  runtimeProvider: "",
  isLoading: true,
  refresh: () => {},
});

export function useWorkspace() {
  return useContext(WorkspaceContext);
}

function ShellBody({ children }: { children: React.ReactNode }) {
  const { theme } = useUiStore();
  const queryClient = useQueryClient();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  const query = useQuery({
    queryKey: ["investors-list"],
    queryFn: async () => {
      const res = await fetch("/api/investors");
      if (!res.ok) throw new Error("Failed to load investors");
      return res.json() as Promise<{
        investors: EnrichedInvestor[];
        runtimeProvider: string;
      }>;
    },
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["investors-list"] });
    void queryClient.invalidateQueries({ queryKey: ["thread-detail"] });
  };

  return (
    <WorkspaceContext.Provider
      value={{
        investors: query.data?.investors ?? [],
        runtimeProvider: query.data?.runtimeProvider ?? "Meridian Runtime",
        isLoading: query.isLoading,
        refresh,
      }}
    >
      <div className="flex h-dvh w-full overflow-hidden bg-paper text-ink">
        <Sidebar
          investors={query.data?.investors ?? []}
          runtimeProvider={query.data?.runtimeProvider ?? "Meridian Runtime"}
          onRefresh={refresh}
          mobileOpen={mobileNavOpen}
          onCloseMobile={() => setMobileNavOpen(false)}
        />
        <main className="flex flex-1 min-w-0 flex-col overflow-hidden">
          <div className="flex sm:hidden h-12 shrink-0 items-center justify-between border-b border-rule bg-linen/60 px-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg border border-rule bg-paper p-1.5 text-ink hover:bg-linen"
            >
              <Menu className="h-4 w-4" />
            </button>
            <Link href="/investors" aria-label="Meridian" className="flex items-center">
              <BrandLogo />
            </Link>
            <div className="w-7" />
          </div>
          {children}
        </main>
      </div>
    </WorkspaceContext.Provider>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 4000, refetchOnWindowFocus: false },
        },
      })
  );

  return (
    <QueryClientProvider client={client}>
      <ShellBody>{children}</ShellBody>
    </QueryClientProvider>
  );
}
