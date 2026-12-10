importScripts("shared.js"); // FAVORITES_FOLDER, isSearchUrl, ICON_SIZE, rasterizeIcon

const api = globalThis.browser ?? globalThis.chrome;

const DEFAULT_SETTINGS = { suggestions: true, history: true, engine: "google", customEngineUrl: "" };

// ---------------------------------------------------------------------------
// Search engines. `%s` is the query. `suggest` returns an OpenSearch-style URL ([query, [suggestions…]]);
// engines without one only search on ↵.
// ---------------------------------------------------------------------------

const lang = () => encodeURIComponent((navigator.language || "en").split("-")[0]);

const ENGINES = [
    { id: "google", name: "Google", url: "https://www.google.com/search?q=%s", suggest: (q) => `https://suggestqueries.google.com/complete/search?client=firefox&ie=utf-8&oe=utf-8&hl=${lang()}&q=${q}` },
    { id: "duckduckgo", name: "DuckDuckGo", url: "https://duckduckgo.com/?q=%s", suggest: (q) => `https://duckduckgo.com/ac/?type=list&q=${q}` },
    { id: "bing", name: "Bing", url: "https://www.bing.com/search?q=%s" }, // its suggestion endpoint answers 204
    { id: "ecosia", name: "Ecosia", url: "https://www.ecosia.org/search?q=%s", suggest: (q) => `https://ac.ecosia.org/autocomplete?type=list&q=${q}` },
    { id: "brave", name: "Brave Search", url: "https://search.brave.com/search?q=%s", suggest: (q) => `https://search.brave.com/api/suggest?q=${q}` },
    { id: "kagi", name: "Kagi", url: "https://kagi.com/search?q=%s" },
    { id: "startpage", name: "Startpage", url: "https://www.startpage.com/do/search?q=%s" },
    { id: "perplexity", name: "Perplexity", url: "https://www.perplexity.ai/search?q=%s" },
];

/** The engine the settings pick; Google when the custom URL isn't usable. */
function engineFor(settings) {
    if (settings.engine === "custom" && isSearchUrl(settings.customEngineUrl)) {
        let name = api.i18n.getMessage("customEngineName") || "Search";
        try {
            name = new URL(settings.customEngineUrl.replace("%s", "q")).hostname.replace(/^www\./, "");
        } catch {
            // Keep the generic name.
        }
        return { id: "custom", name, url: settings.customEngineUrl };
    }
    return ENGINES.find((e) => e.id === settings.engine) ?? ENGINES[0];
}


// ---------------------------------------------------------------------------
// Most-recently-used tab order, so an empty query lists your last tabs first
// (⌘K then ↵ jumps back to the previous tab).
// ---------------------------------------------------------------------------

const MRU_KEY = "mru";
const sessionStore = api.storage.session ?? api.storage.local;

// Tab events arrive in bursts (closing the active tab fires onRemoved and onActivated together):
// every read and update goes through one queue, so no update works from a stale list.
let mruQueue = Promise.resolve();

function updateMRU(change) {
    const next = mruQueue.then(async () => {
        const { [MRU_KEY]: mru = [] } = await sessionStore.get(MRU_KEY);
        await sessionStore.set({ [MRU_KEY]: change(mru).slice(0, 200) });
    });
    mruQueue = next.catch((error) => console.warn("[Quick Access] couldn't update the tab order:", error));
    return next;
}

async function getMRU() {
    await mruQueue;
    const { [MRU_KEY]: mru = [] } = await sessionStore.get(MRU_KEY);
    return mru;
}

api.tabs.onActivated.addListener(({ tabId }) => updateMRU((mru) => [tabId, ...mru.filter((id) => id !== tabId)]));
api.tabs.onRemoved.addListener((tabId) => updateMRU((mru) => mru.filter((id) => id !== tabId)));

// ---------------------------------------------------------------------------
// Storage helpers
// ---------------------------------------------------------------------------

// Earlier versions stored the list under the British spelling: move it once.
const legacyKeyMigrated = (async () => {
    const { favourites, favorites } = await api.storage.local.get(["favourites", "favorites"]);
    if (!favourites) return;
    if (!favorites) await api.storage.local.set({ favorites: favourites });
    await api.storage.local.remove("favourites");
})().catch((error) => console.warn("[Quick Access] couldn't migrate the favorites list:", error));

async function getFavorites() {
    await legacyKeyMigrated;
    const { favorites = [] } = await api.storage.local.get("favorites");
    return favorites;
}

/**
 * Whether an entry of the extension's own list is a favorite: added with "Add to Favorites", or imported
 * from the Favorites folder. Entries added before `inFavorites` was stored have no `folder` (imports do).
 */
const isStoredFavorite = (f) => f.inFavorites ?? f.folder === undefined;

async function setFavorites(favorites) {
    await api.storage.local.set({ favorites });
}

// ---------------------------------------------------------------------------
// Safari bookmarks (browser.bookmarks, when this Safari supports it).
// Returns null when the API is missing, so callers fall back to the stored list.
// ---------------------------------------------------------------------------

/**
 * Safari's bookmarks: `{ source: "api" | "file", items }`, or null when neither works
 * (callers then fall back to the extension's own list). `failure` explains why the file couldn't be read.
 */
async function getSafariBookmarks() {
    const fromApi = await getBookmarksFromApi();
    if (fromApi?.length) return { source: "api", items: fromApi };
    const file = await bookmarksFileSource.get();
    if (!file.code || file.items.length) {
        // Favorites first, Reading List last.
        const items = [...file.items].sort((a, b) => b.inFavorites - a.inFavorites || a.readingList - b.readingList);
        return { source: "file", items };
    }
    return { source: null, items: null, failure: { code: file.code, error: file.error } };
}

async function getBookmarksFromApi() {
    if (!api.bookmarks?.getTree) return null;
    try {
        const tree = await api.bookmarks.getTree();
        const favoritesId = findFavoritesFolder(tree)?.id;
        const bookmarks = [];
        const walk = (node, path, inFavorites) => {
            if (node.url) {
                if (/^https?:/i.test(node.url)) {
                    bookmarks.push({ url: node.url, title: node.title || node.url, folder: path.join(" ▸ "), inFavorites });
                }
                return;
            }
            const next = node.title ? [...path, node.title] : path;
            for (const child of node.children ?? []) walk(child, next, inFavorites || node.id === favoritesId);
        };
        for (const root of tree) walk(root, [], false);
        // Favorites-bar bookmarks first: they're the ones shown when nothing is typed.
        return bookmarks.sort((a, b) => b.inFavorites - a.inFavorites);
    } catch (error) {
        console.warn("[Quick Access] bookmarks API unavailable:", error);
        return null;
    }
}

/**
 * The Favorites (bookmarks bar) folder in a bookmarks API tree, or undefined. Its title depends on the language,
 * so first by what the browser says it is (`folderType`, the ids Chrome and Firefox use), then by title.
 */
function findFavoritesFolder(tree) {
    const folders = [];
    const queue = [...(tree[0]?.children ?? [])];
    for (let depth = 0; depth < 2 && queue.length; depth++) {
        for (const node of queue.splice(0)) {
            if (node.url) continue;
            folders.push(node);
            queue.push(...(node.children ?? []));
        }
    }
    return (
        folders.find((f) => f.folderType === "bookmarks-bar") ??
        folders.find((f) => f.id === "toolbar_____") ??
        folders.find((f) => FAVORITES_FOLDER.test(f.title?.trim() ?? ""))
    );
}

/** Ids of the Favorites folder and of every folder inside it. */
function favoritesFolderIds(tree) {
    const ids = new Set();
    const walk = (node) => {
        if (node.url) return;
        ids.add(node.id);
        node.children?.forEach(walk);
    };
    const favorites = findFavoritesFolder(tree);
    if (favorites) walk(favorites);
    return ids;
}

/**
 * Safari bookmarks (live) + the extension's own list, one entry per URL. `inFavorites` marks Favorites;
 * `locked` marks a favorite the extension can't remove (read from Bookmarks.plist, so it's Safari's to change).
 */
async function getAllFavorites() {
    const [safari, stored] = await Promise.all([getSafariBookmarks().catch(() => null), getFavorites()]);
    const byUrl = new Map();
    for (const item of safari?.items ?? []) {
        if (byUrl.has(item.url)) {
            // The same page in several folders: a favorite if any copy is.
            byUrl.get(item.url).inFavorites ||= item.inFavorites;
            continue;
        }
        byUrl.set(item.url, { ...item, inFavorites: Boolean(item.inFavorites) });
    }
    for (const entry of byUrl.values()) entry.locked = safari?.source === "file" && entry.inFavorites;
    for (const item of stored) {
        const inFavorites = isStoredFavorite(item);
        const existing = byUrl.get(item.url);
        if (existing) existing.inFavorites ||= inFavorites;
        else byUrl.set(item.url, { ...item, inFavorites, locked: false });
    }
    return [...byUrl.values()];
}

async function getSettings() {
    const { settings = {} } = await api.storage.local.get("settings");
    return { ...DEFAULT_SETTINGS, ...settings };
}

// ---------------------------------------------------------------------------
// Safari's own files, read by the native app extension (SafariWebExtensionHandler.swift):
// History.db for history, Bookmarks.plist when Safari has no bookmarks API.
// Both need Full Disk Access. Cached in storage.local and refreshed in the background.
// ---------------------------------------------------------------------------

/**
 * A cached native read. `get()` answers from the cache right away and refreshes it when stale;
 * a failed read keeps the previous items and records `code` and `error` for the settings page.
 */
function nativeSource({ key, message, maxAge, map }) {
    let pending = null;

    const stored = async () => (await api.storage.local.get(key))[key] ?? null;

    function refresh() {
        pending ??= (async () => {
            const previous = await stored();
            let next;
            try {
                if (!api.runtime.sendNativeMessage) throw new Error("Native messaging isn't available");
                const reply = await api.runtime.sendNativeMessage("application.id", message);
                next = reply?.ok
                    ? { t: Date.now(), items: map(reply.items), path: reply.path }
                    : { ...previous, t: Date.now(), items: previous?.items ?? [], code: reply?.code ?? "unknown", error: reply?.error ?? "No reply" };
            } catch (error) {
                next = { ...previous, t: Date.now(), items: previous?.items ?? [], code: "native", error: String(error?.message ?? error) };
            }
            await api.storage.local.set({ [key]: next });
            return next;
        })().finally(() => {
            pending = null;
        });
        return pending;
    }

    async function get() {
        const cached = await stored();
        if (!cached) return refresh();
        if (Date.now() - cached.t > maxAge) refresh();
        return cached;
    }

    return { get, refresh };
}

// Result pages and sign-in pages are noise in a launcher.
const HISTORY_NOISE = /^https?:\/\/(www\.)?(google\.[a-z.]+\/(search|url)|bing\.com\/search|duckduckgo\.com\/\?|accounts\.google\.com|login\.|auth\.)/i;

const historySource = nativeSource({
    key: "history",
    message: { type: "history", recent: 3000, frequent: 1000 },
    maxAge: 5 * 60e3,
    map: (items) =>
        items
            .filter(([url]) => !HISTORY_NOISE.test(url))
            .map(([url, title, visits, last]) => ({ url, title: title || url, visits, last })),
});

const bookmarksFileSource = nativeSource({
    key: "bookmarksFile",
    message: { type: "bookmarks" },
    maxAge: 2 * 60e3,
    map: (items) =>
        items.map(([url, title, folder, inFavorites, readingList]) => ({
            url,
            title: title || url,
            folder: folder.join(" ▸ "),
            inFavorites,
            readingList,
        })),
});

// ---------------------------------------------------------------------------
// Site icons, learned when you visit a site (stored per domain as a 64px PNG)
// ---------------------------------------------------------------------------

const ICON_REFRESH_MS = 14 * 24 * 3600e3; // re-learn a known icon after two weeks
const ICON_RETRY_MS = 3 * 24 * 3600e3; // retry a site that had no usable icon after three days

const iconKey = (host) => `icon:${host}`;
const hostOf = (url) => {
    try {
        return new URL(url).hostname.replace(/^www\./, "");
    } catch {
        return "";
    }
};

async function iconNeeded(host) {
    if (!host) return false;
    const { [iconKey(host)]: entry } = await api.storage.local.get(iconKey(host));
    if (!entry) return true;
    return Date.now() - entry.t > (entry.data ? ICON_REFRESH_MS : ICON_RETRY_MS);
}

async function storeIcon(host, data, kind) {
    await api.storage.local.set({ [iconKey(host)]: { data: data ?? null, kind, t: Date.now() } });
}

/**
 * Tries each candidate in order and stores the first that decodes. When none does and `final` is set
 * (the page's full list was tried), remembers the failure, but keeps an icon learned earlier: it's only
 * retried sooner. A partial attempt (`final` false) stores nothing, so the page can still try its own icons.
 */
async function fetchIcon(host, candidates, { final = true } = {}) {
    for (const { url, kind } of candidates) {
        try {
            const response = await fetch(url, { credentials: "omit" });
            if (!response.ok) continue;
            const data = await rasterizeIcon(await response.blob());
            if (data) return storeIcon(host, data, kind);
        } catch {
            // CORS, decoding error, network: try the next one.
        }
    }
    if (!final) return;
    const { [iconKey(host)]: previous } = await api.storage.local.get(iconKey(host));
    if (previous?.data) {
        // Due for a refresh again after ICON_RETRY_MS rather than ICON_REFRESH_MS.
        await api.storage.local.set({ [iconKey(host)]: { ...previous, t: Date.now() - ICON_REFRESH_MS + ICON_RETRY_MS } });
    } else {
        await storeIcon(host, null);
    }
}

// Safari may hand us a tab's favicon directly. Only one candidate: a failure here isn't final.
api.tabs.onUpdated.addListener(async (_tabId, changeInfo, tab) => {
    const host = hostOf(tab.url ?? "");
    if (changeInfo.favIconUrl?.startsWith("https:") && (await iconNeeded(host))) {
        await fetchIcon(host, [{ url: changeInfo.favIconUrl, kind: "favicon" }], { final: false });
    }
});

// ---------------------------------------------------------------------------
// Message handlers
// ---------------------------------------------------------------------------

const handlers = {
    async "get-data"(_msg, sender) {
        const currentTabId = sender.tab?.id;
        const settings = await getSettings();
        const [allTabs, mru, favorites, history] = await Promise.all([
            api.tabs.query({}),
            getMRU(),
            getAllFavorites(),
            settings.history ? historySource.get().then((h) => h.items, () => []) : [],
        ]);

        const rank = new Map(mru.map((id, index) => [id, index]));
        const tabs = allTabs
            .filter((tab) => tab.id !== currentTabId && tab.url)
            .map((tab, order) => ({
                id: tab.id,
                windowId: tab.windowId,
                title: tab.title || tab.url,
                url: tab.url,
                favIconUrl: tab.favIconUrl,
                order,
            }))
            .sort((a, b) => (rank.get(a.id) ?? 1e6 + a.order) - (rank.get(b.id) ?? 1e6 + b.order));

        const engine = engineFor(settings);
        return { tabs, favorites, history, settings, engine: { name: engine.name, url: engine.url, suggests: Boolean(engine.suggest) } };
    },

    async suggest({ query }) {
        const settings = await getSettings();
        const engine = engineFor(settings);
        if (!settings.suggestions || !engine.suggest || !query.trim()) return [];
        const response = await fetch(engine.suggest(encodeURIComponent(query)), { credentials: "omit" });
        if (!response.ok) return [];
        const [, suggestions] = await response.json().catch(() => []);
        return Array.isArray(suggestions) ? suggestions.filter((s) => typeof s === "string") : [];
    },

    async open({ url, newTab }, sender) {
        if (newTab || !sender.tab) {
            // Next to the current tab when Safari accepts that position, otherwise wherever Safari puts it.
            const index = sender.tab?.index;
            if (Number.isInteger(index)) {
                try {
                    await api.tabs.create({ url, active: true, windowId: sender.tab.windowId, index: index + 1 });
                    return;
                } catch (error) {
                    console.warn("[Quick Access] tabs.create with an index failed, retrying without:", error);
                }
            }
            await api.tabs.create({ url, active: true });
        } else {
            await api.tabs.update(sender.tab.id, { url });
        }
    },

    async "switch-tab"({ tabId, windowId }) {
        await api.tabs.update(tabId, { active: true });
        if (windowId !== undefined && api.windows) {
            await api.windows.update(windowId, { focused: true });
        }
    },

    async "add-favorite"({ url, title }) {
        // Into Safari's Favorites when the API can find that folder; otherwise (never into another folder)
        // into the extension's own list.
        if (api.bookmarks?.create && api.bookmarks.getTree) {
            try {
                const parentId = findFavoritesFolder(await api.bookmarks.getTree())?.id;
                if (parentId !== undefined) {
                    await api.bookmarks.create({ parentId, title: title || url, url });
                    return;
                }
            } catch (error) {
                console.warn("[Quick Access] couldn't create a Safari bookmark, storing it locally:", error);
            }
        }
        const favorites = (await getFavorites()).filter((f) => f.url !== url);
        favorites.unshift({ url, title: title || url, addedAt: Date.now(), inFavorites: true });
        await setFavorites(favorites);
    },

    /** Removes the page from Favorites only: copies in other folders, Safari's or imported, stay. */
    async "remove-favorite"({ url }) {
        if (api.bookmarks?.search && api.bookmarks.getTree) {
            try {
                const inFavorites = favoritesFolderIds(await api.bookmarks.getTree());
                for (const node of await api.bookmarks.search({ url })) {
                    if (node.url === url && inFavorites.has(node.parentId)) await api.bookmarks.remove(node.id);
                }
            } catch (error) {
                console.warn("[Quick Access] couldn't remove the Safari bookmark:", error);
            }
        }
        await setFavorites((await getFavorites()).filter((f) => f.url !== url || !isStoredFavorite(f)));
    },

    async "bookmarks-status"() {
        await bookmarksFileSource.refresh().catch(() => {});
        const safari = await getSafariBookmarks();
        return safari.items
            ? { supported: true, source: safari.source, count: safari.items.length, readingList: safari.items.filter((b) => b.readingList).length }
            : { supported: false, ...safari.failure };
    },

    /** For the settings page: reads the history now and says how it went. */
    async "history-status"() {
        const { items = [], path, code, error } = await historySource.refresh();
        return { count: items.length, path, code, error };
    },

    async "icon-needed"({ host }) {
        return iconNeeded(host);
    },

    async "store-icon"({ host, data, kind }) {
        await storeIcon(host, data, kind);
    },

    // The page couldn't fetch its own icon (CSP, cross-origin): try from here.
    async "fetch-icon"({ host, candidates }) {
        await fetchIcon(host, candidates);
    },

    async "get-icons"({ hosts }) {
        const entries = await api.storage.local.get(hosts.map(iconKey));
        const icons = {};
        for (const host of hosts) {
            const entry = entries[iconKey(host)];
            if (entry?.data) icons[host] = { data: entry.data, kind: entry.kind };
        }
        return icons;
    },

    /** Safari's Start Page backgrounds, with thumbnails, for the settings page. */
    async "background-list"() {
        const reply = await api.runtime.sendNativeMessage("application.id", { type: "backgrounds" });
        if (!reply?.ok) throw new Error(reply?.error ?? "No reply");
        return reply.items;
    },

    /** Saves the new tab page's background: "default", one of Safari's (`id`), or "custom" (`dataUrl`). */
    async "set-background"({ kind, id, dataUrl }) {
        if (kind === "safari") {
            const reply = await api.runtime.sendNativeMessage("application.id", { type: "background", id });
            if (!reply?.ok) throw new Error(reply?.error ?? "No reply");
            dataUrl = reply.dataUrl;
        }
        if (kind === "default" || !dataUrl) await api.storage.local.remove("newTabBackground");
        else await api.storage.local.set({ newTabBackground: { kind, id, dataUrl } });
    },

    /** For the settings page. */
    async "search-engines"() {
        return ENGINES.map(({ id, name, suggest }) => ({ id, name, suggests: Boolean(suggest) }));
    },

    async "open-options"() {
        await api.runtime.openOptionsPage();
    },

    // Sent by content scripts running in iframes: show the palette in the top frame.
    async "toggle-palette"(_msg, sender) {
        if (sender.tab) await api.tabs.sendMessage(sender.tab.id, { type: "toggle-palette" }, { frameId: 0 });
    },
};

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    const handler = handlers[msg?.type];
    if (!handler) return false;
    handler(msg, sender).then(
        (result) => sendResponse({ ok: true, result }),
        (error) => sendResponse({ ok: false, error: String(error?.message ?? error) })
    );
    return true;
});

// Toolbar button: open the palette, for pages that grab ⌘K themselves.
api.action.onClicked.addListener(async (tab) => {
    try {
        await api.tabs.sendMessage(tab.id, { type: "toggle-palette" }, { frameId: 0 });
    } catch {
        // No content script on this page (Start Page, Safari settings, …): nothing to show.
    }
});
