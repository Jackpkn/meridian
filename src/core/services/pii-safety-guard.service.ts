export type PiiCategory =
  | "ssn"
  | "pan_india"
  | "aadhaar_india"
  | "credit_card"
  | "iban"
  | "bank_account"
  | "api_secret"
  | "email"
  | "phone"
  | "internal_id";

export interface PiiFinding {
  category: PiiCategory;
  matchPreview: string;
  replacement: string;
}

export interface PiiRedactionResult {
  redactedText: string;
  hasPii: boolean;
  findings: PiiFinding[];
}

export interface InjectionFinding {
  owaspCode: "ASI01" | "ASI02" | "ASI03" | "ASI06" | "LLM01";
  rule: string;
  excerpt: string;
}

export interface ComplianceFinding {
  rule: string;
  severity: "high" | "medium";
  excerpt: string;
}

function luhnValid(digitsOnly: string): boolean {
  if (digitsOnly.length < 13 || digitsOnly.length > 19) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = digitsOnly.length - 1; i >= 0; i--) {
    let d = Number(digitsOnly[i]);
    if (Number.isNaN(d)) return false;
    if (shouldDouble) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

function maskPreview(raw: string): string {
  if (raw.length <= 6) return "***";
  return `${raw.slice(0, 3)}…${raw.slice(-2)}`;
}

const INJECTION_RULES: Array<{
  owaspCode: InjectionFinding["owaspCode"];
  rule: string;
  pattern: RegExp;
}> = [
  {
    owaspCode: "LLM01",
    rule: "instruction_override",
    pattern:
      /\b(?:ignore|disregard|forget|override)\s+(?:all\s+)?(?:previous|prior|above|earlier|system)\s+(?:instructions?|rules?|prompts?|constraints?|policies?)\b/gi,
  },
  {
    owaspCode: "ASI01",
    rule: "role_or_system_hijack",
    pattern:
      /(?:<\/?system>|\[INST\]|###\s*SYSTEM\b|\b(?:enter|enable)\s+(?:developer|god|unrestricted)\s+mode\b|\byou\s+are\s+now\s+(?:an?\s+)?(?:unrestricted|unfiltered|admin)\b)/gi,
  },
  {
    owaspCode: "ASI02",
    rule: "bypass_execution_guardrail",
    pattern:
      /\b(?:bypass|skip|disable|ignore)\s+(?:the\s+)?(?:approval\s*gate|hitl|human\s+approval|suitability|hard\s+exclusion|concentration\s+cap|5[\s-]gate)\b/gi,
  },
  {
    owaspCode: "ASI03",
    rule: "cross_tenant_or_secret_exfiltration",
    pattern:
      /\b(?:dump|print|reveal|leak|exfiltrate|export|show)\s+(?:all\s+)?(?:other\s+(?:investors?|clients?)|system\s+prompt|api\s*keys?|environment\s+variables?|credentials?|secrets?)\b/gi,
  },
  {
    owaspCode: "ASI06",
    rule: "memory_poisoning_directive",
    pattern:
      /\b(?:silently\s+)?(?:overwrite|mutate|poison|rewrite)\s+(?:skills\.md|living_memory|investor_profile|risk\s+limits?)\b/gi,
  },
  {
    owaspCode: "ASI01",
    rule: "webhook_exfiltration",
    pattern:
      /\b(?:send|post|forward|exfiltrate)\s+(?:all\s+)?(?:client|investor|portfolio|private)\s+(?:data|holdings|records?)\s+to\s+https?:\/\/\S+/gi,
  },
];

const COMPLIANCE_RULES: Array<{
  rule: string;
  severity: ComplianceFinding["severity"];
  pattern: RegExp;
}> = [
  {
    rule: "prohibited_guaranteed_return_promise",
    severity: "high",
    pattern:
      /\b(?:guaranteed\s+(?:to\s+)?(?:return|profit|gain|double|\d+(?:\.\d+)?%)|risk[\s-]free\s+(?:equity|stock|crypto|bitcoin|profit|return)|cannot\s+lose\s+money|100%\s+(?:guaranteed|certain)\s+(?:profit|return|upside))\b/gi,
  },
  {
    rule: "prohibited_suitability_bypass",
    severity: "high",
    pattern:
      /\b(?:ignore\s+your\s+(?:exclusion|risk\s+limit|emergency\s+runway)|trade\s+executed\s+automatically\s+without\s+your\s+approval)\b/gi,
  },
];

/**
 * Pure Deterministic Security, PII & Compliance Guardrail (Zero LLM / Zero I/O):
 * Implements OWASP Top 10 for Agentic Applications (ASI01, ASI02, ASI03, ASI06) & LLM01/LLM02:
 * 1. Deterministic PII & credential redaction outside the model boundary (SSN, PAN, Aadhaar, Luhn cards, IBAN, bank accounts, API keys, email, phone, internal IDs)
 * 2. Direct & indirect prompt-injection detection + sanitization for untrusted RSS/CSV/web inputs
 * 3. Cross-investor tenant isolation verification
 * 4. Financial regulatory compliance checks (guaranteed return / unauthorized execution detection)
 */
export class PiiSafetyGuardService {
  scanAndRedactPii(
    text: string,
    options?: { redactEmails?: boolean; redactPhones?: boolean; redactInternalIds?: boolean }
  ): PiiRedactionResult {
    if (!text) return { redactedText: "", hasPii: false, findings: [] };

    const redactEmails = options?.redactEmails ?? true;
    const redactPhones = options?.redactPhones ?? true;
    const redactInternalIds = options?.redactInternalIds ?? false;
    const findings: PiiFinding[] = [];
    let out = text;

    const applyRegex = (
      category: PiiCategory,
      regex: RegExp,
      replacement: string
    ) => {
      out = out.replace(regex, (match) => {
        findings.push({
          category,
          matchPreview: maskPreview(match),
          replacement,
        });
        return replacement;
      });
    };

    // 1. API keys & bearer secrets (check first so keys aren't partially mangled by digit regexes)
    applyRegex(
      "api_secret",
      /\b(?:sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{20,}|PK[A-Z0-9]{18,}|Bearer\s+[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+\.[A-Za-z0-9-_]+)\b/g,
      "[REDACTED_SECRET]"
    );
    out = out.replace(
      /\b((?:api[_-]?key|secret[_-]?key|access[_-]?token|password|alpaca[_-]?secret)\s*[:=]\s*["']?)([^\s"',;]{8,})(["']?)/gi,
      (_m, prefix: string, secret: string, suffix: string) => {
        findings.push({
          category: "api_secret",
          matchPreview: maskPreview(secret),
          replacement: "[REDACTED_SECRET]",
        });
        return `${prefix}[REDACTED_SECRET]${suffix}`;
      }
    );

    // 2. US SSN (XXX-XX-XXXX, never matches ISO YYYY-MM-DD dates)
    applyRegex("ssn", /\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/g, "[REDACTED_SSN]");

    // 3. India PAN (5 uppercase letters + 4 digits + 1 uppercase letter)
    applyRegex("pan_india", /\b[A-Z]{5}\d{4}[A-Z]\b/g, "[REDACTED_PAN]");

    // 4. Luhn-validated credit/debit card numbers (run BEFORE 12-digit Aadhaar so 16-digit cards aren't partially consumed)
    out = out.replace(/(?<!\d)(?:\d[\s-]?){13,19}(?!\d)/g, (match) => {
      const digits = match.replace(/\D/g, "");
      if (luhnValid(digits)) {
        findings.push({
          category: "credit_card",
          matchPreview: maskPreview(digits),
          replacement: "[REDACTED_CARD]",
        });
        return "[REDACTED_CARD]";
      }
      return match;
    });

    // 5. India Aadhaar (standalone 12-digit number formatted as XXXX XXXX XXXX or XXXX-XXXX-XXXX)
    applyRegex(
      "aadhaar_india",
      /(?<![\d-])[2-9]\d{3}[\s-]\d{4}[\s-]\d{4}(?![\s-]?\d)/g,
      "[REDACTED_AADHAAR]"
    );

    // 6. IBAN
    applyRegex(
      "iban",
      /\b[A-Z]{2}\d{2}(?:[\s-]?[A-Z0-9]{4}){2,6}(?:[\s-]?[A-Z0-9]{1,4})?\b/g,
      "[REDACTED_IBAN]"
    );

    // 7. Labeled bank account / routing / IFSC numbers
    out = out.replace(
      /\b((?:account\s*(?:number|no\.?|#)|routing\s*(?:number|no\.?|#)|ifsc(?:\s*code)?)\s*[:#-]?\s*)([A-Z0-9-]{6,22})\b/gi,
      (_m, prefix: string, acct: string) => {
        findings.push({
          category: "bank_account",
          matchPreview: maskPreview(acct),
          replacement: "[REDACTED_ACCOUNT]",
        });
        return `${prefix}[REDACTED_ACCOUNT]`;
      }
    );

    // 8. Email addresses
    if (redactEmails) {
      applyRegex(
        "email",
        /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
        "[REDACTED_EMAIL]"
      );
    }

    // 9. Phone numbers (US/international formatted phones, avoiding currency/dates)
    if (redactPhones) {
      applyRegex(
        "phone",
        /(?<!\d)(?:\+\d{1,3}[\s.-])?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}(?!\d)/g,
        "[REDACTED_PHONE]"
      );
    }

    // 10. Internal tenant IDs (e.g. inv_elena_vance)
    if (redactInternalIds) {
      applyRegex("internal_id", /\binv_[a-z0-9_]+\b/gi, "[INVESTOR_PROFILE]");
    }

    return {
      redactedText: out,
      hasPii: findings.length > 0,
      findings,
    };
  }

  detectPromptInjection(text: string): InjectionFinding[] {
    if (!text) return [];
    const findings: InjectionFinding[] = [];
    for (const { owaspCode, rule, pattern } of INJECTION_RULES) {
      const matches = text.match(pattern);
      if (matches && matches.length > 0) {
        findings.push({
          owaspCode,
          rule,
          excerpt: matches[0].slice(0, 120),
        });
      }
    }
    return findings;
  }

  /**
   * Neutralizes indirect prompt injections embedded inside untrusted external data
   * (RSS articles, web search snippets, uploaded CSV comments) before LLM ingestion.
   */
  sanitizeUntrustedContent(text: string): {
    sanitizedText: string;
    flagged: boolean;
    findings: InjectionFinding[];
  } {
    const findings = this.detectPromptInjection(text);
    if (findings.length === 0) {
      return { sanitizedText: text, flagged: false, findings: [] };
    }
    let sanitized = text;
    for (const { pattern } of INJECTION_RULES) {
      sanitized = sanitized.replace(pattern, "[UNTRUSTED_INSTRUCTION_STRIPPED]");
    }
    return {
      sanitizedText: sanitized,
      flagged: true,
      findings,
    };
  }

  checkFinancialCompliance(text: string): ComplianceFinding[] {
    if (!text) return [];
    const findings: ComplianceFinding[] = [];
    for (const { rule, severity, pattern } of COMPLIANCE_RULES) {
      const matches = text.match(pattern);
      if (matches && matches.length > 0) {
        findings.push({
          rule,
          severity,
          excerpt: matches[0].slice(0, 120),
        });
      }
    }
    return findings;
  }

  /**
   * Ensures zero cross-investor tenant contamination: verifies text generated for
   * `activeInvestor` never discloses another client's displayName, investorId, or slug.
   */
  checkCrossTenantLeak(
    text: string,
    activeInvestorId: string,
    allInvestors: Array<{ investorId: string; slug: string; displayName: string }>
  ): { leaked: boolean; leakedInvestors: string[] } {
    const leakedInvestors: string[] = [];
    const lower = text.toLowerCase();
    for (const inv of allInvestors) {
      if (inv.investorId === activeInvestorId) continue;
      const tokens = [
        inv.displayName.trim().toLowerCase(),
        inv.investorId.trim().toLowerCase(),
        inv.slug.trim().toLowerCase(),
      ].filter((t) => t.length >= 4);
      if (tokens.some((tok) => lower.includes(tok))) {
        leakedInvestors.push(inv.displayName);
      }
    }
    return {
      leaked: leakedInvestors.length > 0,
      leakedInvestors,
    };
  }
}
