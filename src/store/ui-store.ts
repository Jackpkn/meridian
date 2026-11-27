"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { AdvisorRole } from "@/core/domain/conversation";

interface UiState {
  theme: "light" | "dark";
  toggleTheme: () => void;

  role: AdvisorRole;
  setRole: (role: AdvisorRole) => void;

  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  toggleDrawer: () => void;

  composerDrafts: Record<string, string>;
  setComposerDraft: (threadId: string, text: string) => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      theme: "light",
      toggleTheme: () =>
        set((s) => ({ theme: s.theme === "light" ? "dark" : "light" })),

      role: "ADVISOR",
      setRole: (role) => set({ role }),

      drawerOpen: false,
      setDrawerOpen: (drawerOpen) => set({ drawerOpen }),
      toggleDrawer: () => set((s) => ({ drawerOpen: !s.drawerOpen })),

      composerDrafts: {},
      setComposerDraft: (threadId, text) =>
        set((s) => ({
          composerDrafts: { ...s.composerDrafts, [threadId]: text },
        })),
    }),
    {
      name: "meridian-ui-v1",
      partialize: (s) => ({
        theme: s.theme,
        role: s.role,
        composerDrafts: s.composerDrafts,
      }),
    }
  )
);
