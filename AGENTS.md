# Meridian — AI Agent Engineering Guidelines

1. **Architecture (Strict SOLID)**:
   - `src/core/domain/` — Pure Zod schemas and domain types (zero I/O).
   - `src/core/ports/` — Segregated interfaces (`InvestorRepositoryPort`, `MemoryStorePort`, `ConversationStorePort`, `AgentRuntimePort`, `ToolRegistryPort`, `ThreadLockPort`).
   - `src/core/services/` — Pure domain & application services (`SuitabilityService`, `PromptCompilerService`, `HistoryCompactorService`, `WealthOrchestratorService`).
   - `src/infrastructure/` — Concrete adapters (filesystem investor repo, JSONL conversation store, Claude runtime, offline deterministic analyst runtime, scoped tools, Drizzle schema, composition root `container.ts`).
   - `src/components/` — Small, reusable UI components built with standard packages (`react-markdown`, `remark-gfm`, `lucide-react`, `@tanstack/react-query`, `zustand`).
2. **Modularity Rule**: Keep every file focused on a single responsibility (< 200 lines). Never dump business logic into Next.js page or route files.
3. **Investor Data**: Two isolated investor workspaces live under `investors/elena-vance/` and `investors/david-chen/`.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
