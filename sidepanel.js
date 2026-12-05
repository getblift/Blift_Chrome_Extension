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
  async function googleToken(interactive) {
    try {
      const timeout = new Promise((resolve) => setTimeout(() => resolve(null), interactive ? 12e4 : 15e3));
      const r = await Promise.race([chrome.identity.getAuthToken({ interactive }), timeout]);
      return r?.token ?? null;
    } catch {
      return null;
    }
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
      await chrome.identity.removeCachedAuthToken({ token });
      return api(path, init, true);
    }
    if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
    return body;
  }
  var maxGarments = 3;
  var STORE_NAMES = { amazon: "Amazon", flipkart: "Flipkart", ajio: "Ajio", myntra: "Myntra" };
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
  }
  $("google").onclick = async () => {
    status("signinStatus", "Opening Google sign-in\u2026");
    const token = await googleToken(true);
    if (!token) return status("signinStatus", "Google sign-in did not complete. If it keeps failing, use the access code below.", "err");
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
    if (auth?.kind === "google") {
      const t = await googleToken(false);
      if (t) await chrome.identity.removeCachedAuthToken({ token: t });
    }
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
  $("tabShop").onclick = () => showTab("shop");
  $("tabProfile").onclick = () => showTab("profile");
  async function toJpegDataUrl(src, max = 1024) {
    const blob = typeof src === "string" ? await (await fetch(src)).blob() : src;
    const bmp = await createImageBitmap(blob);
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
  STYLES.forEach((s) => {
    const b = document.createElement("button");
    b.className = "chip";
    b.textContent = s;
    b.onclick = () => {
      if (chosenStyles.has(s)) chosenStyles.delete(s);
      else chosenStyles.add(s);
      b.classList.toggle("on");
    };
    $("styles").appendChild(b);
  });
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
      chosenStyles.add(s);
      Array.from($("styles").children).find((b) => b.textContent === s)?.classList.add("on");
    });
    if (p.heightCm) $("height").value = String(p.heightCm);
    if (p.weightKg) $("weight").value = String(p.weightKg);
    if (p.fit) $("fit").value = String(p.fit);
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
  $("saveProfile").onclick = async () => {
    const height = Number($("height").value);
    const weight = Number($("weight").value);
    const undertone = $("undertone").value;
    const profile = { styles: [...chosenStyles], fit: $("fit").value, heightCm: height };
    if (weight) profile.weightKg = weight;
    if (tone) profile.skinTone = tone;
    if (undertone) profile.undertone = undertone;
    if (!height) return status("profileStatus", "Height is required.", "err");
    try {
      await api("/v1/me/profile", { method: "PUT", body: JSON.stringify(profile) });
      status("profileStatus", "Saved.", "ok");
    } catch (err) {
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
    $("trackLabel").textContent = s.active ? "Collecting items you view" : "Collecting is off";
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
      card.append(img, t, x);
      box.appendChild(card);
    }
    $("tryOn").textContent = selected.size === 0 ? "Try on (tap items above to pick them)" : `Try on ${selected.size} of ${maxGarments} items`;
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
      return status("tryStatus", items.length === 0 ? "No items yet. Press Start, then open product pages and stay on each for 3 seconds." : "Tap one or more items above to pick them (a blue outline shows it is picked), then press Try on.", "err");
    }
    const s = await getSession();
    $("tryOn").disabled = true;
    const t0 = Date.now();
    try {
      status("tryStatus", "Preparing images\u2026");
      const per = Math.max(1, Math.min(4, Math.floor(12 / picks.length)));
      const garments = await Promise.all(picks.map(async (p) => {
        const urls = [p.imageUrl, ...p.altImageUrls ?? []].slice(0, per);
        const imgs = await Promise.all(urls.map((u, i) => toJpegDataUrl(u).catch((e) => {
          if (i === 0) throw e;
          return null;
        })));
        return { title: p.title, images: imgs.filter((x) => x !== null) };
      }));
      status("tryStatus", "Reading your photo and the items, then dressing you\u2026 about 30\u201360 seconds.");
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
      for (const p of picks) {
        const b = document.createElement("a");
        b.href = p.url;
        b.textContent = `Buy on ${STORE_NAMES[p.marketplace] ?? p.marketplace}: ${p.title.slice(0, 28)}`;
        b.onclick = (e) => {
          e.preventDefault();
          void buy(p);
        };
        box.append(b);
      }
      line("Blift may earn a commission when you buy through these links. It doesn't change the price.");
      status("tryStatus", `Done in ${((Date.now() - t0) / 1e3).toFixed(1)} s \xB7 about $${r.estimatedCostUsd.toFixed(2)} \xB7 ${r.remainingToday} left today`, "ok");
    } catch (err) {
      status("tryStatus", err.message, "err");
    } finally {
      $("tryOn").disabled = false;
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
