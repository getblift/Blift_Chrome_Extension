"use strict";
(() => {
  // ../../packages/site-adapters/src/index.ts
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

  // src/sidepanel.ts
  var API = "https://stylist-dev-api.bravedesert-72f1d4aa.eastus2.azurecontainerapps.io";
  var $ = (id) => document.getElementById(id);
  var TONES = ["#f6e0cf", "#efd0b5", "#e3b994", "#d4a276", "#c08a5d", "#a8704a", "#8d5a3a", "#71452c", "#563322", "#3b2318"];
  function status(id, msg, kind = "") {
    const el = $(id);
    el.textContent = msg;
    el.className = `status ${kind}`;
  }
  var auth = null;
  // Google sign-in through Google's own sign-in page (launchWebAuthFlow), not Chrome's built-in
  // account call (getAuthToken): that one fails with "Access blocked: request is invalid" when the
  // Chrome profile isn't signed in and synced, and in Edge, Brave and Arc. The page returns a Google
  // ID token, which our server checks (signature and audience) like the app's.
  var GOOGLE_CLIENT_ID = "443534643414-t5be5nfibmircqmkkatacav8ptvc555t.apps.googleusercontent.com";
  var lastGoogleError = "";
  var idToken = null;
  function claims(jwt) {
    try {
      return JSON.parse(atob(jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    } catch {
      return {};
    }
  }
  async function signInWithGoogle(interactive) {
    const nonce = crypto.randomUUID();
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", GOOGLE_CLIENT_ID);
    url.searchParams.set("response_type", "id_token");
    url.searchParams.set("redirect_uri", chrome.identity.getRedirectURL());
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("nonce", nonce);
    url.searchParams.set("prompt", interactive ? "select_account" : "none");
    try {
      const back = await chrome.identity.launchWebAuthFlow({
        url: url.toString(),
        interactive,
        ...interactive ? {} : { abortOnLoadForNonInteractive: false, timeoutMsForNonInteractive: 1e4 }
      });
      const params = new URLSearchParams(new URL(back ?? "").hash.slice(1));
      const token = params.get("id_token");
      if (!token) {
        lastGoogleError = params.get("error") ?? "Google sent no sign-in token.";
        return null;
      }
      const c = claims(token);
      if (c.nonce !== nonce) {
        lastGoogleError = "The sign-in answer did not match this request.";
        return null;
      }
      idToken = { value: token, exp: (c.exp ?? 0) * 1e3 };
      await chrome.storage.local.set({ idToken });
      lastGoogleError = "";
      return token;
    } catch (err) {
      lastGoogleError = String(err?.message ?? err).slice(0, 300);
      return null;
    }
  }
  async function googleToken(interactive) {
    if (!idToken) idToken = (await chrome.storage.local.get("idToken")).idToken ?? null;
    if (idToken && idToken.exp - Date.now() > 5 * 6e4) return idToken.value;
    return await signInWithGoogle(false) ?? (interactive ? signInWithGoogle(true) : null);
  }
  async function forgetGoogleToken() {
    idToken = null;
    await chrome.storage.local.remove("idToken");
  }
  async function deviceId() {
    const { deviceId: id } = await chrome.storage.local.get("deviceId");
    if (id) return id;
    const fresh = crypto.randomUUID();
    await chrome.storage.local.set({ deviceId: fresh });
    return fresh;
  }
  async function authHeaders() {
    const headers = { "content-type": "application/json" };
    let token = null;
    if (auth?.kind === "code") {
      headers["x-access-code"] = auth.code;
      headers["x-device-id"] = await deviceId();
    }
    if (auth?.kind === "google") {
      token = await googleToken(false);
      if (!token) throw new Error("Please sign in again.");
      headers.authorization = `Bearer ${token}`;
    }
    return { headers, token };
  }
  async function api(path, init = {}, retried = false) {
    const { headers, token } = await authHeaders();
    const { onStep, ...request } = init;
    // A try-on can say what it is doing as it goes: one line per step, the answer last. A server that
    // can't do that yet ignores the header and answers as usual.
    if (!request.body) delete headers["content-type"]; // a DELETE has no body; the server refuses an empty one marked as JSON
    if (onStep) headers.accept = `${STEPS_TYPE}, application/json`;
    const res = await fetch(`${API}${path}`, { ...request, headers });
    if (onStep && res.ok && (res.headers.get("content-type") ?? "").includes(STEPS_TYPE)) return readSteps(res, onStep);
    const body = await res.json().catch(() => ({}));
    if (res.status === 401 && token && !retried) {
      await forgetGoogleToken();
      return api(path, init, true);
    }
    if (!res.ok) throw apiError(body, res.status);
    return body;
  }
  // The rest of the answer travels with the error, so a refused try-on can say why (renderRefusal).
  function apiError(body, code) {
    const err = new Error(body.error ?? `Request failed (${code})`);
    err.answer = body;
    return err;
  }
  var STEPS_TYPE = "application/x-ndjson";
  async function readSteps(res, onStep) {
    const lost = "The connection dropped before your picture was ready. Please try again.";
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let rest = "";
    for (;;) {
      const { done, value } = await reader.read().catch(() => { throw new Error(lost); });
      rest += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = rest.split("\n");
      rest = done ? "" : lines.pop();
      for (const l of lines) {
        if (!l.trim()) continue;
        let msg;
        try { msg = JSON.parse(l); } catch { throw new Error(lost); }
        if (msg.step) onStep(msg.step);
        else if (msg.status >= 200 && msg.status < 300) return msg.body;
        else throw apiError(msg.body ?? {}, msg.status);
      }
      if (done) throw new Error(lost);
    }
  }
  var maxGarments = 3;
  var STORE_NAMES = { amazon: "Amazon", flipkart: "Flipkart", ajio: "Ajio", myntra: "Myntra", snitch: "Snitch", zara: "Zara", hm: "H&M", souledstore: "The Souled Store" };
  async function buy(p, source = "extension_buy") {
    let url = p.url;
    if (p.marketplace !== "myntra") {
      try {
        const r = await api("/v1/clicks", { method: "POST", body: JSON.stringify({ url: p.url, source }) });
        url = r.go;
      } catch {
      }
    }
    await chrome.tabs.create({ url });
  }
  // "Accessories that would look good on you": up to 6, each a store search with a buy button.
  // Hidden when the server sends none. Accepts the field aliases agreed in Notion.
  function renderAccessories(box, list) {
    const marketOf = (u) => {
      try {
        const h = new URL(u).hostname;
        return h.includes("amazon") ? "amazon" : h.includes("flipkart") ? "flipkart" : h.includes("ajio") ? "ajio" : h.includes("myntra") ? "myntra" : "";
      } catch {
        return "";
      }
    };
    const shown = (Array.isArray(list) ? list : []).map((a) => ({
      name: a?.name ?? a?.title,
      url: a?.url ?? a?.link,
      reason: a?.reason ?? a?.why ?? a?.note ?? "",
      marketplace: a?.marketplace ?? a?.store
    })).filter((a) => typeof a.name === "string" && a.name && typeof a.url === "string" && a.url.startsWith("https://")).slice(0, 6);
    if (shown.length === 0) return;
    const wrap = document.createElement("div");
    wrap.className = "accessories";
    const h = document.createElement("h3");
    h.textContent = "Accessories that would look good on you";
    wrap.append(h);
    for (const a of shown) {
      const market = a.marketplace || marketOf(a.url);
      const row = document.createElement("div");
      row.className = "acc";
      const name = document.createElement("b");
      name.textContent = a.name.slice(0, 60);
      row.append(name);
      if (a.reason) {
        const why = document.createElement("span");
        why.textContent = String(a.reason).slice(0, 100);
        row.append(why);
      }
      const b = document.createElement("a");
      b.href = a.url;
      b.textContent = `Shop on ${STORE_NAMES[market] ?? "store"}`;
      b.onclick = (e) => {
        e.preventDefault();
        void buy({ url: a.url, marketplace: market }, "extension_accessory");
      };
      row.append(b);
      wrap.append(row);
    }
    box.append(wrap);
  }
  // Rating under a result: thumbs up or down, then optional tap reasons and an optional short note.
  // Sent as the server's existing `result_rated` event (POST /v1/events) and tied to the try-on by trace_id.
  // The buttons show only when the server returned a traceId, which it does only when the shopper allowed
  // analytics. Tapping a thumb saves the rating at once; "Send feedback" sends the same event again with the
  // reasons and note, so analysis should keep the latest result_rated per trace_id.
  var sessionId = crypto.randomUUID();
  var RATE_REASONS = {
    up: [["looks_like_me", "Looks like me"], ["colours_work", "Colours work"], ["good_fit", "Good fit"], ["great_outfit", "Great outfit"]],
    down: [["not_me", "Doesn't look like me"], ["fit_off", "Fit looks off"], ["colours_wrong", "Colours wrong"], ["not_my_style", "Not my style"]]
  };
  async function sendRating(traceId, rating, reasons, note, drawn) {
    const props = { trace_id: traceId, rating, items_drawn: drawn, has_detail: reasons.length > 0 || note !== "" };
    if (reasons.length) props.reasons = reasons.join(",");
    if (note) props.note = note;
    await api("/v1/events", {
      method: "POST",
      body: JSON.stringify({
        consent: true,
        device: { platform: "web", appVersion: chrome.runtime.getManifest().version.slice(0, 20) },
        events: [{ name: "result_rated", at: (/* @__PURE__ */ new Date()).toISOString(), sessionId, props }]
      })
    });
  }
  function renderRating(box, traceId, drawn) {
    if (typeof traceId !== "string" || traceId === "") return;
    const el = (tag, cls, text) => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      if (text) n.textContent = text;
      return n;
    };
    const wrap = el("div", "rate");
    const row = el("div", "rate-row");
    const detail = el("div", "rate-detail hidden");
    const chips = el("div", "rate-chips");
    const note = el("textarea", "rate-note");
    note.maxLength = 200;
    note.rows = 2;
    note.placeholder = "Anything else? (optional)";
    note.setAttribute("aria-label", "Short note, optional");
    const hint = el("p", "rate-hint", "Optional. Please leave out personal details.");
    const send = el("button", "rate-send", "Send feedback");
    send.type = "button";
    const msg = el("p", "rate-msg");
    msg.setAttribute("aria-live", "polite");
    const buttons = {
      up: el("button", "rate-btn", "\u{1F44D} Like it"),
      down: el("button", "rate-btn", "\u{1F44E} Not for me")
    };
    let rating = null;
    let chosen = /* @__PURE__ */ new Set();
    const save = async (reasons, text) => {
      try {
        await sendRating(traceId, rating, reasons, text, drawn);
        return true;
      } catch {
        msg.textContent = "Couldn't save that. Please try again.";
        return false;
      }
    };
    const pick = async (which) => {
      if (rating === which) return;
      rating = which;
      chosen = /* @__PURE__ */ new Set();
      note.value = "";
      for (const k of ["up", "down"]) {
        buttons[k].classList.toggle("on", k === which);
        buttons[k].setAttribute("aria-pressed", String(k === which));
      }
      chips.textContent = "";
      for (const [code, label] of RATE_REASONS[which]) {
        const c = el("button", "rate-chip", label);
        c.type = "button";
        c.setAttribute("aria-pressed", "false");
        c.onclick = () => {
          if (chosen.has(code)) chosen.delete(code);
          else chosen.add(code);
          c.classList.toggle("on", chosen.has(code));
          c.setAttribute("aria-pressed", String(chosen.has(code)));
        };
        chips.append(c);
      }
      detail.classList.remove("hidden");
      send.disabled = false;
      send.textContent = "Send feedback";
      msg.textContent = "";
      if (await save([], "")) msg.textContent = "Thanks, noted. Add details below if you like.";
    };
    send.onclick = async () => {
      const text = note.value.trim().slice(0, 200);
      const reasons = [...chosen];
      if (reasons.length === 0 && text === "") {
        msg.textContent = "Thanks, noted.";
        return;
      }
      send.disabled = true;
      if (await save(reasons, text)) {
        msg.textContent = "Thanks, that helps us style you better.";
        send.textContent = "Sent";
      } else {
        send.disabled = false;
      }
    };
    for (const k of ["up", "down"]) {
      buttons[k].type = "button";
      buttons[k].setAttribute("aria-pressed", "false");
      buttons[k].onclick = () => void pick(k);
      row.append(buttons[k]);
    }
    detail.append(chips, note, hint, send);
    wrap.append(el("p", "rate-title", "How does this look on you?"), row, detail, msg);
    box.append(wrap);
  }
  // A refused try-on: the server drew the look up to three times and showed nothing, because no picture
  // was true to the shopper. They have waited a minute or more, so this takes the picture's place and
  // says why in the server's own words. `answer` is the 422 body: error, code, and from newer servers
  // reasons and attempts. Nothing here is counted against their try-ons.
  var refusalsInARow = 0;
  function renderRefusal(box, message, answer) {
    // "unchecked": our check was down, so another try is the right advice and it says nothing about the look.
    const unchecked = Array.isArray(answer.reasons) && answer.reasons.includes("unchecked");
    if (!unchecked) refusalsInARow++;
    const add = (tag, cls, text) => {
      const n = document.createElement(tag);
      n.className = cls;
      n.textContent = text;
      card.append(n);
    };
    const card = document.createElement("div");
    card.className = "refusal";
    card.setAttribute("role", "status");
    add("p", "refusal-title", "No picture this time");
    add("p", "refusal-why", message);
    if (refusalsInARow >= 2 && !unchecked) {
      add("p", "refusal-why", `That's ${refusalsInARow} in a row, and we're sorry about the wait. If swapping items hasn't helped, try a different photo of you.`);
    }
    // For whoever they report it to: enough to find the try-on, no measurements. The reference exists
    // only when the shopper allowed analytics.
    const details = [
      Array.isArray(answer.reasons) ? answer.reasons.join(", ") : "",
      typeof answer.attempts === "number" ? `${answer.attempts} ${answer.attempts === 1 ? "try" : "tries"}` : "",
      typeof answer.traceId === "string" ? `ref ${answer.traceId.slice(0, 8)}` : ""
    ].filter(Boolean).join(" \xB7 ");
    if (details) add("p", "refusal-ref", `For Blift support: ${details}`);
    box.textContent = "";
    box.append(card);
  }
  async function enter() {
    const me = await api("/v1/me");
    maxGarments = me.maxGarments ?? 3;
    canDelete = me.canDelete === true;
    void renderItems();
    $("who").textContent = me.email;
    $("signin").classList.add("hidden");
    $("app").classList.remove("hidden");
    await fillProfile(me);
    if (!me.hasPhoto || !me.profile) showTab("profile");
    $("consentToggle").checked = me.analyticsConsent === true;
    $("consent").classList.toggle("hidden", me.analyticsConsent === true || me.analyticsConsent === false);
  }
  // The user's yes/no on keeping their try-ons and usage to improve styling (PUT /v1/me/consent).
  async function setConsent(yes) {
    await api("/v1/me/consent", { method: "PUT", body: JSON.stringify({ analytics: yes }) });
    $("consentToggle").checked = yes;
  }
  async function answerConsent(yes) {
    $("consentYes").disabled = $("consentNo").disabled = true;
    try {
      await setConsent(yes);
      $("consent").classList.add("hidden");
    } catch (e) {
      status("consentAskStatus", e.message, "err");
    } finally {
      $("consentYes").disabled = $("consentNo").disabled = false;
    }
  }
  $("consentYes").onclick = () => answerConsent(true);
  $("consentNo").onclick = () => answerConsent(false);
  $("consentToggle").onchange = async (e) => {
    const yes = e.target.checked;
    try {
      await setConsent(yes);
      status("consentStatus", yes ? "Thanks, we'll use it to style you better." : "Done. We won't keep your try-ons.", "ok");
    } catch (err) {
      e.target.checked = !yes;
      status("consentStatus", err.message, "err");
    }
  };
  $("google").onclick = async () => {
    status("signinStatus", "Opening Google sign-in\u2026");
    await forgetGoogleToken();
    const token = await signInWithGoogle(true);
    if (!token) {
      const why = lastGoogleError ? ` (${lastGoogleError})` : "";
      return status("signinStatus", `Google sign-in did not complete.${why} You can use the access code below meanwhile.`, "err");
    }
    auth = { kind: "google" };
    await chrome.storage.local.set({ auth });
    enter().catch((e) => status("signinStatus", e.message, "err"));
  };
  $("showCode").onclick = () => $("codeBox").classList.toggle("hidden");
  $("useCode").onclick = async () => {
    auth = { kind: "code", code: $("code").value.trim() };
    try {
      await enter();
      await chrome.storage.local.set({ auth });
    } catch (e) {
      auth = null;
      status("signinStatus", e.message, "err");
    }
  };
  $("signout").onclick = async () => {
    if (auth?.kind === "google") await forgetGoogleToken();
    auth = null;
    await chrome.storage.local.remove("auth");
    location.reload();
  };
  if (sessionStorage.getItem("deleted")) {
    sessionStorage.removeItem("deleted");
    status("signinStatus", "Your photo, measurements, profile and saved items are deleted, and you're signed out.", "ok");
  }
  function showTab(t) {
    $("shop").classList.toggle("hidden", t !== "shop");
    $("profile").classList.toggle("hidden", t !== "profile");
    $("tabShop").classList.toggle("on", t === "shop");
    $("tabProfile").classList.toggle("on", t === "profile");
  }
  $("tabShop").onclick = () => { showTab("shop"); $("tabShop").blur(); };
  $("tabProfile").onclick = () => { showTab("profile"); $("tabProfile").blur(); };
  // iPhone photos are often HEIC/HEIF, which Chrome can't decode. Those go through libheif
  // (heic/libheif-bundle.js, loaded only when needed) and come out as a normal bitmap.
  async function isHeif(blob) {
    if (/^image\/hei[cf](-sequence)?$/i.test(blob.type || "") || /\.hei[cf]$/i.test(blob.name || "")) return true;
    const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    const brand = String.fromCharCode(...head.slice(4, 12));
    return /^ftyp(heic|heix|heim|heis|hevc|hevx|mif1|msf1)$/.test(brand);
  }
  var heifLib;
  function loadHeif() {
    heifLib ??= new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "heic/libheif-bundle.js";
      s.onload = () => {
        try { resolve(self.libheif()); } catch (err) { reject(err); }
      };
      s.onerror = () => reject(new Error("Couldn't load the iPhone photo reader."));
      document.head.appendChild(s);
    }).catch((err) => { heifLib = undefined; throw err; });
    return heifLib;
  }
  async function heifBitmap(blob) {
    const lib = await loadHeif();
    const images = new lib.HeifDecoder().decode(new Uint8Array(await blob.arrayBuffer()));
    if (!images || !images.length) throw new Error("This photo couldn't be read. Try another photo, or a JPEG.");
    const image = images.find((i) => i.is_primary?.()) ?? images[0];
    const width = image.get_width(), height = image.get_height();
    try {
      const out = await new Promise((resolve, reject) => {
        image.display({ data: new Uint8ClampedArray(width * height * 4), width, height }, (d) =>
          d ? resolve(d) : reject(new Error("This photo couldn't be read. Try another photo, or a JPEG.")));
      });
      return await createImageBitmap(new ImageData(out.data, width, height));
    } finally {
      for (const i of images) i.free?.();
    }
  }
  async function toJpegDataUrl(src, max = 1024) {
    const blob = typeof src === "string" ? await (await fetch(src)).blob() : src;
    const bmp = await isHeif(blob) ? await heifBitmap(blob) : await createImageBitmap(blob).catch(() => {
      throw new Error("This photo couldn't be read. Use a JPEG, PNG, WebP or iPhone (HEIC) photo.");
    });
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * s);
    c.height = Math.round(bmp.height * s);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.88);
  }
  var tone;
  TONES.forEach((c, i) => {
    const d = document.createElement("div");
    d.className = "tone";
    d.style.background = c;
    d.title = `Tone ${i + 1}`;
    d.onclick = () => {
      tone = i + 1;
      document.querySelectorAll(".tone").forEach((x, j) => x.classList.toggle("on", j === i));
    };
    $("tones").appendChild(d);
  });
  var IN_TO_CM = 2.54;
  var LB_TO_KG = 0.45359237;
  var round1 = (n) => Math.round(n * 10) / 10;
  var cmToIn = (cm) => round1(cm / IN_TO_CM);
  var inToCm = (inches) => round1(inches * IN_TO_CM);
  var kgToLbs = (kg) => round1(kg / LB_TO_KG);
  var lbsToKg = (lbs) => round1(lbs * LB_TO_KG);
  var UNIT_SPEC = {
    height: {
      cm: { min: 90, max: 250, step: "1", placeholder: "170", fromBase: (v) => Math.round(v), toBase: (v) => Math.round(v) },
      in: { min: 35.5, max: 98.4, step: "0.1", placeholder: "67", fromBase: cmToIn, toBase: (v) => Math.round(v * IN_TO_CM) }
    },
    weight: {
      kg: { min: 25, max: 300, step: "0.1", placeholder: "\u2014", fromBase: round1, toBase: round1 },
      lbs: { min: 55, max: 660, step: "0.1", placeholder: "\u2014", fromBase: kgToLbs, toBase: lbsToKg }
    },
    chest: {
      cm: { min: 50, max: 200, step: "0.1", placeholder: "\u2014", fromBase: round1, toBase: round1 },
      in: { min: 20, max: 78.5, step: "0.1", placeholder: "\u2014", fromBase: cmToIn, toBase: inToCm }
    },
    waist: {
      cm: { min: 40, max: 200, step: "0.1", placeholder: "\u2014", fromBase: round1, toBase: round1 },
      in: { min: 16, max: 78.5, step: "0.1", placeholder: "\u2014", fromBase: cmToIn, toBase: inToCm }
    },
    hip: {
      cm: { min: 50, max: 200, step: "0.1", placeholder: "\u2014", fromBase: round1, toBase: round1 },
      in: { min: 20, max: 78.5, step: "0.1", placeholder: "\u2014", fromBase: cmToIn, toBase: inToCm }
    },
    // One box for whichever length the shopper knows; LENGTHS sets its range.
    bodyLength: {
      cm: { min: 25, max: 150, step: "0.1", placeholder: "\u2014", fromBase: round1, toBase: round1 },
      in: { min: 10, max: 59, step: "0.1", placeholder: "\u2014", fromBase: cmToIn, toBase: inToCm }
    }
  };
  // Leg or torso length: the profile field is the key plus Cm or In. Ranges as on the server.
  var LENGTHS = {
    innerLeg: { name: "Inner leg", min: 45, max: 120, how: "From the crotch down the inside of your leg to the ankle bone. Often printed on trouser labels as inseam or L." },
    outerLeg: { name: "Outer leg", min: 60, max: 150, how: "From where you wear your trousers at the waist, down the side to the ankle bone." },
    torsoLength: { name: "Torso", min: 25, max: 80, how: "From the bony bump at the base of your neck, down your back to your waist." }
  };
  var LENGTH_WHY = "If you know one, we can tell you where trousers will end on you.";
  function showLength(kind) {
    const l = LENGTHS[kind];
    $("lengthKind").value = l ? kind : "";
    $("lengthBox").classList.toggle("hidden", !l);
    $("lengthHow").textContent = l ? l.how : LENGTH_WHY;
    $("lengthLabel").textContent = l ? l.name : "Length";
  }
  // A number typed for one length is wrong for another, so changing the kind empties the box.
  $("lengthKind").onchange = () => {
    $("bodyLength").value = "";
    showLength($("lengthKind").value);
  };
  showLength("");
  var fieldUnits = { height: "cm", weight: "kg", chest: "cm", waist: "cm", hip: "cm", bodyLength: "cm" };
  function unitPrefsKey() {
    const email = $("who").textContent;
    return email && email !== "Not signed in" ? `unitPrefs:${email}` : "unitPrefs";
  }
  async function saveUnitPrefs() {
    await chrome.storage.local.set({ [unitPrefsKey()]: { ...fieldUnits } });
  }
  function convertFieldValue(field, fromUnit, toUnit, raw) {
    if (fromUnit === toUnit) return raw;
    if (field === "weight") return toUnit === "lbs" ? kgToLbs(raw) : lbsToKg(raw);
    return toUnit === "in" ? cmToIn(raw) : (field === "height" ? Math.round(raw * IN_TO_CM) : inToCm(raw));
  }
  function setFieldUnit(field, nextUnit, convertValue = true) {
    const prevUnit = fieldUnits[field];
    if (!UNIT_SPEC[field]?.[nextUnit]) return;
    fieldUnits[field] = nextUnit;
    const spec = UNIT_SPEC[field][nextUnit];
    const inp = $(field);
    inp.min = String(spec.min);
    inp.max = String(spec.max);
    inp.step = spec.step;
    inp.placeholder = spec.placeholder;
    document.querySelectorAll(`.unit-btn[data-field="${field}"]`).forEach((b) => {
      const on = b.dataset.unit === nextUnit;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", String(on));
    });
    if (convertValue && prevUnit !== nextUnit) {
      const val = Number(inp.value);
      if (Number.isFinite(val) && val > 0) inp.value = String(convertFieldValue(field, prevUnit, nextUnit, val));
    }
  }
  document.querySelectorAll(".unit-btn").forEach((b) => {
    b.onclick = () => {
      setFieldUnit(b.dataset.field, b.dataset.unit, true);
      void saveUnitPrefs();
    };
  });
  async function fillProfile(me) {
    const p = me.profile ?? {};
    const storedPrefs = (await chrome.storage.local.get(unitPrefsKey()))[unitPrefsKey()] ?? {};
    const units = p.measurementUnits ?? {};
    const hUnit = p.heightUnit === "in" || p.heightUnit === "cm" ? p.heightUnit
      : units.height === "in" || units.height === "cm" ? units.height
      : typeof p.heightIn === "number" && typeof p.heightCm !== "number" ? "in"
      : storedPrefs.height === "in" || storedPrefs.height === "cm" ? storedPrefs.height : "cm";
    setFieldUnit("height", hUnit, false);
    if (hUnit === "in" && typeof p.heightIn === "number") $("height").value = String(p.heightIn);
    else if (typeof p.heightCm === "number") $("height").value = String(UNIT_SPEC.height[hUnit].fromBase(p.heightCm));
    const wUnit = p.weightUnit === "lbs" || p.weightUnit === "kg" ? p.weightUnit
      : units.weight === "lbs" || units.weight === "kg" ? units.weight
      : typeof p.weightLbs === "number" && typeof p.weightKg !== "number" ? "lbs"
      : storedPrefs.weight === "lbs" || storedPrefs.weight === "kg" ? storedPrefs.weight : "kg";
    setFieldUnit("weight", wUnit, false);
    if (wUnit === "lbs" && typeof p.weightLbs === "number") $("weight").value = String(p.weightLbs);
    else if (typeof p.weightKg === "number") $("weight").value = String(UNIT_SPEC.weight[wUnit].fromBase(p.weightKg));
    for (const [field, cmKey, inKey] of [["chest", "chestCm", "chestIn"], ["waist", "waistCm", "waistIn"], ["hip", "hipCm", "hipIn"]]) {
      const u = units[field] === "in" || units[field] === "cm" ? units[field]
        : typeof p[inKey] === "number" && typeof p[cmKey] !== "number" ? "in"
        : storedPrefs[field] === "in" || storedPrefs[field] === "cm" ? storedPrefs[field] : "cm";
      setFieldUnit(field, u, false);
      if (u === "in" && typeof p[inKey] === "number") $(field).value = String(p[inKey]);
      else if (typeof p[cmKey] === "number") $(field).value = String(UNIT_SPEC[field][u].fromBase(p[cmKey]));
    }
    const lengthKind = Object.keys(LENGTHS).find((k) => typeof p[`${k}Cm`] === "number" || typeof p[`${k}In`] === "number") ?? "";
    showLength(lengthKind);
    const lUnit = [units[lengthKind], storedPrefs.bodyLength].find((u) => u === "in" || u === "cm") ?? "cm";
    setFieldUnit("bodyLength", lUnit, false);
    $("bodyLength").value = "";
    if (lengthKind) {
      const cm = p[`${lengthKind}Cm`], inches = p[`${lengthKind}In`];
      $("bodyLength").value = String(lUnit === "in" ? inches ?? cmToIn(cm) : round1(cm ?? inToCm(inches)));
    }
    if (p.usualSize) $("usualSize").value = String(p.usualSize);
    if (p.fit) $("fit").value = String(p.fit);
    if (p.undertone) $("undertone").value = String(p.undertone);
    if (typeof p.skinTone === "number") document.querySelectorAll(".tone")[p.skinTone - 1]?.click();
    void showSavedPhoto(me);
  }
  // The stores named in the panel's text: fashion stores first, and only those this version really
  // works on (the manifest's list), so a store is named as soon as its support ships and not before.
  // Every version also works on Amazon and Flipkart: "and more".
  var FASHION_STORES = [["myntra.com", "Myntra"], ["ajio.com", "Ajio"], ["zara.com", "Zara"], ["hm.com", "H&M"], ["snitch.com", "Snitch"], ["thesouledstore.com", "The Souled Store"]];
  function nameStores() {
    const sites = (chrome.runtime.getManifest().content_scripts ?? []).flatMap((c) => c.matches ?? []);
    const works = (host) => sites.some((m) => (m.split("/")[2] ?? "").replace(/^\*\./, "").replace(/^www\d*\./, "") === host);
    const names = FASHION_STORES.filter(([host]) => works(host)).map(([, name]) => name);
    if (names.length) for (const el of document.querySelectorAll(".stores")) el.textContent = `${names.join(", ")} and more`;
  }
  nameStores();
  // The saved photo is kept on our server; draw it again whenever the panel opens, so the box never
  // looks empty while the photo is still there. "hadPhoto" remembers (per account, on this browser)
  // that a photo was saved, so a photo that is really gone gets a clear message instead of a blank box.
  async function showSavedPhoto(me) {
    const mark = `hadPhoto:${me.email}`;
    const hadPhoto = (await chrome.storage.local.get(mark))[mark] === true;
    if (!me.hasPhoto) {
      emptyPhotoBox();
      showDelete();
      return hadPhoto
        ? status("photoStatus", "We couldn't find your saved photo. Please add it again.", "err")
        : status("photoStatus", "Add a full-length photo: standing, facing the camera, plain background.");
    }
    await chrome.storage.local.set({ [mark]: true });
    status("photoStatus", "Photo saved. Choose a new file to replace it.", "ok");
    try {
      const { headers } = await authHeaders();
      const res = await fetch(`${API}/v1/me/photo`, { headers });
      if (!res.ok) return;
      const url = URL.createObjectURL(await res.blob());
      const old = $("photoPreview").src;
      $("photoPreview").src = url;
      $("photoPreview").classList.remove("hidden");
      if (old.startsWith("blob:")) URL.revokeObjectURL(old);
      showDelete();
    } catch {
      // The photo is still saved; only the preview couldn't be drawn.
    }
  }
  var savingPhoto = false;
  async function savePhoto(file) {
    if (savingPhoto) return;
    savingPhoto = true;
    const preview = $("photoPreview");
    const before = preview.classList.contains("hidden") ? null : preview.src;
    $("photo").disabled = true;
    $("photoDelete").classList.add("hidden");
    try {
      status("photoStatus", "Checking your photo\u2026");
      const dataUrl = await toJpegDataUrl(file);
      preview.src = dataUrl;
      preview.classList.remove("hidden");
      await api("/v1/me/photo", { method: "PUT", body: JSON.stringify({ photo: dataUrl }) });
      const email = $("who").textContent;
      if (email) await chrome.storage.local.set({ [`hadPhoto:${email}`]: true });
      status("photoStatus", "Photo saved.", "ok");
    } catch (err) {
      // The new photo wasn't saved, so it must not stay in the box looking as if it was: the saved
      // one comes back, or the box is empty again.
      if (before) preview.src = before;
      else emptyPhotoBox();
      status("photoStatus", before ? `${err.message} We're still using your earlier photo.` : err.message, "err");
    } finally {
      savingPhoto = false;
      $("photo").disabled = false;
      $("photo").value = ""; // so the same file can be picked again
      showDelete();
    }
  }
  function emptyPhotoBox() {
    $("photoPreview").classList.add("hidden");
    $("photoPreview").removeAttribute("src");
  }
  $("photo").onchange = (e) => {
    const f = e.target.files?.[0];
    if (f) void savePhoto(f);
  };
  // A copied picture can be pasted (Ctrl+V or Cmd+V) anywhere in the Profile tab. Pasting text into a
  // field carries no picture and works as always.
  document.addEventListener("paste", (e) => {
    if ($("app").classList.contains("hidden") || $("profile").classList.contains("hidden") || !$("consent").classList.contains("hidden")) return;
    const image = [...e.clipboardData?.files ?? []].find((f) => f.type.startsWith("image/"));
    if (!image) return;
    e.preventDefault();
    void savePhoto(image);
  });

  // Deleting. Shown only when the server says it can (an older one can't).
  var canDelete = false;
  function showDelete() {
    $("photoDelete").classList.toggle("hidden", !canDelete || $("photoPreview").classList.contains("hidden"));
    $("deleteData").classList.toggle("hidden", !canDelete);
  }
  // Turns the button into "question? Yes / Keep", so nothing is deleted by one stray tap.
  function askFirst(button, question, yes, act) {
    button.onclick = () => {
      const row = document.createElement("div");
      row.className = "ask";
      const text = document.createElement("span");
      text.textContent = question;
      const go = document.createElement("button");
      go.className = "link danger";
      go.textContent = yes;
      const keep = document.createElement("button");
      keep.className = "link";
      keep.textContent = "Keep";
      const close = () => { row.remove(); button.style.display = ""; };
      keep.onclick = () => { close(); button.focus(); };
      go.onclick = async () => {
        go.disabled = keep.disabled = true;
        try { await act(); } finally { close(); }
      };
      row.append(text, go, keep);
      button.style.display = "none";
      button.after(row);
      keep.focus();
    };
  }
  askFirst($("photoDelete"), "Delete your photo?", "Yes, delete", async () => {
    try {
      await api("/v1/me/photo", { method: "DELETE" });
      await chrome.storage.local.remove(`hadPhoto:${$("who").textContent}`);
      emptyPhotoBox();
      showDelete();
      status("photoStatus", "Your photo is deleted. Add a new one to try clothes on.");
    } catch (err) {
      status("photoStatus", err.message, "err");
    }
  });
  askFirst($("deleteData"), "This deletes your photo, measurements, profile and saved items. It can't be undone.", "Delete everything", async () => {
    try {
      await api("/v1/me", { method: "DELETE" });
      await chrome.storage.local.remove([`hadPhoto:${$("who").textContent}`, "items", "session"]);
      emptyPhotoBox();
      sessionStorage.setItem("deleted", "1"); // said on the sign-in screen, after signing out reloads the panel
      await $("signout").onclick();
    } catch (err) {
      status("deleteStatus", err.message, "err");
    }
  });
  var saveTimer;
  function readProfile() {
    const hUnit = fieldUnits.height;
    const wUnit = fieldUnits.weight;
    const heightRaw = Number($("height").value);
    const weightRaw = Number($("weight").value);
    const undertone = $("undertone").value;
    const { bodyLength: lengthUnit, ...measurementUnits } = fieldUnits;
    const profile = {
      fit: $("fit").value,
      heightUnit: hUnit,
      weightUnit: wUnit,
      measurementUnits,
      heightCm: Number.isFinite(heightRaw) && heightRaw > 0 ? UNIT_SPEC.height[hUnit].toBase(heightRaw) : 0,
      ...(Number.isFinite(heightRaw) && heightRaw > 0 ? { heightIn: hUnit === "in" ? round1(heightRaw) : cmToIn(heightRaw) } : {})
    };
    if (Number.isFinite(weightRaw) && weightRaw > 0) {
      profile.weightKg = UNIT_SPEC.weight[wUnit].toBase(weightRaw);
      profile.weightLbs = wUnit === "lbs" ? round1(weightRaw) : kgToLbs(weightRaw);
    }
    // Optional body measurements and usual size: used to show how a picked size really fits.
    for (const [id, cmKey, inKey] of [["chest", "chestCm", "chestIn"], ["waist", "waistCm", "waistIn"], ["hip", "hipCm", "hipIn"]]) {
      const v = Number($(id).value);
      if (Number.isFinite(v) && v > 0) {
        const u = fieldUnits[id];
        profile[cmKey] = UNIT_SPEC[id][u].toBase(v);
        profile[inKey] = u === "in" ? round1(v) : cmToIn(v);
      }
    }
    const lengthKind = $("lengthKind").value;
    const length = Number($("bodyLength").value);
    if (LENGTHS[lengthKind] && Number.isFinite(length) && length > 0) {
      profile[`${lengthKind}Cm`] = UNIT_SPEC.bodyLength[lengthUnit].toBase(length);
      profile[`${lengthKind}In`] = lengthUnit === "in" ? round1(length) : cmToIn(length);
      measurementUnits[lengthKind] = lengthUnit;
    }
    if ($("usualSize").value) profile.usualSize = $("usualSize").value;
    if (tone) profile.skinTone = tone;
    if (undertone) profile.undertone = undertone;
    return profile;
  }
  function validateProfile(profile) {
    if (!profile.heightCm) return "Height is required.";
    if (profile.heightCm < 90 || profile.heightCm > 250) return "Height must be between 90 and 250 cm (35.5\u201398.4 in).";
    if (profile.weightKg !== undefined && (profile.weightKg < 25 || profile.weightKg > 300)) return "Weight must be between 25 and 300 kg (55\u2013660 lbs).";
    if (profile.chestCm !== undefined && (profile.chestCm < 50 || profile.chestCm > 200)) return "Chest must be between 50 and 200 cm (20\u201378.5 in).";
    if (profile.waistCm !== undefined && (profile.waistCm < 40 || profile.waistCm > 200)) return "Waist must be between 40 and 200 cm (16\u201378.5 in).";
    if (profile.hipCm !== undefined && (profile.hipCm < 50 || profile.hipCm > 200)) return "Hips must be between 50 and 200 cm (20\u201378.5 in).";
    for (const [kind, l] of Object.entries(LENGTHS)) {
      const cm = profile[`${kind}Cm`];
      if (cm !== undefined && (cm < l.min || cm > l.max)) return `${l.name} must be between ${l.min} and ${l.max} cm (${cmToIn(l.min)}\u2013${cmToIn(l.max)} in). Check that cm or in is right.`;
      // The easiest mistake: an outer leg or a whole height typed as something shorter.
      if (cm !== undefined && cm > profile.heightCm * (kind === "outerLeg" ? 0.7 : 0.6)) return `${l.name} looks too long for your height. Please measure it again, or choose Not sure.`;
    }
    return "";
  }
  function setSaveBtn(state) {
    const b = $("saveProfile");
    b.classList.toggle("loading", state === "saving");
    b.classList.toggle("done", state === "saved");
    b.disabled = state === "saving" || state === "saved";
    b.innerHTML = state === "saving" ? '<span class="spin"></span>Saving\u2026' : state === "saved" ? "\u2713 Saved" : "Save profile";
  }
  $("saveProfile").onclick = async () => {
    const profile = readProfile();
    const errMsg = validateProfile(profile);
    if (errMsg) return status("profileStatus", errMsg, "err");
    status("profileStatus", "");
    setSaveBtn("saving");
    try {
      await api("/v1/me/profile", { method: "PUT", body: JSON.stringify(profile) });
      await saveUnitPrefs();
      setSaveBtn("saved");
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => setSaveBtn("ready"), 2000);
    } catch (err) {
      setSaveBtn("ready");
      status("profileStatus", err.message, "err");
    }
  };
  var selected = /* @__PURE__ */ new Set();
  var keyOf = (i) => `${i.marketplace}:${i.externalId}`;
  async function getSession() {
    const { session } = await chrome.storage.local.get("session");
    return session ?? { active: false, occasion: "casual", prompt: "" };
  }
  async function saveSession(s) {
    await chrome.storage.local.set({ session: s });
  }
  async function renderSession() {
    const s = await getSession();
    $("occasion").value = s.occasion;
    $("prompt").value = s.prompt;
    $("trackLabel").textContent = s.active ? "Collecting products you open" : "Not collecting yet";
    $("track").textContent = s.active ? "Stop" : "Start";
  }
  $("track").onclick = async () => {
    const s = await getSession();
    await saveSession({ ...s, active: !s.active, occasion: $("occasion").value, prompt: $("prompt").value });
    await renderSession();
  };
  $("occasion").onchange = async () => saveSession({ ...await getSession(), occasion: $("occasion").value });
  $("prompt").onchange = async () => saveSession({ ...await getSession(), prompt: $("prompt").value });
  async function renderItems() {
    const { items: stored = [] } = await chrome.storage.local.get("items");
    const items = stored.filter((i) => isProductImage(i.imageUrl, i.marketplace));
    if (items.length !== stored.length) {
      await chrome.storage.local.set({ items });
      return;
    }
    const box = $("items");
    box.textContent = "";
    $("empty").classList.toggle("hidden", items.length > 0);
    for (const it of items) {
      const k = keyOf(it);
      const card = document.createElement("div");
      card.className = `item${selected.has(k) ? " on" : ""}`;
      card.title = `${it.brand ? `${it.brand} \xB7 ` : ""}${it.title}${it.price ? ` \xB7 ${it.currency ?? ""} ${it.price}` : ""}`;
      const img = document.createElement("img");
      img.src = it.imageUrl;
      img.alt = it.title;
      img.referrerPolicy = "no-referrer";
      const t = document.createElement("div");
      t.className = "t";
      t.textContent = `${it.marketplace} \xB7 ${it.title}`;
      const x = document.createElement("button");
      x.className = "x";
      x.textContent = "\xD7";
      x.title = "Remove";
      x.onclick = async (e) => {
        e.stopPropagation();
        selected.delete(k);
        await chrome.storage.local.set({ items: items.filter((i) => keyOf(i) !== k) });
      };
      card.onclick = () => {
        if (selected.has(k)) selected.delete(k);
        else if (selected.size < maxGarments) selected.add(k);
        else return status("tryStatus", `Pick up to ${maxGarments} items.`, "err");
        void renderItems();
      };
      // Size: what was picked on the store page, changeable here (sent with the try-on so the picture
      // shows how that size really fits).
      const sz = document.createElement("select");
      sz.className = "sz";
      sz.title = "Size to try on";
      const pick = it.sizePick ?? it.size?.label ?? "";
      const opts = [...new Set([...it.size?.options ?? [], ...it.size?.options?.length ? [] : ["XS", "S", "M", "L", "XL", "XXL", "3XL"], ...pick ? [pick] : []])];
      sz.append(new Option(pick ? `Size ${pick}` : "Size?", pick));
      for (const o of opts) if (o !== pick) sz.append(new Option(o, o));
      sz.onclick = (e) => e.stopPropagation();
      sz.onchange = async (e) => {
        e.stopPropagation();
        const { items: now = [] } = await chrome.storage.local.get("items");
        await chrome.storage.local.set({ items: now.map((i) => keyOf(i) === k ? { ...i, sizePick: sz.value } : i) });
      };
      card.append(img, t, sz, x);
      box.appendChild(card);
    }
    if (!$("tryOn").classList.contains("loading")) $("tryOn").textContent = selected.size === 0 ? "Try on (pick products above)" : `Try on ${selected.size} of ${maxGarments} items`;
  }
  $("clear").onclick = async () => {
    selected.clear();
    await chrome.storage.local.set({ items: [] });
    await chrome.action.setBadgeText({ text: "" });
  };
  // The waiting screen: what is really happening (the server says when each step starts) and how long
  // it has taken. No countdown: a redraw can double the wait, and a clock that hits zero and keeps
  // going is worse than none. Only the step is read out by screen readers, not the ticking seconds.
  var WAIT_STEPS = [["items", "Getting your items ready"], ["reading", "Reading your outfit"], ["drawing", "Drawing you in it"], ["checking", "Checking it looks like you"]];
  var USUAL_WAIT_S = 60;
  function showWait(box, button) {
    const el = (tag, cls, text = "") => {
      const n = document.createElement(tag);
      if (cls) n.className = cls;
      n.textContent = text;
      return n;
    };
    const t0 = Date.now();
    let redrawing = false;
    const skel = el("div", "skel"), shape = el("div", "shape"), card = el("div", "wait");
    const label = el("p", "wait-now"), list = el("ol", "wait-steps"), time = el("p", "wait-time"), bar = el("div", "progress");
    label.setAttribute("role", "status");
    list.setAttribute("aria-hidden", "true");
    const rows = WAIT_STEPS.map(([, text]) => el("li", "", text));
    list.append(...rows);
    bar.append(el("i", ""));
    card.append(label, list, time);
    shape.append(card);
    skel.append(shape, bar);
    box.replaceChildren(skel);
    const say = (text) => {
      label.textContent = `${text}\u2026`;
      button.replaceChildren(el("span", "spin"), el("span", "", `${text}\u2026`));
    };
    const mark = (at) => rows.forEach((r, i) => { r.className = i < at ? "past" : i === at ? "now" : ""; });
    const tick = () => {
      const s = Math.round((Date.now() - t0) / 1e3);
      const past = s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
      time.textContent = `${past} so far. ${redrawing ? "This one needs a little longer." : s <= USUAL_WAIT_S ? "Usually 30 to 60 seconds." : "Taking longer than usual, still working."}`;
    };
    say(WAIT_STEPS[0][1]);
    mark(0);
    tick();
    const timer = setInterval(tick, 1e3);
    return {
      // Everything is with the server. One that doesn't report steps gets a plain message: we don't guess.
      sent() {
        list.classList.add("hidden");
        say("Making your picture");
      },
      step(name) {
        redrawing ||= name === "redrawing";
        const at = WAIT_STEPS.findIndex(([k]) => k === (name === "redrawing" ? "drawing" : name));
        if (at < 0) return; // a step this version doesn't know
        list.classList.remove("hidden");
        rows[2].textContent = redrawing ? "Fixing a detail, one more try" : WAIT_STEPS[2][1];
        say(rows[at].textContent);
        mark(at);
        tick();
      },
      stop() { clearInterval(timer); }
    };
  }
  $("tryOn").onclick = async () => {
    const { items = [] } = await chrome.storage.local.get("items");
    // In the order the user tapped them (a Set keeps insertion order): when several items share a
    // slot, the server draws the last one, so "the last one is what you'll see" means the last tapped.
    const picks = [...selected].map((k) => items.find((i) => keyOf(i) === k)).filter(Boolean);
    if (picks.length === 0) {
      return status("tryStatus", items.length === 0 ? "Nothing here yet. Press Start, then open a product page and keep it open for 3 seconds." : "Pick one or more products above, then press Try on.", "err");
    }
    const s = await getSession();
    $("tryOn").disabled = true;
    $("tryOn").classList.add("loading");
    const wait = showWait($("result"), $("tryOn"));
    $("result").scrollIntoView({ behavior: "smooth", block: "nearest" });
    const t0 = Date.now();
    try {
      status("tryStatus", "You can keep browsing while you wait.");
      // Up to 6 photos per item and 18 in all: the server describes each product from all of them.
      const per = Math.max(1, Math.min(6, Math.floor(18 / picks.length)));
      const garments = await Promise.all(picks.map(async (p) => {
        const urls = [p.imageUrl, ...p.altImageUrls ?? []].slice(0, per);
        const imgs = await Promise.all(urls.map((u, i) => toJpegDataUrl(u).catch((e) => {
          if (i === 0) throw e;
          return null;
        })));
        const label = p.sizePick || p.size?.label;
        const size = label ? { ...p.size ?? {}, label } : void 0;
        return { title: p.title, images: imgs.filter((x) => x !== null), ...size ? { size } : {}, ...p.details ? { details: p.details } : {} };
      }));
      wait.sent();
      const r = await api("/v1/me/try-on", {
        method: "POST",
        onStep: wait.step,
        body: JSON.stringify({ garments, occasion: $("occasion").value || s.occasion, prompt: $("prompt").value })
      });
      refusalsInARow = 0;
      const box = $("result");
      box.textContent = "";
      const img = document.createElement("img");
      img.src = r.image;
      img.alt = "You wearing the selected items";
      const a = document.createElement("a");
      a.href = r.image;
      a.download = `stylist-${Date.now()}.jpg`;
      a.textContent = "Save image";
      box.append(img, a);
      const line = (text) => {
        const p = document.createElement("p");
        p.className = "status";
        p.textContent = text;
        box.append(p);
      };
      if (r.styling) line(`How to wear it: ${r.styling}`);
      // How each picked size fits (fits: from the size chart and your measurements).
      for (const f of r.fits ?? []) {
        const p = document.createElement("p");
        p.className = `status fit fit-${f.fit}`;
        p.textContent = `${picks[f.item - 1]?.title.slice(0, 40) ?? `Item ${f.item}`}: ${f.verdict}`;
        box.append(p);
      }
      for (const a2 of r.advice ?? []) line(`${picks[a2.item - 1]?.title.slice(0, 40) ?? `Item ${a2.item}`}: ${a2.verdict}`);
      for (const n of r.notes ?? []) line(n);
      // Buy links only for what is in the picture (usedItems: 1-based, in the order sent).
      const worn = Array.isArray(r.usedItems) ? r.usedItems.map((n) => picks[n - 1]).filter(Boolean) : picks;
      for (const p of worn) {
        const b = document.createElement("a");
        b.href = p.url;
        b.textContent = `Buy on ${STORE_NAMES[p.marketplace] ?? p.marketplace}: ${p.title.slice(0, 28)}`;
        b.onclick = (e) => {
          e.preventDefault();
          void buy(p);
        };
        box.append(b);
      }
      renderAccessories(box, r.accessories ?? r.suggestedAccessories ?? r.suggested_accessories);
      renderRating(box, r.traceId, worn.length);
      status("tryStatus", `Done in ${((Date.now() - t0) / 1e3).toFixed(1)} s \xB7 about $${r.estimatedCostUsd.toFixed(2)} \xB7 ${r.remainingToday} left today`, "ok");
    } catch (err) {
      if (err.answer?.code === "not_accurate") {
        renderRefusal($("result"), err.message, err.answer);
        status("tryStatus", "");
      } else {
        $("result").textContent = "";
        status("tryStatus", err.message, "err");
      }
    } finally {
      wait.stop();
      $("tryOn").classList.remove("loading");
      $("tryOn").disabled = false;
      void renderItems();
    }
  };
  chrome.storage.onChanged.addListener((changes) => {
    if (changes.items) void renderItems();
    if (changes.session) void renderSession();
  });
  void (async () => {
    await renderSession();
    await renderItems();
    const saved = await chrome.storage.local.get("auth");
    if (saved.auth) {
      auth = saved.auth;
      enter().catch(() => {
        auth = null;
      });
    }
  })();
})();
