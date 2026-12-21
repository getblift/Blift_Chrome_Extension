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
  function fillProfile(me) {
    const p = me.profile ?? {};
    (p.styles ?? []).forEach((s) => {
      const ex = Array.from($("styles").children).find((b) => b.classList.contains("chip") && b.textContent === s);
      if (ex) { chosenStyles.add(s); ex.classList.add("on"); }
      else addStyleChip(s, true);
    });
    if (p.heightCm) $("height").value = String(p.heightCm);
    if (p.weightKg) $("weight").value = String(p.weightKg);
    if (p.chestCm) $("chest").value = String(p.chestCm);
    if (p.waistCm) $("waist").value = String(p.waistCm);
    if (p.hipCm) $("hip").value = String(p.hipCm);
    if (p.usualSize) $("usualSize").value = String(p.usualSize);
    if (p.fit) $("fit").value = String(p.fit);
    if (p.undertone) $("undertone").value = String(p.undertone);
    if (typeof p.skinTone === "number") document.querySelectorAll(".tone")[p.skinTone - 1]?.click();
    void showSavedPhoto(me);
  }
  // The saved photo is kept on our server; draw it again whenever the panel opens, so the box never
  // looks empty while the photo is still there. "hadPhoto" remembers (per account, on this browser)
  // that a photo was saved, so a photo that is really gone gets a clear message instead of a blank box.
  async function showSavedPhoto(me) {
    const mark = `hadPhoto:${me.email}`;
    const hadPhoto = (await chrome.storage.local.get(mark))[mark] === true;
    if (!me.hasPhoto) {
      $("photoPreview").classList.add("hidden");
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
    } catch {
      // The photo is still saved; only the preview couldn't be drawn.
    }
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
      const email = $("who").textContent;
      if (email) await chrome.storage.local.set({ [`hadPhoto:${email}`]: true });
      status("photoStatus", "Photo saved.", "ok");
    } catch (err) {
      status("photoStatus", err.message, "err");
    }
  };
  var saveTimer;
  function readProfile() {
    const weight = Number($("weight").value);
    const undertone = $("undertone").value;
    const profile = { styles: [...chosenStyles], fit: $("fit").value, heightCm: Number($("height").value) };
    if (weight) profile.weightKg = weight;
    // Optional body measurements (cm) and usual size: used to show how a picked size really fits.
    for (const [id, k] of [["chest", "chestCm"], ["waist", "waistCm"], ["hip", "hipCm"]]) {
      const v = Number($(id).value);
      if (v) profile[k] = v;
    }
    if ($("usualSize").value) profile.usualSize = $("usualSize").value;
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
        const label = p.sizePick || p.size?.label;
        const size = label ? { ...p.size ?? {}, label } : void 0;
        return { title: p.title, images: imgs.filter((x) => x !== null), ...size ? { size } : {} };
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
