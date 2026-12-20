import { extractRetailerFromUrl, scrapeProductUrl, type ScrapedProductData } from './scraper.js';

export interface LiveSearchHit {
  url: string;
  title: string;
  snippet: string;
  retailer: string;
  price?: string;
  imageUrl?: string;
  dimensionsText?: string;
}

const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
};

function upscaleBingThumb(url?: string): string | undefined {
  if (!url) return undefined;
  return url
    .replace(/([?&])w=\d+/i, '$1w=600')
    .replace(/([?&])h=\d+/i, '$1h=600');
}

// =========================================================================
// 1. WEB-WIDE LIVE PRODUCT SEARCH (Amazon, Walmart, Wayfair, Target, Home Depot,
//    West Elm, Pottery Barn, Overstock, Kohl's, CB2, IKEA, & EVERYWHERE!)
// =========================================================================
async function searchBingShopping(query: string, limit = 16): Promise<LiveSearchHit[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    const url = `https://www.bing.com/shop?q=${encodeURIComponent(query)}`;
    const res = await fetch(url, { signal: controller.signal, headers: HEADERS });
    clearTimeout(timer);
    if (!res.ok) return [];
    const html = await res.text();

    const hits: LiveSearchHit[] = [];
    const seenUrls = new Set<string>();

    // Parse embedded CustomData JSON objects (contains exact direct PageUrl, Price, ToolTip title, and MediaUrl photo!)
    const matches = html.matchAll(/"CustomData":"(\{[^"]+\})"/g);
    for (const m of matches) {
      try {
        const unescaped = m[1]
          .replace(/\\u0022/g, '"')
          .replace(/\\u0026/g, '&')
          .replace(/\\u0027/g, "'")
          .replace(/\\u003c/g, '<')
          .replace(/\\u003e/g, '>')
          .replace(/\\\\/g, '\\');
        const obj = JSON.parse(unescaped) as {
          PageUrl?: string;
          MediaUrl?: string;
          ToolTip?: string;
          Price?: string;
        };

        const pageUrl = (obj.PageUrl || '').trim();
        if (!pageUrl.startsWith('http://') && !pageUrl.startsWith('https://')) continue;
        // Skip Bing internal URLs or generic search pages
        const low = pageUrl.toLowerCase();
        if (low.includes('bing.com/') || low.includes('/search?') || low.includes('/s?k=')) {
          continue;
        }

        const norm = pageUrl.split('#')[0].split('?')[0];
        if (seenUrls.has(norm)) continue;
        seenUrls.add(norm);

        const title = (obj.ToolTip || '').trim();
        if (!title || title.length < 4) continue;

        const retailer = extractRetailerFromUrl(pageUrl);
        const imageUrl = upscaleBingThumb(obj.MediaUrl);

        hits.push({
          url: pageUrl,
          title,
          snippet: `${title} — available at ${retailer}`,
          retailer,
          price: obj.Price ? String(obj.Price).trim() : undefined,
          imageUrl,
        });

        if (hits.length >= limit) break;
      } catch {
        // skip malformed entry
      }
    }

    return hits;
  } catch {
    return [];
  }
}

// =========================================================================
// 2. BOUTIQUE DESIGNER FURNITURE STORES (supplemental variety)
// =========================================================================
const BOUTIQUE_STORES = [
  { name: 'Lulu and Georgia', origin: 'https://www.luluandgeorgia.com' },
  { name: 'Inside Weather', origin: 'https://insideweather.com' },
  { name: 'Schoolhouse', origin: 'https://www.schoolhouse.com' },
  { name: 'Floyd', origin: 'https://floydhome.com' },
];

async function searchShopifyStore(
  store: { name: string; origin: string },
  query: string,
  limit = 2
): Promise<LiveSearchHit[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const url = `${store.origin}/search/suggest.json?q=${encodeURIComponent(
      query
    )}&resources[type]=product&resources[limit]=${limit}`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': HEADERS['User-Agent'] },
    });
    clearTimeout(timer);
    if (!res.ok || !(res.headers.get('content-type') || '').includes('json')) return [];
    const data = (await res.json()) as Record<string, unknown>;
    const products =
      (((data.resources as Record<string, unknown> | undefined)?.results as Record<string, unknown> | undefined)
        ?.products as Array<Record<string, unknown>>) || [];

    const hits: LiveSearchHit[] = [];
    for (const p of products) {
      if (typeof p.url !== 'string' || typeof p.title !== 'string') continue;
      const cleanPath = p.url.split('?')[0];
      const fullUrl = cleanPath.startsWith('http') ? cleanPath : `${store.origin}${cleanPath}`;
      const priceNum = Number(p.price);
      const priceText =
        Number.isFinite(priceNum) && priceNum > 0
          ? `$${priceNum.toLocaleString('en-US', { maximumFractionDigits: 0 })}`
          : undefined;
      let imgUrl =
        typeof p.image === 'string' && p.image.trim()
          ? p.image.trim()
          : typeof (p.featured_image as Record<string, unknown> | undefined)?.url === 'string'
            ? String((p.featured_image as Record<string, unknown>).url)
            : undefined;
      if (imgUrl?.startsWith('//')) imgUrl = 'https:' + imgUrl;
      hits.push({
        url: fullUrl,
        title: p.title.trim(),
        snippet: `${p.title} from ${store.name}`,
        retailer: store.name,
        price: priceText,
        imageUrl: imgUrl,
      });
    }
    return hits;
  } catch {
    return [];
  }
}

export interface EnrichedLiveProduct {
  hit: LiveSearchHit;
  scraped?: ScrapedProductData;
}

export async function searchLiveProductPages(params: {
  productType: string;
  style?: string;
  material?: string;
  retailer?: string;
  colorHint?: string;
  budgetMax?: number;
}): Promise<EnrichedLiveProduct[]> {
  const cleanType = params.productType.trim();
  const retailerClean = (params.retailer || '').trim();
  const colorWord = params.colorHint ? params.colorHint.split(' ')[0] : '';

  const richTerms = [params.style, params.material, colorWord, cleanType]
    .filter((x) => x && x.trim() && x.toLowerCase() !== 'any')
    .join(' ')
    .trim();

  const coreTerms = [params.material, cleanType]
    .filter((x) => x && x.trim() && x.toLowerCase() !== 'any')
    .join(' ')
    .trim();

  const promises: Promise<LiveSearchHit[]>[] = [];

  if (retailerClean) {
    // User asked for a specific store (e.g. Amazon, Walmart, Wayfair, Target, West Elm, IKEA, etc.)
    promises.push(searchBingShopping(`${richTerms} ${retailerClean}`, 16));
    promises.push(searchBingShopping(`${coreTerms} ${retailerClean}`, 12));
  } else {
    // Search EVERYWHERE: general web-wide + explicit major marketplace sweep (Amazon, Walmart, Wayfair, Target, Home Depot, West Elm)
    promises.push(searchBingShopping(richTerms || cleanType, 14));
    promises.push(searchBingShopping(`${coreTerms || cleanType} amazon walmart wayfair target`, 14));
    // Add a couple boutique stores for variety
    for (const st of BOUTIQUE_STORES.slice(0, 2)) {
      promises.push(searchShopifyStore(st, coreTerms || cleanType, 2));
    }
  }

  const settled = await Promise.allSettled(promises);
  const allHits: LiveSearchHit[] = [];
  const seenUrls = new Set<string>();

  for (const r of settled) {
    if (r.status !== 'fulfilled') continue;
    for (const hit of r.value) {
      const norm = hit.url.split('#')[0].split('?')[0];
      if (seenUrls.has(norm)) continue;
      // If user typed a specific retailer, prefer matching results
      if (
        retailerClean &&
        !hit.retailer.toLowerCase().includes(retailerClean.toLowerCase()) &&
        !hit.url.toLowerCase().includes(retailerClean.toLowerCase().replace(/\s+/g, ''))
      ) {
        continue;
      }
      seenUrls.add(norm);
      allHits.push(hit);
    }
  }

  // Fallback if retailer filter was too strict
  if (allHits.length === 0) {
    const fallback = await searchBingShopping(`${cleanType} ${retailerClean}`.trim(), 12);
    for (const hit of fallback) {
      const norm = hit.url.split('#')[0].split('?')[0];
      if (!seenUrls.has(norm)) {
        seenUrls.add(norm);
        allHits.push(hit);
      }
    }
  }

  // Interleave across ALL retailers so results showcase Amazon + Walmart + Wayfair + Target + West Elm + more side-by-side!
  const byRetailer = new Map<string, LiveSearchHit[]>();
  for (const h of allHits) {
    const arr = byRetailer.get(h.retailer) || [];
    arr.push(h);
    byRetailer.set(h.retailer, arr);
  }

  // Prioritize recognizable major + furniture retailers first in rotation
  const priorityOrder = [
    'Amazon',
    'Wayfair',
    'Walmart',
    'Target',
    'West Elm',
    'Home Depot',
    'Pottery Barn',
    'CB2',
    'Crate & Barrel',
    'Overstock',
    'IKEA',
    'Lulu and Georgia',
    'Inside Weather',
  ];
  const sortedRetailers = Array.from(byRetailer.keys()).sort((a, b) => {
    const ia = priorityOrder.indexOf(a);
    const ib = priorityOrder.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return 0;
  });

  const interleaved: LiveSearchHit[] = [];
  const maxRounds = retailerClean ? 10 : 3;
  for (let round = 0; round < maxRounds && interleaved.length < 12; round++) {
    for (const rName of sortedRetailers) {
      const item = byRetailer.get(rName)?.[round];
      if (item) {
        interleaved.push(item);
        if (interleaved.length >= 12) break;
      }
    }
  }

  // Bing Shopping hits ALREADY have real product title, direct URL, real price, and real high-res image!
  // Return them immediately for blazing speed (~0.6s total!)
  return interleaved.slice(0, 10).map((hit) => ({ hit }));
}

export async function findFallbackInfoForBlockedUrl(url: string): Promise<{
  title?: string;
  snippet?: string;
  imageUrl?: string;
}> {
  try {
    const u = new URL(url);
    const slug = u.pathname
      .split('/')
      .filter(Boolean)
      .filter((seg) => !/^(dp|ip|p|products?|pdp|[A-Z0-9]{10})$/i.test(seg))
      .pop()
      ?.replace(/[-_]/g, ' ')
      .replace(/\.html?$/i, '')
      .trim();
    const host = extractRetailerFromUrl(url);
    if (!slug) return {};
    const hits = await searchBingShopping(`${slug} ${host}`, 3);
    const best = hits[0];
    if (!best) return {};
    return { title: best.title, snippet: best.snippet, imageUrl: best.imageUrl };
  } catch {
    return {};
  }
}
