import type { CompanyFundamentals } from "../domain/decision";

export interface FundamentalsPort {
  readonly providerName: string;
  fetchFundamentals(params: {
    ticker: string;
    signal?: AbortSignal;
  }): Promise<CompanyFundamentals>;
}
