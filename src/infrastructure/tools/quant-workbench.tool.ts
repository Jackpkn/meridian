import type { ScopedTool } from "@/core/ports/agent";
import type { MacroSeriesPort, MarketPricePort } from "@/core/ports/market";
import type { InvestorRepositoryPort } from "@/core/ports/repositories";
import { QuantSandboxService } from "@/core/services/quant-sandbox.service";
import { SuitabilityService } from "@/core/services/suitability.service";

/**
 * Sandboxed Quantitative Proof Workbench (`run_quant_analysis`):
 * Allows Gemini 4 to write and run ANY custom mathematical / statistical proof
 * (Sharpe, Sortino, VaR/CVaR, portfolio covariance, volatility-parity sizing,
 * rolling beta regime breaks, Monte Carlo, IRR, or claim fact-checking)
 * directly on real live prices, official FRED macro series, and the investor's portfolio.
 */
export function createQuantWorkbenchTool(params: {
  investorId: string;
  investors: InvestorRepositoryPort;
  suitability: SuitabilityService;
  pricePort: MarketPricePort;
  macroPort: MacroSeriesPort;
  sandbox: QuantSandboxService;
}): ScopedTool {
  return {
    name: "run_quant_analysis",
    category: "quant",
    description:
      "Execute ANY custom JavaScript mathematical/statistical proof inside a strict sandbox pre-loaded with live market prices (`DATA.prices`), official FRED macro series (`DATA.macro`), the active investor's holdings & cash flow (`DATA.investor`), and institutional helpers (`MATH`: mean, median, std, variance, correlation, covariance, quantile, linearRegression, maxDrawdownPct, annualizedVolPct, sharpeRatio, sortinoRatio, historicalVaR, cvar, rollingCorrelation, olsRegression, alignSeries). Use this to prove claims mathematically instead of trusting articles.",
    inputSchema: {
      type: "object",
      properties: {
        hypothesis: {
          type: "string",
          description:
            "Clear statement of what mathematical relationship, risk metric, or article claim is being tested.",
        },
        symbols: {
          type: "array",
          items: { type: "string" },
          description:
            "Optional live price tickers to load into DATA.prices[SYMBOL] (e.g. ['GLD', 'NVDA', 'BTC', 'USDJPY', 'QQQM']).",
        },
        fred_series: {
          type: "array",
          items: { type: "string" },
          description:
            "Optional official FRED macro series to load into DATA.macro[ID] (e.g. ['DFII10', 'DTWEXBGS', 'DGS2', 'BAMLH0A0HYM2']).",
        },
        lookback_days: {
          type: "number",
          description: "Historical window in days to fetch for symbols & macro (default 120, max 365).",
        },
        code: {
          type: "string",
          description:
            "Pure JS body ending with `return { ... }` using `DATA` and `MATH`. Each `DATA.prices[S]` has `{ bars, closes, returnsPct, datedReturns }`; each `DATA.macro[ID]` has `{ points, values, deltas, datedDeltas }`; `DATA.investor` has `{ profile, cashFlow }`. Key helpers: `MATH.alignSeries({ a: arr1, b: arr2 })` or `MATH.alignSeries(arr1, arr2)` -> `{ dates, a, b, series }`; `MATH.linearRegression(xArr, yArr)` -> `{ slope, intercept, rSquared }`; `MATH.olsRegression(yArr, [x1Arr, x2Arr])`; `MATH.grangerTest(causeX, effectY, maxLag)`; `MATH.partialCorrelation(x, y, z)`; `MATH.eventStudy({ assetReturnsPct, benchmarkReturnsPct, eventIndex })`.",
        },
      },
      required: ["hypothesis", "code"],
    },
    async execute(args) {
      const hypothesis = String(args.hypothesis || "Quantitative verification").trim();
      const symbols = Array.isArray(args.symbols)
        ? args.symbols.map((s) => String(s).trim().toUpperCase()).filter(Boolean).slice(0, 12)
        : [];
      const fredSeries = Array.isArray(args.fred_series)
        ? args.fred_series.map((s) => String(s).trim().toUpperCase()).filter(Boolean).slice(0, 10)
        : [];
      const lookbackDays = Math.min(365, Math.max(10, Number(args.lookback_days) || 120));
      const code = String(args.code || "");

      const prices: Record<string, unknown> = {};
      const macro: Record<string, unknown> = {};
      const loadWarnings: string[] = [];

      const [priceSettled, macroData] = await Promise.all([
        Promise.allSettled(
          symbols.map(async (sym) => ({
            sym,
            win: await params.pricePort.fetchPriceWindow({ symbol: sym, lookbackDays }),
          }))
        ),
        fredSeries.length > 0
          ? params.macroPort
              .fetchMacroSeries({ seriesIds: fredSeries, lookbackDays })
              .catch((err) => {
                loadWarnings.push(
                  err instanceof Error ? `FRED: ${err.message}` : "FRED fetch error"
                );
                return [];
              })
          : Promise.resolve([]),
      ]);

      for (const r of priceSettled) {
        if (r.status === "rejected") {
          loadWarnings.push(
            r.reason instanceof Error ? r.reason.message : "Price load error"
          );
          continue;
        }
        const { sym, win } = r.value;
        const closes = win.bars.map((b) => b.close);
        const returnsPct: number[] = [];
        const datedReturns: Array<{ date: string; value: number }> = [];
        for (let i = 1; i < win.bars.length; i++) {
          const prev = win.bars[i - 1].close;
          const curr = win.bars[i].close;
          if (prev > 0) {
            const ret = Number((((curr - prev) / prev) * 100).toFixed(4));
            returnsPct.push(ret);
            datedReturns.push({ date: win.bars[i].date, value: ret });
          }
        }
        prices[sym] = {
          resolvedSymbol: win.resolvedSymbol,
          windowStart: win.windowStart,
          windowEnd: win.windowEnd,
          returnPct: win.returnPct,
          bars: win.bars,
          closes,
          returnsPct,
          datedReturns,
        };
      }

      for (const m of macroData) {
        const values = m.points.map((p) => p.value);
        const deltas: number[] = [];
        const datedDeltas: Array<{ date: string; value: number }> = [];
        for (let i = 1; i < m.points.length; i++) {
          const d = Number((m.points[i].value - m.points[i - 1].value).toFixed(5));
          deltas.push(d);
          datedDeltas.push({ date: m.points[i].date, value: d });
        }
        macro[m.seriesId] = {
          label: m.label,
          unit: m.unit,
          windowStart: m.windowStart,
          windowEnd: m.windowEnd,
          delta: m.delta,
          points: m.points,
          values,
          deltas,
          datedDeltas,
        };
      }

      const profile = params.investors.findByIdOrSlug(params.investorId);
      const investor = profile
        ? { profile, cashFlow: params.suitability.computeCashFlow(profile) }
        : null;

      const { result, executionMs } = params.sandbox.execute({
        code,
        data: { prices, macro, investor },
      });

      return {
        hypothesis,
        inputsLoaded: {
          priceSymbols: Object.keys(prices),
          macroSeries: Object.keys(macro),
          investorIncluded: Boolean(investor),
        },
        loadWarnings,
        result,
        executionMs,
        verificationNote:
          "Computed deterministically inside isolated Meridian quant sandbox on live primary inputs.",
      };
    },
  };
}
