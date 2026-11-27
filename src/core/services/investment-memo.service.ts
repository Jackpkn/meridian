import type {
  ApprovalRequest,
  ChatMessage,
  ResearchThread,
} from "../domain/conversation";
import type { InvestorContext } from "../domain/investor";
import type { MonitorAlert } from "./opportunity-monitor.service";

export interface DigestQuoteSummary {
  symbol: string;
  provider: string;
  endClose: number;
  returnPct: number;
  windowEnd: string;
}

export interface ThresholdDigestResult {
  generatedAt: string;
  liveScanned: boolean;
  hasMaterialAlerts: boolean;
  alertCount: number;
  highSeverityCount: number;
  headline: string;
  markdown: string;
  slackText: string;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function inlineMarkdownToHtml(text: string): string {
  let out = escapeHtml(text);
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  return out;
}

function markdownToSimpleHtml(md: string): string {
  const lines = md.split(/\r?\n/);
  const html: string[] = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      html.push("</ul>");
      inList = false;
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      closeList();
      continue;
    }
    if (line.startsWith("### ")) {
      closeList();
      html.push(`<h4>${inlineMarkdownToHtml(line.slice(4))}</h4>`);
    } else if (line.startsWith("## ")) {
      closeList();
      html.push(`<h3>${inlineMarkdownToHtml(line.slice(3))}</h3>`);
    } else if (line.startsWith("# ")) {
      closeList();
      html.push(`<h2>${inlineMarkdownToHtml(line.slice(2))}</h2>`);
    } else if (/^[-*]\s+/.test(line)) {
      if (!inList) {
        html.push("<ul>");
        inList = true;
      }
      html.push(`<li>${inlineMarkdownToHtml(line.replace(/^[-*]\s+/, ""))}</li>`);
    } else {
      closeList();
      html.push(`<p>${inlineMarkdownToHtml(line)}</p>`);
    }
  }
  closeList();
  return html.join("\n");
}

/**
 * Pure Domain Export & Digest Renderer (zero I/O):
 * Generates client-ready Investment Committee Memos (Markdown & printable PDF HTML)
 * and threshold-only executive wealth digests (zero routine price spam).
 */
export class InvestmentMemoService {
  renderMarkdownMemo(params: {
    thread: ResearchThread;
    context: InvestorContext;
    messages: ChatMessage[];
    approvals: ApprovalRequest[];
  }): string {
    const { thread, context, messages, approvals } = params;
    const { profile, cashFlow } = context;
    const assistantMsgs = messages.filter((m) => m.role === "assistant" && m.content.trim());
    const userMsgs = messages.filter((m) => m.role === "user" && m.content.trim());
    const latestAssistant = assistantMsgs.at(-1);
    const latestPrompt = userMsgs.at(-1);
    const now = new Date().toISOString();

    const lines: string[] = [
      `# Meridian Investment Committee Brief`,
      "",
      `- **Client:** ${profile.displayName} (${profile.riskProfile} · ${profile.horizon})`,
      `- **Mandate:** ${profile.mandate}`,
      `- **Desk Thread:** ${thread.title}`,
      `- **Generated:** ${now}`,
      `- **Portfolio Value:** $${profile.portfolio.totalValue.toLocaleString("en-US")} | **Liquid Cash:** $${profile.portfolio.liquidCash.toLocaleString("en-US")} (${cashFlow.emergencyRunwayMonths} mo vs. ${profile.constraints.minEmergencyRunwayMonths}-mo floor)`,
      `- **Monthly Surplus:** $${cashFlow.monthlyInvestableSurplus.toLocaleString("en-US")}/mo | **Hard Exclusions:** ${profile.constraints.exclusions.join(", ") || "None"}`,
      "",
      "---",
      "",
    ];

    if (latestPrompt) {
      lines.push("## Research Mandate / Client Question", "", latestPrompt.content.trim(), "");
    }

    if (latestAssistant) {
      lines.push("## Verified Advisory Analysis", "", latestAssistant.content.trim(), "");

      const dg = latestAssistant.visuals?.decisionGates;
      if (dg) {
        lines.push(
          "## 5-Gate Sequential Decision Scorecard",
          "",
          `- **Instrument:** ${dg.symbol} · **Final Decision:** ${dg.finalDecision} · **Research Score:** ${dg.compositeResearchScore}/100`,
          `- **Risk-Budget Position Sizing:** Max Safe $${dg.positionSizing.maxSafeAmountUsd.toLocaleString("en-US")} (Proposed $${dg.positionSizing.proposedAmountUsd.toLocaleString("en-US")}) · Binding Constraint: ${dg.positionSizing.bindingConstraint}`,
          ...dg.gates.map(
            (g) => `- **Gate ${g.gateNumber} (${g.label}) — ${g.status.toUpperCase()}:** ${g.reason}`
          )
        );
        if (dg.taxAndCostImpact) {
          lines.push(`- **Layer 9 Tax & Friction:** ${dg.taxAndCostImpact.summary}`);
          if (dg.taxAndCostImpact.washSaleWarning) {
            lines.push(`- **Wash-Sale Alert:** ${dg.taxAndCostImpact.washSaleWarning}`);
          }
        }
        lines.push("");
      }

      const v = latestAssistant.verification;
      if (v) {
        lines.push(
          "## Verification & Risk Audit Receipt",
          "",
          `- **Numerical Grounding:** ${v.status} (${v.verifiedCount}/${v.totalClaimsChecked} verified · ${v.groundingRatePct}%)`,
          `- **Devil's Advocate Risk Critic:** ${v.criticReview?.verdict ?? "N/A"}${v.criticReview?.bearCase ? ` — ${v.criticReview.bearCase}` : ""}`,
          ...(v.criticReview?.invalidationTrigger
            ? [`- **Invalidation Trigger:** ${v.criticReview.invalidationTrigger}`]
            : []),
          ""
        );
        if (v.primarySourceUrls.length > 0) {
          lines.push("### Primary & Verified Sources", "");
          for (const url of v.primarySourceUrls) {
            lines.push(`- ${url}`);
          }
          lines.push("");
        }
      }
    } else {
      lines.push("## Advisory Summary", "", "_No completed advisory analysis in this thread yet._", "");
    }

    if (approvals.length > 0) {
      lines.push("## Human-in-the-Loop Decisions & Paper Ledger", "");
      for (const a of approvals) {
        lines.push(
          `- **${a.state.toUpperCase()}** · ${a.actionTitle} (${a.sizingOrScope})${a.executionSummary ? ` — ${a.executionSummary}` : ""}${a.decisionNote ? ` [Note: ${a.decisionNote}]` : ""}`
        );
      }
      lines.push("");
    }

    lines.push(
      "---",
      "_Prepared by Meridian Private Wealth Intelligence. Advisory analysis only; live brokerage routing is disabled._"
    );

    return lines.join("\n");
  }

  renderPrintableHtmlMemo(params: {
    thread: ResearchThread;
    context: InvestorContext;
    messages: ChatMessage[];
    approvals: ApprovalRequest[];
  }): string {
    const { thread, context, messages, approvals } = params;
    const { profile, cashFlow } = context;
    const assistantMsgs = messages.filter((m) => m.role === "assistant" && m.content.trim());
    const userMsgs = messages.filter((m) => m.role === "user" && m.content.trim());
    const latestAssistant = assistantMsgs.at(-1);
    const latestPrompt = userMsgs.at(-1);
    const dg = latestAssistant?.visuals?.decisionGates;
    const v = latestAssistant?.verification;
    const generatedAt = new Date().toLocaleString("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
    });

    const gatesHtml = dg
      ? `
      <section class="card">
        <div class="eyebrow">5-Gate Sequential Recommendation Engine · ${escapeHtml(dg.symbol)}</div>
        <div class="meta-row">
          <strong>Verdict: ${escapeHtml(dg.finalDecision)}</strong>
          <span>Research Score: ${dg.compositeResearchScore}/100</span>
          <span>Max Safe Size: $${dg.positionSizing.maxSafeAmountUsd.toLocaleString("en-US")}</span>
        </div>
        <table>
          <thead><tr><th>Gate</th><th>Status</th><th>Assessment</th></tr></thead>
          <tbody>
            ${dg.gates
              .map(
                (g) =>
                  `<tr><td>G${g.gateNumber} · ${escapeHtml(g.label)}</td><td class="status-${g.status}">${escapeHtml(g.status.toUpperCase())}</td><td>${escapeHtml(g.reason)}</td></tr>`
              )
              .join("")}
          </tbody>
        </table>
        <p class="small"><strong>Binding Constraint:</strong> ${escapeHtml(dg.positionSizing.bindingConstraint)} — ${escapeHtml(dg.positionSizing.sizingNote)}</p>
        ${
          dg.taxAndCostImpact
            ? `<p class="small"><strong>Layer 9 Tax &amp; Cost:</strong> ${escapeHtml(dg.taxAndCostImpact.summary)}${dg.taxAndCostImpact.washSaleWarning ? ` · <em>${escapeHtml(dg.taxAndCostImpact.washSaleWarning)}</em>` : ""}</p>`
            : ""
        }
      </section>`
      : "";

    const auditHtml = v
      ? `
      <section class="card">
        <div class="eyebrow">Institutional Verification &amp; Devil's Advocate Review</div>
        <div class="meta-row">
          <span><strong>Grounding:</strong> ${escapeHtml(v.status)} (${v.verifiedCount}/${v.totalClaimsChecked} · ${v.groundingRatePct}%)</span>
          ${v.criticReview ? `<span><strong>Risk Critic:</strong> ${escapeHtml(v.criticReview.verdict)}</span>` : ""}
        </div>
        ${v.criticReview?.bearCase ? `<p class="small"><strong>Counter-Case:</strong> ${escapeHtml(v.criticReview.bearCase)}</p>` : ""}
        ${v.criticReview?.invalidationTrigger ? `<p class="small"><strong>Invalidation Trigger:</strong> ${escapeHtml(v.criticReview.invalidationTrigger)}</p>` : ""}
        ${
          v.primarySourceUrls.length > 0
            ? `<ul>${v.primarySourceUrls
                .map(
                  (url) =>
                    `<li><a href="${escapeHtml(url)}" target="_blank" rel="noopener">${escapeHtml(url)}</a></li>`
                )
                .join("")}</ul>`
            : ""
        }
      </section>`
      : "";

    const approvalsHtml =
      approvals.length > 0
        ? `
      <section class="card">
        <div class="eyebrow">Human Approvals &amp; Paper Ledger Actions</div>
        <ul>
          ${approvals
            .map(
              (a) =>
                `<li><strong>${escapeHtml(a.state.toUpperCase())}</strong> · ${escapeHtml(a.actionTitle)} (${escapeHtml(a.sizingOrScope)})${a.executionSummary ? ` — ${escapeHtml(a.executionSummary)}` : ""}${a.decisionNote ? ` <em>"${escapeHtml(a.decisionNote)}"</em>` : ""}</li>`
            )
            .join("")}
        </ul>
      </section>`
        : "";

    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Meridian Investment Brief — ${escapeHtml(profile.displayName)}</title>
  <style>
    :root { --paper:#faf9f5; --linen:#f1efe8; --ink:#0f1d19; --muted:#576660; --rule:#dfddd3; --accent:#0b4f3e; --gold:#a97c32; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 32px 24px; background: var(--paper); color: var(--ink); font: 14px/1.6 -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif; }
    .container { max-width: 820px; margin: 0 auto; }
    header { border-bottom: 2px solid var(--accent); padding-bottom: 16px; margin-bottom: 22px; display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
    .eyebrow { font: 600 10.5px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: .08em; text-transform: uppercase; color: var(--gold); margin-bottom: 6px; }
    h1 { margin: 0; font: 500 26px/1.2 Georgia, "Newsreader", serif; color: var(--ink); }
    h2, h3, h4 { font-family: Georgia, "Newsreader", serif; color: var(--ink); margin: 16px 0 6px; }
    .print-btn { background: var(--accent); color: #f7faf8; border: 0; border-radius: 10px; padding: 8px 14px; font-size: 12px; font-weight: 600; cursor: pointer; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 18px; }
    .kpi { border: 1px solid var(--rule); border-radius: 10px; background: var(--linen); padding: 10px 12px; }
    .kpi .label { font-size: 11px; color: var(--muted); }
    .kpi .val { font: 600 15px/1.3 ui-monospace, SFMono-Regular, Menlo, monospace; margin-top: 2px; }
    .card { border: 1px solid var(--rule); border-radius: 12px; background: #fff; padding: 16px 18px; margin-bottom: 16px; }
    .meta-row { display: flex; flex-wrap: wrap; gap: 14px; font-size: 12px; margin-bottom: 10px; color: var(--muted); }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; margin: 10px 0; }
    th, td { text-align: left; border-bottom: 1px solid var(--rule); padding: 7px 8px; vertical-align: top; }
    th { font: 600 10.5px ui-monospace, monospace; text-transform: uppercase; color: var(--muted); }
    .status-pass { color: #047857; font-weight: 600; }
    .status-caution { color: #b45309; font-weight: 600; }
    .status-fail { color: #be123c; font-weight: 600; }
    .small { font-size: 12.5px; color: var(--muted); }
    .muted { color: var(--muted); font-size: 12px; }
    a { color: var(--accent); }
    code { font-family: ui-monospace, monospace; background: var(--linen); padding: 1px 5px; border-radius: 4px; font-size: 12px; }
    footer { margin-top: 24px; border-top: 1px solid var(--rule); padding-top: 12px; font-size: 11.5px; color: var(--muted); }
    @media print { .print-btn { display: none; } body { padding: 0; background: #fff; } .card { break-inside: avoid; } }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <div>
        <div class="eyebrow">Meridian Private Wealth · Investment Committee Brief</div>
        <h1>${escapeHtml(profile.displayName)} — ${escapeHtml(thread.title)}</h1>
        <div class="muted">${escapeHtml(profile.riskProfile)} · ${escapeHtml(profile.horizon)} · Generated ${escapeHtml(generatedAt)}</div>
      </div>
      <button class="print-btn" onclick="window.print()">Print / Save PDF</button>
    </header>

    <div class="kpi-grid">
      <div class="kpi"><div class="label">Portfolio Value</div><div class="val">$${profile.portfolio.totalValue.toLocaleString("en-US")}</div></div>
      <div class="kpi"><div class="label">Liquid Cash</div><div class="val">$${profile.portfolio.liquidCash.toLocaleString("en-US")}</div></div>
      <div class="kpi"><div class="label">Emergency Runway</div><div class="val">${cashFlow.emergencyRunwayMonths} mo / ${profile.constraints.minEmergencyRunwayMonths} mo</div></div>
      <div class="kpi"><div class="label">Monthly Surplus</div><div class="val">$${cashFlow.monthlyInvestableSurplus.toLocaleString("en-US")}/mo</div></div>
    </div>

    ${
      latestPrompt
        ? `<section class="card"><div class="eyebrow">Client Mandate Question</div><p>${escapeHtml(latestPrompt.content)}</p></section>`
        : ""
    }

    <section class="card">
      <div class="eyebrow">Advisory Analysis</div>
      ${
        latestAssistant
          ? markdownToSimpleHtml(latestAssistant.content)
          : "<p>No completed advisory brief in this thread yet.</p>"
      }
    </section>

    ${gatesHtml}
    ${approvalsHtml}
    ${auditHtml}

    <footer>
      Prepared by Meridian Private Wealth Intelligence · Mandate: ${escapeHtml(profile.mandate)} · Advisory research &amp; paper ledger only; live broker execution disabled.
    </footer>
  </div>
</body>
</html>`;
  }

  renderThresholdDigest(params: {
    alerts: MonitorAlert[];
    scannedQuotes: DigestQuoteSummary[];
    scannedAt: string;
    liveScanned: boolean;
  }): ThresholdDigestResult {
    const { alerts, scannedQuotes, scannedAt, liveScanned } = params;
    const highCount = alerts.filter((a) => a.severity === "high").length;
    const hasMaterialAlerts = alerts.length > 0;

    if (!hasMaterialAlerts) {
      const quietHeadline = "Meridian Wealth Digest: All monitored portfolios within configured thresholds (0 alerts).";
      return {
        generatedAt: scannedAt,
        liveScanned,
        hasMaterialAlerts: false,
        alertCount: 0,
        highSeverityCount: 0,
        headline: quietHeadline,
        markdown: `# ${quietHeadline}\n\n_Threshold-only monitor checked at ${scannedAt}. Zero breaches or trigger activations detected._`,
        slackText: quietHeadline,
      };
    }

    const headline = `Meridian Wealth Digest: ${alerts.length} material alert${alerts.length === 1 ? "" : "s"} (${highCount} high-priority)`;
    const lines: string[] = [
      `# ${headline}`,
      "",
      `- **Timestamp:** ${scannedAt}`,
      `- **Live Market Scan:** ${liveScanned ? `Verified (${scannedQuotes.length} tickers)` : "Portfolio-state scan"}`,
      "",
      "## Threshold-Triggered Alerts",
      "",
    ];

    for (const a of alerts) {
      lines.push(
        `- **[${a.severity.toUpperCase()}] ${a.investorName} — ${a.title}**`,
        `  ${a.summary}`
      );
    }

    if (scannedQuotes.length > 0) {
      lines.push(
        "",
        "## Live 30-Day Market Snapshot",
        "",
        scannedQuotes
          .map(
            (q) =>
              `- **${q.symbol}**: ${q.returnPct >= 0 ? "+" : ""}${q.returnPct.toFixed(1)}% (Close $${q.endClose}, ${q.provider} as of ${q.windowEnd})`
          )
          .join("\n")
      );
    }

    const slackLines = [
      `*${headline}*`,
      ...alerts.map(
        (a) => `• *[${a.severity.toUpperCase()}] ${a.investorName}* — ${a.title}: ${a.summary}`
      ),
    ];

    return {
      generatedAt: scannedAt,
      liveScanned,
      hasMaterialAlerts: true,
      alertCount: alerts.length,
      highSeverityCount: highCount,
      headline,
      markdown: lines.join("\n"),
      slackText: slackLines.join("\n"),
    };
  }
}
