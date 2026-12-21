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
      // One item per product: Flipkart gives every size its own id, but the sizes share the page
      // address and the photo (colours have their own photo, so they stay separate items).
      const same = (i) => `${i.marketplace}:${i.externalId}` === key || i.marketplace === msg.product.marketplace && i.url === msg.product.url && i.imageUrl === msg.product.imageUrl;
      const rest = items.filter((i) => !same(i));
      // A size picked in Blift stays until the size picked on the page changes.
      const old = items.find(same);
      const keep = old?.sizePick && old.size?.label === msg.product.size?.label ? { sizePick: old.sizePick } : {};
      const next = [{ ...msg.product, ...keep, seenAt: Date.now() }, ...rest].slice(0, MAX_ITEMS);
      await chrome.storage.local.set({ items: next });
      await chrome.action.setBadgeText({ text: String(next.length) });
    })();
  });
})();
