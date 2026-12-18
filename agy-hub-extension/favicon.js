(() => {
  const ICON_URL = chrome.runtime.getURL("google-antigravity.svg");
  const MARKER = "data-agy-hub-favicon";

  function isAgyHubPage() {
    return Boolean(
      document.body?.hasAttribute("data-agy-theme") ||
        document.querySelector('link[href*="/jetbox.css"]') ||
        document.title === "Jetski Web",
    );
  }

  function applyFavicon() {
    if (!isAgyHubPage()) return;
    const head = document.head || document.documentElement;
    if (!head) return;

    const existing = head.querySelectorAll('link[rel~="icon"]');
    let kept = null;
    for (const link of existing) {
      if (link.getAttribute(MARKER) === "1") {
        kept = link;
      } else {
        link.remove();
      }
    }

    if (!kept) {
      kept = document.createElement("link");
      kept.rel = "icon";
      kept.type = "image/svg+xml";
      kept.setAttribute(MARKER, "1");
      head.appendChild(kept);
    }

    if (kept.href !== ICON_URL) {
      kept.href = ICON_URL;
    }
  }

  applyFavicon();

  const observer = new MutationObserver(() => {
    applyFavicon();
  });

  if (document.head) {
    observer.observe(document.head, { childList: true, subtree: true, attributes: true });
  } else {
    document.addEventListener(
      "DOMContentLoaded",
      () => {
        applyFavicon();
        if (document.head) {
          observer.observe(document.head, { childList: true, subtree: true, attributes: true });
        }
      },
      { once: true },
    );
  }
})();
