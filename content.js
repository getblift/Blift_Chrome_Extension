"use strict";
(() => {
  // ../../packages/site-adapters/src/index.ts
  var MAX_ALT_IMAGES = 8;
  function marketplaceOf(url) {
    const h = url.hostname;
    if (/(^|\.)amazon\.(in|com|co\.uk|de|ae)$/.test(h)) return "amazon";
    if (/(^|\.)myntra\.com$/.test(h)) return "myntra";
    if (/(^|\.)flipkart\.com$/.test(h)) return "flipkart";
    if (/(^|\.)ajio\.com$/.test(h)) return "ajio";
    if (/(^|\.)snitch\.(com|co\.in)$/.test(h)) return "snitch";
    if (/(^|\.)zara\.com$/.test(h)) return "zara";
    if (/(^|\.)hm\.com$/.test(h)) return "hm";
    if (/(^|\.)thesouledstore\.com$/.test(h)) return "souledstore";
    return "other";
  }
  function externalIdOf(url, m) {
    const p = url.pathname;
    if (m === "amazon") return /\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i.exec(p)?.[1] ?? p;
    if (m === "myntra") return /\/(\d{5,})\/buy/.exec(p)?.[1] ?? p;
    if (m === "flipkart") return url.searchParams.get("pid") ?? /\/p\/(itm[a-z0-9]+)/i.exec(p)?.[1] ?? p;
    if (m === "ajio") return /\/p\/([a-z0-9_]+)/i.exec(p)?.[1] ?? p;
    if (m === "snitch") return /\/(\d{6,})\/buy\/?$/.exec(p)?.[1] ?? p;
    if (m === "zara") return /-p(\d{6,})\.html$/.exec(p)?.[1] ?? p;
    if (m === "hm") return /productpage\.(\d+)\.html$/.exec(p)?.[1] ?? p;
    if (m === "souledstore") return /^\/product\/([a-z0-9-]+)\/?$/i.exec(p)?.[1] ?? p;
    return url.origin + p;
  }
  function text(doc, sel) {
    const t = doc.querySelector(sel)?.textContent?.replace(/\s+/g, " ").trim();
    return t ? t : void 0;
  }
  function attr(doc, sel, name) {
    return doc.querySelector(sel)?.getAttribute(name)?.trim() || void 0;
  }
  function parsePrice(s) {
    if (!s) return void 0;
    const n = Number(s.replace(/[^0-9.]/g, ""));
    return Number.isFinite(n) && n > 0 ? n : void 0;
  }
  function jsonLdProduct(doc, url, m) {
    for (const s of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) {
      try {
        const data = JSON.parse(s.textContent ?? "");
        const items = Array.isArray(data) ? data : [data, ...data["@graph"] ?? []];
        for (const it of items) {
          const type = it?.["@type"];
          if (type === "Product" || Array.isArray(type) && type.includes("Product")) return it;
          if (type === "ProductGroup" && url && m) {
            const g = groupProduct(it, url, m, doc);
            if (g) return g;
          }
        }
      } catch {
      }
    }
    return void 0;
  }
  // Zara and H&M describe a product as a ProductGroup: one entry per colour and size (hasVariant),
  // checked 26 Dec 2026. Reduced here to this page's colour, so title, photos, price, colour and the
  // size list are this item's. On a page the store changed without reloading, the data can still be
  // the previous product's: it is used only when it names the product in the address.
  function groupProduct(g, url, m, doc) {
    const id = externalIdOf(url, m);
    const variants = Array.isArray(g.hasVariant) ? g.hasVariant : [];
    let mine = variants;
    if (m === "hm") mine = variants.filter((v) => String(v?.sku ?? "").startsWith(id));
    if (m === "zara") {
      if (!String(g.productGroupID ?? g.url ?? "").includes(id) && !variants.some((v) => JSON.stringify(v).includes(id))) return void 0;
      const v1 = url.searchParams.get("v1");
      const byColour = v1 ? variants.filter((v) => JSON.stringify(v).includes(v1)) : [];
      // The page title names the colour shown: "FLUID REGULAR FIT SHIRT - White | ZARA India".
      const ogColour = /- ([^-|]+) \| ZARA/i.exec(doc.title ?? "")?.[1];
      mine = byColour.length ? byColour : ogColour ? variants.filter((v) => (v?.color ?? "").toLowerCase() === ogColour.trim().toLowerCase()) : variants;
      if (!mine.length) mine = variants;
    }
    if (!mine.length) return void 0;
    const first = mine[0];
    return {
      name: g.name ?? first?.name,
      brand: g.brand,
      description: g.description ?? first?.description,
      material: g.material,
      pattern: g.pattern,
      color: first?.color,
      image: g.image && m !== "hm" ? g.image : mine.flatMap((v) => allImages(v?.image)),
      offers: first?.offers,
      sizes: [...new Set(mine.map((v) => v?.size).filter((x) => typeof x === "string" && x.length <= 16))]
    };
  }

  function firstImage(v) {
    if (typeof v === "string") return v;
    if (Array.isArray(v)) return firstImage(v[0]);
    if (v && typeof v === "object" && "url" in v) return firstImage(v.url);
    return void 0;
  }
  function amazonLargestImage(doc) {
    const img = doc.querySelector("#landingImage, #imgBlkFront, #main-image");
    const hires = img?.getAttribute("data-old-hires");
    if (hires) return hires;
    const dyn = img?.getAttribute("data-a-dynamic-image");
    if (dyn) {
      try {
        const sizes = JSON.parse(dyn);
        return Object.entries(sizes).sort((a, b) => b[1][0] * b[1][1] - a[1][0] * a[1][1])[0]?.[0];
      } catch {
      }
    }
    return img?.getAttribute("src") ?? void 0;
  }
  function allImages(v) {
    if (Array.isArray(v)) return v.flatMap(allImages);
    const one = firstImage(v);
    return one ? [one] : [];
  }
  function amazonFullSize(src) {
    return src.replace(/\._[^/]*_(\.[a-z]+)$/i, "$1");
  }
  function galleryImages(doc, m, ld, externalId) {
    const out = allImages(ld?.image);
    if (m === "amazon") {
      doc.querySelectorAll("#altImages li.imageThumbnail img, #altImages li.item:not(.videoThumbnail) img").forEach((img) => {
        const src = img.getAttribute("src");
        if (src && !/play-button|video/i.test(src)) out.push(amazonFullSize(src));
      });
    }
    if (m === "myntra") {
      doc.querySelectorAll(".image-grid-image").forEach((el) => {
        const u = /url\(["']?([^"')]+)["']?\)/.exec(el.style.backgroundImage)?.[1];
        if (u) out.push(u);
      });
    }
    if (m === "ajio") out.push(...ajioGallery(doc, externalId));
    if (m === "hm") out.unshift(...hmGallery(doc, externalId));
    return out.map((u) => largeImage(u, m));
  }
  // The same photo at the size the store serves for zooming (thumbnails are 78-500 px).
  function largeImage(src, m) {
    if (m === "flipkart") return src.replace(/\/image\/\d+\/\d+\//, "/image/832/832/");
    if (m === "myntra") return src.replace(/\/h_\d+,q_\d+,w_\d+\//, "/h_1440,q_100,w_1080/");
    return src;
  }
  // H&M's page lists one photo per variant; the whole gallery of this colour (7 photos, 2333 px wide,
  // checked 26 Dec 2026) is in the page's app data under the article number from the address.
  function hmGallery(doc, articleId) {
    try {
      const nd = JSON.parse(doc.getElementById("__NEXT_DATA__")?.textContent ?? "null");
      const v = nd?.props?.pageProps?.productPageProps?.aemData?.productArticleDetails?.variations?.[articleId];
      return (Array.isArray(v?.images) ? v.images : []).map((x) => x?.baseUrl ?? x?.image).filter((u) => typeof u === "string").map((u) => u.startsWith("//") ? `https:${u}` : u);
    } catch {
      return [];
    }
  }
  // Ajio's page data names only a 78 px thumbnail; its photos load as you scroll. Every view is in
  // the page source, named after the product code and colour (…-703040806-blue-MODEL2.jpg, checked
  // 25 Dec 2026). Each size is a separate upload in its own folder, so a URL can't be resized by
  // editing it: per view, the largest URL the page names is used as it is; the swatch comes last.
  function ajioGallery(doc, externalId) {
    const token = (externalId ?? "").replace("_", "-");
    if (!/^\d{6,}-[a-z]+$/i.test(token)) return [];
    const re = new RegExp(`https://assets[-a-z]*\\.ajio\\.com/medias/sys_master/[^"'\\s)]*?-${token}-([A-Z0-9]+)\\.jpg`, "gi");
    const byView = new Map();
    const width = (u) => Number(/-(\d+)Wx\d+H-/.exec(u)?.[1] ?? 0);
    for (const mm of doc.documentElement.innerHTML.matchAll(re)) {
      const view = mm[1].toUpperCase();
      if (!byView.has(view) || width(mm[0]) > width(byView.get(view))) byView.set(view, mm[0]);
    }
    return [...byView.entries()].sort(([a], [b]) => (a === "SWATCH") - (b === "SWATCH") || a.localeCompare(b, "en", { numeric: true })).map(([, u]) => u);
  }

  // The store's own product facts (colour, fabric, fit, pattern...) and its description, as text for
  // the describe step on the server. Read from the page data and from key/value rows the stores show
  // under "Product details" / "Specifications"; capped at 1,500 characters.
  var DETAIL_KEYS = /^(colou?r|fabric|material|composition|fit|pattern|print|sleeve|neck|collar|length|closure|occasion|style(?! with)|type|wash care|care|transparency|weave|stretch|rise|surface styling|lining|hemline|pockets?)(\b|\s|$)/i;
  function productDetails(doc, m, ld) {
    const out = [];
    const seen = new Set();
    const tidy = (s) => (s ?? "").replace(/\s+/g, " ").trim();
    const add = (k, v) => {
      k = tidy(k).replace(/[:\s]+$/, "");
      v = tidy(v);
      if (!k || !v || k.length > 30 || v.length > 200 || !DETAIL_KEYS.test(k)) return;
      if (seen.has(k.toLowerCase())) return;
      seen.add(k.toLowerCase());
      out.push(`${k}: ${v}`);
    };
    if (ld) {
      // A list of colours is the store's colour options (Snitch: "Black, Brown, Green" on a teal shirt).
      if (ld.color && !/,/.test(String(ld.color))) add("Colour", String(ld.color));
      if (ld.material) add("Material", String(ld.material));
      if (ld.pattern) add("Pattern", String(ld.pattern));
    }
    // Myntra's specification grid.
    doc.querySelectorAll(".index-row").forEach((r) => add(r.querySelector(".index-rowKey")?.textContent, r.querySelector(".index-rowValue")?.innerText));
    // Two-cell table rows (Amazon's overview, Flipkart's specifications) and definition lists.
    doc.querySelectorAll("tr").forEach((tr) => {
      const cells = tr.querySelectorAll("th, td");
      if (cells.length === 2) add(cells[0].textContent, cells[1].textContent);
    });
    // Shoppers' reviews also come as label and value ("Length: Spot on" on H&M): not product facts.
    const inReviews = (el) => Boolean(el.closest('[class*="review" i], [id*="review" i], [data-testid*="review" i]'));
    doc.querySelectorAll("dt").forEach((dt) => !inReviews(dt) && add(dt.textContent, dt.nextElementSibling?.textContent));
    // "Key: Value" bullet lines (Ajio's product details, Amazon's bullets).
    doc.querySelectorAll("li").forEach((li) => {
      const t = tidy(li.textContent);
      const kv = t.length < 160 ? /^([A-Za-z][A-Za-z &/]{1,28})\s*[:\-–]\s*(.+)$/.exec(t) : null;
      if (kv) add(kv[1], kv[2]);
    });
    // Rows made of two short blocks, key then value (Flipkart's specifications grid).
    doc.querySelectorAll("div").forEach((d) => {
      if (d.childElementCount !== 2 || inReviews(d)) return;
      const [a, b] = d.children;
      const k = tidy(a.textContent);
      if (k.length <= 30 && DETAIL_KEYS.test(k)) add(k, b.textContent);
    });
    // "Material & Care: 100% Cotton Machine Wash" as one short block (The Souled Store).
    doc.querySelectorAll("p, div, li, span").forEach((el) => {
      if (el.childElementCount > 4 || !/^\s*(material|fabric|composition)/i.test(el.textContent ?? "")) return;
      const t = tidy(el.innerText ?? el.textContent);
      const kv = t.length < 120 ? /^((?:material|fabric|composition)(?: & care)?)\s*:\s*(.{3,100})$/i.exec(t) : null;
      if (kv) add(kv[1], kv[2]);
      // Or the label alone, values in the next blocks (The Souled Store: "Material & Care:", "100% Cotton", "Machine Wash").
      const label = /^((?:material|fabric|composition)(?: & care)?)\s*:$/i.exec(t);
      if (label) {
        const vals = [];
        for (let n = el.nextElementSibling; n && vals.length < 3; n = n.nextElementSibling) {
          const v = tidy(n.textContent);
          if (!v || /:/.test(v)) break;
          vals.push(v);
        }
        if (vals.length) add(label[1], vals.join(", "));
      }
    });
    let desc = m === "myntra" ? text(doc, ".pdp-product-description-content") : void 0;
    if (!desc && m === "amazon") desc = [...doc.querySelectorAll("#feature-bullets li")].map((li) => tidy(li.textContent)).filter(Boolean).join(". ") || void 0;
    desc ??= typeof ld?.description === "string" ? tidy(ld.description) : void 0;
    desc ??= attr(doc, 'meta[name="description"]', "content");
    // Store "descriptions" that are only sales text ("Buy … for only Rs. 1799 online") say nothing.
    if (desc && /\b(buy|shop)\b.*\bonline\b/i.test(desc)) desc = void 0;
    if (desc) out.push(`Description: ${desc.slice(0, 600)}`);
    const all = out.join("\n").slice(0, 1500);
    return all || void 0;
  }
  function isProductPage(url, m) {
    const p = url.pathname;
    if (m === "amazon") return /\/(?:dp|gp\/product)\/[A-Z0-9]{10}/i.test(p);
    if (m === "myntra") return /\/\d{5,}\/buy\/?$/.test(p);
    if (m === "flipkart") return /\/p\/itm[a-z0-9]+/i.test(p);
    if (m === "ajio") return /\/p\/[a-z0-9_]+/i.test(p);
    // Snitch category pages also end in /buy (/men-shirts/buy): a product has its number before it.
    if (m === "snitch") return /^\/[^/]+\/[^/]+\/\d{6,}\/buy\/?$/.test(p);
    if (m === "zara") return /-p\d{6,}\.html$/.test(p);
    if (m === "hm") return /\/productpage\.\d+\.html$/.test(p);
    if (m === "souledstore") return /^\/product\/[a-z0-9-]+\/?$/i.test(p);
    return true;
  }
  function isProductImage(src, m) {
    let u;
    try {
      u = new URL(src);
    } catch {
      return false;
    }
    const path = u.pathname.toLowerCase();
    if (/\.(svg|ico|gif)$/.test(path) || /(^|[/_.-])(logo|logos|favicon|icon|icons|sprite|sprites|banner|placeholder)([/_.-]|$)/.test(path)) return false;
    if (m === "myntra") return u.hostname === "assets.myntassets.com" && path.includes("/assets/images/");
    if (m === "amazon") return /(^|\.)(media-amazon\.com|ssl-images-amazon\.com)$/.test(u.hostname) && path.includes("/images/i/");
    if (m === "flipkart") return /(^|\.)flixcart\.com$/.test(u.hostname) && path.includes("/image/");
    if (m === "ajio") return /(^|\.)ajio\.com$/.test(u.hostname) || /(^|\.)jiocommerce\.io$/.test(u.hostname);
    if (m === "snitch") return u.hostname === "cdn.shopify.com" && path.startsWith("/s/files/");
    if (m === "zara") return u.hostname === "static.zara.net" && /^\/(assets\/public|photos)\//.test(path);
    if (m === "hm") return u.hostname === "image.hm.com" && path.startsWith("/assets/");
    if (m === "souledstore") return u.hostname === "prod-img.thesouledstore.com" && path.startsWith("/public/");
    return true;
  }
  function extractProduct(doc, href) {
    const url = new URL(href);
    const m = marketplaceOf(url);
    if (!isProductPage(url, m)) return null;
    const ld = jsonLdProduct(doc, url, m);
    const offers = Array.isArray(ld?.offers) ? ld?.offers[0] : ld?.offers;
    const o = offers ?? {};
    let title = ld?.name?.trim();
    let imageUrl = firstImage(ld?.image);
    let brand = typeof ld?.brand === "string" ? ld.brand : ld?.brand?.name;
    let price = parsePrice(o.price !== void 0 ? String(o.price) : void 0);
    let currency = typeof o.priceCurrency === "string" ? o.priceCurrency : void 0;
    if (m === "amazon") {
      title ??= text(doc, "#productTitle");
      imageUrl = amazonLargestImage(doc) ?? imageUrl;
      brand ??= text(doc, "#bylineInfo")?.replace(/^(Visit the|Brand:)\s*/i, "").replace(/\s*Store$/i, "");
      price ??= parsePrice(text(doc, ".a-price .a-offscreen"));
      if (!currency && url.hostname.endsWith(".in")) currency = "INR";
    }
    if (m === "myntra") {
      title ??= [text(doc, "h1.pdp-title"), text(doc, "h1.pdp-name")].filter(Boolean).join(" ") || void 0;
      brand ??= text(doc, "h1.pdp-title");
      price ??= parsePrice(text(doc, ".pdp-price strong"));
    }
    title ??= attr(doc, 'meta[property="og:title"]', "content");
    imageUrl ??= attr(doc, 'meta[property="og:image"]', "content");
    if (!title || !imageUrl) return null;
    let mainImage;
    try {
      mainImage = new URL(imageUrl, url).href;
    } catch {
      return null;
    }
    if (!isProductImage(mainImage, m)) return null;
    if (m === "amazon" && !doc.querySelector("#productTitle") && !ld) return null;
    const product = {
      marketplace: m,
      // Zara's colour is in the address (?v1=…): keep it, so the buy link opens the colour tried on.
      url: url.origin + url.pathname + (m === "zara" && url.searchParams.get("v1") ? `?v1=${encodeURIComponent(url.searchParams.get("v1"))}` : ""),
      externalId: externalIdOf(url, m) + (m === "zara" && url.searchParams.get("v1") ? `-${url.searchParams.get("v1")}` : ""),
      title: title.slice(0, 300),
      imageUrl: m === "ajio" ? ajioGallery(doc, externalIdOf(url, m))[0] ?? mainImage : largeImage(mainImage, m)
    };
    if (brand) product.brand = brand.slice(0, 120);
    if (price !== void 0) product.price = price;
    if (currency) product.currency = currency;
    // Ajio uploads each view several times (different folders, same file name): the name is the key.
    const dedupeKey = (u) => m === "ajio" ? u.split("?")[0].split("/").pop().replace(/^-\d+Wx\d+H-/, "-") : amazonFullSize(largeImage(u, m)).split("?")[0];
    const seen = /* @__PURE__ */ new Set([dedupeKey(product.imageUrl)]);
    const alts = [];
    for (const raw of galleryImages(doc, m, ld, product.externalId)) {
      let abs;
      try {
        abs = new URL(raw, url).href;
      } catch {
        continue;
      }
      if (!abs.startsWith("https://") || !isProductImage(abs, m)) continue;
      const key = dedupeKey(abs);
      if (seen.has(key)) continue;
      seen.add(key);
      alts.push(abs);
      if (alts.length >= MAX_ALT_IMAGES) break;
    }
    if (alts.length) product.altImageUrls = alts;
    if (Array.isArray(ld?.sizes) && ld.sizes.length) product.ldSizes = ld.sizes;
    try {
      const details = productDetails(doc, m, ld);
      if (details) product.details = details;
    } catch {
    }
    return product;
  }

  // src/sizes.ts
  // The size the shopper picked, the sizes offered, and the size chart, so a try-on can show how that
  // size really fits. Checked on real pages (21 Dec 2026): Myntra embeds per-size measurements in its
  // page data; Flipkart and Ajio draw a size-chart table when "Size Chart" is clicked (opened, read
  // and closed again, only while Blift is collecting); Amazon is read generically.
  var SIZE_RE = /^(XXS|XS|S|M|L|XL|XXL|2XL|3XL|4XL|5XL|FREE SIZE|\d{2}(\.\d)?|UK ?\d{1,2}|EU ?\d{2})$/i;
  var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  var chartTextCache = new Map();
  // The first open of a store's size chart loads its code, so wait for the table (up to 5 s).
  async function waitFor(read, ms = 5e3) {
    const t0 = Date.now();
    for (; ; ) {
      const v = read();
      if (v || Date.now() - t0 > ms) return v;
      await sleep(150);
    }
  }
  function uniq(xs) {
    return [...new Set(xs.filter(Boolean))].slice(0, 20);
  }
  function tableText(root) {
    return [...root.querySelectorAll("table")].map((t) => t.innerText).filter((t) => /chest|bust|waist|hip|length|shoulder/i.test(t)).join("\n\n").slice(0, 6e3);
  }
  async function collecting() {
    try {
      const { session } = await chrome.storage.local.get("session");
      return Boolean(session?.active);
    } catch {
      return false;
    }
  }
  function myntraSizes(doc) {
    const scr = [...doc.scripts].find((s2) => s2.textContent.includes("window.__myx = "));
    if (!scr) return null;
    let pd;
    try {
      const t = scr.textContent;
      pd = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)).pdpData;
    } catch {
      return null;
    }
    if (!pd?.sizes?.length) return null;
    // Inside and outside leg are kept apart from "length": only a known one can be compared with the shopper's leg.
    const key = (n) => /inseam|inside leg|inner leg/i.test(n) ? "inseamCm" : /outseam|outside leg|outer leg/i.test(n) ? "outseamCm" : /chest|bust/i.test(n) ? "chestCm" : /waist/i.test(n) ? "waistCm" : /hip/i.test(n) ? "hipCm" : /length/i.test(n) && !/sleeve/i.test(n) ? "lengthCm" : null;
    const bases = {};
    const sizes = pd.sizes.map((sz) => {
      const chart = {};
      for (const m of sz.measurements ?? []) {
        const k = key(m.name ?? "");
        const v = Number(m.value);
        if (!k || !Number.isFinite(v) || k in chart) continue;
        chart[k] = Math.round(v * (/inch/i.test(m.unit ?? "") ? 2.54 : 1) * 10) / 10;
        const basis = /^body$/i.test(m.type ?? m.measurementType ?? "") ? "body" : /^garment$/i.test(m.type ?? m.measurementType ?? "") ? "garment" : null;
        const name = k.replace("Cm", "");
        if (basis && ["chest", "waist", "hip"].includes(name) && !(name in bases)) bases[name] = basis;
      }
      return { label: String(sz.label ?? "").trim(), chart };
    }).filter((x) => x.label && Object.keys(x.chart).length);
    const fit = String(pd.articleAttributes?.Fit ?? "").toLowerCase();
    const designFit = /oversize/.test(fit) ? "oversized" : /relax|loose|baggy/.test(fit) ? "relaxed" : /slim|skinny|tapered/.test(fit) ? "slim" : /regular/.test(fit) ? "regular" : void 0;
    return { options: uniq(pd.sizes.map((x) => String(x.label ?? "").trim())), sizes, bases, designFit };
  }
  async function sizeInfo(doc, url, m, productKey, product) {
    const out = { options: [] };
    let picked;
    if (m === "myntra") {
      const my = myntraSizes(doc);
      if (my) {
        out.options = my.options;
        if (my.sizes.length) out.sizes = my.sizes;
        if (Object.keys(my.bases).length) out.bases = my.bases;
        if (my.designFit) out.designFit = my.designFit;
      }
      picked = doc.querySelector(".size-buttons-size-button-selected")?.innerText.trim().split("\n")[0];
      if (!out.options.length) out.options = uniq([...doc.querySelectorAll(".size-buttons-size-button")].map((b) => b.innerText.trim().split("\n")[0]));
    } else if (m === "flipkart") {
      const pid = url.searchParams.get("pid");
      const links = [...doc.querySelectorAll('a[href*="pid="]')].filter((a) => SIZE_RE.test(a.innerText.trim()));
      out.options = uniq(links.map((a) => a.innerText.trim()));
      // "Selected Size: M" appears once a size is clicked; before that, the size whose id is in the address.
      const walk = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n && !picked; n = walk.nextNode()) {
        if (!/Selected Size/i.test(n.textContent ?? "")) continue;
        const sel = /Selected Size:?\s*(\S+)/i.exec(n.parentElement?.parentElement?.innerText ?? "")?.[1];
        if (sel && SIZE_RE.test(sel)) picked = sel;
      }
      picked ??= links.find((a) => {
        try {
          return new URL(a.href).searchParams.get("pid") === pid;
        } catch {
          return false;
        }
      })?.innerText.trim();
    } else if (m === "ajio") {
      const items = [...doc.querySelectorAll(".size-variant-item")];
      out.options = uniq(items.map((e) => e.innerText.trim()));
      picked = items.find((e) => e.classList.contains("selected"))?.innerText.trim();
    } else if (m === "amazon") {
      const sel = doc.querySelector("#native_dropdown_selected_size_name");
      if (sel) {
        out.options = uniq([...sel.options].map((o) => o.text.trim()).filter((t) => t && !/^select/i.test(t)));
        const o = sel.options[sel.selectedIndex];
        if (o && !/^select/i.test(o.text.trim())) picked = o.text.trim();
      }
      picked ??= doc.querySelector("#inline-twister-expanded-dimension-text-size_name")?.textContent?.trim() || doc.querySelector("#variation_size_name .selection")?.textContent?.trim() || void 0;
      if (!out.options.length) out.options = uniq([...doc.querySelectorAll("#tp-inline-twister-dim-values-container li .a-button-text, #variation_size_name li .a-button-text")].map((e) => e.textContent.trim()));
    } else if (m === "snitch") {
      // Size boxes (checked 26 Dec 2026): the picked one gets a black border.
      const boxes = [...doc.querySelectorAll('div[class*="h-[44px]"]')].filter((e) => SIZE_RE.test(e.innerText.trim()));
      out.options = uniq(boxes.map((e) => e.innerText.trim()));
      picked = boxes.find((e) => /\bborder-black\b/.test(e.className))?.innerText.trim();
    } else if ((m === "zara" || m === "hm") && Array.isArray(product?.ldSizes)) {
      // Sizes of this colour from the page data. The size picked is only shown on adding to the bag.
      out.options = uniq(product.ldSizes);
    }
    if (picked) out.label = picked.slice(0, 16);
    // The size chart's text, when the page has no structured chart: tables already on the page, or the
    // store's own size-chart panel, opened, read and closed (only while collecting; once per product).
    if (!out.sizes) {
      let text = chartTextCache.get(productKey) ?? tableText(doc);
      if (!text && await collecting()) {
        if (m === "flipkart") {
          const link = [...doc.querySelectorAll("a")].find((a) => a.innerText.trim() === "Size Chart");
          if (link) {
            link.click();
            text = await waitFor(() => tableText(doc));
            doc.querySelector('button[aria-label="Close size chart"]')?.click();
          }
        } else if (m === "ajio") {
          const link = doc.querySelector(".size-guide-text");
          if (link) {
            link.click();
            text = await waitFor(() => {
              const modal = doc.querySelector(".modal-content");
              return modal && /chest|bust|waist|hip/i.test(modal.innerText) ? modal.innerText.slice(0, 6e3) : tableText(doc);
            });
            doc.querySelector(".modal-content .ic-close-quickview")?.click();
          }
        }
      }
      if (text) {
        chartTextCache.set(productKey, text);
        out.source = { text };
      }
    }
    return out.label || out.options.length || out.sizes || out.source ? out : void 0;
  }

  // src/content.ts
  var DWELL_MS = 3e3;
  var lastUrl = "";
  var timer;
  var shown = false;
  async function capture() {
    const product = extractProduct(document, location.href);
    if (!product) return;
    try {
      const size = await sizeInfo(document, new URL(location.href), product.marketplace, `${product.marketplace}:${product.externalId}`, product);
      if (size) product.size = size;
    } catch {
    }
    delete product.ldSizes;
    shown = true;
    const msg = { type: "product-viewed", product };
    chrome.runtime.sendMessage(msg).catch(() => void 0);
  }
  function check() {
    if (location.href === lastUrl) return;
    lastUrl = location.href;
    shown = false;
    if (timer !== void 0) clearTimeout(timer);
    timer = window.setTimeout(() => void capture(), DWELL_MS);
  }
  // Picking a size on the page (no URL change on Myntra, Ajio, Amazon) updates the saved item.
  function onSizePicked(e) {
    const t = e.target;
    if (!(t instanceof Element) || !shown) return;
    if (t.closest(".size-buttons-size-button, .size-variant-item, #variation_size_name, #tp-inline-twister-dim-values-container, #native_dropdown_selected_size_name, div[class*='h-[44px]']")) {
      setTimeout(() => void capture(), 500);
    }
  }
  document.addEventListener("click", onSizePicked, true);
  document.addEventListener("change", onSizePicked, true);
  check();
  setInterval(check, 1e3);
})();
