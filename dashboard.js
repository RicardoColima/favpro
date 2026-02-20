(() => {
  const STORAGE_KEYS = {
    pinned: "sbop_pinned",
    tags: "sbop_tags",
    collapsed: "sbop_collapsed_groups",
    theme: "sbop_theme",
    sidebarCollapsed: "sbop_sidebar_collapsed",
  };

  const EXPORT_VERSION = 1;

  const state = {
    allBookmarks: [],
    visibleBookmarks: [],
    grouped: new Map(),
    pinned: new Set(),
    tagsById: {},
    collapsedGroups: new Set(),
    currentFilter: "all",
    currentCategory: "all",
    activeCategoryForActions: null,
    categories: [],
    uncategorized: [],
    search: "",
    draggingId: null,
    draggingCategory: null,
    rootFolderId: null,
    undoQueue: [],
    sidebarCollapsed: false,
    selectionMode: false,
    selectedIds: new Set(),
  };

  const els = {
    groupsContainer: document.getElementById("groupsContainer"),
    uncategorizedContainer: document.getElementById("uncategorizedContainer"),
    boardsScrollHintLeft: document.getElementById("boardsScrollHintLeft"),
    boardsScrollHintRight: document.getElementById("boardsScrollHintRight"),
    stats: document.getElementById("stats"),
    feedback: document.getElementById("feedback"),
    feedbackText: document.getElementById("feedbackText"),
    feedbackAction: document.getElementById("feedbackAction"),
    createCategoryBtn: document.getElementById("createCategoryBtn"),
    renameCategoryBtn: document.getElementById("renameCategoryBtn"),
    deleteCategoryBtn: document.getElementById("deleteCategoryBtn"),
    themeToggleBtn: document.getElementById("themeToggleDash"),
    selectedCategoryLabel: document.getElementById("selectedCategoryLabel"),
    toggleSidebarBtn: document.getElementById("toggleSidebarBtn"),
    sidebar: document.getElementById("sidebar"),
    categoryList: document.getElementById("categoryList"),
    appModal: document.getElementById("appModal"),
    modalTitle: document.getElementById("modalTitle"),
    modalMessage: document.getElementById("modalMessage"),
    modalInput: document.getElementById("modalInput"),
    modalCancelBtn: document.getElementById("modalCancelBtn"),
    modalConfirmBtn: document.getElementById("modalConfirmBtn"),
    cardTemplate: document.getElementById("cardTemplate"),
  };

  function syncBoardScrollHints() {
    if (!els.groupsContainer || !els.boardsScrollHintLeft || !els.boardsScrollHintRight) return;
    const maxScroll = els.groupsContainer.scrollWidth - els.groupsContainer.clientWidth;
    const current = els.groupsContainer.scrollLeft;
    const hasOverflow = maxScroll > 8;
    els.boardsScrollHintLeft.hidden = !hasOverflow || current < 12;
    els.boardsScrollHintRight.hidden = !hasOverflow || current >= maxScroll - 12;
  }

  function syncSidebarCollapsedUI() {
    els.sidebar.classList.toggle("is-collapsed", state.sidebarCollapsed);
    els.toggleSidebarBtn.textContent = state.sidebarCollapsed ? "⟩" : "⟨";
    els.toggleSidebarBtn.title = state.sidebarCollapsed ? "Expandir" : "Colapsar";
    els.toggleSidebarBtn.setAttribute("aria-label", state.sidebarCollapsed ? "Expandir sidebar" : "Colapsar sidebar");
  }

  async function moveCategoryBefore(sourceCategory, targetCategory) {
    const sourceId = state.categoryFolderIds?.get(sourceCategory);
    const targetId = state.categoryFolderIds?.get(targetCategory);
    if (!sourceId || !targetId) return;

    const getNode = (id) => new Promise((resolve) => {
      chrome.bookmarks.get(id, (nodes) => {
        if (onApiError("obtener nodo categoria")) {
          resolve(null);
          return;
        }
        resolve(nodes?.[0] || null);
      });
    });

    const [sourceNode, targetNode] = await Promise.all([getNode(sourceId), getNode(targetId)]);
    if (!sourceNode || !targetNode) return;

    const targetIndex = (sourceNode.index ?? 0) < (targetNode.index ?? 0)
      ? Math.max(0, (targetNode.index ?? 0) - 1)
      : (targetNode.index ?? 0);

    chrome.bookmarks.move(sourceId, { parentId: state.rootFolderId, index: targetIndex }, async () => {
      if (onApiError("reordenar categoria")) return;
      await reloadBookmarks("Categorias reordenadas");
    });
  }

  function pushUndoSnapshot(items) {
    const normalized = (items || []).filter((item) => item?.url);
    if (!normalized.length) return;
    state.undoQueue.unshift({ items: normalized });
    if (state.undoQueue.length > 5) state.undoQueue.length = 5;
  }

  function updateSelectionUI() {
    // Selection mode removed from current board-focused dashboard.
  }

  function updateSelectedCategoryLabel() {
    if (!els.selectedCategoryLabel) return;
    els.selectedCategoryLabel.textContent = state.activeCategoryForActions
      ? `Categoria activa: ${state.activeCategoryForActions}`
      : "Selecciona una categoria";
  }

  function renderCategoryList() {
    if (!els.categoryList) return;
    els.categoryList.innerHTML = "";

    const allBtn = document.createElement("button");
    allBtn.className = `category-item ${!state.activeCategoryForActions ? "is-active" : ""}`;
    allBtn.type = "button";
    allBtn.textContent = "Sin seleccionar";
    allBtn.addEventListener("click", () => {
      state.activeCategoryForActions = null;
      renderCategoryList();
      updateSelectedCategoryLabel();
    });
    els.categoryList.appendChild(allBtn);

    for (const category of state.categories) {
      const btn = document.createElement("button");
      btn.className = `category-item ${state.activeCategoryForActions === category ? "is-active" : ""}`;
      btn.type = "button";
      btn.textContent = category;
      btn.addEventListener("click", () => {
        state.activeCategoryForActions = category;
        renderCategoryList();
        updateSelectedCategoryLabel();
      });
      els.categoryList.appendChild(btn);
    }
  }

  function rebuildCategories(rootNode = null) {
    const topFolders = (rootNode?.children || []).filter((node) => !node.url).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    state.categoryFolderIds = new Map();
    state.categories = ["General", ...topFolders.map((folder) => folder.title).filter(Boolean)];
    for (const folder of topFolders) {
      if (folder.title && folder.id) state.categoryFolderIds.set(folder.title, folder.id);
    }

    const uncategorizedOnly = state.allBookmarks.some((bookmark) => (bookmark.category || "General") === "General");
    if (!uncategorizedOnly && state.categories.length > 1) {
      // Keep General visible as fallback board even when empty.
    }

    if (state.activeCategoryForActions && !state.categories.includes(state.activeCategoryForActions)) {
      state.activeCategoryForActions = null;
    }
    renderCategoryList();
    updateSelectedCategoryLabel();
  }

  function clearSelection() {
    state.selectedIds.clear();
    updateSelectionUI();
  }

  function setSelectionMode(enabled) {
    state.selectionMode = Boolean(enabled);
    if (!state.selectionMode) state.selectedIds.clear();
    updateSelectionUI();
    render();
  }

  function openModal({ title, message = "", confirmText = "Aceptar", cancelText = "Cancelar", input = null }) {
    return new Promise((resolve) => {
      els.modalTitle.textContent = title || "Confirmar";
      els.modalMessage.textContent = message;
      els.modalConfirmBtn.textContent = confirmText;
      els.modalCancelBtn.textContent = cancelText;

      if (input) {
        els.modalInput.hidden = false;
        els.modalInput.value = input.value || "";
        els.modalInput.placeholder = input.placeholder || "";
      } else {
        els.modalInput.hidden = true;
        els.modalInput.value = "";
        els.modalInput.placeholder = "";
      }

      const cleanup = () => {
        els.modalCancelBtn.onclick = null;
        els.modalConfirmBtn.onclick = null;
        els.modalInput.onkeydown = null;
        els.appModal.hidden = true;
      };

      els.modalCancelBtn.onclick = () => {
        cleanup();
        resolve({ confirmed: false, value: "" });
      };

      els.modalConfirmBtn.onclick = () => {
        const value = els.modalInput.hidden ? "" : els.modalInput.value;
        cleanup();
        resolve({ confirmed: true, value });
      };

      els.modalInput.onkeydown = (event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          els.modalConfirmBtn.click();
        }
      };

      els.appModal.hidden = false;
      if (!els.modalInput.hidden) els.modalInput.focus();
      else els.modalConfirmBtn.focus();
    });
  }

  function showConfirm(title, message, confirmText = "Aceptar") {
    return openModal({ title, message, confirmText });
  }

  function showPrompt(title, message, placeholder = "", value = "") {
    return openModal({
      title,
      message,
      confirmText: "Guardar",
      input: { placeholder, value },
    });
  }

  function notify(message, isError = false, action = null) {
    els.feedbackText.textContent = message;
    els.feedback.style.color = isError ? "#ff8a8a" : "";

    if (action && typeof action.handler === "function") {
      els.feedbackAction.hidden = false;
      els.feedbackAction.textContent = action.label || "Accion";
      els.feedbackAction.onclick = async () => {
        try {
          await action.handler();
        } finally {
          els.feedbackAction.hidden = true;
          els.feedbackAction.textContent = "";
          els.feedbackAction.onclick = null;
        }
      };
    } else {
      els.feedbackAction.hidden = true;
      els.feedbackAction.textContent = "";
      els.feedbackAction.onclick = null;
    }

    window.clearTimeout(notify._timer);
    notify._timer = window.setTimeout(() => {
      els.feedbackText.textContent = "";
      els.feedbackAction.hidden = true;
      els.feedbackAction.textContent = "";
      els.feedbackAction.onclick = null;
    }, 2400);
  }

  async function restoreDeletedBookmark() {
    const snapshot = state.undoQueue.shift();
    if (!snapshot?.items?.length) return;

    const recreate = async () => {
      for (const item of snapshot.items) {
        await new Promise((resolve) => {
          chrome.bookmarks.create(
            {
              parentId: item.parentId || state.rootFolderId,
              index: typeof item.index === "number" ? item.index : undefined,
              title: item.title || "(Sin título)",
              url: item.url,
            },
            (created) => {
              if (!onApiError("restaurar bookmark") && created?.id) {
                if (item.pinned) state.pinned.add(created.id);
                if (item.tags?.length) state.tagsById[created.id] = item.tags;
              }
              resolve();
            }
          );
        });
      }

      await setStorage({
        [STORAGE_KEYS.pinned]: [...state.pinned],
        [STORAGE_KEYS.tags]: state.tagsById,
      });
      const restoredCount = snapshot.items.length;
      await reloadBookmarks(restoredCount > 1 ? `${restoredCount} bookmarks restaurados` : "Bookmark restaurado");
    };

    await recreate();
  }

  async function cleanupBookmarkMetadata(ids) {
    const idSet = new Set((ids || []).map(String));
    if (!idSet.size) return;

    for (const id of idSet) {
      state.pinned.delete(id);
      if (state.tagsById[id]) delete state.tagsById[id];
    }

    await setStorage({
      [STORAGE_KEYS.pinned]: [...state.pinned],
      [STORAGE_KEYS.tags]: state.tagsById,
    });
  }

  function onApiError(context) {
    const err = chrome.runtime.lastError;
    if (!err) return false;
    console.error(`[Dashboard] ${context}:`, err.message);
    notify(`Error: ${context}`, true);
    return true;
  }

  function faviconUrl(url) {
    try {
      const parsed = new URL(url || "");
      return `${parsed.origin}/favicon.ico`;
    } catch {
      return "";
    }
  }

  function getDomain(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, "") || "sin-dominio";
    } catch {
      return "sin-dominio";
    }
  }

  function flattenBookmarkTree(nodes, parentId = null, output = [], currentCategory = "General") {
    for (const node of nodes || []) {
      let nextCategory = currentCategory;
      if (!node.url && node.parentId === state.rootFolderId) {
        nextCategory = node.title || "General";
      }

      if (node.url) {
        output.push({
          id: node.id,
          title: node.title || "(Sin título)",
          url: node.url,
          parentId: node.parentId || parentId,
          index: node.index,
          domain: getDomain(node.url),
          category: nextCategory || "General",
        });
      }
      if (node.children?.length) {
        flattenBookmarkTree(node.children, node.id, output, nextCategory);
      }
    }
    return output;
  }

  function findNodeById(nodes, id) {
    for (const node of nodes || []) {
      if (node.id === id) return node;
      if (node.children?.length) {
        const match = findNodeById(node.children, id);
        if (match) return match;
      }
    }
    return null;
  }

  function getStorage(keys) {
    return new Promise((resolve) => {
      chrome.storage.local.get(keys, (data) => {
        onApiError("leer storage");
        resolve(data || {});
      });
    });
  }

  function setStorage(data) {
    return new Promise((resolve) => {
      chrome.storage.local.set(data, () => {
        onApiError("guardar storage");
        resolve();
      });
    });
  }

  function getBookmarkTree() {
    return new Promise((resolve) => {
      chrome.bookmarks.getTree((tree) => {
        if (onApiError("getTree")) {
          resolve([]);
          return;
        }
        resolve(tree || []);
      });
    });
  }

  async function loadRootFolderId(tree) {
    const root = (tree || [])[0];
    const bar = root?.children?.find((n) => n.id === "1") || root?.children?.[0];
    state.rootFolderId = bar?.id || "1";
  }

  function applyFilters() {
    const q = state.search.trim().toLowerCase();

    let list = state.allBookmarks;
    if (state.currentFilter === "pinned") {
      list = list.filter((b) => state.pinned.has(b.id));
    }
    if (state.currentFilter === "duplicates") {
      const counts = new Map();
      for (const b of state.allBookmarks) {
        const key = `${(b.url || "").toLowerCase()}|${(b.title || "").toLowerCase()}`;
        counts.set(key, (counts.get(key) || 0) + 1);
      }
      list = state.allBookmarks.filter((b) => {
        const key = `${(b.url || "").toLowerCase()}|${(b.title || "").toLowerCase()}`;
        return (counts.get(key) || 0) > 1;
      });
    }

    if (q) {
      list = list.filter((b) => {
        const title = (b.title || "").toLowerCase();
        const url = (b.url || "").toLowerCase();
        const domain = (b.domain || "").toLowerCase();
        return title.includes(q) || url.includes(q) || domain.includes(q);
      });
    }

    state.visibleBookmarks = list;
    groupVisibleBookmarks();
  }

  function groupVisibleBookmarks() {
    const grouped = new Map();
    state.uncategorized = [];

    for (const category of state.categories) {
      if (category !== "General") grouped.set(category, []);
    }

    for (const bookmark of state.visibleBookmarks) {
      const key = bookmark.category || "General";
      if (key === "General") {
        state.uncategorized.push(bookmark);
        continue;
      }
      if (!grouped.has(key)) grouped.set(key, []);
      grouped.get(key).push(bookmark);
    }

    state.grouped = grouped;
  }

  function updateStats() {
    if (els.stats) {
      els.stats.textContent = `${state.visibleBookmarks.length} visibles / ${state.allBookmarks.length} total`;
    }
  }

  function findCategoryFolderByTitle(title) {
    return new Promise((resolve) => {
      chrome.bookmarks.search({ title }, (results) => {
        if (onApiError("buscar categoria")) {
          resolve(null);
          return;
        }
        const folder = (results || []).find((r) => !r.url && r.parentId === state.rootFolderId);
        resolve(folder || null);
      });
    });
  }

  async function createCategory() {
    const response = await showPrompt("Nueva categoria", "Nombre de la categoria", "Trabajo", "");
    const name = response.value?.trim();
    if (!response.confirmed || !name) return;
    if (name === "General") {
      notify("General es reservada para favoritos sin categoria", true);
      return;
    }
    const existing = await findCategoryFolderByTitle(name);
    if (existing) {
      notify("Ya existe una categoria con ese nombre", true);
      return;
    }
    chrome.bookmarks.create({ parentId: state.rootFolderId, title: name }, async () => {
      if (onApiError("crear categoria")) return;
      state.activeCategoryForActions = name;
      await reloadBookmarks("Categoria creada");
    });
  }

  async function renameCategory() {
    const fromName = state.activeCategoryForActions;
    if (!fromName || fromName === "General") {
      notify("Selecciona una categoria valida para editar", true);
      return;
    }
    const folder = await findCategoryFolderByTitle(fromName);
    if (!folder?.id) {
      notify("No se encontro la categoria seleccionada", true);
      return;
    }
    const response = await showPrompt("Editar categoria", "Nuevo nombre", "Nuevo nombre", fromName);
    const toName = response.value?.trim();
    if (!response.confirmed || !toName || toName === fromName) return;
    if (toName === "General") {
      notify("General es reservada", true);
      return;
    }
    const existing = await findCategoryFolderByTitle(toName);
    if (existing) {
      notify("Ya existe una categoria con ese nombre", true);
      return;
    }
    chrome.bookmarks.update(folder.id, { title: toName }, async () => {
      if (onApiError("editar categoria")) return;
      state.activeCategoryForActions = toName;
      await reloadBookmarks("Categoria actualizada");
    });
  }

  async function deleteCategory() {
    const categoryName = state.activeCategoryForActions;
    if (!categoryName || categoryName === "General") {
      notify("Selecciona una categoria valida para borrar", true);
      return;
    }
    const folder = await findCategoryFolderByTitle(categoryName);
    if (!folder?.id) {
      notify("No se encontro la categoria seleccionada", true);
      return;
    }
    const response = await showConfirm(
      "Borrar categoria",
      `Se borrará la categoria \"${categoryName}\" y sus favoritos pasarán a General. ¿Continuar?`,
      "Borrar"
    );
    if (!response.confirmed) return;
    chrome.bookmarks.getChildren(folder.id, (children) => {
      if (onApiError("leer categoria")) return;
      const moves = (children || []).map((child) => new Promise((resolve) => {
        chrome.bookmarks.move(child.id, { parentId: state.rootFolderId }, () => {
          onApiError("mover bookmark a general");
          resolve();
        });
      }));
      Promise.all(moves).then(() => {
        chrome.bookmarks.removeTree(folder.id, async () => {
          if (onApiError("borrar categoria")) return;
          state.activeCategoryForActions = null;
          await reloadBookmarks("Categoria borrada");
        });
      });
    });
  }

  function render() {
    updateStats();
    const uncategorizedFragment = document.createDocumentFragment();
    const fragment = document.createDocumentFragment();

    if (els.uncategorizedContainer) {
      els.uncategorizedContainer.innerHTML = "";
      const uncategorizedTitle = document.createElement("h3");
      uncategorizedTitle.className = "uncategorized-title";
      uncategorizedTitle.textContent = `General (${state.uncategorized.length})`;
      uncategorizedFragment.appendChild(uncategorizedTitle);

      const uncategorizedGrid = document.createElement("div");
      uncategorizedGrid.className = "uncategorized-grid";
      for (const bookmark of state.uncategorized.slice(0, 300)) {
        uncategorizedGrid.appendChild(createCard(bookmark));
      }
      if (!state.uncategorized.length) {
        const empty = document.createElement("p");
        empty.className = "board-empty muted";
        empty.textContent = "Favoritos sin categoria apareceran aqui";
        uncategorizedGrid.appendChild(empty);
      }
      uncategorizedFragment.appendChild(uncategorizedGrid);
      els.uncategorizedContainer.appendChild(uncategorizedFragment);
    }

    for (const [groupName, items] of state.grouped.entries()) {
      const section = document.createElement("section");
      section.className = "group";
      section.dataset.category = groupName;

      const header = document.createElement("header");
      header.className = "group-header";
      header.draggable = groupName !== "General";
      header.addEventListener("click", () => {
        state.activeCategoryForActions = groupName === "General" ? null : groupName;
        renderCategoryList();
        updateSelectedCategoryLabel();
      });

      if (groupName !== "General") {
        header.addEventListener("dragstart", (event) => {
          state.draggingCategory = groupName;
          event.dataTransfer?.setData("text/category", groupName);
          event.dataTransfer.effectAllowed = "move";
          section.classList.add("is-dragging-category");
        });
        header.addEventListener("dragend", () => {
          state.draggingCategory = null;
          section.classList.remove("is-dragging-category");
        });
      }

      section.addEventListener("dragover", (event) => {
        const sourceCategory = state.draggingCategory || event.dataTransfer?.getData("text/category");
        if (!sourceCategory || sourceCategory === "General" || groupName === "General") return;
        event.preventDefault();
        section.classList.add("is-drop-target");
      });
      section.addEventListener("dragleave", () => {
        section.classList.remove("is-drop-target");
      });
      section.addEventListener("drop", async (event) => {
        section.classList.remove("is-drop-target");
        const sourceCategory = state.draggingCategory || event.dataTransfer?.getData("text/category");
        if (!sourceCategory || sourceCategory === groupName || sourceCategory === "General" || groupName === "General") return;
        await moveCategoryBefore(sourceCategory, groupName);
      });

      const titleWrap = document.createElement("div");
      titleWrap.className = "group-title-wrap";

      const collapseBtn = document.createElement("button");
      collapseBtn.className = "collapse-btn";
      collapseBtn.textContent = state.collapsedGroups.has(groupName) ? "+" : "−";
      collapseBtn.addEventListener("click", async () => {
        if (state.collapsedGroups.has(groupName)) state.collapsedGroups.delete(groupName);
        else state.collapsedGroups.add(groupName);
        await setStorage({ [STORAGE_KEYS.collapsed]: [...state.collapsedGroups] });
        render();
      });

      const title = document.createElement("h3");
      title.textContent = `${groupName} (${items.length})`;
      title.style.margin = "0";

      titleWrap.append(collapseBtn, title);
      header.appendChild(titleWrap);

      const titleActions = document.createElement("div");
      titleActions.className = "column-actions";
      const editCategoryBtn = document.createElement("button");
      editCategoryBtn.className = "action";
      editCategoryBtn.type = "button";
      editCategoryBtn.title = "Editar categoria";
      editCategoryBtn.textContent = "✎";
      editCategoryBtn.addEventListener("click", async (event) => {
        event.stopPropagation();
        state.activeCategoryForActions = groupName;
        updateSelectedCategoryLabel();
        await renameCategory();
      });
      const deleteCategoryBtn = document.createElement("button");
      deleteCategoryBtn.className = "action";
      deleteCategoryBtn.type = "button";
      deleteCategoryBtn.title = "Borrar categoria";
      deleteCategoryBtn.textContent = "🗑";
      deleteCategoryBtn.addEventListener("click", async (event) => {
        event.stopPropagation();
        state.activeCategoryForActions = groupName;
        updateSelectedCategoryLabel();
        await deleteCategory();
      });
      titleActions.append(editCategoryBtn, deleteCategoryBtn);
      header.appendChild(titleActions);
      section.appendChild(header);

      const grid = document.createElement("div");
      grid.className = "group-grid";
      if (state.collapsedGroups.has(groupName)) grid.classList.add("is-hidden");

      attachGroupDropHandlers(grid, groupName, items);

      const toRender = items.slice(0, 500);
      for (const bookmark of toRender) {
        const card = createCard(bookmark);
        grid.appendChild(card);
      }

      if (!items.length) {
        const empty = document.createElement("p");
        empty.className = "board-empty muted";
        empty.textContent = groupName === "General"
          ? "Favoritos sin categoria apareceran aqui"
          : "Categoria vacia";
        grid.appendChild(empty);
      }

      section.appendChild(grid);
      fragment.appendChild(section);
    }

    els.groupsContainer.innerHTML = "";
    els.groupsContainer.appendChild(fragment);
    syncBoardScrollHints();
  }

  function createCard(bookmark) {
    const node = els.cardTemplate.content.firstElementChild.cloneNode(true);
    node.dataset.id = bookmark.id;

    const main = node.querySelector(".card-main");
    const favicon = node.querySelector(".favicon");
    const title = node.querySelector(".card-title");
    const domain = node.querySelector(".card-domain");
    const url = node.querySelector(".card-url");
    const pinBtn = node.querySelector(".pin");
    const editBtn = node.querySelector(".edit");
    const deleteBtn = node.querySelector(".delete");
    const tagList = node.querySelector(".tag-list");
    const selectWrap = node.querySelector(".card-select");
    const selectInput = node.querySelector(".card-select-input");
    const moveSelect = node.querySelector(".action-move");

    favicon.src = faviconUrl(bookmark.url);
    favicon.onerror = () => {
      favicon.onerror = null;
      favicon.src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='20'%3E%3Crect width='100%25' height='100%25' rx='4' fill='%2394a3b8'/%3E%3Ctext x='50%25' y='55%25' text-anchor='middle' font-size='11' fill='white' font-family='Arial'%3E%E2%98%86%3C/text%3E%3C/svg%3E";
    };
    title.textContent = bookmark.title;
    domain.textContent = bookmark.domain;
    url.textContent = bookmark.url;

    if (moveSelect) {
      moveSelect.innerHTML = "";
      const defaultOpt = document.createElement("option");
      defaultOpt.value = "";
      defaultOpt.textContent = "Mover";
      moveSelect.appendChild(defaultOpt);

      const generalOpt = document.createElement("option");
      generalOpt.value = "General";
      generalOpt.textContent = "General";
      moveSelect.appendChild(generalOpt);

      for (const category of state.categories) {
        if (category === "General") continue;
        const option = document.createElement("option");
        option.value = category;
        option.textContent = category;
        moveSelect.appendChild(option);
      }

      moveSelect.addEventListener("change", async (event) => {
        const targetCategory = event.target.value;
        if (!targetCategory) return;
        const folderId = await ensureCategoryFolder(targetCategory);
        if (!folderId) return;
        chrome.bookmarks.move(bookmark.id, { parentId: folderId }, async () => {
          if (onApiError("mover bookmark a categoria")) return;
          await reloadBookmarks(`Bookmark movido a ${targetCategory}`);
        });
      });
    }

    main.addEventListener("click", () => {
      if (state.selectionMode) {
        const isChecked = !state.selectedIds.has(bookmark.id);
        if (isChecked) state.selectedIds.add(bookmark.id);
        else state.selectedIds.delete(bookmark.id);
        if (selectInput) selectInput.checked = isChecked;
        updateSelectionUI();
        return;
      }
      chrome.tabs.create({ url: bookmark.url }, () => onApiError("abrir bookmark"));
    });

    if (selectWrap && selectInput) {
      selectWrap.hidden = !state.selectionMode;
      selectInput.checked = state.selectedIds.has(bookmark.id);
      selectInput.addEventListener("change", () => {
        if (selectInput.checked) state.selectedIds.add(bookmark.id);
        else state.selectedIds.delete(bookmark.id);
        updateSelectionUI();
      });
    }

    if (state.pinned.has(bookmark.id)) {
      pinBtn.classList.add("is-active");
    }

    pinBtn.addEventListener("click", async (event) => {
      event.stopPropagation();
      if (state.pinned.has(bookmark.id)) state.pinned.delete(bookmark.id);
      else state.pinned.add(bookmark.id);
      await setStorage({ [STORAGE_KEYS.pinned]: [...state.pinned] });
      applyFilters();
      render();
    });

    editBtn.addEventListener("click", async (event) => {
      event.stopPropagation();
      const response = await showPrompt("Editar bookmark", "Nuevo nombre:", "Nombre del bookmark", bookmark.title);
      if (!response.confirmed) return;
      const newTitle = response.value.trim();
      if (!newTitle || newTitle === bookmark.title) return;
      chrome.bookmarks.update(bookmark.id, { title: newTitle }, async () => {
        if (onApiError("editar bookmark")) return;
        await reloadBookmarks("Bookmark actualizado");
      });
    });

    deleteBtn.addEventListener("click", async (event) => {
      event.stopPropagation();
      const response = await showConfirm("Eliminar bookmark", "¿Seguro que deseas eliminar este bookmark?", "Eliminar");
      if (!response.confirmed) return;

      const undoItem = {
        id: bookmark.id,
        title: bookmark.title,
        url: bookmark.url,
        parentId: bookmark.parentId,
        index: bookmark.index,
        pinned: state.pinned.has(bookmark.id),
        tags: state.tagsById[bookmark.id] || [],
      };
      pushUndoSnapshot([undoItem]);

      chrome.bookmarks.remove(bookmark.id, async () => {
        if (onApiError("eliminar bookmark")) return;
        await cleanupBookmarkMetadata([bookmark.id]);
        await reloadBookmarks();
        notify("Bookmark eliminado", false, {
          label: "Deshacer",
          handler: async () => {
            restoreDeletedBookmark();
          },
        });
      });
    });

    renderTags(bookmark.id, tagList);
    tagList.addEventListener("click", async (event) => {
      const addTagTrigger = event.target.closest(".add-tag-trigger");
      if (!addTagTrigger) return;
      event.stopPropagation();
      await addTagPrompt(bookmark.id);
    });

    node.addEventListener("dragstart", (event) => {
      if (state.selectionMode) {
        event.preventDefault();
        return;
      }
      state.draggingId = bookmark.id;
      event.dataTransfer?.setData("text/plain", bookmark.id);
      event.dataTransfer.effectAllowed = "move";
    });

    node.addEventListener("dragend", () => {
      state.draggingId = null;
    });

    return node;
  }

  function renderTags(bookmarkId, container) {
    container.innerHTML = "";
    const tags = state.tagsById[bookmarkId] || [];
    container.classList.toggle("is-empty", !tags.length);

    for (const tag of tags) {
      const pill = document.createElement("span");
      pill.className = "tag-pill";
      pill.textContent = tag;
      pill.title = "Click para quitar";
      pill.addEventListener("click", async () => {
        state.tagsById[bookmarkId] = (state.tagsById[bookmarkId] || []).filter((t) => t !== tag);
        if (!state.tagsById[bookmarkId].length) delete state.tagsById[bookmarkId];
        await setStorage({ [STORAGE_KEYS.tags]: state.tagsById });
        render();
      });
      container.appendChild(pill);
    }

    const hint = document.createElement("button");
    hint.type = "button";
    hint.className = "tag-pill add-tag-trigger";
    hint.disabled = state.selectionMode;
    hint.textContent = tags.length ? "+ tag" : "Sin etiquetas · + tag";
    container.appendChild(hint);
  }

  async function bulkSetPinned(shouldPin) {
    if (!state.selectedIds.size) return;
    const selected = state.allBookmarks.filter((b) => state.selectedIds.has(b.id));
    selected.forEach((b) => {
      if (shouldPin) state.pinned.add(b.id);
      else state.pinned.delete(b.id);
    });
    await setStorage({ [STORAGE_KEYS.pinned]: [...state.pinned] });
    applyFilters();
    render();
    updateSelectionUI();
    notify(shouldPin ? "Bookmarks pineados" : "Bookmarks despineados");
  }

  async function bulkAddTagSelected() {
    if (!state.selectedIds.size) return;
    const response = await showPrompt(
      "Agregar tags en lote",
      "Etiqueta(s) para seleccionados (separa por coma)",
      "trabajo, urgente",
      ""
    );
    if (!response.confirmed) return;

    const incoming = (response.value || "")
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean)
      .slice(0, 8);

    if (!incoming.length) return;

    const selectedIds = [...state.selectedIds];
    for (const id of selectedIds) {
      const current = new Set(state.tagsById[id] || []);
      incoming.forEach((tag) => current.add(tag));
      state.tagsById[id] = [...current];
    }

    await setStorage({ [STORAGE_KEYS.tags]: state.tagsById });
    render();
    updateSelectionUI();
    notify(`Tag(s) agregados a ${selectedIds.length} bookmark(s)`);
  }

  async function bulkDeleteSelected() {
    if (!state.selectedIds.size) return;
    const selected = state.allBookmarks.filter((b) => state.selectedIds.has(b.id));
    const response = await showConfirm(
      "Eliminar seleccionados",
      `Se eliminarán ${selected.length} bookmarks. ¿Continuar?`,
      "Eliminar"
    );
    if (!response.confirmed) return;

    const snapshotItems = selected.map((bookmark) => ({
      id: bookmark.id,
      title: bookmark.title,
      url: bookmark.url,
      parentId: bookmark.parentId,
      index: bookmark.index,
      pinned: state.pinned.has(bookmark.id),
      tags: state.tagsById[bookmark.id] || [],
    }));
    pushUndoSnapshot(snapshotItems);

    for (const bookmark of selected) {
      await new Promise((resolve) => {
        chrome.bookmarks.remove(bookmark.id, () => {
          onApiError("eliminar bookmark en lote");
          resolve();
        });
      });
    }

    await cleanupBookmarkMetadata(selected.map((b) => b.id));
    clearSelection();
    await reloadBookmarks();
    notify(`Eliminados ${selected.length} bookmarks`, false, {
      label: "Deshacer",
      handler: async () => restoreDeletedBookmark(),
    });
  }

  async function addTagPrompt(bookmarkId) {
    const response = await showPrompt(
      "Agregar etiquetas",
      "Nueva etiqueta (separa por coma para varias)",
      "frontend, trabajo, leer",
      ""
    );
    if (!response.confirmed) return;
    const value = response.value;
    if (!value) return;

    const incoming = value
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 8);

    if (!incoming.length) return;

    const current = new Set(state.tagsById[bookmarkId] || []);
    incoming.forEach((tag) => current.add(tag));
    state.tagsById[bookmarkId] = [...current];
    await setStorage({ [STORAGE_KEYS.tags]: state.tagsById });
    render();
  }

  function attachGroupDropHandlers(grid, targetCategory, items) {
    grid.addEventListener("dragover", (event) => {
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
    });

    grid.addEventListener("drop", async (event) => {
      event.preventDefault();
      const draggedId = event.dataTransfer?.getData("text/plain") || state.draggingId;
      if (!draggedId) return;

      const targetCard = event.target.closest(".bookmark-card");
      const targetBookmarkId = targetCard?.dataset.id;

      const targetFolderId = await ensureCategoryFolder(targetCategory);
      if (!targetFolderId) return;

      const movePayload = { parentId: targetFolderId };
      if (targetBookmarkId) {
        const target = items.find((b) => b.id === targetBookmarkId);
        if (target) movePayload.index = target.index;
      }

      chrome.bookmarks.move(draggedId, movePayload, async () => {
        if (onApiError("mover bookmark")) return;
        await reloadBookmarks("Bookmark movido");
      });
    });
  }

  async function ensureCategoryFolder(categoryName) {
    if (!categoryName || categoryName === "General") return state.rootFolderId;

    return new Promise((resolve) => {
      chrome.bookmarks.search({ title: categoryName }, (results) => {
        if (onApiError("buscar carpeta categoria")) {
          resolve(null);
          return;
        }

        const folder = (results || []).find((r) => !r.url && r.parentId === state.rootFolderId);
        if (folder?.id) {
          resolve(folder.id);
          return;
        }

        chrome.bookmarks.create(
          {
            parentId: state.rootFolderId,
            title: categoryName,
          },
          (created) => {
            if (onApiError("crear carpeta categoria")) {
              resolve(null);
              return;
            }
            resolve(created?.id || null);
          }
        );
      });
    });
  }

  async function removeDuplicates() {
    const seen = new Map();
    const toRemove = [];

    for (const b of state.allBookmarks) {
      const key = `${(b.url || "").toLowerCase()}|${(b.title || "").toLowerCase()}`;
      if (seen.has(key)) toRemove.push(b.id);
      else seen.set(key, b.id);
    }

    if (!toRemove.length) {
      notify("No se detectaron duplicados");
      return;
    }

    const response = await showConfirm(
      "Eliminar duplicados",
      `Se eliminarán ${toRemove.length} duplicados. ¿Continuar?`,
      "Eliminar"
    );
    if (!response.confirmed) return;

    for (const id of toRemove) {
      await new Promise((resolve) => {
        chrome.bookmarks.remove(id, () => {
          onApiError("eliminar duplicado");
          resolve();
        });
      });
    }

    await reloadBookmarks(`Duplicados eliminados: ${toRemove.length}`);
  }

  async function createFolderFromDrop(bookmarkId, folderName) {
    if (!bookmarkId || !folderName) return;

    chrome.bookmarks.create({ parentId: state.rootFolderId, title: folderName }, (folder) => {
      if (onApiError("crear carpeta manual")) return;

      chrome.bookmarks.move(bookmarkId, { parentId: folder.id }, async () => {
        if (onApiError("mover a carpeta nueva")) return;
        await reloadBookmarks("Carpeta creada y bookmark movido");
      });
    });
  }

  function activateFilter(filterKey) {
    const target = els.navItems.find((item) => item.dataset.filter === filterKey);
    if (!target) return;

    els.navItems.forEach((n) => n.classList.remove("is-active"));
    target.classList.add("is-active");
    state.currentFilter = filterKey;
    applyFilters();
    render();
  }

  function isTypingTarget(target) {
    if (!target) return false;
    const tag = target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable;
  }

  function exportConfiguration() {
    const payload = {
      app: "Smart Bookmark Organizer Pro",
      version: EXPORT_VERSION,
      exportedAt: new Date().toISOString(),
      data: {
        pinned: [...state.pinned],
        tagsById: state.tagsById,
        collapsedGroups: [...state.collapsedGroups],
      },
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `sbop-config-${Date.now()}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    notify("Configuracion exportada");
  }

  async function importConfigurationFromFile(file) {
    if (!file) return;

    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw);
      const data = parsed?.data || {};
      const pinned = Array.isArray(data.pinned) ? data.pinned.map(String) : [];
      const tagsById = data.tagsById && typeof data.tagsById === "object" ? data.tagsById : {};
      const collapsedGroups = Array.isArray(data.collapsedGroups)
        ? data.collapsedGroups.map(String)
        : [];

      state.pinned = new Set(pinned);
      state.tagsById = tagsById;
      state.collapsedGroups = new Set(collapsedGroups);

      await setStorage({
        [STORAGE_KEYS.pinned]: [...state.pinned],
        [STORAGE_KEYS.tags]: state.tagsById,
        [STORAGE_KEYS.collapsed]: [...state.collapsedGroups],
      });

      await reloadBookmarks("Configuracion importada");
    } catch (error) {
      console.error("[Dashboard] importar configuracion:", error);
      notify("Archivo invalido para importar", true);
    } finally {
      els.importConfigInput.value = "";
    }
  }

  async function initTheme() {
    const storedTheme = await getStorage([STORAGE_KEYS.theme]);
    state.theme = storedTheme[STORAGE_KEYS.theme] || "light";
    
    if (state.theme === "dark" || (!storedTheme[STORAGE_KEYS.theme] && window.matchMedia("(prefers-color-scheme: dark)").matches)) {
      document.documentElement.classList.add("dark");
      state.theme = "dark";
    } else {
      document.documentElement.classList.remove("dark");
    }

    if (els.themeToggleBtn) {
      els.themeToggleBtn.addEventListener("click", async () => {
        state.theme = state.theme === "light" ? "dark" : "light";
        if (state.theme === "dark") {
          document.documentElement.classList.add("dark");
        } else {
          document.documentElement.classList.remove("dark");
        }
        await setStorage({ [STORAGE_KEYS.theme]: state.theme });
      });
    }

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes[STORAGE_KEYS.theme]) {
        state.theme = changes[STORAGE_KEYS.theme].newValue;
        if (state.theme === "dark") {
          document.documentElement.classList.add("dark");
        } else {
          document.documentElement.classList.remove("dark");
        }
      }
    });
  }

  function bindKeyboardShortcuts() {
    document.addEventListener("keydown", (event) => {
      if (!els.appModal.hidden) return;

      const key = event.key.toLowerCase();
      if (isTypingTarget(event.target)) return;

      if (key === "r") {
        event.preventDefault();
        reloadBookmarks("Datos recargados");
        return;
      }

      if (key === "n") {
        event.preventDefault();
        createCategory();
        return;
      }
    });
  }

  function bindEvents() {
    els.createCategoryBtn.addEventListener("click", createCategory);
    els.renameCategoryBtn.addEventListener("click", renameCategory);
    els.deleteCategoryBtn.addEventListener("click", deleteCategory);

    els.toggleSidebarBtn.addEventListener("click", async () => {
      state.sidebarCollapsed = !state.sidebarCollapsed;
      syncSidebarCollapsedUI();
      await setStorage({ [STORAGE_KEYS.sidebarCollapsed]: state.sidebarCollapsed });
    });

    els.groupsContainer.addEventListener("scroll", syncBoardScrollHints);
    els.boardsScrollHintLeft?.addEventListener("click", () => {
      els.groupsContainer.scrollBy({ left: -280, behavior: "smooth" });
    });
    els.boardsScrollHintRight?.addEventListener("click", () => {
      els.groupsContainer.scrollBy({ left: 280, behavior: "smooth" });
    });
    window.addEventListener("resize", syncBoardScrollHints);

    els.appModal.addEventListener("click", (event) => {
      if (!event.target.closest(".modal-dialog")) {
        els.modalCancelBtn.click();
      }
    });

    document.addEventListener("keydown", (event) => {
      if (!els.appModal.hidden && event.key === "Escape") {
        els.modalCancelBtn.click();
      }
    });

    bindKeyboardShortcuts();
  }

  async function reloadBookmarks(message = "") {
    const tree = await getBookmarkTree();
    await loadRootFolderId(tree);
    const rootNode = findNodeById(tree, state.rootFolderId);
    state.allBookmarks = flattenBookmarkTree(rootNode?.children || [], state.rootFolderId);
    rebuildCategories(rootNode);
    applyFilters();
    render();
    if (message) notify(message);
  }

  async function init() {
    await initTheme();
    const data = await getStorage([
      STORAGE_KEYS.pinned,
      STORAGE_KEYS.tags,
      STORAGE_KEYS.collapsed,
      STORAGE_KEYS.sidebarCollapsed,
    ]);

    state.pinned = new Set(data[STORAGE_KEYS.pinned] || []);
    state.tagsById = data[STORAGE_KEYS.tags] || {};
    state.collapsedGroups = new Set(data[STORAGE_KEYS.collapsed] || []);
    state.sidebarCollapsed = Boolean(data[STORAGE_KEYS.sidebarCollapsed]);
    syncSidebarCollapsedUI();
    updateSelectionUI();

    bindEvents();

    await reloadBookmarks();
  }

  init();
})();
