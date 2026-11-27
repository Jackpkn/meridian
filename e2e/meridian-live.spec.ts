import { expect, test } from "@playwright/test";

test.describe("Meridian Live End-to-End Test Drive", () => {
  test("1. Investors directory, live monitor & health render with zero console/page errors", async ({
    page,
    request,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const serverErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("response", (res) => {
      if (res.status() >= 500) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    const healthRes = await request.get("/api/health");
    expect(healthRes.ok()).toBe(true);
    const health = (await healthRes.json()) as Record<string, unknown>;
    console.log("[QA] /api/health:", JSON.stringify(health));

    await page.goto("/");
    await expect(page).toHaveURL(/\/investors/);
    await expect(page.getByText("Managed Investor Profiles")).toBeVisible();
    await expect(page.getByText("Elena Vance").first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("David Chen").first()).toBeVisible({ timeout: 15_000 });

    // Wait briefly for live monitor quotes & valuation API calls
    await page.waitForTimeout(3000);

    const valRes = await request.get("/api/investors/inv_elena_vance/valuation");
    expect(valRes.ok()).toBe(true);
    const valuation = (await valRes.json()) as {
      liveQuoteCount?: number;
      totalHoldingsCount?: number;
      liveTotalValue?: number;
      staleTotalValue?: number;
    };
    console.log("[QA] Elena live valuation:", JSON.stringify(valuation));

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
  });

  test("2. Live Gemini multi-tool run (universe screen + 5-gate opportunity cost + look-through + client-safe Work Trace + context-bound verification)", async ({
    page,
    request,
  }) => {
    test.setTimeout(180_000);

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const serverErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("response", (res) => {
      if (res.status() >= 500) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    // Create an isolated QA thread for Elena Vance so we leave her workspace clean afterwards
    const createRes = await request.post(
      "/api/investors/inv_elena_vance/threads",
      {
        headers: {
          "Content-Type": "application/json",
          "x-advisor-role": "ADMIN",
        },
        data: { title: "Live QA E2E Verification" },
      }
    );
    expect(createRes.ok()).toBe(true);
    const created = (await createRes.json()) as { thread: { id: string } };
    const threadId = created.thread.id;

    try {
      await page.goto(`/investors/inv_elena_vance/threads/${threadId}`);
      await expect(page.getByRole("heading", { name: "Elena Vance" })).toBeVisible();

      const prompt =
        "Screen the investment universe for Elena Vance and evaluate buying $15,000 of GLD versus alternatives like Cash/SGOV or broad ETFs. Check ETF look-through coverage too.";

      const composer = page.locator("textarea");
      await expect(composer).toBeVisible();
      await composer.fill(prompt);

      const startMs = Date.now();
      await page.getByRole("button", { name: "Analyze" }).click();

      // Wait for run to start (Stop button appears) and then finish (Analyze button returns)
      const stopBtn = page.getByRole("button", { name: "Stop" });
      await stopBtn.waitFor({ state: "visible", timeout: 15_000 }).catch(() => {});
      await stopBtn.waitFor({ state: "hidden", timeout: 150_000 });
      const elapsedSec = ((Date.now() - startMs) / 1000).toFixed(1);

      // Allow final query refetch after SSE done
      await page.waitForTimeout(1500);

      // Inspect persisted thread detail via API for exact structured telemetry
      const threadRes = await request.get(`/api/threads/${threadId}`);
      expect(threadRes.ok()).toBe(true);
      const detail = (await threadRes.json()) as {
        messages: Array<{
          role: string;
          content: string;
          verification?: {
            status: string;
            verifiedCount: number;
            unverifiedCount: number;
            unverifiedClaims: Array<{ rawText: string; kind: string; reason: string }>;
          };
          visuals?: {
            priceChart?: { symbol: string; changePct: number };
            attributionChart?: { symbol: string; rSquared: number };
            decisionGates?: {
              symbol: string;
              finalDecision: string;
              preferredAlternativeSummary?: string | null;
            };
          };
        }>;
        toolExecutions: Array<{
          toolName: string;
          status: string;
          durationMs?: number;
        }>;
        approvals: Array<{ id: string; title: string; state: string }>;
      };

      const assistantMsgs = detail.messages.filter((m) => m.role === "assistant");
      const thoughtMsgs = detail.messages.filter((m) => m.role === "thought");
      const finalAssistant = assistantMsgs[assistantMsgs.length - 1];

      console.log(`[QA] Live Gemini run completed in ${elapsedSec}s`);
      console.log(
        "[QA] Executed tools:",
        JSON.stringify(
          detail.toolExecutions.map((t) => ({
            tool: t.toolName,
            status: t.status,
            ms: t.durationMs,
          }))
        )
      );
      console.log("[QA] Thought notes recorded:", thoughtMsgs.length);
      console.log(
        "[QA] Output Verification:",
        JSON.stringify(finalAssistant?.verification ?? null)
      );
      console.log(
        "[QA] Visual brief:",
        JSON.stringify({
          hasPriceChart: Boolean(finalAssistant?.visuals?.priceChart),
          hasAttributionChart: Boolean(finalAssistant?.visuals?.attributionChart),
          decisionGates: finalAssistant?.visuals?.decisionGates
            ? {
                symbol: finalAssistant.visuals.decisionGates.symbol,
                finalDecision: finalAssistant.visuals.decisionGates.finalDecision,
                opportunityCost:
                  finalAssistant.visuals.decisionGates.preferredAlternativeSummary ?? null,
              }
            : null,
        })
      );
      console.log(
        "[QA] Approvals staged:",
        JSON.stringify(detail.approvals.map((a) => ({ title: a.title, state: a.state })))
      );
      console.log(
        "[QA] Final response excerpt (first 600 chars):\n",
        (finalAssistant?.content ?? "").slice(0, 600)
      );

      // Core assertions
      expect(assistantMsgs.length).toBeGreaterThanOrEqual(1);
      expect((finalAssistant?.content ?? "").length).toBeGreaterThan(200);
      expect(detail.toolExecutions.length).toBeGreaterThanOrEqual(2);
      expect(detail.toolExecutions.every((t) => t.status === "completed")).toBe(true);

      // Verify Client-Safe Work Trace UI behavior: open trace dropdown and check raw reasoning is hidden by default
      const workTraceBtn = page.getByRole("button", { name: /Worked/ }).first();
      await expect(workTraceBtn).toBeVisible();
      await workTraceBtn.click();

      if (thoughtMsgs.length > 0) {
        const showRawBtn = page.getByRole("button", {
          name: /Show raw model reasoning/,
        });
        await expect(showRawBtn).toBeVisible();
        await showRawBtn.click();
        await expect(
          page.getByRole("button", { name: "Hide raw model reasoning" })
        ).toBeVisible();
      }

      // Check Decision Gates Opportunity Cost row if decisionGates rendered with preferredAlternativeSummary
      if (finalAssistant?.visuals?.decisionGates?.preferredAlternativeSummary) {
        await expect(page.getByText(/Opportunity Cost:/i)).toBeVisible();
      }

      expect(consoleErrors).toEqual([]);
      expect(pageErrors).toEqual([]);
      expect(serverErrors).toEqual([]);
    } finally {
      await request.delete(`/api/threads/${threadId}`, {
        headers: { "x-advisor-role": "ADMIN" },
      });
    }
  });

  test("3. Track Record renders 2x2 Process-vs-Outcome & Thesis Lifecycle and Re-Evaluates Live Outcomes cleanly", async ({
    page,
  }) => {
    test.setTimeout(60_000);

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const serverErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("response", (res) => {
      if (res.status() >= 500) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });

    await page.goto("/track-record");
    await expect(page.getByText(/Track Record/i).first()).toBeVisible();

    const evalBtn = page.getByRole("button", { name: /Re-Evaluate Live Outcomes/i });
    if (await evalBtn.isVisible()) {
      const evalResponsePromise = page.waitForResponse(
        (res) =>
          res.url().includes("/api/track-record") &&
          res.request().method() === "POST"
      );
      await evalBtn.click();
      const evalRes = await evalResponsePromise;
      expect(evalRes.ok()).toBe(true);
      console.log("[QA] Track-record live re-evaluation HTTP status:", evalRes.status());
    }

    await page.waitForTimeout(1000);
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
  });
});
