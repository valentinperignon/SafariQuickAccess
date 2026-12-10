const api = globalThis.browser ?? globalThis.chrome;

const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------------------
// Localization: _locales/<language>/messages.json. {0}, {1}… are replaced by the arguments.
// ---------------------------------------------------------------------------

function t(key, ...args) {
    const message = api.i18n?.getMessage(key) || key;
    return message.replace(/\{(\d+)\}/g, (_, i) => args[i] ?? "");
}

/** Text with **bold** and `key` marks, as DOM nodes (no innerHTML). */
function rich(text) {
    const fragment = document.createDocumentFragment();
    for (const part of text.split(/(\*\*[^*]+\*\*|`[^`]+`)/)) {
        if (part.startsWith("**")) fragment.append(Object.assign(document.createElement("strong"), { textContent: part.slice(2, -2) }));
        else if (part.startsWith("`")) fragment.append(Object.assign(document.createElement("kbd"), { textContent: part.slice(1, -1) }));
        else if (part) fragment.append(part);
    }
    return fragment;
}

document.documentElement.lang = api.i18n?.getUILanguage?.() ?? "en";
for (const node of document.querySelectorAll("[data-i18n]")) node.textContent = t(node.dataset.i18n);
for (const node of document.querySelectorAll("[data-i18n-rich]")) node.replaceChildren(rich(t(node.dataset.i18nRich)));

async function getFavorites() {
    const { favorites = [] } = await api.storage.local.get("favorites");
    return favorites;
}

async function setFavorites(favorites) {
    await api.storage.local.set({ favorites });
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

// Saves run one after another, so two quick changes don't overwrite each other.
let saving = Promise.resolve();
function saveSettings(changes) {
    saving = saving.then(async () => {
        const { settings = {} } = await api.storage.local.get("settings");
        await api.storage.local.set({ settings: { ...settings, ...changes } });
    });
    return saving;
}

let engines = [];

async function loadSettings() {
    const { settings = {} } = await api.storage.local.get("settings");
    $("suggestions").checked = settings.suggestions !== false;
    $("history").checked = settings.history !== false;

    const response = await api.runtime.sendMessage({ type: "search-engines" }).catch(() => null);
    engines = response?.result ?? [{ id: "google", name: "Google", suggests: true }];
    $("engine").replaceChildren(
        ...engines.map(({ id, name }) => new Option(name, id)),
        new Option(t("engineCustom"), "custom")
    );
    $("engine").value = settings.engine ?? "google";
    $("customEngineUrl").value = settings.customEngineUrl ?? "";
    updateEngineUI();
}

/** Shows the custom URL field, and says where suggestions come from (or that there are none). */
function updateEngineUI() {
    const id = $("engine").value;
    const custom = id === "custom";
    $("customEngine").hidden = !custom;
    const url = $("customEngineUrl").value.trim();
    const invalid = Boolean(url) && !(/^https?:\/\/\S+$/i.test(url) && url.includes("%s"));
    $("customEngineHint").textContent = t(invalid ? "customEngineInvalid" : "customEngineHint");
    $("customEngineHint").classList.toggle("danger", invalid);

    const engine = engines.find((e) => e.id === id);
    const suggests = Boolean(engine?.suggests);
    $("suggestions").disabled = !suggests;
    $("suggestionsHint").textContent = suggests
        ? t("suggestionsHint", engine.name)
        : custom
            ? t("suggestionsUnavailableCustom")
            : t("suggestionsUnavailable", engine?.name ?? "");
}

$("engine").addEventListener("change", async (e) => {
    updateEngineUI();
    await saveSettings({ engine: e.target.value });
    if (e.target.value === "custom") $("customEngineUrl").focus();
});

$("customEngineUrl").addEventListener("input", updateEngineUI);
$("customEngineUrl").addEventListener("change", (e) => saveSettings({ customEngineUrl: e.target.value.trim() }));

for (const key of ["suggestions", "history"]) {
    $(key).addEventListener("change", async (e) => {
        await saveSettings({ [key]: e.target.checked });
        if (key === "history") loadHistoryStatus();
    });
}

// ---------------------------------------------------------------------------
// Safari history
// ---------------------------------------------------------------------------

async function loadHistoryStatus() {
    const enabled = $("history").checked;
    $("historyHelp").hidden = true;
    $("historyCheck").hidden = true;
    if (!enabled) {
        $("historyStatus").textContent = "";
        return;
    }
    $("historyStatus").textContent = t("historyReading");
    const response = await api.runtime.sendMessage({ type: "history-status" }).catch((error) => ({ ok: false, error: String(error) }));
    const status = response?.ok ? response.result : { code: "native", error: response?.error };
    if (!status.code) {
        $("historyStatus").textContent = t("historyFound", status.count.toLocaleString());
        return;
    }
    $("historyCheck").hidden = false;
    if (status.code === "no-access") {
        $("historyStatus").textContent = t("historyNoAccess");
        $("historyHelp").hidden = false;
    } else {
        $("historyStatus").textContent = t("historyError", status.error);
    }
}

$("historyCheck").addEventListener("click", () => {
    loadHistoryStatus();
    loadBookmarksStatus();
});

// ---------------------------------------------------------------------------
// Safari bookmarks: read live when possible, otherwise imported from Safari's export
// (Netscape bookmark format) into the extension's own list.
// ---------------------------------------------------------------------------

async function loadBookmarksStatus() {
    const response = await api.runtime.sendMessage({ type: "bookmarks-status" }).catch(() => null);
    const status = response?.result;
    $("importUI").hidden = Boolean(status?.supported);
    $("liveSync").hidden = !status?.supported && status?.code !== "no-access";
    if (status?.source === "api") {
        $("liveSync").textContent = t("bookmarksSyncedApi", status.count.toLocaleString());
    } else if (status?.source === "file") {
        $("liveSync").textContent = status.readingList
            ? t("bookmarksSyncedFileWithReadingList", status.count.toLocaleString(), status.readingList.toLocaleString())
            : t("bookmarksSyncedFile", status.count.toLocaleString());
    } else if (status?.code === "no-access") {
        $("liveSync").textContent = t("bookmarksNoAccess");
    }
}

function parseBookmarks(html, favoritesOnly) {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const bookmarks = [];

    for (const link of doc.querySelectorAll("a[href]")) {
        const url = link.getAttribute("href");
        if (!/^https?:/i.test(url)) continue;

        // Walk up the <DL> nesting to collect folder names: <DT><H3>Folder</H3><DL>…</DL>
        const folders = [];
        for (let dl = link.closest("dl"); dl; dl = dl.parentElement?.closest("dl")) {
            let heading = dl.previousElementSibling;
            while (heading && heading.tagName !== "H3" && heading.tagName !== "DT") heading = heading.previousElementSibling;
            if (heading?.tagName === "DT") heading = heading.querySelector(":scope > h3");
            if (heading?.tagName === "H3") folders.unshift(heading.textContent.trim());
        }
        // Safari names the folder in its own language ("Favourites" in British English).
        const isFavorites = folders.some((f) => /^(favorites|favourites|favoris|favoriten|preferiti|favoritos|bookmarksbar)$/i.test(f));
        if (favoritesOnly && !isFavorites) continue;

        bookmarks.push({ url, title: link.textContent.trim() || url, folder: folders.join(" ▸ "), addedAt: Date.now() });
    }
    return bookmarks;
}

$("import").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const status = $("importStatus");
    try {
        const imported = parseBookmarks(await file.text(), $("favoritesOnly").checked);
        const favorites = await getFavorites();
        const known = new Set(favorites.map((f) => f.url));
        const fresh = imported.filter((b) => !known.has(b.url) && known.add(b.url));
        await setFavorites([...favorites, ...fresh]);
        const skipped = imported.length - fresh.length;
        status.textContent = !imported.length
            ? t($("favoritesOnly").checked ? "importNoFavoritesFolder" : "importNothingFound")
            : (fresh.length === 1 ? t("importedOne") : t("importedMany", fresh.length.toLocaleString())) +
              (skipped ? ` ${t("importSkipped", skipped.toLocaleString())}` : "");
    } catch (error) {
        status.textContent = t("importError", error.message);
    }
});

loadSettings().then(loadHistoryStatus);
loadBookmarksStatus();
