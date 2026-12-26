// Usage counts with Google Analytics 4, the same property as nolaatlas.com (G-ZZKZKM9JLG).
// Same gate as nola-housing's frontend/src/lib/metrics.js: off on localhost, and off when the
// browser sends Global Privacy Control. No consent-mode banner, anonymize_ip flag, cookie_flags,
// or Do Not Track check: the main site does not use those. Ads features stay off.
// Google gets the path only. ?zip= is the reader's selection and stays out of analytics, the
// same way School Finder keeps its ZIP out.
"use strict";

(function () {
  const ID = "G-ZZKZKM9JLG";
  const LOCAL = ["localhost", "127.0.0.1", "[::1]"];

  function enabled() {
    if (LOCAL.includes(location.hostname)) return false;
    return !navigator.globalPrivacyControl;
  }

  /** The referrer with no path or query: another site's origin, or nothing for this site. */
  function cleanReferrer() {
    try {
      const ref = new URL(document.referrer);
      return ref.origin === location.origin ? "" : ref.origin;
    } catch {
      return "";
    }
  }

  // gtag.js reads queued calls as Arguments objects, not arrays, so this mirrors Google's snippet.
  function gtag() {
    window.dataLayer.push(arguments);
  }

  function start() {
    if (!enabled()) return false;
    if (typeof window.gtag === "function") return true;
    window.dataLayer = window.dataLayer || [];
    window.gtag = gtag;
    gtag("js", new Date());
    const page = location.origin + location.pathname;
    const ref = cleanReferrer();
    gtag("config", ID, {
      send_page_view: false,
      page_location: page,
      page_referrer: ref,
      page_title: document.title,
      allow_google_signals: false,
      allow_ad_personalization_signals: false,
    });
    gtag("event", "page_view", {
      page_location: page,
      page_referrer: ref,
      page_title: document.title,
    });
    const s = document.createElement("script");
    s.async = true;
    s.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(ID);
    document.head.appendChild(s);
    return true;
  }

  start();

  /** Which Insights link this is, or null. picker.js may have added ?zip= to the href. */
  function insightsLink(a) {
    if (!a || a.tagName !== "A") return null;
    if (a.classList.contains("teaser")) return "teaser";
    if (a.closest("nav") && a.hasAttribute("data-keep-zips")) {
      try {
        const path = new URL(a.href, location.href).pathname;
        if (path === "/insights/" || path.endsWith("/insights/")) return "nav";
      } catch {}
    }
    return null;
  }

  document.addEventListener(
    "click",
    (e) => {
      const a = e.target.closest && e.target.closest("a");
      const link = insightsLink(a);
      if (!link || typeof window.gtag !== "function") return;
      const payload = { link, transport_type: "beacon" };
      window.gtag("event", "open_insights", payload);
      // Modified clicks open another tab: this page stays, so the queued hit can leave on its own.
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      // GA4 batches custom events for a few seconds. pagehide flushes that queue the way a tab
      // close does, so the hit leaves before this tab follows the link.
      e.preventDefault();
      window.dispatchEvent(new Event("pagehide"));
      location.href = a.href;
    },
    true
  );
})();
