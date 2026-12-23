"use strict";
(() => {
  // src/types.ts
  var MAX_ITEMS = 30;

  // src/background.ts
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => void 0);
  // Handles both initial product clips and in-place measurement/size-chart updates on size clicks.
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type !== "product-viewed" && msg?.type !== "product-updated") return;
    void (async () => {
      const { items = [] } = await chrome.storage.local.get("items");
      const key = `${msg.product.marketplace}:${msg.product.externalId}`;
      const existing = items.find((i) => `${i.marketplace}:${i.externalId}` === key);
      if (msg.type === "product-updated") {
        if (!existing) return;
        const next2 = items.map((i) => `${i.marketplace}:${i.externalId}` === key ? {
          ...i,
          ...msg.product.measurements ? { measurements: msg.product.measurements } : {},
          ...msg.product.sizeChart ? { sizeChart: msg.product.sizeChart } : {}
        } : i);
        await chrome.storage.local.set({ items: next2 });
        return;
      }
      const { session } = await chrome.storage.local.get("session");
      if (!session?.active) return;
      const rest = items.filter((i) => `${i.marketplace}:${i.externalId}` !== key);
      const merged = {
        ...msg.product,
        ...msg.product.measurements ? {} : existing?.measurements ? { measurements: existing.measurements } : {},
        ...msg.product.sizeChart ? {} : existing?.sizeChart ? { sizeChart: existing.sizeChart } : {},
        seenAt: Date.now()
      };
      const next = [merged, ...rest].slice(0, MAX_ITEMS);
      await chrome.storage.local.set({ items: next });
      await chrome.action.setBadgeText({ text: String(next.length) });
    })();
  });
})();
