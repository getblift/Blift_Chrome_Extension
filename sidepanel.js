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
    return true;
  }

  // src/sidepanel.ts
  var API = "https://stylist-dev-api.bravedesert-72f1d4aa.eastus2.azurecontainerapps.io";
  var $ = (id) => document.getElementById(id);
  var IN_TO_CM = 2.54;
  var round1 = (n) => Math.round(n * 10) / 10;
  var cmToIn = (cm) => round1(cm / IN_TO_CM);
  var inToCm = (inches) => round1(inches * IN_TO_CM);
  var STYLES = ["Classic", "Minimalist", "Streetwear", "Business formal", "Smart casual", "Ethnic", "Athleisure", "Bohemian", "Party"];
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
  async function api(path, init = {}, retried = false) {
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
    const res = await fetch(`${API}${path}`, { ...init, headers });
    const body = await res.json().catch(() => ({}));
    if (res.status === 401 && token && !retried) {
      await forgetGoogleToken();
      return api(path, init, true);
    }
    if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
    return body;
  }
  var maxGarments = 3;
  var STORE_NAMES = { amazon: "Amazon", flipkart: "Flipkart", ajio: "Ajio", myntra: "Myntra" };
  // ---- Accessory suggestions (backend contract, optional) ----
  // The try-on response MAY include extra accessories the stylist thinks suit the user.
  // Section is hidden when absent/empty. Shape (aliases accepted: accessories | suggestedAccessories | suggested_accessories):
  //   "accessories": [
  //     { "name": "Silver minimalist watch", "category": "watch",      // ring|watch|shoes|belt|bag|glasses|...
  //       "url": "https://www.amazon.in/dp/XXXX",                     // required, https product page
  //       "marketplace": "amazon",                                    // optional: amazon|flipkart|ajio|myntra (else inferred from url host)
  //       "image": "https://...", "reason": "Cool tone matches the shirt" } ]    // both optional
  // Aliases: name|title, url|link, reason|why|note, image|imageUrl, marketplace|store.
  function accessoriesOf(r) {
    const raw = r.accessories ?? r.suggestedAccessories ?? r.suggested_accessories;
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const a of raw) {
      const url = a?.url ?? a?.link;
      const name = String(a?.name ?? a?.title ?? "").trim();
      if (!name || typeof url !== "string") continue;
      let host;
      try {
        const u = new URL(url);
        if (u.protocol !== "https:") continue;
        host = u.hostname;
      } catch {
        continue;
      }
      let marketplace = String(a.marketplace ?? a.store ?? "").toLowerCase();
      if (!STORE_NAMES[marketplace]) marketplace = Object.keys(STORE_NAMES).find((m) => host.includes(m)) ?? marketplace;
      const img = a.image ?? a.imageUrl;
      out.push({ title: name.slice(0, 120), url, marketplace, category: String(a.category ?? "").slice(0, 30), reason: String(a.reason ?? a.why ?? a.note ?? "").slice(0, 160), imageUrl: typeof img === "string" && img.startsWith("https://") ? img : "" });
    }
    return out.slice(0, 6);
  }
  async function buy(p) {
    let url = p.url;
    if (p.marketplace !== "myntra") {
      try {
        const r = await api("/v1/clicks", { method: "POST", body: JSON.stringify({ url: p.url, source: "extension_buy" }) });
        url = r.go;
      } catch {
      }
    }
    await chrome.tabs.create({ url });
  }
  async function enter() {
    const me = await api("/v1/me");
    maxGarments = me.maxGarments ?? 3;
    void renderItems();
    $("who").textContent = me.email;
    $("signin").classList.add("hidden");
    $("app").classList.remove("hidden");
    fillProfile(me);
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
  var chosenStyles = /* @__PURE__ */ new Set();
  var tone;
  function addStyleChip(s, on) {
    const b = document.createElement("button");
    b.className = "chip" + (on ? " on" : "");
    b.textContent = s;
    if (on) chosenStyles.add(s);
    b.onclick = () => {
      if (chosenStyles.has(s)) chosenStyles.delete(s);
      else chosenStyles.add(s);
      b.classList.toggle("on");
    };
    $("styles").insertBefore(b, $("addStyle") || null);
    return b;
  }
  STYLES.forEach((s) => addStyleChip(s, false));
  (function () {
    const add = document.createElement("button");
    add.id = "addStyle";
    add.className = "chip add";
    add.textContent = "+ Add style";
    add.onclick = () => {
      const input = document.createElement("input");
      input.className = "chip-input";
      input.maxLength = 30;
      input.placeholder = "e.g. Vintage";
      add.replaceWith(input);
      input.focus();
      let done = false;
      const finish = (commit) => {
        if (done) return;
        done = true;
        const v = input.value.trim().replace(/\s+/g, " ");
        input.replaceWith(add);
        if (!commit || !v) return;
        const existing = Array.from($("styles").children).find((c) => c.classList.contains("chip") && c.textContent.toLowerCase() === v.toLowerCase());
        if (existing) {
          if (!existing.classList.contains("on")) existing.click();
        } else addStyleChip(v, true);
      };
      input.onkeydown = (e) => {
        if (e.key === "Enter") { e.preventDefault(); finish(true); }
        else if (e.key === "Escape") finish(false);
      };
      input.onblur = () => finish(true);
    };
    $("styles").appendChild(add);
  })();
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
  // Per-field cm/in bounds and toggle state for Profile -> Body & fit measurements.
  var UNIT_SPEC = {
    height: { cm: { min: 90, max: 250, step: "1", placeholder: "170" }, in: { min: 35, max: 99, step: "0.5", placeholder: "67" } },
    chest: { cm: { min: 50, max: 200, step: "1", placeholder: "102" }, in: { min: 20, max: 80, step: "0.5", placeholder: "40" } },
    frontLength: { cm: { min: 30, max: 180, step: "1", placeholder: "71" }, in: { min: 12, max: 70, step: "0.5", placeholder: "28" } },
    acrossShoulder: { cm: { min: 25, max: 80, step: "0.5", placeholder: "46" }, in: { min: 10, max: 35, step: "0.5", placeholder: "18" } }
  };
  var fieldUnits = { height: "cm", chest: "in", frontLength: "in", acrossShoulder: "in" };
  function setFieldUnit(field, nextUnit, convertValue = true) {
    const prevUnit = fieldUnits[field];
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
      if (val > 0) inp.value = String(nextUnit === "in" ? cmToIn(val) : inToCm(val));
    }
  }
  document.querySelectorAll(".unit-btn").forEach((b) => {
    b.onclick = () => setFieldUnit(b.dataset.field, b.dataset.unit, true);
  });
  function fillProfile(me) {
    const p = me.profile ?? {};
    const units = p.measurementUnits ?? {};
    (p.styles ?? []).forEach((s) => {
      const ex = Array.from($("styles").children).find((b) => b.classList.contains("chip") && b.textContent === s);
      if (ex) { chosenStyles.add(s); ex.classList.add("on"); }
      else addStyleChip(s, true);
    });
    const hUnit = p.heightUnit === "in" || units.height === "in" || (typeof p.heightIn === "number" && typeof p.heightCm !== "number") ? "in" : "cm";
    setFieldUnit("height", hUnit, false);
    if (hUnit === "in" && typeof p.heightIn === "number") $("height").value = String(p.heightIn);
    else if (typeof p.heightCm === "number") $("height").value = String(hUnit === "in" ? cmToIn(p.heightCm) : p.heightCm);
    if (p.weightKg) $("weight").value = String(p.weightKg);
    for (const [field, cmKey, inKey] of [["chest", "chestCm", "chestIn"], ["frontLength", "frontLengthCm", "frontLengthIn"], ["acrossShoulder", "acrossShoulderCm", "acrossShoulderIn"]]) {
      const u = units[field] === "cm" || units[field] === "in" ? units[field] : "in";
      setFieldUnit(field, u, false);
      if (u === "in" && typeof p[inKey] === "number") $(field).value = String(p[inKey]);
      else if (typeof p[cmKey] === "number") $(field).value = String(u === "in" ? cmToIn(p[cmKey]) : p[cmKey]);
    }
    if (p.fit) {
      const f = String(p.fit);
      if (f === "slim" || f === "regular" || f === "relaxed") {
        $("fit").value = f;
        $("customFit").classList.add("hidden");
      } else {
        $("fit").value = "custom";
        $("customFit").value = f;
        $("customFit").classList.remove("hidden");
      }
    }
    if (p.undertone) $("undertone").value = String(p.undertone);
    if (typeof p.skinTone === "number") document.querySelectorAll(".tone")[p.skinTone - 1]?.click();
    status("photoStatus", me.hasPhoto ? "Photo saved. Choose a new file to replace it." : "Add a full-length photo: standing, facing the camera, plain background.", me.hasPhoto ? "ok" : "");
  }
  $("photo").onchange = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      status("photoStatus", "Saving\u2026");
      const dataUrl = await toJpegDataUrl(f);
      $("photoPreview").src = dataUrl;
      $("photoPreview").classList.remove("hidden");
      await api("/v1/me/photo", { method: "PUT", body: JSON.stringify({ photo: dataUrl }) });
      status("photoStatus", "Photo saved.", "ok");
    } catch (err) {
      status("photoStatus", err.message, "err");
    }
  };
  var saveTimer;
  $("fit").onchange = () => {
    const isCustom = $("fit").value === "custom";
    $("customFit").classList.toggle("hidden", !isCustom);
    if (isCustom) $("customFit").focus();
  };
  function readProfile() {
    const weight = Number($("weight").value);
    const heightRaw = Number($("height").value);
    const hUnit = fieldUnits.height;
    const undertone = $("undertone").value;
    const fitSel = $("fit").value;
    const fit = fitSel === "custom" ? $("customFit").value.trim() : fitSel;
    const profile = {
      styles: [...chosenStyles],
      fit,
      heightUnit: hUnit,
      measurementUnits: { ...fieldUnits },
      heightCm: heightRaw > 0 ? (hUnit === "in" ? inToCm(heightRaw) : round1(heightRaw)) : 0,
      ...(heightRaw > 0 ? { heightIn: hUnit === "in" ? round1(heightRaw) : cmToIn(heightRaw) } : {}),
    };
    if (weight) profile.weightKg = weight;
    for (const [field, cmKey, inKey] of [["chest", "chestCm", "chestIn"], ["frontLength", "frontLengthCm", "frontLengthIn"], ["acrossShoulder", "acrossShoulderCm", "acrossShoulderIn"]]) {
      const raw = Number($(field).value);
      if (raw > 0) {
        const u = fieldUnits[field];
        profile[cmKey] = u === "in" ? inToCm(raw) : round1(raw);
        profile[inKey] = u === "in" ? round1(raw) : cmToIn(raw);
      }
    }
    if (tone) profile.skinTone = tone;
    if (undertone) profile.undertone = undertone;
    return profile;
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
    if (!profile.heightCm) return status("profileStatus", "Height is required.", "err");
    if (!profile.fit) return status("profileStatus", "Describe your custom fit, or choose Slim, Regular, or Relaxed.", "err");
    status("profileStatus", "");
    setSaveBtn("saving");
    try {
      await api("/v1/me/profile", { method: "PUT", body: JSON.stringify(profile) });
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
  // Garment slot guessed from the product title. The backend renders ONE item per slot
  // (e.g. "You picked 3 tops; the last one is what you'll see."), so we keep the picked set
  // to one item per slot and show buy links only for what ends up in the image.
  var SLOT_RULES = [
    ["onepiece", /\b(dress|gown|jumpsuit|romper|playsuit|saree|sari|lehenga)\b/i],
    ["shoes", /\b(shoes?|sneakers?|boots?|loafers?|sandals?|heels?|slippers?|trainers?|flats|oxfords?|mules?)\b/i],
    ["outerwear", /\b(jackets?|blazers?|coats?|parkas?|trench|puffer|bomber|cardigans?|waistcoat|gilet|vest|shacket|overcoat)\b/i],
    ["bottom", /\b(pants?|trousers?|jeans?|shorts|skirts?|chinos?|joggers?|leggings?|cargos?|culottes|palazzos?|bottoms?|track ?pants?|sweatpants)\b/i],
    ["top", /\b(shirts?|t-?shirts?|tees?|tops?|polos?|sweaters?|sweatshirts?|hoodies?|pullovers?|jumpers?|kurtas?|blouses?|tanks?|henley|knit|tunic|camisole)\b/i]
  ];
  function slotOf(item) {
    for (const [slot, re] of SLOT_RULES) if (re.test(item.title ?? "")) return slot;
    return null; // unknown: never auto-swapped, always shown
  }
  // Which picks are actually worn in the result image (1-based indexes into `picks`).
  // Prefers a backend-provided field; otherwise last pick per slot wins (matches backend note).
  function wornPicks(picks, r) {
    const used = r.usedItems ?? r.used_items ?? r.wornItems;
    if (Array.isArray(used) && used.length > 0) {
      const set = new Set(used.map((u) => typeof u === "object" && u !== null ? Number(u.item) : Number(u)));
      const hit = picks.filter((_, i) => set.has(i + 1));
      if (hit.length > 0) return hit;
    }
    const lastBySlot = new Map();
    picks.forEach((p, i) => {
      const slot = slotOf(p);
      lastBySlot.set(slot ?? `?${i}`, p);
    });
    return picks.filter((p) => [...lastBySlot.values()].includes(p));
  }
  function badgeText(m) {
    if (!m) return "";
    const parts = [m.size ? `Size ${m.size}` : "", m.chestIn ? `${m.chestIn}"` : ""].filter(Boolean);
    return parts.join(" \xB7 ");
  }
  async function updateItemMeasurements(key, nextM) {
    const { items = [] } = await chrome.storage.local.get("items");
    const updated = items.map((it) => {
      if (keyOf(it) !== key) return it;
      const copy = { ...it };
      if (nextM && Object.keys(nextM).length > 0) copy.measurements = nextM;
      else delete copy.measurements;
      return copy;
    });
    await chrome.storage.local.set({ items: updated });
  }
  // Renders size-chart dropdown and Chest / Length / Shoulder inputs (in inches) for selected try-on items.
  function renderSelectedMeasurements(picks) {
    const card = $("itemFitCard");
    const box = $("itemFitRows");
    box.textContent = "";
    card.classList.toggle("hidden", picks.length === 0);
    if (picks.length === 0) return;
    for (const it of picks) {
      const k = keyOf(it);
      const wrap = document.createElement("div");
      wrap.className = "fit-item";
      const name = document.createElement("div");
      name.className = "fit-name";
      name.textContent = it.title;
      wrap.appendChild(name);
      const m = { ...it.measurements ?? {} };
      const fields = [
        ["Chest (in)", "chestIn", "40"],
        ["Length (in)", "frontLengthIn", "28"],
        ["Shoulder (in)", "acrossShoulderIn", "18"]
      ];
      const inputs = new Map();
      if (it.sizeChart?.length) {
        const sel = document.createElement("select");
        const blank = document.createElement("option");
        blank.value = "";
        blank.textContent = "Select size from chart (or enter below)";
        sel.appendChild(blank);
        it.sizeChart.forEach((row2, idx) => {
          const opt = document.createElement("option");
          opt.value = String(idx);
          const dims = [row2.chestIn ? `${row2.chestIn}"` : "\u2014", row2.frontLengthIn ? `${row2.frontLengthIn}"` : "\u2014", row2.acrossShoulderIn ? `${row2.acrossShoulderIn}"` : "\u2014"].join(" / ");
          opt.textContent = `${row2.size ? `Size ${row2.size}` : `Row ${idx + 1}`} (${dims})`;
          if (m.size && row2.size && m.size.toLowerCase() === row2.size.toLowerCase()) opt.selected = true;
          sel.appendChild(opt);
        });
        sel.onchange = () => {
          if (sel.value === "") return;
          const chosen = it.sizeChart[Number(sel.value)];
          if (!chosen) return;
          for (const [, prop] of fields) {
            const inp = inputs.get(prop);
            if (inp) inp.value = chosen[prop] !== void 0 ? String(chosen[prop]) : "";
          }
          void updateItemMeasurements(k, { ...chosen });
        };
        wrap.appendChild(sel);
      }
      const row = document.createElement("div");
      row.className = "row";
      for (const [label, prop, placeholder] of fields) {
        const col = document.createElement("div");
        const lab = document.createElement("label");
        lab.className = "f";
        lab.textContent = label;
        const inp = document.createElement("input");
        inp.type = "number";
        inp.step = "0.5";
        inp.min = "5";
        inp.max = "90";
        inp.placeholder = placeholder;
        if (m[prop] !== void 0) inp.value = String(m[prop]);
        inp.onchange = () => {
          const next = { ...it.measurements ?? {} };
          for (const [, p] of fields) {
            const v = Number(inputs.get(p)?.value);
            if (v > 0) next[p] = round1(v);
            else delete next[p];
          }
          void updateItemMeasurements(k, next);
        };
        inputs.set(prop, inp);
        col.append(lab, inp);
        row.appendChild(col);
      }
      wrap.appendChild(row);
      box.appendChild(wrap);
    }
  }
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
        else {
          const slot = slotOf(it);
          const clash = slot ? items.find((o) => selected.has(keyOf(o)) && slotOf(o) === slot) : null;
          if (clash) {
            selected.delete(keyOf(clash));
            status("tryStatus", `Only one ${slot === "onepiece" ? "dress/one-piece" : slot} can be worn at a time, so I swapped your earlier pick.`);
          } else if (selected.size >= maxGarments) return status("tryStatus", `Pick up to ${maxGarments} items.`, "err");
          selected.add(k);
        }
        void renderItems();
      };
      const badge = badgeText(it.measurements);
      if (badge) {
        const sz = document.createElement("span");
        sz.className = "sz";
        sz.textContent = badge;
        card.append(img, sz, t, x);
      } else {
        card.append(img, t, x);
      }
      box.appendChild(card);
    }
    renderSelectedMeasurements(items.filter((i) => selected.has(keyOf(i))));
    if (!$("tryOn").classList.contains("loading")) $("tryOn").textContent = selected.size === 0 ? "Try on (pick products above)" : `Try on ${selected.size} of ${maxGarments} items`;
  }
  $("clear").onclick = async () => {
    selected.clear();
    await chrome.storage.local.set({ items: [] });
    await chrome.action.setBadgeText({ text: "" });
  };
  $("tryOn").onclick = async () => {
    const { items = [] } = await chrome.storage.local.get("items");
    const picks = items.filter((i) => selected.has(keyOf(i)));
    if (picks.length === 0) {
      return status("tryStatus", items.length === 0 ? "Nothing here yet. Press Start, then open a product page and keep it open for 3 seconds." : "Pick one or more products above, then press Try on.", "err");
    }
    const s = await getSession();
    $("tryOn").disabled = true;
    $("tryOn").classList.add("loading");
    const msgs = ["Preparing your items\u2026", "Reading your photo\u2026", "Matching colours and fit\u2026", "Dressing you\u2026", "Creating your outfit\u2026", "Adding the finishing touches\u2026"];
    let mi = 0;
    const setMsg = () => {
      const m = msgs[Math.min(mi++, msgs.length - 1)];
      $("tryOn").innerHTML = '<span class="spin"></span><span></span>';
      $("tryOn").lastChild.textContent = m;
      const l = $("skelLabel");
      if (l) l.textContent = m;
    };
    $("result").innerHTML = '<div class="skel"><div class="shape"><span id="skelLabel"></span></div><div class="ln"></div><div class="ln s"></div><div class="progress"><i></i></div></div>';
    setMsg();
    const msgTimer = setInterval(setMsg, 6000);
    $("result").scrollIntoView({ behavior: "smooth", block: "nearest" });
    const t0 = Date.now();
    try {
      status("tryStatus", "Generating in the background \u2013 usually 30\u201360 seconds. You can keep browsing.");
      const per = Math.max(1, Math.min(4, Math.floor(12 / picks.length)));
      const garments = await Promise.all(picks.map(async (p) => {
        const urls = [p.imageUrl, ...p.altImageUrls ?? []].slice(0, per);
        const imgs = await Promise.all(urls.map((u, i) => toJpegDataUrl(u).catch((e) => {
          if (i === 0) throw e;
          return null;
        })));
        const m = p.measurements;
        const measurements = m && (m.size || m.chestIn || m.frontLengthIn || m.acrossShoulderIn) ? {
          ...m.size ? { size: m.size } : {},
          ...m.chestIn ? { chestCm: inToCm(m.chestIn) } : {},
          ...m.frontLengthIn ? { frontLengthCm: inToCm(m.frontLengthIn) } : {},
          ...m.acrossShoulderIn ? { acrossShoulderCm: inToCm(m.acrossShoulderIn) } : {}
        } : void 0;
        return { title: p.title, images: imgs.filter((x) => x !== null), ...measurements ? { measurements } : {} };
      }));
      const r = await api("/v1/me/try-on", {
        method: "POST",
        body: JSON.stringify({ garments, occasion: $("occasion").value || s.occasion, prompt: $("prompt").value })
      });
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
      for (const a2 of r.advice ?? []) line(`${picks[a2.item - 1]?.title.slice(0, 40) ?? `Item ${a2.item}`}: ${a2.verdict}`);
      for (const n of r.notes ?? []) line(n);
      for (const p of wornPicks(picks, r)) {
        const b = document.createElement("a");
        b.href = p.url;
        b.textContent = `Buy on ${STORE_NAMES[p.marketplace] ?? p.marketplace}: ${p.title.slice(0, 28)}`;
        b.onclick = (e) => {
          e.preventDefault();
          void buy(p);
        };
        box.append(b);
      }
      const acc = accessoriesOf(r);
      if (acc.length > 0) {
        const h = document.createElement("p");
        h.className = "status";
        h.textContent = "Accessories that would look good on you";
        box.append(h);
        for (const p of acc) {
          if (p.reason) line(p.reason);
          const b = document.createElement("a");
          b.href = p.url;
          const store = STORE_NAMES[p.marketplace];
          b.textContent = `${p.category ? `${p.category[0].toUpperCase()}${p.category.slice(1)}: ` : ""}${p.title.slice(0, 32)}${store ? ` \u00B7 ${store}` : ""}`;
          b.onclick = (e) => {
            e.preventDefault();
            void buy(p);
          };
          box.append(b);
        }
      }
      status("tryStatus", `Done in ${((Date.now() - t0) / 1e3).toFixed(1)} s \xB7 about $${r.estimatedCostUsd.toFixed(2)} \xB7 ${r.remainingToday} left today`, "ok");
    } catch (err) {
      $("result").textContent = "";
      status("tryStatus", err.message, "err");
    } finally {
      clearInterval(msgTimer);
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
