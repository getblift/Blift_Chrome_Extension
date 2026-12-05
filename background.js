"use strict";
(() => {
  // src/types.ts
  var MAX_ITEMS = 30;

  // src/background.ts
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => void 0);
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type !== "product-viewed") return;
    void (async () => {
      const { session } = await chrome.storage.local.get("session");
      if (!session?.active) return;
      const { items = [] } = await chrome.storage.local.get("items");
      const key = `${msg.product.marketplace}:${msg.product.externalId}`;
      const rest = items.filter((i) => `${i.marketplace}:${i.externalId}` !== key);
      const next = [{ ...msg.product, seenAt: Date.now() }, ...rest].slice(0, MAX_ITEMS);
      await chrome.storage.local.set({ items: next });
      await chrome.action.setBadgeText({ text: String(next.length) });
    })();
  });
})();
