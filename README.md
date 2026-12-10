<div align="center">

<img src="Extension/images/icon-256.png" width="96" alt="Quick Access icon">

# Quick Access

**A Spotlight-style ⌘K command bar for Safari.**
Jump to any open tab, open a bookmark or search the web without leaving the keyboard.

<img src="docs/screenshots/search.png" width="640" alt="Quick Access searching for “github”: github.com as top hit, then Google suggestions, open tabs and bookmarks">

</div>

## Features

- **⌘K on any page** opens a floating search bar in the Liquid Glass style of macOS 26 and later, with a spring animation like Spotlight's. It opens with the page's address selected, like the address bar after ⌘L: type to search, or edit the address and press ↵ to go there.
- **A new tab page** with the same search, ready to type: ⌘T, then type. With nothing typed, it shows your Favorites and recent tabs. Switching to a tab closes the empty new tab. Its background can be one of Safari's own Start Page backgrounds, or your own image (settings ▸ *New tab page*).
- **Open tabs** from every window. With nothing typed, they're listed most recent first, so ⌘K ↵ jumps back to your previous tab.
- **Your Safari bookmarks and Reading List**, read live (Favorites folder first). No export or sync step.
- **Your Safari history**, read from Safari's own history file (needs Full Disk Access, see [History](#history)). Sites you visit often rank higher.
- **Web search** with the engine you choose: Google, DuckDuckGo, Bing, Ecosia, Brave Search, Kagi, Startpage, Perplexity, or any search URL. Live suggestions from Google, DuckDuckGo, Ecosia and Brave. Type a domain such as `github.com` to open it directly.
- **A Top hit** that guesses what you meant: a site you know (`git` → github.com), or a tab, bookmark or visited page whose title starts with what you typed.
- **Site icons** learned as you browse, using a site's large touch icon when it has one.
- **In English, French, Spanish and Italian**, following your Mac's language.
- **Light and dark mode**, and it respects *Reduce transparency* and *Reduce motion*.

<table>
  <tr>
    <td><img src="docs/screenshots/google.png" alt="Searching Google with suggestions"></td>
    <td><img src="docs/screenshots/bookmarks.png" alt="A bookmark found as the top hit"></td>
  </tr>
  <tr>
    <td align="center"><sub>Google search with suggestions</sub></td>
    <td align="center"><sub>Bookmarks matched by title or address</sub></td>
  </tr>
</table>

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| <kbd>⌘</kbd> <kbd>K</kbd> | Open or close Quick Access |
| <kbd>↑</kbd> <kbd>↓</kbd> (or <kbd>⌃</kbd> <kbd>N</kbd> / <kbd>⌃</kbd> <kbd>P</kbd>, <kbd>Tab</kbd>) | Move the selection |
| <kbd>⌘</kbd> <kbd>↓</kbd> / <kbd>⌘</kbd> <kbd>↑</kbd> | Jump to the next or previous section |
| <kbd>↵</kbd> | Open in the current tab, or switch to the tab |
| <kbd>⌘</kbd> <kbd>⌥</kbd> <kbd>↵</kbd> (or ⌘-click) | Open in a new tab |
| <kbd>esc</kbd> | Close |

The toolbar button opens Quick Access too, which helps on the rare site that keeps ⌘K for itself.

## Installation

Quick Access isn't on the App Store, so you build it yourself. You need Xcode and a free or paid Apple developer account.

1. Clone the repository:
   ```sh
   git clone https://github.com/valentinperignon/SafariQuickAccess.git
   cd SafariQuickAccess
   ```
2. Build, sign with your own team and install. Find your team ID in Xcode ▸ Settings ▸ Accounts:
   ```sh
   xcodebuild -project "Quick Access/Quick Access.xcodeproj" -scheme "Quick Access" \
     -configuration Release -derivedDataPath build \
     CODE_SIGN_STYLE=Automatic DEVELOPMENT_TEAM=<YOUR_TEAM_ID> build
   ditto "build/Build/Products/Release/Quick Access.app" "/Applications/Quick Access.app"
   open "/Applications/Quick Access.app"
   ```
   Or open `Quick Access/Quick Access.xcodeproj`, pick your team under *Signing & Capabilities* for both targets, and run it.
3. In Safari ▸ Settings ▸ Extensions, enable **Quick Access** and allow it on **every website**. It runs on each page to catch ⌘K.
4. Reload any tab that was already open, then press ⌘K.
5. Optional, to search your history: give Quick Access Full Disk Access (see [History](#history)).

> If you build without signing, Safari only loads the extension when Settings ▸ Developer ▸ **Allow unsigned extensions** is on. Safari turns that off every time it quits.

## Bookmarks

When Safari provides the `browser.bookmarks` extension API, Quick Access reads your bookmarks directly. *Add this page to Favorites* (in the ⌘K actions) then saves to Safari's Favorites folder.

On a Safari without that API, Quick Access reads Safari's bookmarks file (`~/Library/Safari/Bookmarks.plist`) instead, Reading List included. Like history, that needs [Full Disk Access](#history). Safari owns that file, so *Add this page to Favorites* then saves to Quick Access's own list.

Without Full Disk Access, you can import Safari's export (File ▸ Export ▸ Bookmarks…) from the settings page (⌘K ▸ *Quick Access Settings…*). Imported bookmarks, and pages you add with *Add this page to Favorites*, can be removed from the same ⌘K actions when you're on the page.

## History

Safari doesn't give extensions access to browsing history, so Quick Access's app extension reads Safari's history database (`~/Library/Safari/History.db`) itself. It keeps a few thousand recent and frequently visited pages, refreshed every few minutes. Search results, sign-in pages and redirects are left out.

macOS protects that file, so this needs **Full Disk Access**:

1. Open the Quick Access app and click **Open Full Disk Access Settings…** (or go to System Settings ▸ Privacy & Security ▸ Full Disk Access).
2. Click **+**, choose **Quick Access** in Applications, and turn it on.
3. In the settings page (⌘K ▸ *Quick Access Settings…*), the *Safari history* section shows how many pages it found, or what went wrong.

You can turn history off in the same section. Full Disk Access isn't limited to Safari's history, so only grant it if you're happy to. The code that reads the file is in `Quick Access/Quick Access Extension/SafariHistory.swift`.

## Privacy

- Your tabs, bookmarks, history and site icons stay on your Mac, inside the extension's storage.
- **Search suggestions** send what you type to your search engine, like Safari's own address bar does. Turn them off in the settings page to only contact it when you press ↵.
- Site icons are fetched from the site you're visiting, without cookies.

## Limitations

- Safari doesn't run extensions on its Start Page, empty tabs or `safari-*` pages, so ⌘K does nothing there. The new tab page replaces the Start Page for new tabs. If Safari still shows its own, choose Quick Access under Safari ▸ Settings ▸ General ▸ *New tabs open with*.
- Quick Access catches ⌘K before the page does, so it replaces a site's own ⌘K (GitHub, Slack, Notion…).
- Extensions that intercept shortcuts, such as StopTheMadness, can block some key combinations inside the overlay.

## Project structure

```
Extension/            Web extension, the part you edit
  content.js          The ⌘K overlay: UI, search ranking, keyboard, animations
  newtab.html/.js     New tab page: the chosen background, then content.js in new tab mode
  background.js       Tabs, bookmarks, history, search engines and suggestions, site icons
  options.*           Settings page
  manifest.json
Quick Access/         macOS host app + Xcode project (references Extension/ in place)
  Quick Access Extension/
    SafariHistory.swift   Reads Safari's History.db for background.js (native messaging)
    SafariBookmarks.swift Reads Bookmarks.plist when Safari has no bookmarks API
    SafariBackgrounds.swift Safari's Start Page backgrounds, as JPEG, for the new tab page
scripts/
  make-icons.swift    Regenerates Extension/images/*.png
```

After changing anything in `Extension/`, rebuild with the commands above and reload your tabs.
