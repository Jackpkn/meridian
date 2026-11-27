import type {
  MacroDriverSnapshot,
  MarketMoveWindow,
  RawFeedArticle,
} from "../domain/market";

export interface MarketPricePort {
  readonly providerName: string;
  fetchPriceWindow(params: {
    symbol: string;
    lookbackDays: number;
    signal?: AbortSignal;
  }): Promise<MarketMoveWindow>;
}

export interface MacroSeriesPort {
  readonly providerName: string;
  fetchMacroSeries(params: {
    seriesIds: string[];
    lookbackDays: number;
    signal?: AbortSignal;
  }): Promise<MacroDriverSnapshot[]>;
}

export interface PrimaryFeedPort {
  readonly providerName: string;
  fetchPrimaryArticles(params: {
    query: string;
    lookbackDays: number;
    maxItems?: number;
    signal?: AbortSignal;
  }): Promise<{
    sourcesQueried: string[];
    articles: RawFeedArticle[];
    warnings: string[];
  }>;
}
