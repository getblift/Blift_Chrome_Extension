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
  async function sizeInfo(doc, url, m, productKey) {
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
      const size = await sizeInfo(document, new URL(location.href), product.marketplace, `${product.marketplace}:${product.externalId}`);
      if (size) product.size = size;
    } catch {
    }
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
    if (t.closest(".size-buttons-size-button, .size-variant-item, #variation_size_name, #tp-inline-twister-dim-values-container, #native_dropdown_selected_size_name")) {
      setTimeout(() => void capture(), 500);
    }
  }
  document.addEventListener("click", onSizePicked, true);
  document.addEventListener("change", onSizePicked, true);
  check();
  setInterval(check, 1e3);
})();
