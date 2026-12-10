// The new tab page's wallpaper: the background chosen in the settings (stored by background.js
// or options.js as a data URL), or the default gradient. Updates live when the setting changes.
(() => {
    const api = globalThis.browser ?? globalThis.chrome;
    const root = document.documentElement;

    function apply(background) {
        const url = background?.dataUrl;
        root.classList.toggle("photo", Boolean(url));
        root.classList.toggle("default", !url);
        root.style.backgroundImage = url ? `url("${url}")` : "";
    }

    api.storage.local.get("newTabBackground").then(({ newTabBackground }) => apply(newTabBackground), () => apply(null));
    api.storage.onChanged.addListener((changes, area) => {
        if (area === "local" && changes.newTabBackground) apply(changes.newTabBackground.newValue);
    });
})();
