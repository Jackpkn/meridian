import type {
  CryptoDerivativesSnapshot,
  SecFilingsSnapshot,
} from "../domain/cross-asset";

export interface CryptoDerivativesPort {
  readonly providerName: string;
  fetchDerivatives(params: {
    symbol: string;
    lookbackDays: number;
    signal?: AbortSignal;
  }): Promise<CryptoDerivativesSnapshot>;
}

export interface SecFilingsPort {
  readonly providerName: string;
  fetchRecentFilings(params: {
    ticker: string;
    lookbackDays: number;
    signal?: AbortSignal;
  }): Promise<SecFilingsSnapshot>;
}
