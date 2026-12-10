// Shared by background.js (importScripts), content.js (loaded first by the manifest and newtab.html)
// and options.js (options.html). Plain globals, no side effects.

/**
 * Safari's Favorites folder, by its title in the languages Safari ships in ("Favourites" in British English),
 * plus Chrome's bookmarks bar. The bookmarks API path also recognizes the folder without its title.
 */
const FAVORITES_FOLDER =
    /^(favorites|favourites|favoris|favoriten|preferiti|favoritos|favorieten|favoriter|favoritter|suosikit|ulubione|oblíbené|obľúbené|kedvencek|favorite|favoriler|αγαπημένα|избранное|обране|お気に入り|个人收藏|個人收藏|즐겨찾기|รายการโปรด|mục ưa thích|favorites bar|bookmarks bar|bookmarksbar)$/i;

/** A valid custom search URL: http(s) with a %s placeholder. */
const isSearchUrl = (url) => /^https?:\/\/\S+$/i.test(url ?? "") && url.includes("%s");

/** Site icons are stored as square PNGs of this size. */
const ICON_SIZE = 64;

/** Decodes any image the browser understands and re-encodes it as a small square PNG (base64), or null. */
async function rasterizeIcon(blob) {
    if (!blob.size || blob.size > 2_000_000) return null;
    const bitmap = await createImageBitmap(blob);
    if (bitmap.width < 16 || bitmap.height < 16) return null;
    const canvas = new OffscreenCanvas(ICON_SIZE, ICON_SIZE);
    const scale = Math.min(ICON_SIZE / bitmap.width, ICON_SIZE / bitmap.height);
    const w = bitmap.width * scale;
    const h = bitmap.height * scale;
    canvas.getContext("2d").drawImage(bitmap, (ICON_SIZE - w) / 2, (ICON_SIZE - h) / 2, w, h);
    const png = new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer());
    let binary = "";
    for (let i = 0; i < png.length; i += 0x8000) binary += String.fromCharCode(...png.subarray(i, i + 0x8000));
    return btoa(binary);
}
