"use client";

import React, { useState } from "react";
import { Check, RefreshCw, ShieldCheck, Upload, X } from "lucide-react";
import type { AdvisorRole } from "@/core/domain/conversation";
import type { BrokerSyncDiff } from "@/core/services/broker-import.service";
import { cn, formatCurrency } from "@/lib/cn";

interface BrokerSyncModalProps {
  investorId: string;
  investorName: string;
  role: AdvisorRole;
  onClose: () => void;
  onSynced: () => void;
}

type SyncTab = "broker_csv" | "alpaca";

export function BrokerSyncModal({
  investorId,
  investorName,
  role,
  onClose,
  onSynced,
}: BrokerSyncModalProps) {
  const [tab, setTab] = useState<SyncTab>("broker_csv");
  const [csvText, setCsvText] = useState("");
  const [preserveCash, setPreserveCash] = useState(true);
  const [alpacaPaper, setAlpacaPaper] = useState(true);
  const [alpacaKey, setAlpacaKey] = useState("");
  const [alpacaSecret, setAlpacaSecret] = useState("");

  const [busy, setBusy] = useState(false);
  const [previewDiff, setPreviewDiff] = useState<BrokerSyncDiff | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleFilePick = async (file: File) => {
    const text = await file.text();
    setCsvText(text);
    setPreviewDiff(null);
    setError(null);
  };

  const runSync = async (dryRun: boolean) => {
    if (role === "VIEWER") return;
    setBusy(true);
    setError(null);
    try {
      const payload =
        tab === "broker_csv"
          ? {
              source: "broker_csv",
              csvText,
              preserveExistingCashIfZero: preserveCash,
              dryRun,
            }
          : {
              source: "alpaca",
              paper: alpacaPaper,
              apiKey: alpacaKey.trim() || undefined,
              apiSecret: alpacaSecret.trim() || undefined,
              dryRun,
            };

      const res = await fetch(`/api/investors/${investorId}/sync-broker`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-advisor-role": role,
        },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        diff?: BrokerSyncDiff;
        message?: string;
      };
      if (!res.ok || !data.diff) {
        setError(data.message || "Broker sync failed.");
        return;
      }
      if (dryRun) {
        setPreviewDiff(data.diff);
      } else {
        onSynced();
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-xs">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-rule bg-paper shadow-xl">
        <div className="flex items-center justify-between border-b border-rule px-5 py-3.5">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-gold">
              Read-Only Brokerage Holdings Sync
            </div>
            <h2 className="font-serif text-lg font-medium text-ink">
              Sync Holdings — {investorName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close broker sync"
            className="rounded-lg p-1.5 text-muted-ink hover:bg-linen hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Source Switcher */}
          <div className="inline-flex rounded-xl border border-rule bg-linen/60 p-1">
            {(
              [
                { id: "broker_csv", label: "Broker CSV (Fidelity / Schwab / IBKR)" },
                { id: "alpaca", label: "Alpaca API (Read-Only)" },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setPreviewDiff(null);
                  setError(null);
                }}
                className={cn(
                  "rounded-lg px-3 py-1.5 font-medium transition-colors",
                  tab === t.id ? "bg-paper text-ink shadow-2xs" : "text-muted-ink"
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === "broker_csv" ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-muted-ink">
                  Auto-detects Fidelity, Charles Schwab, Interactive Brokers,
                  Vanguard, Robinhood, or standard CSV exports (including cost basis &amp; cash sweep funds).
                </p>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-rule bg-linen/50 px-2.5 py-1.5 font-medium text-ink hover:bg-linen">
                  <Upload className="h-3.5 w-3.5 text-accent" />
                  <span>Upload .csv</span>
                  <input
                    type="file"
                    accept=".csv,text/csv,text/plain"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleFilePick(f);
                    }}
                  />
                </label>
              </div>

              <textarea
                rows={7}
                value={csvText}
                onChange={(e) => {
                  setCsvText(e.target.value);
                  setPreviewDiff(null);
                }}
                placeholder={"Symbol,Description,Quantity,Last Price,Current Value,Cost Basis Total\nNVDA,NVIDIA CORP,1580,$136.08,$215000,$124000\nQQQM,INVESCO NASDAQ 100 ETF,1120,$214.29,$240000,$182000\nSPAXX,FIDELITY GOVERNMENT MONEY MARKET,1,$1.00,$62000,$62000"}
                className="w-full rounded-xl border border-rule bg-linen/25 p-3 font-mono text-[11px] text-ink focus:outline-none"
              />

              <label className="inline-flex items-center gap-2 text-[11.5px] text-muted-ink">
                <input
                  type="checkbox"
                  checked={preserveCash}
                  onChange={(e) => setPreserveCash(e.target.checked)}
                />
                <span>Keep existing liquid cash reserve if CSV contains no cash/money-market row</span>
              </label>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-start gap-2 rounded-xl border border-rule bg-linen/30 p-3 text-[11.5px] text-muted-ink">
                <ShieldCheck className="h-4 w-4 shrink-0 text-accent mt-0.5" />
                <span>
                  Strictly read-only (`GET /v2/account` &amp; `GET /v2/positions`).
                  Leave fields blank to use server `.env` (`ALPACA_API_KEY` / `ALPACA_API_SECRET`),
                  or enter one-time session keys (never saved to disk).
                </span>
              </div>

              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1.5 font-medium text-ink">
                  <input
                    type="radio"
                    checked={alpacaPaper}
                    onChange={() => setAlpacaPaper(true)}
                  />
                  <span>Paper Account (`paper-api.alpaca.markets`)</span>
                </label>
                <label className="inline-flex items-center gap-1.5 font-medium text-ink">
                  <input
                    type="radio"
                    checked={!alpacaPaper}
                    onChange={() => setAlpacaPaper(false)}
                  />
                  <span>Live Account (`api.alpaca.markets`)</span>
                </label>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="text-[11px] text-muted-ink">API Key ID (optional if in .env)</span>
                  <input
                    type="text"
                    value={alpacaKey}
                    onChange={(e) => setAlpacaKey(e.target.value)}
                    placeholder="PK..."
                    className="w-full rounded-lg border border-rule bg-paper px-2.5 py-1.5 font-mono text-ink"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] text-muted-ink">API Secret (optional if in .env)</span>
                  <input
                    type="password"
                    value={alpacaSecret}
                    onChange={(e) => setAlpacaSecret(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-rule bg-paper px-2.5 py-1.5 font-mono text-ink"
                  />
                </label>
              </div>
            </div>
          )}

          {/* Reconciliation Diff Preview */}
          {previewDiff && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/8 p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] font-medium text-emerald-800 dark:text-emerald-300">
                <span>Preview Ready · {previewDiff.providerLabel}</span>
                <span>{previewDiff.positionsCount} positions parsed</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11.5px] tabular-nums">
                <div>
                  <span className="text-muted-ink">New Portfolio Total: </span>
                  <strong className="text-ink">
                    {formatCurrency(previewDiff.nextTotalUsd)}
                  </strong>{" "}
                  <span className="text-muted-ink">
                    ({previewDiff.totalDeltaUsd >= 0 ? "+" : ""}
                    {formatCurrency(previewDiff.totalDeltaUsd)})
                  </span>
                </div>
                <div>
                  <span className="text-muted-ink">Liquid Cash: </span>
                  <strong className="text-ink">
                    {formatCurrency(previewDiff.nextCashUsd)}
                  </strong>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 text-[11px] text-muted-ink">
                {previewDiff.addedSymbols.length > 0 && (
                  <span>
                    <strong className="text-emerald-700 dark:text-emerald-300">Added:</strong>{" "}
                    {previewDiff.addedSymbols.join(", ")}
                  </span>
                )}
                {previewDiff.updatedSymbols.length > 0 && (
                  <span>
                    <strong className="text-ink">Updated:</strong>{" "}
                    {previewDiff.updatedSymbols.join(", ")}
                  </span>
                )}
                {previewDiff.removedSymbols.length > 0 && (
                  <span>
                    <strong className="text-amber-800 dark:text-amber-300">Removed:</strong>{" "}
                    {previewDiff.removedSymbols.join(", ")}
                  </span>
                )}
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-rule pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-rule px-3.5 py-1.5 font-medium text-muted-ink hover:text-ink"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || (tab === "broker_csv" && !csvText.trim())}
              onClick={() => void runSync(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rule bg-linen/60 px-3.5 py-1.5 font-medium text-ink hover:bg-linen disabled:opacity-50"
            >
              <RefreshCw className={cn("h-3.5 w-3.5 text-accent", busy && "animate-spin")} />
              <span>Preview Diff</span>
            </button>
            <button
              type="button"
              disabled={busy || role === "VIEWER" || (tab === "broker_csv" && !csvText.trim())}
              onClick={() => void runSync(false)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-1.5 font-medium text-accent-fg hover:opacity-90 disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{busy ? "Syncing…" : "Apply Sync"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
