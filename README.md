<div align="center">

<img src="Extension/images/icon-256.png" width="96" alt="Quick Access icon">

# Quick Access

**A Spotlight-style ⌘K command bar for Safari.**
Jump to any open tab, open a bookmark or search Google without leaving the keyboard.

<img src="docs/screenshots/search.png" width="640" alt="Quick Access searching for “github”: github.com as top hit, then Google suggestions, open tabs and bookmarks">

</div>

## Features

- **⌘K on any page** opens a floating search bar in the Liquid Glass style of macOS 26 and later, with a spring animation like Spotlight's.
- **Open tabs** from every window. With nothing typed, they're listed most recent first, so ⌘K ↵ jumps back to your previous tab.
- **Your Safari bookmarks**, read live (Favorites folder first). No export or sync step.
- **Google search** with live suggestions. Type a domain such as `github.com` to open it directly.
- **A Top hit** that guesses what you meant: a site you know (`git` → github.com), or a bookmark or tab whose title starts with what you typed.
- **Site icons** learned as you browse, using a site's large touch icon when it has one.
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

> If you build without signing, Safari only loads the extension when Settings ▸ Developer ▸ **Allow unsigned extensions** is on. Safari turns that off every time it quits.

## Bookmarks

When Safari provides the `browser.bookmarks` extension API, Quick Access reads your bookmarks directly. *Add this page to Favourites* (in the ⌘K actions) then saves to Safari's Favorites folder.

On a Safari without that API, Quick Access keeps its own list instead. You can import Safari's export (File ▸ Export ▸ Bookmarks…) from the settings page (⌘K ▸ *Manage Favourites & Settings…*).

## Privacy

- Your tabs, bookmarks and site icons stay on your Mac, inside the extension's storage.
- **Google suggestions** send what you type to Google, like Safari's own address bar does. Turn them off in the settings page to only contact Google when you press ↵.
- Site icons are fetched from the site you're visiting, without cookies.

## Limitations

- Safari doesn't run extensions on its Start Page, empty tabs or `safari-*` pages, so ⌘K does nothing there.
- Quick Access catches ⌘K before the page does, so it replaces a site's own ⌘K (GitHub, Slack, Notion…).
- Extensions that intercept shortcuts, such as StopTheMadness, can block some key combinations inside the overlay.

## Project structure

```
Extension/            Web extension, the part you edit
  content.js          The ⌘K overlay: UI, search ranking, keyboard, animations
  background.js       Tabs, bookmarks, Google suggestions, site icons
  options.*           Settings page
  manifest.json
Quick Access/         macOS host app + Xcode project (references Extension/ in place)
scripts/
  make-icons.swift    Regenerates Extension/images/*.png
```

After changing anything in `Extension/`, rebuild with the commands above and reload your tabs.
