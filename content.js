"use strict";
(() => {
  // ../../packages/site-adapters/src/index.ts
  var MAX_ALT_IMAGES = 5;
  function marketplaceOf(url) {
    const h = url.hostname;
    if (/(^|\.)amazon\.(in|com|co\.uk|de|ae)$/.test(h)) return "amazon";
    if (/(^|\.)myntra\.com$/.test(h)) return "myntra";
    if (/(^|\.)flipkart\.com$/.test(h)) return "flipkart";
    if (/(^|\.)ajio\.com$/.test(h)) return "ajio";
    return "other";
  }
  function externalIdOf(url, m) {
    const p = url.pathname;
    if (m === "amazon") return /\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i.exec(p)?.[1] ?? p;
    if (m === "myntra") return /\/(\d{5,})\/buy/.exec(p)?.[1] ?? p;
    if (m === "flipkart") return url.searchParams.get("pid") ?? /\/p\/(itm[a-z0-9]+)/i.exec(p)?.[1] ?? p;
    if (m === "ajio") return /\/p\/([a-z0-9_]+)/i.exec(p)?.[1] ?? p;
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
  function jsonLdProduct(doc) {
    for (const s of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) {
      try {
        const data = JSON.parse(s.textContent ?? "");
        const items = Array.isArray(data) ? data : [data, ...data["@graph"] ?? []];
        for (const it of items) {
          const type = it?.["@type"];
          if (type === "Product" || Array.isArray(type) && type.includes("Product")) return it;
        }
      } catch {
      }
    }
    return void 0;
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
  function galleryImages(doc, m, ld) {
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
    return out;
  }
  function isProductPage(url, m) {
    const p = url.pathname;
    if (m === "amazon") return /\/(?:dp|gp\/product)\/[A-Z0-9]{10}/i.test(p);
    if (m === "myntra") return /\/\d{5,}\/buy\/?$/.test(p);
    if (m === "flipkart") return /\/p\/itm[a-z0-9]+/i.test(p);
    if (m === "ajio") return /\/p\/[a-z0-9_]+/i.test(p);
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
    return true;
  }
  function extractProduct(doc, href) {
    const url = new URL(href);
    const m = marketplaceOf(url);
    if (!isProductPage(url, m)) return null;
    const ld = jsonLdProduct(doc);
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
      url: url.origin + url.pathname,
      externalId: externalIdOf(url, m),
      title: title.slice(0, 300),
      imageUrl: mainImage
    };
    if (brand) product.brand = brand.slice(0, 120);
    if (price !== void 0) product.price = price;
    if (currency) product.currency = currency;
    const seen = /* @__PURE__ */ new Set([amazonFullSize(product.imageUrl)]);
    const alts = [];
    for (const raw of galleryImages(doc, m, ld)) {
      let abs;
      try {
        abs = new URL(raw, url).href;
      } catch {
        continue;
      }
      if (!abs.startsWith("https://") || !isProductImage(abs, m)) continue;
      const key = amazonFullSize(abs);
      if (seen.has(key)) continue;
      seen.add(key);
      alts.push(abs);
      if (alts.length >= MAX_ALT_IMAGES) break;
    }
    if (alts.length) product.altImageUrls = alts;
    return product;
  }

  // src/content.ts
  var DWELL_MS = 3e3;
  var lastUrl = "";
  var timer;
  function check() {
    if (location.href === lastUrl) return;
    lastUrl = location.href;
    if (timer !== void 0) clearTimeout(timer);
    timer = window.setTimeout(() => {
      const product = extractProduct(document, location.href);
      if (!product) return;
      const msg = { type: "product-viewed", product };
      chrome.runtime.sendMessage(msg).catch(() => void 0);
    }, DWELL_MS);
  }
  check();
  setInterval(check, 1e3);
})();
