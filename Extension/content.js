(() => {
    "use strict";

    const api = globalThis.browser ?? globalThis.chrome;

    /** Localized text from _locales/<language>/messages.json; {0}, {1}… are replaced by the arguments. */
    const t = (key, ...args) => {
        let message = "";
        try {
            message = api.i18n.getMessage(key);
        } catch {
            // Disconnected from the extension after an update.
        }
        return (message || key).replace(/\{(\d+)\}/g, (_, i) => args[i] ?? "");
    };

    // Loaded by newtab.html (the extension's new tab page) rather than injected into a site:
    // the palette is the page, always open, and Escape clears it instead of closing.
    const NEW_TAB = document.documentElement?.dataset.quickAccess === "newtab"; // no <html> yet at document_start

    const isToggleShortcut = (e) =>
        e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && (e.key?.toLowerCase() === "k" || e.code === "KeyK");

    // In iframes, only forward the shortcut: the palette lives in the top frame.
    if (window.top !== window) {
        window.addEventListener(
            "keydown",
            (e) => {
                if (!isToggleShortcut(e)) return;
                e.preventDefault();
                e.stopImmediatePropagation();
                api.runtime.sendMessage({ type: "toggle-palette" });
            },
            true
        );
        return;
    }

    const MAX_PER_SECTION = 5;
    const MAX_PER_HOST = 2;
    const MAX_SUGGESTIONS = 3;
    const MAX_FAVORITES_WHEN_EMPTY = NEW_TAB ? 12 : 8;
    const MAX_TABS_WHEN_EMPTY = NEW_TAB ? 8 : 50;
    const SUGGEST_DELAY_MS = 120;

    // -----------------------------------------------------------------------
    // Styles (constructable stylesheet: not subject to the page's CSP)
    // -----------------------------------------------------------------------

    const CSS = `
:host { all: initial; }
* { box-sizing: border-box; }

/* ---- Palette ---------------------------------------------------------- */
.root {
    --glass: rgba(255, 255, 255, 0.56);
    --glass-strong: rgba(255, 255, 255, 0.62);
    --fg: rgba(0, 0, 0, 0.88);
    --muted: rgba(0, 0, 0, 0.5);
    --faint: rgba(0, 0, 0, 0.32);
    --rim-hi: rgba(255, 255, 255, 0.95);
    --rim-lo: rgba(255, 255, 255, 0.25);
    --sheen: rgba(255, 255, 255, 0.5);
    --hairline: rgba(0, 0, 0, 0.07);
    --select: rgba(255, 255, 255, 0.6);
    --select-rim: rgba(255, 255, 255, 0.9);
    --chip: rgba(0, 0, 0, 0.06);
    --accent: #0a7aff;
    --shadow: 0 24px 70px rgba(0, 0, 0, 0.22), 0 4px 14px rgba(0, 0, 0, 0.08);

    position: fixed;
    inset: 0;
    display: flex;
    justify-content: center;
    align-items: flex-start;
    padding-top: 16vh;
    font: 14px/1.35 -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
    color: var(--fg);
    -webkit-font-smoothing: antialiased;
    text-align: left;
}
@media (prefers-color-scheme: dark) {
    .root {
        --glass: rgba(28, 28, 32, 0.52);
        --glass-strong: rgba(28, 28, 32, 0.62);
        --fg: rgba(255, 255, 255, 0.94);
        --muted: rgba(255, 255, 255, 0.55);
        --faint: rgba(255, 255, 255, 0.32);
        --rim-hi: rgba(255, 255, 255, 0.45);
        --rim-lo: rgba(255, 255, 255, 0.08);
        --sheen: rgba(255, 255, 255, 0.12);
        --hairline: rgba(255, 255, 255, 0.08);
        --select: rgba(255, 255, 255, 0.13);
        --select-rim: rgba(255, 255, 255, 0.28);
        --chip: rgba(255, 255, 255, 0.1);
        --accent: #3d9bff;
        --shadow: 0 24px 70px rgba(0, 0, 0, 0.5), 0 4px 14px rgba(0, 0, 0, 0.25);
    }
    .scrim { background: radial-gradient(ellipse 80% 60% at 50% 30%, rgba(0, 0, 0, 0.12), rgba(0, 0, 0, 0.3)); }
}

/* New tab page: a bit lower, no dimming (the page itself is the background). */
.root.newtab { padding-top: 22vh; }
.root.newtab .scrim { display: none; }

/* Dimming behind the panel: its own layer, so fading it never touches the glass. */
.scrim {
    position: fixed;
    inset: 0;
    background: radial-gradient(ellipse 80% 60% at 50% 30%, rgba(0, 0, 0, 0.06), rgba(0, 0, 0, 0.14));
}

.stack {
    width: min(660px, calc(100vw - 32px));
    display: flex;
    flex-direction: column;
    gap: 10px;
    position: relative;
}

/* ---- Liquid glass material ------------------------------------------ */
.glass {
    position: relative;
    isolation: isolate;
    background: var(--glass);
    -webkit-backdrop-filter: blur(36px) saturate(1.8) brightness(1.04);
    backdrop-filter: blur(36px) saturate(1.8) brightness(1.04);
    box-shadow: var(--shadow), inset 0 1px 1px var(--sheen), inset 0 -1px 1px rgba(255, 255, 255, 0.06);
}
/* Specular rim: light catching the top-left and bottom-right edges. */
.glass::before {
    content: "";
    position: absolute;
    inset: 0;
    z-index: 2;
    padding: 1px;
    border-radius: inherit;
    background: linear-gradient(150deg, var(--rim-hi), var(--rim-lo) 30%, transparent 55%, var(--rim-lo) 80%, var(--rim-hi));
    -webkit-mask: linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0);
    -webkit-mask-composite: xor;
    mask-composite: exclude;
    pointer-events: none;
}
/* Soft sheen across the top, like light through a lens. */
.glass::after {
    content: "";
    position: absolute;
    inset: 0;
    z-index: -1;
    border-radius: inherit;
    background: radial-gradient(130% 70% at 50% -10%, var(--sheen), transparent 60%);
    pointer-events: none;
}
@media (prefers-reduced-transparency: reduce) {
    .glass { background: var(--glass-strong); -webkit-backdrop-filter: blur(40px); backdrop-filter: blur(40px); }
}

/* ---- Search capsule ------------------------------------------------- */
.search {
    display: flex;
    align-items: center;
    gap: 12px;
    height: 58px;
    padding: 0 22px;
    border-radius: 29px;
    transform-origin: 50% 50%;
}
.search > svg { width: 20px; height: 20px; flex: none; color: var(--muted); }
input {
    flex: 1;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: none;
    outline: none;
    background: transparent;
    color: var(--fg);
    font: 400 22px/1.2 -apple-system, BlinkMacSystemFont, "SF Pro Display", system-ui, sans-serif;
    letter-spacing: -0.01em;
    caret-color: var(--accent);
}
input::placeholder { color: var(--faint); }

/* ---- Results sheet ---------------------------------------------------- */
.sheet { border-radius: 26px; overflow: hidden; transform-origin: 50% 0; }
.sheet[hidden] { display: none; }

.results {
    margin: 0;
    padding: 8px;
    list-style: none;
    max-height: min(430px, 56vh);
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: none;
}
.results::-webkit-scrollbar { display: none; }

.section {
    padding: 10px 12px 4px;
    font-size: 12px;
    font-weight: 600;
    color: var(--muted);
}
.section:first-child { padding-top: 4px; }

.item {
    position: relative;
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 48px;
    padding: 7px 12px;
    border-radius: 18px; /* concentric with the sheet: 26 - 8 */
    cursor: default;
    user-select: none;
    transition: background-color 0.12s ease, box-shadow 0.12s ease;
}
.item.selected {
    background: var(--select);
    box-shadow: inset 0 0.5px 0 var(--select-rim), inset 0 0 0 0.5px var(--hairline), 0 2px 8px rgba(0, 0, 0, 0.06);
}

.icon {
    width: 30px;
    height: 30px;
    flex: none;
    display: grid;
    place-items: center;
    border-radius: 8px;
    overflow: hidden;
    font-size: 13px;
    font-weight: 700;
    color: #fff;
    box-shadow: inset 0 0.5px 0 rgba(255, 255, 255, 0.35), 0 1px 3px rgba(0, 0, 0, 0.12);
}
.icon canvas { width: 100%; height: 100%; display: block; }
.icon.plain { background: #fff; box-shadow: inset 0 0 0 0.5px rgba(0, 0, 0, 0.12), 0 1px 3px rgba(0, 0, 0, 0.1); }
.icon.glyph { color: var(--muted); background: var(--chip); box-shadow: none; }
.icon.glyph svg { width: 16px; height: 16px; }
.item.selected .icon.glyph { color: var(--accent); }

.text { flex: 1; min-width: 0; }
.title, .subtitle { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.title { font-size: 14px; font-weight: 500; }
.subtitle { font-size: 12px; color: var(--muted); margin-top: 1px; }
mark { background: transparent; color: inherit; font-weight: 700; }
.subtitle mark { color: var(--fg); font-weight: 600; }

/* Action hint, only on the selected row: "Switch to tab ↵" */
.badge {
    display: none;
    flex: none;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--muted);
}
.item.selected .badge { display: inline-flex; }
.badge::after {
    content: "↵";
    display: inline-grid;
    place-items: center;
    width: 22px;
    height: 20px;
    border-radius: 7px;
    background: var(--chip);
    font-size: 12px;
}

.error {
    margin: 2px 4px 6px;
    padding: 9px 12px;
    border-radius: 14px;
    background: rgba(255, 59, 48, 0.14);
    color: #d70015;
    font-size: 12.5px;
}
@media (prefers-color-scheme: dark) { .error { color: #ff6961; } }

.footer {
    display: flex;
    gap: 16px;
    padding: 9px 20px 11px;
    border-top: 0.5px solid var(--hairline);
    font-size: 11.5px;
    color: var(--faint);
}
.footer .spacer { flex: 1; }
kbd {
    display: inline-block;
    min-width: 20px;
    padding: 1px 6px;
    margin-right: 4px;
    border-radius: 6px;
    background: var(--chip);
    color: var(--muted);
    font: 500 11px/1.45 -apple-system, BlinkMacSystemFont, system-ui, sans-serif;
    text-align: center;
}

`;

    // -----------------------------------------------------------------------
    // Motion (Spotlight-like): springs as CSS linear() easings, transform + opacity only
    // -----------------------------------------------------------------------

    // Damping 0.72, response 0.38 s: a quick pop with a hint of overshoot (search bar).
    const SPRING_POP =
        "linear(0, 0.016, 0.0584, 0.1196, 0.1933, 0.2744, 0.3585, 0.4424, 0.5235, 0.6001, 0.6708, 0.7349, 0.792, 0.842, 0.885, 0.9213, 0.9515, 0.976, 0.9955, 1.0105, 1.0216, 1.0295, 1.0346, 1.0374, 1.0384, 1.038, 1.0365, 1.0343, 1.0315, 1.0284, 1.0252, 1.022, 1.0188, 1.0159, 1.0131, 1.0106, 1.0084, 1.0064, 1.0047, 1.0032, 1)";
    // Damping 0.82, response 0.32 s: settles almost without overshoot (results dropping in).
    const SPRING_SOFT =
        "linear(0, 0.0182, 0.0652, 0.1313, 0.2087, 0.2917, 0.3757, 0.4576, 0.5352, 0.607, 0.6721, 0.7302, 0.7813, 0.8255, 0.8633, 0.8952, 0.9217, 0.9434, 0.961, 0.975, 0.9859, 0.9942, 1.0004, 1.0048, 1.0078, 1.0097, 1.0107, 1.0111, 1.011, 1.0105, 1.0098, 1.009, 1.0081, 1.0071, 1.0062, 1.0053, 1.0045, 1.0038, 1.0031, 1.0025, 1)";
    const EASE_OUT = "cubic-bezier(0.16, 1, 0.3, 1)";
    const EASE_IN = "cubic-bezier(0.4, 0, 1, 1)";
    const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

    // -----------------------------------------------------------------------
    // Small DOM helpers (no innerHTML: some pages enforce Trusted Types)
    // -----------------------------------------------------------------------

    function el(tag, props = {}, ...children) {
        const node = document.createElement(tag);
        for (const [key, value] of Object.entries(props)) {
            if (key === "class") node.className = value;
            else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
            else node.setAttribute(key, value);
        }
        for (const child of children) if (child != null) node.append(child);
        return node;
    }

    const SVG_NS = "http://www.w3.org/2000/svg";
    const ICON_PATHS = {
        search: "M10.5 3a7.5 7.5 0 0 1 5.92 12.1l4.24 4.24-1.41 1.41-4.24-4.24A7.5 7.5 0 1 1 10.5 3Zm0 2a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11Z",
        globe: "M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm2.9 11H9.1c.2 3 1.4 5.6 2.9 6.9 1.5-1.3 2.7-3.9 2.9-6.9Zm5 0h-3c-.1 2.4-.8 4.6-1.8 6.3A8 8 0 0 0 19.9 13Zm-12.8 0h-3a8 8 0 0 0 4.8 6.3c-1-1.7-1.7-3.9-1.8-6.3Zm1.8-8.3A8 8 0 0 0 4.1 11h3c.1-2.4.8-4.6 1.8-6.3ZM12 4.1c-1.5 1.3-2.7 3.9-2.9 6.9h5.8c-.2-3-1.4-5.6-2.9-6.9Zm3.1.6c1 1.7 1.7 3.9 1.8 6.3h3a8 8 0 0 0-4.8-6.3Z",
        star: "M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8L12 2.5Z",
        starOff: "M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6-4.9-4.6 6.6-.8L12 2.5Zm0 4.7-1.6 3.4-3.7.4 2.7 2.6-.7 3.7 3.3-1.8 3.3 1.8-.7-3.7 2.7-2.6-3.7-.4L12 7.2Z",
        gear: "M13.7 2l.5 2.6c.6.2 1.2.5 1.7.9l2.5-.9 1.7 3-2 1.7a7 7 0 0 1 0 2l2 1.7-1.7 3-2.5-.9c-.5.4-1.1.7-1.7.9l-.5 2.6h-3.4l-.5-2.6c-.6-.2-1.2-.5-1.7-.9l-2.5.9-1.7-3 2-1.7a7 7 0 0 1 0-2l-2-1.7 1.7-3 2.5.9c.5-.4 1.1-.7 1.7-.9l.5-2.6h3.4ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
    };

    function svgIcon(name) {
        const svg = document.createElementNS(SVG_NS, "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("fill", "currentColor");
        const path = document.createElementNS(SVG_NS, "path");
        path.setAttribute("d", ICON_PATHS[name]);
        path.setAttribute("fill-rule", "evenodd");
        svg.append(path);
        return svg;
    }

    function hostnameOf(url) {
        try {
            return new URL(url).hostname.replace(/^www\./, "");
        } catch {
            return "";
        }
    }

    function prettyUrl(url) {
        return url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
    }

    function letterIcon(url, title) {
        const host = hostnameOf(url) || title || "?";
        let hash = 0;
        for (const char of host) hash = (hash * 31 + char.charCodeAt(0)) | 0;
        const hue = Math.abs(hash) % 360;
        return el("span", { class: "icon", style: `background: hsl(${hue} 55% 48%)` }, (host[0] || "?").toUpperCase());
    }

    // Icons learned from visited sites, decoded once per page. null = none known (yet).
    const iconCache = new Map();
    let iconWaiters = new Map(); // host -> letter placeholders to swap once the icon is loaded

    function knownIcon({ bitmap, kind }) {
        const canvas = el("canvas", { width: "44", height: "44" });
        const ctx = canvas.getContext("2d");
        if (kind === "touch") ctx.drawImage(bitmap, 0, 0, 44, 44);
        else ctx.drawImage(bitmap, 6, 6, 32, 32);
        return el("span", { class: `icon ${kind === "touch" ? "tile" : "plain"}` }, canvas);
    }

    function siteIcon(url, title) {
        const host = hostnameOf(url);
        const known = iconCache.get(host);
        if (known) return knownIcon(known);
        const placeholder = letterIcon(url, title);
        if (host && !iconCache.has(host)) {
            if (!iconWaiters.has(host)) iconWaiters.set(host, []);
            iconWaiters.get(host).push(placeholder);
        }
        return placeholder;
    }

    /** Fetches the icons of the sites just rendered and swaps them in place of the letters. */
    async function loadIcons() {
        const waiting = iconWaiters;
        iconWaiters = new Map();
        const hosts = [...waiting.keys()];
        if (!hosts.length) return;
        for (const host of hosts) iconCache.set(host, null);

        let icons;
        try {
            icons = await send({ type: "get-icons", hosts });
        } catch {
            return;
        }
        await Promise.all(
            Object.entries(icons).map(async ([host, { data, kind }]) => {
                try {
                    // Decode from bytes into a canvas: unlike an <img>, this isn't subject to the page's CSP.
                    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
                    const entry = { bitmap: await createImageBitmap(new Blob([bytes], { type: "image/png" })), kind };
                    iconCache.set(host, entry);
                    for (const placeholder of waiting.get(host)) {
                        if (placeholder.isConnected) placeholder.replaceWith(knownIcon(entry));
                    }
                } catch {
                    // Corrupt entry: keep the letter.
                }
            })
        );
    }

    const glyphIcon = (name) => el("span", { class: "icon glyph" }, svgIcon(name));

    // -----------------------------------------------------------------------
    // Matching
    // -----------------------------------------------------------------------

    const SEPARATOR = /[\s\-_./:|·—–()[\]#?=&@,]/;

    /** Index of `token` in `text` where it starts a word, or -1 ("hub" doesn't match "github"). */
    function wordStartIndex(text, token) {
        for (let i = text.indexOf(token); i >= 0; i = text.indexOf(token, i + 1)) {
            if (i === 0 || SEPARATOR.test(text[i - 1])) return i;
        }
        return -1;
    }

    function parseUrl(url) {
        try {
            const u = new URL(url);
            return { origin: u.origin, host: u.hostname.replace(/^www\./, "").toLowerCase(), path: (u.pathname + u.search).toLowerCase() };
        } catch {
            return { origin: "", host: "", path: url.toLowerCase() };
        }
    }

    /**
     * Every token must start a word in the title, the domain or the path.
     * Title matches weigh most, then the domain, then the path. Returns null when it doesn't match.
     */
    // Parsed once per entry: history can hold thousands, matched on every keystroke.
    const parsed = new WeakMap();
    function parsedEntry(entry) {
        let p = parsed.get(entry);
        if (!p) parsed.set(entry, (p = { title: entry.title.toLowerCase(), ...parseUrl(entry.url) }));
        return p;
    }

    /** History entries you visit often or recently rank higher (a few points, less than a title match). */
    function frecency(entry) {
        if (!entry.visits) return 0;
        const age = Date.now() - (entry.last ?? 0);
        const recency = age < 86400e3 ? 4 : age < 7 * 86400e3 ? 2 : age < 30 * 86400e3 ? 1 : 0;
        return Math.min(8, Math.log2(1 + entry.visits) * 1.5) + recency;
    }

    function match(tokens, entry) {
        const { title, host, path } = parsedEntry(entry);
        let score = 0;
        let viaHost = false;
        for (const token of tokens) {
            const ti = wordStartIndex(title, token);
            const hi = wordStartIndex(host, token);
            if (ti < 0 && hi < 0 && wordStartIndex(path, token) < 0) return null;
            if (ti === 0) score += 30;
            else if (ti > 0) score += 20;
            else score += hi === 0 ? 14 : hi > 0 ? 9 : 4;
            if (hi >= 0) viaHost = true;
        }
        if (title === tokens.join(" ")) score += 20;
        score -= Math.min(6, title.length / 20); // shorter, more specific titles first
        score += frecency(entry);
        return { entry, score, host, viaHost };
    }

    /** Best matches first, with at most MAX_PER_HOST results per site when the query matches its domain. */
    function rank(entries, tokens, limit, excludeUrls) {
        const perHost = new Map();
        const ranked = [];
        const matches = entries
            .map((entry) => match(tokens, entry))
            .filter(Boolean)
            .sort((a, b) => b.score - a.score);
        for (const m of matches) {
            if (ranked.length >= limit) break;
            if (excludeUrls.has(m.entry.url)) continue;
            if (m.viaHost) {
                const count = perHost.get(m.host) ?? 0;
                if (count >= MAX_PER_HOST) continue;
                perHost.set(m.host, count + 1);
            }
            ranked.push(m.entry);
        }
        return ranked;
    }

    /**
     * "git" → https://github.com/ when a tab, bookmark or visited page lives on a domain starting with it.
     * The site you use most wins (an open tab or a bookmark counts as 5 visits), then the shortest domain.
     * Its title is the one of its home page, from a bookmark, a tab or history, when one is known.
     */
    function siteShortcut(query) {
        if (query.length < 2 || /\s/.test(query)) return null;
        const sites = new Map();
        const add = (entry, weight) => {
            const { origin, host } = parsedEntry(entry);
            if (!origin.startsWith("http") || !host.startsWith(query)) return;
            const site = sites.get(host) ?? { host, url: `${origin}/`, weight: 0, title: "" };
            site.weight += weight;
            const title = entry.title?.trim();
            if (!site.title && title && entry.url.replace(/\/$/, "") === origin && !/^https?:\/\//i.test(title)) site.title = title;
            sites.set(host, site);
        };
        for (const entry of data.favorites) add(entry, 5);
        for (const entry of data.tabs) add(entry, 5);
        for (const entry of data.history ?? []) add(entry, entry.visits || 1);
        let best = null;
        for (const site of sites.values()) {
            if (!best || site.weight > best.weight || (site.weight === best.weight && site.host.length < best.host.length)) best = site;
        }
        return best;
    }

    function highlight(text, tokens) {
        const fragment = document.createDocumentFragment();
        if (!tokens.length) {
            fragment.append(text);
            return fragment;
        }
        const lower = text.toLowerCase();
        const marked = new Array(text.length).fill(false);
        for (const token of tokens) {
            let from = 0;
            let index;
            while (token && (index = lower.indexOf(token, from)) >= 0) {
                marked.fill(true, index, index + token.length);
                from = index + token.length;
            }
        }
        let start = 0;
        for (let i = 1; i <= text.length; i++) {
            if (i === text.length || marked[i] !== marked[start]) {
                const chunk = text.slice(start, i);
                fragment.append(marked[start] ? el("mark", {}, chunk) : chunk);
                start = i;
            }
        }
        return fragment;
    }

    function asUrl(query) {
        const q = query.trim();
        if (!q || /\s/.test(q)) return null;
        if (/^https?:\/\/\S+$/i.test(q)) return q;
        if (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?(\/\S*)?$/i.test(q)) return `http://${q}`;
        if (/^[\w-]+(\.[\w-]+)*\.[a-z]{2,}(:\d+)?([/?#]\S*)?$/i.test(q)) return `https://${q}`;
        return null;
    }

    // -----------------------------------------------------------------------
    // Messaging
    // -----------------------------------------------------------------------

    /** False once the extension is updated or reinstalled under an already-open page. */
    function extensionAlive() {
        try {
            return Boolean(api.runtime?.id);
        } catch {
            return false;
        }
    }

    // Read now: once the extension is updated under this page, its messages can't be looked up anymore.
    const RELOAD_HINT = t("reloadHint");

    async function send(msg) {
        if (!extensionAlive()) throw new Error(RELOAD_HINT);
        const response = await api.runtime.sendMessage(msg);
        if (!response?.ok) throw new Error(response?.error ?? t("errorNoResponse"));
        return response.result;
    }

    // -----------------------------------------------------------------------
    // Palette
    // -----------------------------------------------------------------------

    let host = null;
    let input, results, sheet, searchBar, scrim;
    let closing = null; // token of the running close animation
    let errorMessage = "";
    let isOpen = false;
    let data = { tabs: [], favorites: [], history: [], settings: {} };
    let suggestions = [];
    let suggestionsFor = "";
    let suggestTimer = 0;
    let suggestSeq = 0;
    let items = [];
    let selected = 0;
    let previousFocus = null;
    // The page's address, shown selected when the palette opens. Until it's changed, it counts as an empty query.
    let prefill = "";
    const queryText = () => (input.value === prefill ? "" : input.value).trim();

    function build() {
        host = document.createElement("quick-access-palette");
        for (const [prop, value] of [
            ["all", "initial"],
            ["position", "fixed"],
            ["inset", "0"],
            ["z-index", "2147483647"],
            ["display", "block"],
        ]) {
            host.style.setProperty(prop, value, "important");
        }

        const shadow = host.attachShadow({ mode: "closed" });
        try {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync(CSS);
            shadow.adoptedStyleSheets = [sheet];
        } catch {
            shadow.append(el("style", {}, CSS));
        }

        input = el("input", {
            type: "text",
            placeholder: t("searchPlaceholder"),
            spellcheck: "false",
            autocomplete: "off",
            autocapitalize: "off",
            "aria-label": "Quick Access",
            oninput: onInput,
        });
        results = el("ul", { class: "results", role: "listbox" });

        const footer = el(
            "div",
            { class: "footer" },
            el("span", {}, el("kbd", {}, "↑↓"), t("footerNavigate")),
            el("span", {}, el("kbd", {}, "↵"), t("footerOpen")),
            el("span", {}, el("kbd", {}, "⌘⌥↵"), t("footerNewTab")),
            el("span", { class: "spacer" }),
            el("span", {}, el("kbd", {}, "esc"), t(NEW_TAB ? "footerClear" : "footerClose"))
        );

        sheet = el("div", { class: "sheet glass" }, results, footer);
        const panel = el(
            "div",
            { class: "stack", role: "dialog", "aria-modal": "true" },
            (searchBar = el("div", { class: "search glass" }, svgIcon("search"), input)),
            sheet
        );

        scrim = el("div", { class: "scrim" });
        const root = el("div", { class: NEW_TAB ? "root newtab" : "root" }, scrim, panel);
        root.addEventListener("mousedown", (e) => {
            if (panel.contains(e.target)) return;
            e.preventDefault();
            // On the new tab page there's nothing underneath to go back to: keep typing.
            if (NEW_TAB) input.focus();
            else close();
        });
        // Keep the page underneath from scrolling.
        root.addEventListener("wheel", (e) => {
            if (!results.contains(e.target)) e.preventDefault();
        }, { passive: false });

        shadow.append(root);
    }

    function stopAnimations() {
        for (const node of [scrim, searchBar, sheet]) for (const animation of node.getAnimations()) animation.cancel();
    }

    /** Shows the overlay (or takes it back from a running close animation). */
    function present() {
        closing = null;
        stopAnimations();
        isOpen = true;
        host.style.setProperty("pointer-events", "auto", "important");
        document.documentElement.append(host);
        input.focus();

        // Each glass layer animates its own opacity: fading a parent would switch its backdrop blur off mid-animation.
        scrim.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: "ease-out" });
        searchBar.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 130, easing: "ease-out" });
        if (!reducedMotion()) {
            searchBar.animate([{ transform: "scale(0.9)" }, { transform: "scale(1)" }], { duration: 450, easing: SPRING_POP });
        }
    }

    /** Results drop in from under the search bar. */
    function revealSheet() {
        sheet.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: EASE_OUT });
        if (!reducedMotion()) {
            sheet.animate([{ transform: "translateY(-12px) scale(0.96)" }, { transform: "none" }], { duration: 410, easing: SPRING_SOFT });
        }
    }

    async function open() {
        if (isOpen) return;
        if (!host) build();
        previousFocus = document.activeElement;
        errorMessage = "";
        for (const [host, entry] of iconCache) if (!entry) iconCache.delete(host);
        // Like the address bar after ⌘L: type to replace it, or edit it and press ↵ to open the edited address.
        prefill = NEW_TAB ? "" : location.href;
        input.value = prefill;
        suggestions = [];
        suggestionsFor = "";
        selected = 0;
        sheet.hidden = true;
        present();
        input.select();

        // Draw the results once, when they're known, so nothing re-lays out mid-animation.
        try {
            data = await send({ type: "get-data" });
            // Other new tab pages aren't worth switching to.
            if (NEW_TAB) data.tabs = data.tabs.filter((tab) => !tab.url.startsWith(location.origin));
        } catch (error) {
            console.warn("[Quick Access]", error);
            if (!extensionAlive()) errorMessage = RELOAD_HINT;
        }
        if (isOpen) render();
    }

    function close() {
        if (NEW_TAB) {
            // The new tab page can't close: start over instead.
            input.value = "";
            onInput();
            return;
        }
        if (!isOpen) return;
        isOpen = false;
        clearTimeout(suggestTimer);
        if (previousFocus?.isConnected) previousFocus.focus?.({ preventScroll: true });
        previousFocus = null;

        // Quick fade with a slight shrink, then remove. Clicks go to the page right away.
        host.style.setProperty("pointer-events", "none", "important");
        stopAnimations();
        const fast = { duration: reducedMotion() ? 100 : 150, easing: EASE_IN, fill: "forwards" };
        const shrink = (scale) => (reducedMotion() ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 1, transform: "none" }, { opacity: 0, transform: `scale(${scale})` }]);
        const animations = [
            scrim.animate([{ opacity: 1 }, { opacity: 0 }], { ...fast, duration: 180 }),
            searchBar.animate(shrink(0.96), fast),
        ];
        if (!sheet.hidden) animations.push(sheet.animate(shrink(0.97), fast));

        const token = (closing = {});
        Promise.all(animations.map((a) => a.finished))
            .catch(() => {})
            .then(() => {
                if (closing !== token) return; // reopened meanwhile
                closing = null;
                host.remove();
                stopAnimations();
            });
    }

    const toggle = () => (isOpen ? close() : open());

    function onInput() {
        errorMessage = extensionAlive() ? "" : RELOAD_HINT;
        selected = 0;
        render();
        clearTimeout(suggestTimer);
        const query = queryText();
        if (!query || asUrl(query) || data.settings?.suggestions === false) {
            suggestions = [];
            suggestionsFor = "";
            return;
        }
        const seq = ++suggestSeq;
        suggestTimer = setTimeout(async () => {
            try {
                const list = await send({ type: "suggest", query });
                if (seq !== suggestSeq || !isOpen) return;
                suggestions = list;
                suggestionsFor = query;
                render();
            } catch {
                // Offline or blocked: keep the plain web search.
            }
        }, SUGGEST_DELAY_MS);
    }

    // -----------------------------------------------------------------------
    // Results
    // -----------------------------------------------------------------------

    function buildSections(query) {
        const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
        const sections = [];
        const pageUrl = location.href;
        // Only Safari's Favorites (or the extension's own) count: a bookmark in another folder isn't one.
        const favorite = data.favorites.find((f) => f.url === pageUrl && f.inFavorites);
        // On the new tab page: favorites first, like Safari's Start Page, then recent tabs.
        const emptyOrder = NEW_TAB ? ["favorites", "tabs"] : ["tabs", "favorites"];

        const tabItem = (tab) => ({
            icon: siteIcon(tab.url, tab.title),
            title: tab.title,
            subtitle: prettyUrl(tab.url),
            badge: t("badgeSwitchToTab"),
            run: (newTab) => (newTab ? openUrl(tab.url, true) : switchTab(tab)),
        });
        const bookmarkItem = (fav) => ({
            icon: siteIcon(fav.url, fav.title),
            title: fav.title,
            subtitle: prettyUrl(fav.url),
            badge: t(fav.readingList ? "badgeReadingList" : "badgeBookmark"),
            run: (newTab) => openUrl(fav.url, newTab),
        });
        const historyItem = (page) => ({
            icon: siteIcon(page.url, page.title),
            title: page.title,
            subtitle: prettyUrl(page.url),
            badge: t("badgeHistory"),
            run: (newTab) => openUrl(page.url, newTab),
        });

        if (!tokens.length) {
            for (const kind of emptyOrder) {
                if (kind === "tabs") {
                    const tabs = data.tabs.slice(0, MAX_TABS_WHEN_EMPTY);
                    if (tabs.length) sections.push({ title: t("sectionOpenTabs"), items: tabs.map(tabItem) });
                } else {
                    // Favorites only (not the whole bookmarks menu or Reading List) when there are some.
                    const inBar = data.favorites.filter((f) => f.inFavorites);
                    const favorites = (inBar.length ? inBar : data.favorites).slice(0, MAX_FAVORITES_WHEN_EMPTY);
                    if (favorites.length) sections.push({ title: t("sectionFavorites"), items: favorites.map(bookmarkItem) });
                }
            }
        } else {
            const q = tokens.join(" ");
            const shown = new Set();

            // 1. Top hit: a URL you typed, a site you know, or a title starting with your query.
            let topHit = null;
            const url = asUrl(query);
            const site = url ? null : siteShortcut(q);
            if (url) {
                topHit = { icon: glyphIcon("globe"), title: t("openUrl", prettyUrl(url)), subtitle: url, badge: t("badgeUrl"), run: (newTab) => openUrl(url, newTab) };
            } else if (site) {
                topHit = { icon: siteIcon(site.url, site.host), title: site.title || site.host, subtitle: site.title ? prettyUrl(site.url) : site.url, badge: t("badgeOpenSite"), run: (newTab) => openUrl(site.url, newTab) };
                shown.add(site.url);
            } else {
                const [tab] = rank(data.tabs, tokens, 1, shown);
                const [fav] = rank(data.favorites, tokens, 1, shown);
                const [page] = rank(data.history, tokens, 1, shown);
                const best = [
                    tab && { entry: tab, item: tabItem(tab) },
                    fav && { entry: fav, item: bookmarkItem(fav) },
                    page && { entry: page, item: historyItem(page) },
                ]
                    .find((c) => {
                        if (!c) return false;
                        const title = c.entry.title.toLowerCase();
                        // One word: the title must start with it. Several words: each must start a word of the title.
                        return title.startsWith(q) || (tokens.length > 1 && tokens.every((t) => wordStartIndex(title, t) >= 0));
                    });
                if (best) {
                    topHit = best.item;
                    shown.add(best.entry.url);
                }
            }
            if (topHit) sections.push({ title: t("sectionTopHit"), items: [topHit] });

            // 2. The search engine, right after the top hit.
            const engine = data.engine ?? { name: "Google", url: "https://www.google.com/search?q=%s" };
            const seen = new Set();
            const searches = [query, ...(suggestionsFor === query ? suggestions : [])]
                .filter((s) => !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()))
                .slice(0, 1 + MAX_SUGGESTIONS);
            sections.push({
                title: engine.name,
                items: searches.map((s, i) => ({
                    icon: glyphIcon("search"),
                    title: s,
                    highlightTokens: i === 0 ? [] : tokens,
                    badge: i === 0 ? t("badgeSearchEngine", engine.name) : "",
                    run: (newTab) => openUrl(engine.url.replace("%s", encodeURIComponent(s)), newTab),
                })),
            });

            // 3. Tabs and bookmarks, a few per site.
            const tabs = rank(data.tabs, tokens, MAX_PER_SECTION, shown);
            if (tabs.length) sections.push({ title: t("sectionOpenTabs"), items: tabs.map(tabItem) });
            const favorites = rank(data.favorites, tokens, MAX_PER_SECTION, shown);
            if (favorites.length) sections.push({ title: t("sectionBookmarks"), items: favorites.map(bookmarkItem) });

            // 4. History: pages you visited that aren't already an open tab or a bookmark.
            if (data.history?.length) {
                const known = new Set([...shown, ...data.tabs.map((t) => t.url), ...data.favorites.map((f) => f.url)]);
                const pages = rank(data.history, tokens, MAX_PER_SECTION, known);
                if (pages.length) sections.push({ title: t("sectionHistory"), items: pages.map(historyItem) });
            }
        }

        const actions = [
            // Nothing to add to favorites on the new tab page itself. A favorite read from Safari's Bookmarks.plist
            // can't be removed from here (only through the bookmarks API), so there's no action for it.
            NEW_TAB || favorite?.locked
                ? null
                : favorite
                    ? { icon: glyphIcon("starOff"), title: t("actionRemoveFavorite"), run: () => toggleFavorite(false) }
                    : { icon: glyphIcon("star"), title: t("actionAddFavorite"), run: () => toggleFavorite(true) },
            { icon: glyphIcon("gear"), title: t("actionSettings"), run: () => send({ type: "open-options" }).then(close) },
        ].filter(Boolean);
        const matchingActions = tokens.length
            ? actions.filter((a) => tokens.every((t) => a.title.toLowerCase().includes(t)))
            : actions;
        if (matchingActions.length) sections.push({ title: t("sectionActions"), items: matchingActions });

        return { sections, tokens };
    }

    function render() {
        if (!results) return;
        const query = queryText();
        const { sections, tokens } = buildSections(query);

        items = [];
        results.replaceChildren();
        if (errorMessage) results.append(el("li", { class: "error", role: "alert" }, errorMessage));
        for (const [sectionIndex, section] of sections.entries()) {
            if (section.title) results.append(el("li", { class: "section", role: "presentation" }, section.title));
            for (const item of section.items) {
                const index = items.length;
                const node = el(
                    "li",
                    {
                        class: "item",
                        role: "option",
                        onmousemove: () => select(index, false),
                        onmousedown: (e) => e.preventDefault(),
                        onclick: (e) => activate(index, e.metaKey),
                    },
                    item.icon,
                    el(
                        "div",
                        { class: "text" },
                        el("div", { class: "title" }, highlight(item.title, item.highlightTokens ?? tokens)),
                        item.subtitle ? el("div", { class: "subtitle" }, highlight(item.subtitle, item.highlightTokens ?? tokens)) : null
                    ),
                    item.badge ? el("span", { class: "badge" }, item.badge) : null
                );
                items.push({ ...item, node, section: sectionIndex });
                results.append(node);
            }
        }
        const showSheet = items.length > 0 || Boolean(errorMessage);
        if (showSheet && sheet.hidden && isOpen) {
            sheet.hidden = false;
            revealSheet();
        } else {
            sheet.hidden = !showSheet;
        }
        select(Math.min(selected, items.length - 1), true);
        loadIcons();
    }

    /** ⌘↓: first result of the next section. ⌘↑: start of this section, or of the previous one. Both wrap. */
    function jumpSection(direction) {
        if (!items.length) return;
        const firsts = items.flatMap((item, index) => (index === 0 || items[index - 1].section !== item.section ? [index] : []));
        const current = firsts.findLastIndex((index) => index <= selected);
        let target;
        if (direction > 0) target = firsts[(current + 1) % firsts.length];
        else target = selected > firsts[current] ? firsts[current] : firsts[(current - 1 + firsts.length) % firsts.length];
        select(target, true);
    }

    function select(index, scroll) {
        if (!Number.isInteger(index) || index < 0 || index >= items.length) return;
        items[selected]?.node.classList.remove("selected");
        items[selected]?.node.setAttribute("aria-selected", "false");
        selected = index;
        items[selected].node.classList.add("selected");
        items[selected].node.setAttribute("aria-selected", "true");
        if (scroll) items[selected].node.scrollIntoView({ block: "nearest" });
    }

    async function activate(index, newTab) {
        const item = items[index];
        if (!item) return;
        try {
            await item.run(newTab);
        } catch (error) {
            console.warn("[Quick Access]", error);
            showError(t(newTab ? "errorOpenNewTab" : "errorOpen", error?.message ?? error));
        }
    }

    /** Re-opens the palette if needed and shows the error above the results. */
    function showError(message) {
        if (!isOpen) present();
        errorMessage = message;
        render();
    }

    // -----------------------------------------------------------------------
    // Actions
    // -----------------------------------------------------------------------

    async function openUrl(url, newTab) {
        if (NEW_TAB && !newTab) {
            // This tab becomes the page, and Back returns to the new tab page.
            location.assign(url);
            return;
        }
        if (!extensionAlive()) {
            // Disconnected from the extension: open it the way the page itself would (still inside the key press).
            close();
            if (newTab) window.open(url, "_blank", "noopener");
            else location.assign(url);
            return;
        }
        await send({ type: "open", url, newTab });
        close();
    }

    async function switchTab(tab) {
        await send({ type: "switch-tab", tabId: tab.id, windowId: tab.windowId });
        if (NEW_TAB && api.tabs?.getCurrent) {
            // Switching away from a new tab leaves it empty: close it, like Safari's Tab Overview does.
            const current = await api.tabs.getCurrent();
            if (current?.id !== undefined) await api.tabs.remove(current.id);
            return;
        }
        close();
    }

    async function toggleFavorite(add) {
        const url = location.href;
        await send(add ? { type: "add-favorite", url, title: document.title } : { type: "remove-favorite", url });
        data = await send({ type: "get-data" });
        input.value = "";
        selected = 0;
        render();
    }

    // -----------------------------------------------------------------------
    // Learning this site's icon (once per site, refreshed every two weeks)
    // -----------------------------------------------------------------------

    function iconCandidates() {
        const links = [...document.querySelectorAll("link[rel][href]")];
        const size = (link) => Math.max(0, ...[...(link.sizes ?? [])].map((s) => parseInt(s, 10) || 0));
        const bySize = (a, b) => size(b) - size(a);
        const isSvg = (link) => link.type === "image/svg+xml" || /\.svg([?#]|$)/i.test(link.href);
        const touch = links.filter((l) => /apple-touch-icon/i.test(l.rel)).sort(bySize);
        const icons = links.filter((l) => /(^|\s)icon(\s|$)/i.test(l.rel) && !isSvg(l)).sort(bySize);
        const candidates = [
            ...touch.map((l) => ({ url: l.href, kind: "touch", declared: true })),
            ...icons.map((l) => ({ url: l.href, kind: "favicon", declared: true })),
            { url: `${location.origin}/apple-touch-icon.png`, kind: "touch" },
            { url: `${location.origin}/favicon.ico`, kind: "favicon" },
        ];
        const seen = new Set();
        return candidates.filter((c) => /^https?:/.test(c.url) && !seen.has(c.url) && seen.add(c.url));
    }

    async function learnSiteIcon() {
        if (!/^https?:$/.test(location.protocol)) return;
        const host = hostnameOf(location.href);
        if (!host || !(await send({ type: "icon-needed", host }))) return;

        const candidates = iconCandidates();
        // Icons the page declares on its own origin: fetch them from here, like the page would.
        for (const { url, kind, declared } of candidates) {
            if (!declared || new URL(url).origin !== location.origin) continue;
            try {
                const response = await fetch(url, { credentials: "omit" });
                const data = response.ok ? await rasterizeIcon(await response.blob()) : null;
                if (data) return send({ type: "store-icon", host, data, kind });
            } catch {
                // Blocked by the page's CSP, or not decodable: let the extension try.
            }
        }
        // Cross-origin icons and guessed locations: fetched by the extension, so 404s don't land in the page's console.
        await send({ type: "fetch-icon", host, candidates });
    }

    // -----------------------------------------------------------------------
    // Keyboard
    // -----------------------------------------------------------------------

    function onKeyDown(e) {
        if (isToggleShortcut(e)) {
            e.preventDefault();
            e.stopImmediatePropagation();
            if (NEW_TAB) input.select();
            else toggle();
            return;
        }
        if (!isOpen) return;

        // While the palette is open, the page never sees the keyboard.
        e.stopImmediatePropagation();
        if (!e.composedPath().includes(host)) input.focus();
        if (e.isComposing) return;

        const ctrlOnly = e.ctrlKey && !e.metaKey && !e.altKey;
        if (e.key === "Escape") {
            e.preventDefault();
            close();
        } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && e.metaKey) {
            // ⌘↓ / ⌘↑: from section to section, like Spotlight.
            e.preventDefault();
            jumpSection(e.key === "ArrowDown" ? 1 : -1);
        } else if (e.key === "ArrowDown" || (ctrlOnly && e.key === "n") || (e.key === "Tab" && !e.shiftKey)) {
            e.preventDefault();
            // No results yet (get-data still loading): nothing to move to.
            if (items.length) select((selected + 1) % items.length, true);
        } else if (e.key === "ArrowUp" || (ctrlOnly && e.key === "p") || (e.key === "Tab" && e.shiftKey)) {
            e.preventDefault();
            if (items.length) select((selected - 1 + items.length) % items.length, true);
        } else if (e.key === "Enter") {
            // ⌘⌥↵: new tab (chosen because StopTheMadness swallows ⌘↵ on some sites).
            e.preventDefault();
            activate(selected, e.metaKey && e.altKey);
        }
    }

    function swallow(e) {
        if (isOpen) e.stopImmediatePropagation();
    }

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", swallow, true);
    window.addEventListener("keypress", swallow, true);
    window.addEventListener("pagehide", close);
    window.addEventListener("load", () => setTimeout(() => learnSiteIcon().catch(() => {}), 2000), { once: true });

    api.runtime.onMessage.addListener((msg) => {
        if (msg?.type === "toggle-palette" && !NEW_TAB) toggle();
    });

    if (NEW_TAB) {
        document.title = t("newTabTitle");
        open();
        input.autofocus = true;

        // Whenever Safari hands this page the keyboard, put it in the search field.
        const focusSearch = () => {
            if (document.activeElement !== host) input.focus();
        };
        const proxy = document.getElementById("autofocus");
        proxy?.addEventListener("focus", focusSearch);
        // Letters typed before the search field had focus, including before this script ran.
        const takeProxyText = () => {
            if (!proxy?.value) return;
            input.value += proxy.value;
            proxy.value = "";
            input.focus();
            onInput();
        };
        proxy?.addEventListener("input", takeProxyText);
        addEventListener("focus", focusSearch);
        addEventListener("pageshow", focusSearch);
        document.addEventListener("visibilitychange", () => {
            if (!document.hidden) focusSearch();
        });
        takeProxyText();
        focusSearch();
    }
})();
