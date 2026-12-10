const api = globalThis.browser ?? globalThis.chrome;

const $ = (id) => document.getElementById(id);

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
        new Option("Custom…", "custom")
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
    const valid = /^https?:\/\/\S+$/i.test(url) && url.includes("%s");
    $("customEngineHint").textContent =
        url && !valid ? "This needs to be a web address containing %s. Until then, Google is used." : "Put %s where the search terms go.";
    $("customEngineHint").classList.toggle("danger", Boolean(url && !valid));

    const engine = engines.find((e) => e.id === id);
    const suggests = Boolean(engine?.suggests);
    $("suggestions").disabled = !suggests;
    $("suggestionsHint").textContent = suggests
        ? `What you type is sent to ${engine.name} to get suggestions. Turn this off to only search on ↵.`
        : `${custom ? "A custom search engine" : engine?.name ?? "This search engine"} doesn't offer suggestions: Quick Access searches when you press ↵.`;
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
    $("historyStatus").textContent = "Reading Safari's history…";
    const response = await api.runtime.sendMessage({ type: "history-status" }).catch((error) => ({ ok: false, error: String(error) }));
    const status = response?.ok ? response.result : { code: "native", error: response?.error };
    if (!status.code) {
        $("historyStatus").textContent = `Searching ${status.count.toLocaleString()} pages from your Safari history.`;
        return;
    }
    $("historyCheck").hidden = false;
    if (status.code === "no-access") {
        $("historyStatus").textContent = "Quick Access can't read Safari's history yet.";
        $("historyHelp").hidden = false;
    } else {
        $("historyStatus").textContent = `Couldn't read Safari's history: ${status.error}`;
    }
}

$("historyCheck").addEventListener("click", () => {
    loadHistoryStatus();
    loadBookmarksStatus();
});

// ---------------------------------------------------------------------------
// Favorites list
// ---------------------------------------------------------------------------

async function renderList() {
    const favorites = await getFavorites();
    const filter = $("filter").value.trim().toLowerCase();
    const shown = filter
        ? favorites.filter((f) => `${f.title} ${f.url} ${f.folder ?? ""}`.toLowerCase().includes(filter))
        : favorites;

    $("count").textContent = favorites.length ? `(${favorites.length})` : "";
    $("empty").hidden = favorites.length > 0;
    $("clear").hidden = favorites.length === 0;

    $("list").replaceChildren(
        ...shown.map((fav) => {
            const li = document.createElement("li");

            const text = document.createElement("div");
            text.className = "text";
            const title = document.createElement("span");
            title.className = "title";
            title.textContent = fav.title;
            const link = document.createElement("a");
            link.href = fav.url;
            link.target = "_blank";
            link.textContent = fav.url;
            text.append(title, link);
            li.append(text);

            if (fav.folder) {
                const folder = document.createElement("span");
                folder.className = "folder";
                folder.textContent = fav.folder;
                li.append(folder);
            }

            const remove = document.createElement("button");
            remove.className = "link danger";
            remove.textContent = "Remove";
            remove.addEventListener("click", async () => {
                await setFavorites((await getFavorites()).filter((f) => f.url !== fav.url));
            });
            li.append(remove);
            return li;
        })
    );
}

$("filter").addEventListener("input", renderList);

$("add").addEventListener("submit", async (e) => {
    e.preventDefault();
    let url = $("addUrl").value.trim();
    if (!/^[a-z][\w+.-]*:/i.test(url)) url = `https://${url}`;
    try {
        new URL(url);
    } catch {
        $("addUrl").setCustomValidity("Not a valid URL");
        $("addUrl").reportValidity();
        return;
    }
    const title = $("addTitle").value.trim() || url.replace(/^https?:\/\/(www\.)?/, "");
    const favorites = (await getFavorites()).filter((f) => f.url !== url);
    await setFavorites([{ url, title, addedAt: Date.now() }, ...favorites]);
    $("add").reset();
});
$("addUrl").addEventListener("input", () => $("addUrl").setCustomValidity(""));

$("clear").addEventListener("click", async () => {
    if (confirm("Remove all favorites?")) await setFavorites([]);
});

// ---------------------------------------------------------------------------
// Import Safari's exported Bookmarks.html (Netscape bookmark format)
// ---------------------------------------------------------------------------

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
        status.textContent = imported.length
            ? `Imported ${fresh.length} bookmark${fresh.length === 1 ? "" : "s"}` +
              (imported.length > fresh.length ? ` (${imported.length - fresh.length} already there).` : ".")
            : $("favoritesOnly").checked
                ? "No “Favorites” folder found in that file. Untick “Only the Favorites folder” to import everything."
                : "No bookmarks found in that file.";
    } catch (error) {
        status.textContent = `Couldn't read that file: ${error.message}`;
    }
});

api.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.favorites) renderList();
});

async function loadBookmarksStatus() {
    const response = await api.runtime.sendMessage({ type: "bookmarks-status" }).catch(() => null);
    const status = response?.result;
    const live = Boolean(status?.supported);
    $("importUI").hidden = live;
    $("liveSync").hidden = !live && status?.code !== "no-access";
    $("listTitle").firstChild.textContent = live ? "Extra favorites " : "Favorites ";
    if (status?.source === "api") {
        $("liveSync").textContent =
            `Synced live: Quick Access reads your Safari bookmarks directly (${status.count} found), so there's nothing to import. ` +
            "“Add this page to Favorites” saves to Safari's Favorites folder.";
    } else if (status?.source === "file") {
        const readingList = status.readingList ? `, ${status.readingList} of them in your Reading List` : "";
        $("liveSync").textContent =
            `Synced: Quick Access reads Safari's bookmarks file (${status.count} found${readingList}), so there's nothing to import. ` +
            "Safari owns that file, so “Add this page to Favorites” saves to the list below instead.";
    } else if (status?.code === "no-access") {
        $("liveSync").textContent =
            "Give Quick Access Full Disk Access (see Safari history above) and it reads your bookmarks and Reading List directly. Or import them once:";
    }
}

loadSettings().then(loadHistoryStatus);
loadBookmarksStatus();
renderList();
