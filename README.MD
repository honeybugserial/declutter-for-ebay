<p align="center"><img src="icon.png" alt="" width="128"></p>

<h1 align="center">Declutter for eBay</h1>

<p align="center">Better filters, exports and clutter control for eBay.<br>
A Tampermonkey userscript, also packaged for Chrome and Firefox.</p>

## TL;DR

Hides the eBay listings and junk sections you don't want, saves your searches with their filters, and backs up your watchlist, purchases and messages.

**Download** (pick one)

| Version | Get it | Install |
| --- | --- | --- |
| **Tampermonkey** | [Install the script](https://raw.githubusercontent.com/honeybugserial/declutter-for-ebay/main/ebay-toolkit-tampermonkey/eBay-Toolkit.user.js) | Click the link and Tampermonkey offers to install it |
| **Chrome / Edge** | [ebay-toolkit-chrome.zip](https://github.com/honeybugserial/declutter-for-ebay/raw/main/ebay-toolkit-chrome.zip) | Unzip it, turn on Developer mode, then **Load unpacked** |
| **Firefox** | [ebay-toolkit-firefox.xpi](https://github.com/honeybugserial/declutter-for-ebay/raw/main/ebay-toolkit-firefox.xpi) | Loads until you close Firefox (not signed by Mozilla yet) |

Full steps are under [Installation](#installation).

---

![Search results with the menu beside them](screenshots/01-overview.png)

It puts a small menu on eBay's own pages. From there you can hide listings you don't want, save searches along with their filters, back up your watchlist, export your purchases, and remove the promo sections eBay puts everywhere.

Works on **ebay.com** (the US site). The menu itself is titled "eBay Toolkit".

## Screenshots

These show the real script running on a demo page with made-up listings, so eBay itself looks different.

**Filter by keyword, condition and price**

![Search results filtered from 12 listings to 5](screenshots/02-filters.png)

**Hide the sections you don't want**

![Hide buttons beside each promo section](screenshots/05-hide-sections.png)

**Save a search with all its filters**

![The Quick Search Menu with three saved searches](screenshots/04-quick-searches.png)

**Spot listings that share a photo**

![Listings with the same photo outlined in red](screenshots/03-duplicate-photos.png)

**Compare them side by side**

![Three listings using the same photo, cheapest first](screenshots/11-compare-window.png)

**Flag likely stock photos**

![Yellow Stock photo tags on two listings](screenshots/10-stock-photos.png)

**WatchCount buttons and More options**

![A WatchCount button under each listing title](screenshots/06-watchcount-and-more-options.png)

**Watchlist tools**

![The menu on the watchlist page](screenshots/07-watchlist.png)

**Watchlist exported to HTML**

![An exported watchlist in grid view](screenshots/08-exported-watchlist.png)

**Purchases exported to HTML**

![An exported purchase list with totals and invoice links](screenshots/09-exported-purchases.png)

## What's new

### 2.31

**Fixed**

- Different items with a similar shape on a plain white background could be treated as the same photo. Colors are now compared as well.

The Chrome and Firefox packages are still version 2.31, so they don't have this fix yet.

### 2.26

**Hide repeated photos, your way**

- **Hide repeats** now keeps the cheapest listing instead of the first one. Delivery is counted when the results show it.
- Choose how many listings must share a photo before any are hidden. The default is 2.
- Keep repeats that have a different title, a different price, or both.

**Spot likely stock photos** (experimental)

- Mark or hide listings whose main photo looks like a stock picture rather than a photo of the actual item. Marked ones get a yellow **Stock photo?** tag.
- This is a guess based on how even the photo's background is. Bright lightbox photos and cut-out backgrounds can be marked by mistake, and stock photos with a scene behind them can be missed. Try **Mark** before you use **Hide**.

**Check what your filters are doing**

- **View** links beside the price-range, shared photo and stock photo options open just those listings in their own window. Each one is tagged **Hidden** or **Showing**.
- Listings that share a photo have a **Compare** bar along the bottom that opens all of them side by side, cheapest first.

**Improvements**

- The colored outline around listings that share a photo no longer covers the picture or title.
- Quick searches now save the new photo options too.

## Features

### Search results

- **Keyword filters:** hide listings that don't contain your keywords, or hide the ones that do. Match all or any of the words, with whole-word and case-sensitive options.
- **Condition filter:** hide listings by condition (Brand New, Open Box, Pre-Owned, Refurbished, Parts Only and more), with a count for each.
- **Price ranges:** hide listings priced like "$5.00 to $40.00".
- **Duplicate photos:** outline listings that share a main photo, even when it was re-uploaded by another seller, and optionally hide all but the cheapest.
- **Stock photos (experimental):** mark or hide listings that seem to use a stock picture.
- **Spot-checking:** open just the listings an option found, to see whether you agree with it.
- **Quick Search Menu:** save a search and all its filters under a name. Run it again in one click, or apply just its filters to a different search.
- **CSV export:** download the listings your filters are showing.
- **WatchCount button:** an optional button on each listing that opens it on WatchCount.com.

### Watchlist

- Back up to CSV, or to an HTML page with pictures, sorting and search.
- Restore a watchlist from either kind of backup.
- Remove all ended items at once.
- Optional WatchCount button on each item.

### Purchases

- Export to CSV, or to an HTML page with pictures, order totals, tracking and invoice links.
- **Print invoice** button on each order.
- Save an invoice as a PDF from the exported HTML page.

### Everywhere else

- **Hide sections you don't want** on the home page, search results and My eBay pages. Click **Click sections to hide**, then press **Hide** on anything you'd like gone. You can undo it, or edit the list later.
- **Messages:** export an open conversation to HTML.
- **Listing pages:** a clean link with the tracking removed, and a Copy button.

## Installation

Pick **one** of these. Running two versions at once puts two copies on the page. Each keeps its own settings.

### Tampermonkey

1. Install [Tampermonkey](https://www.tampermonkey.net/) in your browser.
2. Open **[the userscript](https://raw.githubusercontent.com/honeybugserial/declutter-for-ebay/main/ebay-toolkit-tampermonkey/eBay-Toolkit.user.js)**. Tampermonkey should offer to install it.
3. Open or refresh an eBay page.

In Chrome or Edge, Tampermonkey may also need permission to run userscripts. If the script doesn't start, check Tampermonkey's page in your browser's extension settings.

### Chrome and Edge

Needs version 121 or newer.

1. Download **[ebay-toolkit-chrome.zip](ebay-toolkit-chrome.zip?raw=true)** and unzip it into a folder you'll keep. The extension stops working if you delete the folder.
2. Go to `chrome://extensions` (or `edge://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and choose the folder.
4. Open or refresh an eBay page.

### Firefox

The Firefox package isn't signed by Mozilla yet, so regular Firefox only loads it temporarily, until you close the browser. For everyday use, install the Tampermonkey version instead.

1. Download **[ebay-toolkit-firefox.xpi](ebay-toolkit-firefox.xpi?raw=true)**. If Firefox tries to install it and refuses, right-click the link and save it.
2. Go to `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on** and choose the file.
4. If the menu doesn't appear on eBay, open the extension's **Permissions** in `about:addons` and allow access to ebay.com.

## Using the menu

| To do this | Do this |
| --- | --- |
| Open or close the menu | Click the blue bar |
| Move it | Drag the blue bar |
| Resize it | Drag the striped corner at the bottom |
| Put it back | **Reset menu size and position** |

On search pages the menu sits beside eBay's filter row, and the blue bar shows how many listings are visible, such as `186/242`. Less-used settings are under **More options**.

The menu remembers its size, position and whether it was open.

### Keyword tips

- Separate keywords with commas: `oled, 256gb`
- Turn on **Whole words only** for short keywords. Without it, `2` also matches "128GB" and "2a".

### Changing the defaults

The menu's default size and position are at the top of the script:

```js
const MENU = {
    width: 320,      // how wide the menu is
    maxHeight: 0,    // 0 = as tall as the window allows
    top: 12,         // gap above it while it follows your scrolling
    right: 20,       // gap to the right edge, on pages where it floats
    moveX: 0,        // search pages: shift it right, or left with a minus
    moveY: 0,        // search pages: shift it down, or up with a minus
};
```

If you have already dragged or resized the menu, press **Reset menu size and position** to see your new defaults.

### Photo tips

- An auction's current bid counts as its price, so a low bid can make it the "cheapest" of its group. Use eBay's Buy It Now filter if you want to leave auctions out.
- Sellers often reuse one photo for different versions of an item. Turn on **Keep if the title is different** if you don't want those hidden.

## Restoring a watchlist

eBay has no way to import a watchlist, so the script opens each listing in a second tab and presses eBay's **Add to watchlist** button for you.

1. On your watchlist page, click **Restore watchlist from backup** and choose one or more backup files.
2. Check the summary, then click **Start**.
3. Leave the second tab open until it finishes. You can stop and continue at any time.

Ended listings can't be added back. Try a small backup first to make sure it works for you.

> **Note:** eBay's user agreement restricts automated tools. Restoring presses buttons on your behalf, so use it at your own risk, especially with large watchlists.

## Privacy

- Filters, saved searches and settings are stored on your own computer, in Tampermonkey or in the extension.
- The script has no analytics and no server of its own.
- It downloads listing photos from eBay's image server (`i.ebayimg.com`) to compare photos and to save pictures in HTML exports.
- Clicking a WatchCount button opens WatchCount.com with that listing's item number.

Exported files can contain personal details, such as your order history, messages and invoice addresses. Take care when sharing them.

## Troubleshooting

- **The menu doesn't appear:** check that the script or extension is turned on, then refresh the page.
- **"No listings detected" or a filter stops working:** eBay changes its page layout from time to time, and the script may need an update.
- **Everything is hidden:** press **Clear filters**. Your keywords stay in their boxes.
- **A section you want is missing:** remove it from **Edit hidden sections list**, or untick **Hide junk sections**.
- **A real photo is marked as stock, or the other way round:** the check is a guess and will get some wrong. Turn off **Hide likely stock photos** if you don't want to miss anything.
- **A red error box appears:** open an issue with the text from the box, the type of page you were on, and your browser.**Clean link with a Copy button**, below the title on listing pages


## Addendumings

![A short listing link with a Copy button under the title](screenshots/20%20-%20CleanURL-Copy.png)

**Export your purchase history** to HTML or CSV

![The menu on the purchases page with two export buttons](screenshots/21%20-%20purchase-history.png)

**Export your messages** to HTML

![The Export chat button beside an open conversation](screenshots/22%20-%20messages.png)

## Disclaimer

This is an unofficial project. It is not affiliated with or endorsed by eBay or WatchCount.com. Waiting on response from Gary Busey, so TBD.



[![Hits](https://hits.sh/github.com/honeybugserial/declutter-for-ebay.svg)](https://hits.sh/github.com/honeybugserial/declutter-for-ebay/)
