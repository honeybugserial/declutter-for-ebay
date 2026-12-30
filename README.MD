# eBay Toolkit

A Tampermonkey userscript that adds better filters, exports and clutter control to eBay.

It puts a small menu on eBay's own pages. From there you can hide listings you don't want, save searches along with their filters, back up your watchlist, export your purchases, and remove the promo sections eBay puts everywhere.

Works on **ebay.com** (the US site).

## Screenshots

These show the real script running on a demo page with made-up listings, so eBay itself looks different.

**Filter by keyword, condition and price**

![Search results filtered from 12 listings to 5](screenshots/02-filters.png)

**Hide the sections you don't want**

![Hide buttons beside each promo section](screenshots/05-hide-sections.png)

**Save a search with all its filters**

![The Quick Search Menu with three saved searches](screenshots/04-quick-searches.png)

<details>
<summary>More screenshots</summary>

**Spot listings that share a photo**

![Listings with the same photo outlined in red](screenshots/03-duplicate-photos.png)

**WatchCount buttons and More options**

![A WatchCount button under each listing title](screenshots/06-watchcount-and-more-options.png)

**Watchlist tools**

![The menu on the watchlist page](screenshots/07-watchlist.png)

**Watchlist exported to HTML**

![An exported watchlist in grid view](screenshots/08-exported-watchlist.png)

**Purchases exported to HTML**

![An exported purchase list with totals and invoice links](screenshots/09-exported-purchases.png)

</details>

## Features

### Search results

- **Keyword filters:** hide listings that don't contain your keywords, or hide the ones that do. Match all or any of the words, with whole-word and case-sensitive options.
- **Condition filter:** hide listings by condition (Brand New, Open Box, Pre-Owned, Refurbished, Parts Only and more), with a count for each.
- **Price ranges:** hide listings priced like "$5.00 to $40.00".
- **Duplicate photos:** outline listings that share a main photo, even when it was re-uploaded by another seller, and optionally show only the first of each.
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

1. Install [Tampermonkey](https://www.tampermonkey.net/) in your browser.
2. In Chrome or Edge, Tampermonkey may also need permission to run userscripts. If the script doesn't start, check Tampermonkey's page in your browser's extension settings.
3. Open `eBay-Toolkit.user.js` in this repository and click **Raw**. Tampermonkey should offer to install it.
4. Open or refresh an eBay page.

If the install page doesn't appear, create a new script in the Tampermonkey dashboard, replace everything in it with the contents of `eBay-Toolkit.user.js`, and save.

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

## Restoring a watchlist

eBay has no way to import a watchlist, so the script opens each listing in a second tab and presses eBay's **Add to watchlist** button for you.

1. On your watchlist page, click **Restore watchlist from backup** and choose one or more backup files.
2. Check the summary, then click **Start**.
3. Leave the second tab open until it finishes. You can stop and continue at any time.

Ended listings can't be added back. Try a small backup first to make sure it works for you.

> **Note:** eBay's user agreement restricts automated tools. Restoring presses buttons on your behalf, so use it at your own risk, especially with large watchlists.

## Privacy

- Filters, saved searches and settings are stored in Tampermonkey on your own computer.
- The script has no analytics and no server of its own.
- It downloads listing photos from eBay's image server (`i.ebayimg.com`) to compare photos and to save pictures in HTML exports.
- Clicking a WatchCount button opens WatchCount.com with that listing's item number.

Exported files can contain personal details, such as your order history, messages and invoice addresses. Take care when sharing them.

## Troubleshooting

- **The menu doesn't appear:** check that the script is enabled in Tampermonkey, then refresh the page.
- **"No listings detected" or a filter stops working:** eBay changes its page layout from time to time, and the script may need an update.
- **Everything is hidden:** press **Clear filters**. Your keywords stay in their boxes.
- **A section you want is missing:** remove it from **Edit hidden sections list**, or untick **Hide junk sections**.
- **A red error box appears:** open an issue with the text from the box, the type of page you were on, and your browser.

Please remove personal details, such as order numbers and addresses, from any screenshots you post.

## Disclaimer

This is an unofficial project. It is not affiliated with or endorsed by eBay or WatchCount.com.
