import { downloadPrices, type PriceDeps } from './prices';

/** The price list's dependencies in the extension: the download (no local component needed) and the clock. */
export function priceDeps(): PriceDeps {
  return { fetchPrices: () => downloadPrices(), now: () => Date.now() };
}
