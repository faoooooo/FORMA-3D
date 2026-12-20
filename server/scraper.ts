export interface ScrapedProductData {
  url: string;
  finalUrl?: string;
  title?: string;
  brand?: string;
  retailer?: string;
  price?: string;
  description?: string;
  images: string[];
  rawTextSnippet: string;
  extractedDimensions?: {
    width?: number; // meters
    depth?: number; // meters
    height?: number; // meters
  };
  fetchedImagesBase64: Array<{ data: string; mimeType: string; url: string }>;
  scrapeBlocked?: boolean;
}

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'en-US,en;q=0.9',
};

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\\u0026/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseNumberWithFraction(raw: string): number {
  const s = raw.trim();
  const fracMatch = s.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (fracMatch) {
    return parseInt(fracMatch[1], 10) + parseInt(fracMatch[2], 10) / parseInt(fracMatch[3], 10);
  }
  return parseFloat(s);
}

function toMeters(value: number, unit?: string): number {
  const u = (unit || 'in').toLowerCase().trim();
  if (u.startsWith('cm')) return value / 100;
  if (u.startsWith('mm')) return value / 1000;
  if (u === 'm' || u.startsWith('meter')) return value;
  if (u.startsWith('ft') || u === "'" || u.startsWith('feet')) return value * 0.3048;
  return value * 0.0254;
}

export function extractDimensionsFromText(
  text: string
): { width?: number; depth?: number; height?: number } | undefined {
  const res: { width?: number; depth?: number; height?: number } = {};
  if (!text) return undefined;

  // Pattern 1: 84" W x 36" D x 32" H  or  31 1/2" W x 30" D x 32" H
  const labeledRegex =
    /(\d+(?:\s+\d+\/\d+|\.\d+)?)\s*(?:"|''|”|in\.?|inches|cm|mm|ft)?\s*(W|Width|D|Depth|L|Length|H|Height|Dia\.?|Diameter)\b/gi;
  let match: RegExpExecArray | null;
  while ((match = labeledRegex.exec(text)) !== null) {
    const val = parseNumberWithFraction(match[1]);
    if (!Number.isFinite(val)) continue;
    const label = match[2].toLowerCase();
    const snippet = match[0].toLowerCase();
    const unit = snippet.includes('cm')
      ? 'cm'
      : snippet.includes('mm')
        ? 'mm'
        : snippet.includes('ft')
          ? 'ft'
          : 'in';
    const meters = toMeters(val, unit);
    if (meters < 0.04 || meters > 6.5) continue;
    if ((label === 'w' || label === 'width') && !res.width) res.width = meters;
    if ((label === 'd' || label === 'depth' || label === 'l' || label === 'length') && !res.depth) {
      res.depth = meters;
    }
    if ((label === 'h' || label === 'height') && !res.height) res.height = meters;
    if (label.startsWith('dia')) {
      if (!res.width) res.width = meters;
      if (!res.depth) res.depth = meters;
    }
  }

  // Pattern 2: Width: 84 in, Depth: 36 in, Height: 32 in (including IKEA fractions)
  const keyValRegex =
    /(?:Overall\s+)?(Width|Depth|Length|Height|Diameter)\s*[:=-]\s*(\d+(?:\s+\d+\/\d+|\.\d+)?)\s*(?:"|''|”|in\.?|inches|cm|mm|ft|m)?/gi;
  while ((match = keyValRegex.exec(text)) !== null) {
    const label = match[1].toLowerCase();
    const val = parseNumberWithFraction(match[2]);
    if (!Number.isFinite(val)) continue;
    const snippet = match[0].toLowerCase();
    const unit = snippet.includes('cm')
      ? 'cm'
      : snippet.includes('mm')
        ? 'mm'
        : snippet.includes('ft')
          ? 'ft'
          : 'in';
    const meters = toMeters(val, unit);
    if (meters < 0.04 || meters > 6.5) continue;
    if (label === 'width' && !res.width) res.width = meters;
    if ((label === 'depth' || label === 'length') && !res.depth) res.depth = meters;
    if (label === 'height' && !res.height) res.height = meters;
    if (label === 'diameter') {
      if (!res.width) res.width = meters;
      if (!res.depth) res.depth = meters;
    }
  }

  // Pattern 3: Unlabeled triple e.g. 84 x 36 x 32 inches or 210 x 90 x 80 cm
  if (!res.width && !res.depth && !res.height) {
    const triple = text.match(
      /(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)\s*[x×]\s*(\d+(?:\.\d+)?)\s*(?:"|''|”|in\.?|inches|cm|mm)/i
    );
    if (triple) {
      const unit = triple[0].toLowerCase().includes('cm')
        ? 'cm'
        : triple[0].toLowerCase().includes('mm')
          ? 'mm'
          : 'in';
      const a = toMeters(parseFloat(triple[1]), unit);
      const b = toMeters(parseFloat(triple[2]), unit);
      const c = toMeters(parseFloat(triple[3]), unit);
      if (a >= 0.08 && a <= 6 && b >= 0.08 && b <= 6 && c >= 0.04 && c <= 4) {
        res.width = a;
        res.depth = b;
        res.height = c;
      }
    }
  }

  if (res.width || res.depth || res.height) return res;
  return undefined;
}

function isLikelyProductImage(url: string): boolean {
  const low = url.toLowerCase();
  if (!low.startsWith('http://') && !low.startsWith('https://')) return false;
  const badPatterns = [
    '.svg',
    '.ico',
    'favicon',
    'logo',
    'sprite',
    'pixel',
    '1x1',
    'spacer',
    'badge',
    'icon',
    'avatar',
    'flag',
    'spinner',
    'loading',
    'doubleclick',
    'facebook.com/tr',
    'analytics',
    'pinterest.com/ct',
    'bat.bing',
    'klarna',
    'affirm',
    'paypal',
    'visa',
    'mastercard',
    'amex',
    'trustpilot',
  ];
  return !badPatterns.some((b) => low.includes(b));
}

function resolveUrl(raw: string, base: string): string | null {
  try {
    const cleaned = decodeHtmlEntities(raw).replace(/^\/\//, 'https://');
    if (cleaned.startsWith('data:')) return null;
    const u = new URL(cleaned, base).toString();
    return isLikelyProductImage(u) ? u : null;
  } catch {
    return null;
  }
}

export async function fetchImageAsBase64(
  imageUrl: string,
  timeoutMs = 4500
): Promise<{ data: string; mimeType: string; url: string } | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(imageUrl, {
      signal: controller.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': BROWSER_HEADERS['User-Agent'],
        Accept: 'image/jpeg,image/png,image/webp,image/*,*/*;q=0.8',
        Referer: new URL(imageUrl).origin + '/',
      },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const contentType = (res.headers.get('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
    // Gemini Vision accepts jpeg, png, webp, gif
    if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(contentType)) {
      return null;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    // Skip tiny icons (< 3KB) and oversized (> 5MB)
    if (buf.byteLength < 3000 || buf.byteLength > 5_000_000) return null;
    return {
      data: buf.toString('base64'),
      mimeType: contentType === 'image/jpg' ? 'image/jpeg' : contentType,
      url: imageUrl,
    };
  } catch {
    return null;
  }
}

export function extractRetailerFromUrl(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
    const map: Record<string, string> = {
      'ikea.com': 'IKEA',
      'westelm.com': 'West Elm',
      'cb2.com': 'CB2',
      'crateandbarrel.com': 'Crate & Barrel',
      'article.com': 'Article',
      'wayfair.com': 'Wayfair',
      'allmodern.com': 'AllModern',
      'jossandmain.com': 'Joss & Main',
      'target.com': 'Target',
      'amazon.com': 'Amazon',
      'potterybarn.com': 'Pottery Barn',
      'castlery.com': 'Castlery',
      'homedepot.com': 'Home Depot',
      'lowes.com': "Lowe's",
      'walmart.com': 'Walmart',
      'anthropologie.com': 'Anthropologie',
      'urbanoutfitters.com': 'Urban Outfitters',
      'ashleyfurniture.com': 'Ashley Furniture',
      'roomandboard.com': 'Room & Board',
      'dwr.com': 'Design Within Reach',
      'burrow.com': 'Burrow',
      'joybird.com': 'Joybird',
      'crateandkids.com': 'Crate & Kids',
      'worldmarket.com': 'World Market',
      'overstock.com': 'Overstock',
      'bedbathandbeyond.com': 'Bed Bath & Beyond',
      'etsy.com': 'Etsy',
      'bluDot.com': 'Blu Dot',
      'bludot.com': 'Blu Dot',
    };
    for (const [domain, name] of Object.entries(map)) {
      if (host === domain || host.endsWith('.' + domain)) return name;
    }
    const root = host.split('.')[0];
    return root.charAt(0).toUpperCase() + root.slice(1);
  } catch {
    return 'Online Store';
  }
}

export async function scrapeProductUrl(
  url: string,
  options: { fetchImages?: boolean; maxImages?: number; timeoutMs?: number } = {}
): Promise<ScrapedProductData> {
  const { fetchImages = true, maxImages = 3, timeoutMs = 6500 } = options;

  const result: ScrapedProductData = {
    url,
    retailer: extractRetailerFromUrl(url),
    images: [],
    rawTextSnippet: '',
    fetchedImagesBase64: [],
  };

  // Fast path: Shopify stores expose rich structured JSON at /products/<handle>.json (or /search/suggest.json if .json is rate-limited!)
  try {
    const parsedUrl = new URL(url);
    const cleanPath = parsedUrl.pathname.replace(/\/$/, '');
    if (/\/products\/[^/]+$/i.test(cleanPath)) {
      const handle = cleanPath.split('/').pop() || '';
      const jsonEndpoint = `${parsedUrl.origin}${cleanPath}.json`;
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 3500);
      const jr = await fetch(jsonEndpoint, {
        signal: ctrl.signal,
        headers: { Accept: 'application/json', 'User-Agent': BROWSER_HEADERS['User-Agent'] },
      });
      clearTimeout(t);
      if (jr.ok && (jr.headers.get('content-type') || '').includes('json')) {
        const jdata = (await jr.json()) as { product?: Record<string, unknown> };
        const p = jdata?.product;
        if (p) {
          if (typeof p.title === 'string') result.title = p.title;
          if (typeof p.vendor === 'string') result.brand = p.vendor;
          if (typeof p.body_html === 'string') {
            const plain = decodeHtmlEntities(p.body_html.replace(/<[^>]+>/g, ' '));
            result.description = plain.slice(0, 1200);
            result.rawTextSnippet = plain.slice(0, 6000);
          }
          const variants = Array.isArray(p.variants) ? (p.variants as Array<Record<string, unknown>>) : [];
          if (variants[0]?.price) result.price = `$${variants[0].price}`;
          const imgs = Array.isArray(p.images) ? (p.images as Array<Record<string, unknown>>) : [];
          for (const im of imgs) {
            if (typeof im.src === 'string' && isLikelyProductImage(im.src)) {
              result.images.push(im.src);
            }
          }
        }
      } else if (handle) {
        // Fallback for Shopify stores that rate-limit .json: predictive search returns title, price, body & featured image!
        const sq = handle.replace(/[-_]+/g, ' ');
        const sr = await fetch(
          `${parsedUrl.origin}/search/suggest.json?q=${encodeURIComponent(sq)}&resources[type]=product&resources[limit]=3`,
          { headers: { Accept: 'application/json', 'User-Agent': BROWSER_HEADERS['User-Agent'] } }
        ).catch(() => null);
        if (sr && sr.ok && (sr.headers.get('content-type') || '').includes('json')) {
          const sj = (await sr.json()) as Record<string, unknown>;
          const prods =
            ((sj.resources as Record<string, unknown> | undefined)?.results as Record<string, unknown> | undefined)
              ?.products as Array<Record<string, unknown>> | undefined;
          const match = prods?.find((p) => String(p.url || '').includes(handle)) || prods?.[0];
          if (match) {
            if (typeof match.title === 'string' && !result.title) result.title = match.title;
            if (match.price && !result.price) result.price = `$${match.price}`;
            if (typeof match.body === 'string' && !result.description) {
              result.description = decodeHtmlEntities(match.body.replace(/<[^>]+>/g, ' ')).slice(0, 1200);
            }
            const img =
              typeof match.image === 'string'
                ? match.image
                : typeof (match.featured_image as Record<string, unknown> | undefined)?.url === 'string'
                  ? String((match.featured_image as Record<string, unknown>).url)
                  : undefined;
            if (img) {
              const norm = img.startsWith('//') ? 'https:' + img : img;
              if (isLikelyProductImage(norm)) result.images.push(norm);
            }
          }
        }
      }
    }
  } catch {
    // continue to HTML scraping
  }

  let html = '';
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: BROWSER_HEADERS,
    });
    clearTimeout(timer);
    result.finalUrl = res.url || url;
    if (res.ok) {
      html = await res.text();
    } else {
      result.scrapeBlocked = true;
    }
  } catch {
    result.scrapeBlocked = true;
    return result;
  }

  if (!html || html.length < 400) {
    result.scrapeBlocked = true;
    return result;
  }

  // Detect bot/CAPTCHA walls (never try to bypass; simply mark blocked cleanly)
  const lowerHead = html.slice(0, 4000).toLowerCase();
  if (
    lowerHead.includes('captcha') ||
    lowerHead.includes('access denied') ||
    lowerHead.includes('are you a human') ||
    lowerHead.includes('just a moment...') ||
    lowerHead.includes('robot check')
  ) {
    result.scrapeBlocked = true;
  }

  const addImage = (rawUrl?: string, priority = false) => {
    if (!rawUrl) return;
    const resolved = resolveUrl(rawUrl, result.finalUrl || url);
    if (!resolved) return;
    if (result.images.includes(resolved)) return;
    if (priority) {
      result.images.unshift(resolved);
    } else {
      result.images.push(resolved);
    }
  };

  // 1. Parse JSON-LD Product schemas (richest source of name, price, dims, and multi-angle product images!)
  const jsonLdMatches = html.matchAll(
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  );
  for (const m of jsonLdMatches) {
    try {
      const parsed = JSON.parse(m[1].trim());
      const stack = Array.isArray(parsed)
        ? [...parsed]
        : parsed['@graph']
          ? [...parsed['@graph']]
          : [parsed];
      while (stack.length > 0) {
        const item = stack.shift();
        if (!item || typeof item !== 'object') continue;
        const t = String(item['@type'] || '').toLowerCase();
        if (t.includes('product')) {
          if (item.name && !result.title) result.title = decodeHtmlEntities(String(item.name));
          if (item.description && !result.description) {
            result.description = decodeHtmlEntities(String(item.description));
          }
          if (item.brand) {
            const b = typeof item.brand === 'string' ? item.brand : item.brand.name;
            if (b && !result.brand) result.brand = decodeHtmlEntities(String(b));
          }
          if (item.offers && !result.price) {
            const offer = Array.isArray(item.offers) ? item.offers[0] : item.offers;
            const rawPrice = offer?.price ?? offer?.lowPrice;
            if (rawPrice !== undefined && rawPrice !== null && String(rawPrice).trim()) {
              const curr = offer.priceCurrency === 'EUR' ? '€' : offer.priceCurrency === 'GBP' ? '£' : '$';
              result.price = `${curr}${rawPrice}`;
            }
          }
          if (item.image) {
            const imgs = Array.isArray(item.image) ? item.image : [item.image];
            for (const im of imgs) {
              const imUrl = typeof im === 'string' ? im : im?.url || im?.contentUrl;
              if (typeof imUrl === 'string') addImage(imUrl, false);
            }
          }
          const dims: { width?: number; depth?: number; height?: number } = {};
          for (const key of ['width', 'depth', 'height'] as const) {
            const val = item[key];
            if (val && typeof val === 'object' && val.value) {
              dims[key] = toMeters(parseFloat(String(val.value)), String(val.unitCode || val.unitText || 'in'));
            } else if (typeof val === 'string') {
              const num = parseFloat(val);
              if (Number.isFinite(num)) {
                dims[key] = toMeters(num, val.toLowerCase().includes('cm') ? 'cm' : 'in');
              }
            }
          }
          if (dims.width || dims.depth || dims.height) {
            result.extractedDimensions = { ...result.extractedDimensions, ...dims };
          }
        }
      }
    } catch {
      // ignore invalid JSON-LD
    }
  }

  // 2. OpenGraph & Meta tags
  const getMeta = (prop: string): string | undefined => {
    const r1 = new RegExp(
      `<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`,
      'i'
    );
    const r2 = new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`,
      'i'
    );
    const m = html.match(r1) || html.match(r2);
    return m ? decodeHtmlEntities(m[1]) : undefined;
  };

  if (!result.title) {
    result.title = getMeta('og:title') || getMeta('twitter:title');
    if (!result.title) {
      const tm = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      if (tm) result.title = decodeHtmlEntities(tm[1]);
    }
  }
  if (!result.description) {
    result.description = getMeta('og:description') || getMeta('description');
  }
  addImage(getMeta('og:image:secure_url') || getMeta('og:image:url') || getMeta('og:image'), true);
  addImage(getMeta('twitter:image') || getMeta('twitter:image:src'), false);

  const linkImg = html.match(/<link[^>]+rel=["']image_src["'][^>]+href=["']([^"']+)["']/i);
  if (linkImg) addImage(linkImg[1], false);

  // Also grab <picture><source srcset="..."> URLs (modern ecommerce stores use <source>!)
  const sourceMatches = html.matchAll(/<source\b[^>]*srcset=["']([^"']+)["'][^>]*>/gi);
  for (const m of sourceMatches) {
    const first = m[1].split(',')[0]?.trim().split(/\s+/)[0];
    if (first) addImage(first, false);
    if (result.images.length >= 10) break;
  }

  if (!result.price) {
    const pAmt = getMeta('product:price:amount') || getMeta('og:price:amount');
    if (pAmt) result.price = `$${pAmt}`;
  }

  // 3. Extract high-res product images from inline JSON (Amazon hiRes, Shopify, Next.js, IKEA, etc.)
  const hiResMatches = html.matchAll(
    /"(?:hiRes|large|mainImageUrl|imageUrl|fullImage|zoomImage|originalUrl)"\s*:\s*"(https?:\\?\/\\?\/[^"]+\.(?:jpg|jpeg|png|webp)[^"]*)"/gi
  );
  for (const m of hiResMatches) {
    addImage(m[1].replace(/\\\//g, '/'), false);
    if (result.images.length >= 10) break;
  }

  // 4. Extract from <img> tags (data-old-hires, data-src, srcset, src)
  const imgTagMatches = html.matchAll(/<img\b[^>]*>/gi);
  for (const m of imgTagMatches) {
    const tag = m[0];
    const oldHiRes = tag.match(/data-old-hires=["']([^"']+)["']/i)?.[1];
    const dataSrc = tag.match(/data-src=["']([^"']+)["']/i)?.[1];
    const src = tag.match(/\bsrc=["']([^"']+)["']/i)?.[1];
    const srcset = tag.match(/srcset=["']([^"']+)["']/i)?.[1];

    if (oldHiRes) addImage(oldHiRes);
    if (srcset) {
      const parts = srcset
        .split(',')
        .map((s) => s.trim().split(/\s+/)[0])
        .filter(Boolean);
      if (parts.length > 0) addImage(parts[parts.length - 1]);
    }
    if (dataSrc) addImage(dataSrc);
    if (src) addImage(src);
    if (result.images.length >= 14) break;
  }

  // 5. Clean visible text snippet for dimension & spec extraction
  const stripped = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  result.rawTextSnippet = stripped.slice(0, 8000);
  const textDims = extractDimensionsFromText(
    `${result.title || ''} ${result.description || ''} ${result.rawTextSnippet}`
  );
  if (textDims) {
    result.extractedDimensions = {
      width: result.extractedDimensions?.width ?? textDims.width,
      depth: result.extractedDimensions?.depth ?? textDims.depth,
      height: result.extractedDimensions?.height ?? textDims.height,
    };
  }

  // 6. Parallel download up to maxImages real product photos for Gemini Vision!
  result.images = Array.from(new Set(result.images)).slice(0, 8);
  if (fetchImages && result.images.length > 0) {
    const candidates = result.images.slice(0, 6);
    const settled = await Promise.allSettled(
      candidates.map((im) => fetchImageAsBase64(im, 4500))
    );
    for (const s of settled) {
      if (s.status === 'fulfilled' && s.value) {
        result.fetchedImagesBase64.push(s.value);
        if (result.fetchedImagesBase64.length >= maxImages) break;
      }
    }
  }

  return result;
}
