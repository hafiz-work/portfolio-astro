// Server-rendered pickers (?state=, ?location=): a bare URL opens the choice made last time.
// The page marks an element `data-remember="<storage key>" data-param="<name>" data-value="<value shown>"`
// and imports this module. The server validates whatever comes back, so a bad stored value
// lands on the default page, which then stores the default (no redirect loop: the URL has the param).

export const rememberParams = () =>
  document.querySelectorAll<HTMLElement>("[data-remember]").forEach((el) => {
    const { remember: key, param, value } = el.dataset;
    if (!key || !param || !value) return;
    try {
      const q = new URLSearchParams(location.search);
      const saved = localStorage.getItem(key);
      if (!q.has(param) && saved && saved !== value) {
        q.set(param, saved);
        location.replace(`${location.pathname}?${q}${location.hash}`);
        return;
      }
      localStorage.setItem(key, value);
    } catch {
      // storage blocked: the default stays
    }
  });

document.addEventListener("astro:page-load", rememberParams);
