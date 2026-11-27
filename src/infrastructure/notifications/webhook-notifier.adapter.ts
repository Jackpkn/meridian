import type {
  DigestQuoteSummary,
  ThresholdDigestResult,
} from "@/core/services/investment-memo.service";
import type { MonitorAlert } from "@/core/services/opportunity-monitor.service";

export interface WebhookDeliveryAttempt {
  destination: string;
  format: "slack" | "discord" | "generic_json";
  ok: boolean;
  statusCode: number | null;
  error?: string;
}

export interface WebhookDispatchResult {
  pushed: boolean;
  skippedReason: string | null;
  attempts: WebhookDeliveryAttempt[];
}

/**
 * Validates outbound webhook URLs strictly as HTTPS and rejects loopback/private/link-local
 * addresses to prevent SSRF attacks when users supply a custom destination URL.
 */
export function validateSafeWebhookUrl(rawUrl: string): {
  valid: boolean;
  url?: URL;
  reason?: string;
} {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== "https:") {
      return { valid: false, reason: "Webhook URL must use https://." };
    }
    const host = u.hostname.toLowerCase();
    if (
      host === "localhost" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host.startsWith("127.") ||
      host.startsWith("10.") ||
      host.startsWith("169.254.") ||
      host.startsWith("192.168.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return {
        valid: false,
        reason: "Private, loopback, or metadata webhook hosts are blocked.",
      };
    }
    return { valid: true, url: u };
  } catch {
    return { valid: false, reason: "Malformed webhook URL." };
  }
}

function detectFormat(u: URL): WebhookDeliveryAttempt["format"] {
  const host = u.hostname.toLowerCase();
  if (host.includes("hooks.slack.com")) return "slack";
  if (host.includes("discord.com") || host.includes("discordapp.com")) return "discord";
  return "generic_json";
}

function buildPayload(
  format: WebhookDeliveryAttempt["format"],
  digest: ThresholdDigestResult,
  alerts: MonitorAlert[],
  scannedQuotes: DigestQuoteSummary[]
): Record<string, unknown> {
  if (format === "slack") {
    return {
      text: digest.slackText,
      blocks: [
        {
          type: "header",
          text: {
            type: "plain_text",
            text: digest.headline.slice(0, 145),
          },
        },
        {
          type: "section",
          text: {
            type: "mrkdwn",
            text: digest.slackText.slice(0, 2900),
          },
        },
      ],
    };
  }

  if (format === "discord") {
    return {
      content: digest.slackText.slice(0, 1950),
    };
  }

  return {
    service: "meridian-wealth-monitor",
    generatedAt: digest.generatedAt,
    liveScanned: digest.liveScanned,
    hasMaterialAlerts: digest.hasMaterialAlerts,
    alertCount: digest.alertCount,
    highSeverityCount: digest.highSeverityCount,
    headline: digest.headline,
    alerts,
    scannedQuotes,
    markdown: digest.markdown,
  };
}

/**
 * Threshold-Only Outbound Alert Dispatcher:
 * Delivers executive wealth digests to Slack, Discord, or generic HTTPS JSON webhooks
 * ONLY when material threshold breaches exist (unless `forceTest: true` is explicitly passed).
 */
export class WebhookNotifierAdapter {
  async dispatch(params: {
    digest: ThresholdDigestResult;
    alerts: MonitorAlert[];
    scannedQuotes: DigestQuoteSummary[];
    overrideWebhookUrl?: string;
    forceTest?: boolean;
  }): Promise<WebhookDispatchResult> {
    const { digest, alerts, scannedQuotes, overrideWebhookUrl, forceTest = false } = params;

    if (!digest.hasMaterialAlerts && !forceTest) {
      return {
        pushed: false,
        skippedReason:
          "All monitored portfolios are within configured thresholds (zero routine spam).",
        attempts: [],
      };
    }

    const rawTargets = [
      ...(overrideWebhookUrl?.trim() ? [overrideWebhookUrl.trim()] : []),
      ...(process.env.SLACK_WEBHOOK_URL?.trim() ? [process.env.SLACK_WEBHOOK_URL.trim()] : []),
      ...(process.env.ALERT_WEBHOOK_URL?.trim() ? [process.env.ALERT_WEBHOOK_URL.trim()] : []),
    ];
    const uniqueTargets = Array.from(new Set(rawTargets));

    if (uniqueTargets.length === 0) {
      return {
        pushed: false,
        skippedReason:
          "No webhook configured. Set SLACK_WEBHOOK_URL / ALERT_WEBHOOK_URL or supply an https:// webhook URL.",
        attempts: [],
      };
    }

    const attempts: WebhookDeliveryAttempt[] = [];
    for (const raw of uniqueTargets) {
      const check = validateSafeWebhookUrl(raw);
      if (!check.valid || !check.url) {
        attempts.push({
          destination: raw.slice(0, 48),
          format: "generic_json",
          ok: false,
          statusCode: null,
          error: check.reason,
        });
        continue;
      }

      const format = detectFormat(check.url);
      const body = buildPayload(format, digest, alerts, scannedQuotes);
      const redactedHost = `${check.url.protocol}//${check.url.hostname}/…`;

      try {
        const res = await fetch(check.url.toString(), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(6000),
        });
        attempts.push({
          destination: redactedHost,
          format,
          ok: res.ok,
          statusCode: res.status,
          ...(!res.ok ? { error: `HTTP ${res.status}` } : {}),
        });
      } catch (err) {
        attempts.push({
          destination: redactedHost,
          format,
          ok: false,
          statusCode: null,
          error: err instanceof Error ? err.message : "Network error",
        });
      }
    }

    return {
      pushed: attempts.some((a) => a.ok),
      skippedReason: null,
      attempts,
    };
  }
}
