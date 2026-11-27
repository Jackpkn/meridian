# Meridian — AI Agent Engineering Guidelines

1. **Architecture (Strict SOLID)**:
   - `src/core/domain/` — Pure Zod schemas and domain types (zero I/O).
   - `src/core/ports/` — Segregated interfaces (`InvestorRepositoryPort`, `MemoryStorePort`, `ConversationStorePort`, `AgentRuntimePort`, `ToolRegistryPort`, `ThreadLockPort`).
   - `src/core/services/` — Pure domain & application services (`SuitabilityService`, `PromptCompilerService`, `HistoryCompactorService`, `WealthOrchestratorService`).
   - `src/infrastructure/` — Concrete adapters (filesystem investor repo, JSONL conversation store, Claude runtime, offline deterministic analyst runtime, scoped tools, Drizzle schema, composition root `container.ts`).
   - `src/components/` — Small, reusable UI components built with standard packages (`react-markdown`, `remark-gfm`, `lucide-react`, `@tanstack/react-query`, `zustand`).
2. **Modularity Rule**: Keep every file focused on a single responsibility (< 200 lines). Never dump business logic into Next.js page or route files.
3. **Investor Data**: Two isolated investor workspaces live under `investors/elena-vance/` and `investors/david-chen/`.
