(() => {
  const MAX_RECENT = 8;
  const MAX_RESULTS = 20;

  const els = {
    search: document.getElementById("popupSearch"),
    list: document.getElementById("recentList"),
    count: document.getElementById("popupCount"),
    openDashboardBtn: document.getElementById("openDashboardBtn"),
    themeToggleBtn: document.getElementById("themeTogglePopup"),
  };

  async function initTheme() {
    const data = await chrome.storage.local.get("theme");
    if (data.theme === "dark" || (!data.theme && window.matchMedia("(prefers-color-scheme: dark)").matches)) {
      document.documentElement.classList.add("dark");
    }
    
    if (els.themeToggleBtn) {
      els.themeToggleBtn.addEventListener("click", async () => {
        const isDark = document.documentElement.classList.toggle("dark");
        await chrome.storage.local.set({ theme: isDark ? "dark" : "light" });
      });
    }

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes.theme) {
        if (changes.theme.newValue === "dark") document.documentElement.classList.add("dark");
        else document.documentElement.classList.remove("dark");
      }
    });
  }

  function onError(context) {
    const err = chrome.runtime.lastError;
    if (err) {
      // Error básico para diagnóstico en desarrollo.
      console.error(`[Popup] ${context}:`, err.message);
    }
  }

  function getDomain(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return "sin-dominio";
    }
  }

  function faviconUrl(url) {
    try {
      const parsed = new URL(url || "");
      return `${parsed.origin}/favicon.ico`;
    } catch {
      return "";
    }
  }

  function openBookmark(url) {
    chrome.tabs.create({ url }, () => onError("openBookmark"));
  }

  function renderItems(items) {
    const fragment = document.createDocumentFragment();
    els.list.innerHTML = "";

    for (const item of items) {
      const li = document.createElement("li");
      li.className = "popup-item";

      const button = document.createElement("button");
      button.type = "button";
      button.className = "popup-item-btn";
      button.title = item.url || item.title;

      const img = document.createElement("img");
      img.className = "favicon";
      img.src = faviconUrl(item.url || "");
      img.alt = "";
      img.onerror = () => {
        img.onerror = null;
        img.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16'%3E%3Crect width='100%25' height='100%25' rx='3' fill='%2394a3b8'/%3E%3C/svg%3E";
      };

      const textWrap = document.createElement("div");
      textWrap.className = "popup-item-text";

      const title = document.createElement("span");
      title.className = "popup-item-title";
      title.textContent = item.title || "(Sin título)";

      const domain = document.createElement("span");
      domain.className = "popup-item-domain";
      domain.textContent = getDomain(item.url || "");

      textWrap.append(title, domain);
      button.append(img, textWrap);
      button.addEventListener("click", () => openBookmark(item.url));

      li.appendChild(button);
      fragment.appendChild(li);
    }

    els.list.appendChild(fragment);
    els.count.textContent = `${items.length} resultado(s)`;
  }

  function loadRecent() {
    chrome.bookmarks.getRecent(MAX_RECENT, (recent) => {
      onError("loadRecent");
      renderItems((recent || []).filter((b) => !!b.url));
    });
  }

  function searchBookmarks(query) {
    if (!query.trim()) {
      loadRecent();
      return;
    }

    chrome.bookmarks.search(query.trim(), (results) => {
      onError("searchBookmarks");
      const filtered = (results || []).filter((b) => !!b.url).slice(0, MAX_RESULTS);
      renderItems(filtered);
    });
  }

  let searchTimer;
  els.search.addEventListener("input", (event) => {
    clearTimeout(searchTimer);
    const q = event.target.value;
    searchTimer = setTimeout(() => searchBookmarks(q), 140);
  });

  els.openDashboardBtn.addEventListener("click", () => {
    const url = chrome.runtime.getURL("dashboard.html");
    chrome.tabs.create({ url }, () => onError("openDashboard"));
  });

  initTheme();
  loadRecent();
})();
