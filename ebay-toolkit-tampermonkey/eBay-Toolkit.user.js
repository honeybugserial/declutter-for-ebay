// ==UserScript==
// @name         eBay Toolkit
// @namespace    http://tampermonkey.net/
// @version      2.31
// @description  Filter eBay search results (price ranges, title allowlist/blocklist, condition, duplicate photos), export search results to CSV and the watchlist or purchases to CSV or HTML, restore a watchlist from a backup, remove ended watchlist items, export message threads to HTML, hide junk modules, and copy a clean link from listing pages.
// @author		 WHALELINGUINI
// @match        https://www.ebay.com/
// @match        https://www.ebay.com/?*
// @match        https://www.ebay.com/sch/*
// @match        https://www.ebay.com/sch*
// @match        https://www.ebay.com/mye/*
// @match        https://www.ebay.com/mys/*
// @match        https://www.ebay.com/cnt/ViewMessage*
// @match        https://www.ebay.com/itm/*
// @match        https://order.ebay.com/ord/*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_xmlhttpRequest
// @grant        window.close
// @connect      i.ebayimg.com
// @run-at       document-idle
// @noframes
// ==/UserScript==

(function () {
    'use strict';

    // ===== MENU SIZE AND POSITION: change these to taste (all in pixels) =====
    // These are the defaults. Dragging the menu or its corner overrides them
    // until you press "Reset menu size and position".
    const MENU = {
        width: 320,      // how wide the menu is
        maxHeight: 0,    // tallest it may get before it scrolls inside; 0 = as tall as the window allows
        top: 12,         // gap above it while it follows your scrolling, and below eBay's header
        right: 20,       // gap to the window's right edge, on pages where it floats (watchlist, purchases…)
        moveX: 0,        // search pages: shift it right (or left with a minus, e.g. -40)
        moveY: 0,        // search pages: shift it down (or up with a minus) from its spot in the filter row
    };
    // =========================================================================

    const VERSION = '2.31';
    const PANEL_ID = 'ebay-filter-menu-v2';
    // Panels drawn by older scripts: Filter v1.4 and earlier, Tools Panel 3.x
    const OLD_PANEL_IDS = ['ebay-filter-menu', 'ebay-tools-panel'];
    const HIDE_ATTR = 'data-ebf-hidden';

    const page = {
        home: location.hostname === 'www.ebay.com' && location.pathname === '/',
        search: /^\/sch/i.test(location.pathname),
        watchlist: /\/watchlist/i.test(location.pathname),
        purchases: /^\/my[a-z]\/.*purchase/i.test(location.pathname),
        messages: /\/mys\/mesg|\/cnt\/ViewMessage/i.test(location.pathname),
        order: location.hostname === 'order.ebay.com',
        item: /^\/itm\//i.test(location.pathname),
    };

    // Default junk phrases, editable from the panel. Stored one per line,
    // case-insensitive, * = "anything in between".
    const DEFAULT_JUNK_PHRASES = [
        'sponsored',
        'shop similar',
        'people who viewed * also viewed',
        'explore more from * seller',
        'based on * recent views',
        'inspired by your recent views',
        'inspired by your purchase history',
        'ai * recommend',
        'ebay.ai',
        'this listing has ended * similar',
        'picks for you',
        'picked for you',
        'questions you may have',
        "don't miss what's live",
        "deals you'll love",
        'other popular brands',
    ].join('\n');

    // ---------- State ----------
    const state = {
        hidePriceRanges: GM_getValue('hidePriceRanges', false),
        hideNonMatchingTitles: GM_getValue('hideNonMatchingTitles', false),
        hideMatchingTitles: GM_getValue('hideMatchingTitles', false),
        hideJunk: GM_getValue('hideJunk', false),
        titleKeywords: GM_getValue('titleKeywords', ''),
        blockKeywords: GM_getValue('blockKeywords', ''),
        titleMode: GM_getValue('titleMode', 'and'), // what a comma means: 'and' / 'or'
        blockMode: GM_getValue('blockMode', 'or'),
        caseSensitive: GM_getValue('caseSensitive', false),
        wholeWords: GM_getValue('wholeWords', false),
        junkPhrases: GM_getValue('junkPhrases', DEFAULT_JUNK_PHRASES),
        junkSelectors: GM_getValue('junkSelectors', ''),
        hideConditions: [].concat(GM_getValue('hideConditions', [])), // ids from CONDITIONS
        markDupes: GM_getValue('markDupes', false),
        hideDupes: GM_getValue('hideDupes', false),
        markStock: GM_getValue('markStock', false), // photos that look like stock pictures
        hideStock: GM_getValue('hideStock', false),
        dupMin: Math.max(2, GM_getValue('dupMin', 2)), // how many must share a photo before repeats are hidden
        dupKeepTitle: GM_getValue('dupKeepTitle', false), // don't hide a repeat whose title is different
        dupKeepPrice: GM_getValue('dupKeepPrice', false), // …or whose price is
        watchCount: GM_getValue('watchCount', false), // WatchCount button on each listing
        followScroll: GM_getValue('followScroll', true), // menu stays on screen as you scroll
    };

    // Hide through a stylesheet rule, so nothing that resets an element's
    // inline display (eBay, or an older script) can undo it. Hiding instead
    // of deleting also means turning a filter off brings things back.
    const styleEl = document.createElement('style');
    styleEl.textContent = `
        [${HIDE_ATTR}] { display: none !important; }
        [data-ebf-dup], [data-ebf-stock] { position: relative; }
        .ebf-dup-badge {
            position: absolute; top: 8px; left: 8px; z-index: 5;
            padding: 2px 8px; border-radius: 10px; color: #fff;
            font: bold 11px Arial, sans-serif; pointer-events: none;
            box-shadow: 0 1px 3px rgba(0,0,0,0.3);
        }
        .ebf-dup-bar {
            position: absolute; left: 0; right: 0; bottom: 0; height: 28px; box-sizing: border-box; margin: 0; padding: 0 10px;
            border: 0; border-radius: 4px; background: #eef2f7; color: #0654ba; z-index: 5;
            font: bold 12px Arial, sans-serif; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer;
        }
        .ebf-dup-bar:hover { background: #dde6f2; text-decoration: underline; }
        .ebf-dup-badge.ebf-stock-badge {
            top: 32px; padding: 0 14px; height: 30px; box-sizing: border-box; border: 2px solid #1a1a1a; border-radius: 15px;
            background: #ffd400; color: #1a1a1a; font: bold 15px/26px Arial, sans-serif; white-space: nowrap;
            box-shadow: 0 2px 6px rgba(0,0,0,0.45);
        }
        a.ebf-wc {
            display: block; width: fit-content; max-width: 100%; box-sizing: border-box; margin: 6px 0; padding: 5px 10px;
            border: 1px solid #0064d2; border-radius: 5px; background: #fff; color: #0064d2;
            font: bold 12px/16px Arial, sans-serif; text-align: center; text-decoration: none; cursor: pointer;
        }
        a.ebf-wc:hover { background: #eef5ff; }
        .ebf-pick-box {
            position: absolute; box-sizing: border-box; pointer-events: none;
            border: 2px dashed #0064d2; border-radius: 8px; background: rgba(0,100,210,0.05);
        }
        .ebf-pick-btn {
            position: absolute; height: 28px; padding: 0 14px; white-space: nowrap; width: max-content; border: 0; border-radius: 14px;
            background: #c00; color: #fff; font: bold 13px Arial, sans-serif; cursor: pointer;
            box-shadow: 0 1px 4px rgba(0,0,0,0.3);
        }
        .ebf-pick-btn:hover { background: #900; }`;
    document.head.appendChild(styleEl);

    // ---------- Selectors ----------
    // eBay switches between layouts (s-item / s-card) and renames classes,
    // so match several known variants instead of one.
    const CARD_SELECTOR = 'li.s-card, li.s-item, li[data-listingid], li[data-viewport][id^="item"]';
    const TITLE_SELECTOR = '.s-card__title, .s-item__title, [role="heading"], h3, h2';
    const WATCH_ITEM_SELECTOR = 'ul.m-items > li > div.m-item-3';

    // The "Popular Filters" chip row above the results. The panel sits at
    // its right-hand end as one more pill, with its settings in a dropdown.
    const FILTER_ROW_SELECTOR = '.srp-multi-aspect-guidance';
    const FILTER_ROW_CAROUSEL = '.s-carousel-container';

    // Search-page modules that are always junk
    const JUNK_SELECTORS = [
        'li.srp-river-answer',
        'li[class*="srp-river-answer"]',
        '.s-faq-list',
        '[data-view^="mi:175098"]',
        '[data-view^="mi:175099"]',
    ];

    // Recommendation containers (all pages): junk only when their heading
    // text matches one of the junk phrases (editable in the panel)
    const RECS_SELECTORS = [
        'div[id^="placement"]',
        'div[data-viewport*="trackableId"]',
        'section[data-viewport]',
        'div.recs-placements-container-inline',
        'div.carousel__container',
        'div[aria-roledescription="Carousel"]',
        'div.stream-slot.m-item-card__inline-recs',
        '.su-scrolling-item-cards',
        '.su-faqs',
        // eBay's hashed class names; these change from time to time
        'div.Rulk.USCk', 'div.l3A-.bVd9', 'div._YV6', 'div._5hBq', 'div.RLZl',
        'div._9M9P', 'div.wJUw', 'div.BiR_', 'div._07e.uyrK', 'div.dl64._8rCf',
    ];


    // Never hide these, or anything containing them: real listings, the
    // watchlist, the message thread, and our own panel
    const PROTECT_SELECTOR = [
        CARD_SELECTOR, 'ul.m-items', 'div.m-item-3',
        '.app-conversations__wrapper', '.app-conversations__subcontainer', '.msg-content-view',
        FILTER_ROW_SELECTOR, '#' + PANEL_ID,
    ].join(', ');

    // My eBay and message pages use their own list. There, "Shop similar"
    // strips sit INSIDE each watchlist row, so being inside a row must not
    // protect a module; only containing a row (or an order) does.
    const PROTECT_SELECTOR_MYEBAY = [
        'ul.m-items', 'div.m-item-3', '.m-item-card', '.m-order-card',
        'h1', 'input[item-id]', '.m-item-3-col__title',
        'a[href*="order.ebay.com"]', 'a[href*="/ord/"]', 'a[href*="orderId="]', 'a[href*="orderid="]',
        '.app-conversations__wrapper', '.app-conversations__subcontainer', '.msg-content-view',
        '.app-conversation__message-bubble',
        '#' + PANEL_ID,
    ].join(', ');

    // Always junk on My eBay pages: the strips inside watchlist rows
    const MYEBAY_JUNK_SELECTORS = ['[class*="inline-recs"]'];

    // ---------- Search: price range detection ----------
    // "$19.99 to $35.99", "US $5 - US $9", "19,99 EUR bis 35,99 EUR"
    const CUR = '(?:(?:US|C|CA|AU|NZ|HK|S)\\s*\\$|[$£€¥]|USD|EUR|GBP|CAD|AUD)';
    const NUM = '\\d[\\d.,]*';
    const SEP = '\\s*(?:to|bis|[-–—])\\s*';
    const PRICE_RANGE_RE = new RegExp(
        `${CUR}\\s*${NUM}${SEP}${CUR}\\s*${NUM}|${NUM}\\s*${CUR}${SEP}${NUM}\\s*${CUR}`, 'i');

    function getResultItems() {
        const all = Array.from(document.querySelectorAll(CARD_SELECTOR));
        // Drop nested matches and our own panel
        return all.filter((el) =>
            !el.closest('#' + PANEL_ID) &&
            !all.some((other) => other !== el && other.contains(el))
        );
    }

    // Card text without the title, so a title like "$5 to $10 off" can't match
    function getCardTextWithoutTitle(card) {
        const titleEl = card.querySelector(TITLE_SELECTOR);
        const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
        let text = '';
        while (walker.nextNode()) {
            if (walker.currentNode.parentElement?.closest('.ebf-own')) continue;
            if (titleEl && titleEl.contains(walker.currentNode)) text += ' | ';
            else text += walker.currentNode.data;
        }
        return text.replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').replace(/\s+/g, ' ');
    }

    function cardHasPriceRange(card) {
        return PRICE_RANGE_RE.test(getCardTextWithoutTitle(card));
    }

    function getCardTitle(card) {
        const titleEl = card.querySelector(TITLE_SELECTOR);
        if (!titleEl) return '';
        // Strip screen-reader extras like "Opens in a new window or tab" / "New Listing"
        const clone = titleEl.cloneNode(true);
        clone.querySelectorAll('.clipped, .LIGHT_HIGHLIGHT, [class*="new-listing"]').forEach((n) => n.remove());
        return clone.textContent.replace(/\s+/g, ' ').trim();
    }

    // ---------- Search: title filters ----------
    function parseKeywords(raw) {
        return raw.split(',').map((k) => k.trim()).filter(Boolean);
    }

    // Whole words: "2" matches "Pixel 2" but not "128GB", "2a" or "6.2 in"
    function keywordInTitle(title, kw) {
        if (state.wholeWords) {
            const literal = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
            return new RegExp(`(?<![\\p{L}\\p{N}]|\\d\\.)${literal}(?![\\p{L}\\p{N}]|\\.\\d)`,
                state.caseSensitive ? 'u' : 'iu').test(title);
        }
        return state.caseSensitive ? title.includes(kw) : title.toLowerCase().includes(kw.toLowerCase());
    }

    function titleHas(card, keywords, mode) {
        const title = getCardTitle(card);
        return keywords[mode === 'and' ? 'every' : 'some']((kw) => keywordInTitle(title, kw));
    }

    function titleMatchesAllowlist(card) {
        const keywords = parseKeywords(state.titleKeywords);
        return keywords.length === 0 || titleHas(card, keywords, state.titleMode);
    }

    function titleMatchesBlocklist(card) {
        const keywords = parseKeywords(state.blockKeywords);
        return keywords.length > 0 && titleHas(card, keywords, state.blockMode);
    }

    // ---------- Search: condition filter ----------
    // First match wins. `always` ones are listed in the panel all the time;
    // the rest only show up when a result has them (or they're ticked).
    const CONDITIONS = [
        { id: 'new', label: 'Brand New', always: true, re: /^(brand )?new( with (tags|box)| in box)?$/i },
        { id: 'new-other', label: 'New (Other)', always: true, re: /^new\s*[(:-]?\s*(other|without|with (defects|imperfections))\b.*$/i },
        { id: 'open-box', label: 'Open Box', always: true, re: /^open box\b.*$/i },
        { id: 'used', label: 'Pre-Owned', always: true, re: /^(pre-?owned|used)( - .*)?$/i },
        { id: 'refurb-certified', label: 'Refurb: Certified', always: true, re: /^certified\s*-?\s*refurbished$/i },
        { id: 'refurb-excellent', label: 'Refurb: Excellent', always: true, re: /^excellent\s*-\s*refurbished$/i },
        { id: 'refurb-very-good', label: 'Refurb: Very Good', always: true, re: /^very good\s*-\s*refurbished$/i },
        { id: 'refurb-good', label: 'Refurb: Good', always: true, re: /^good\s*-\s*refurbished$/i },
        { id: 'refurb-other', label: 'Refurb: Other', re: /^((seller|manufacturer)\s*-?\s*)?refurbished$/i },
        { id: 'parts', label: 'Parts Only', always: true, re: /^(parts only|for parts\b.*)$/i },
        { id: 'like-new', label: 'Like New', re: /^like new$/i },
        { id: 'very-good', label: 'Very Good', re: /^very good$/i },
        { id: 'good', label: 'Good', re: /^good$/i },
        { id: 'acceptable', label: 'Acceptable', re: /^acceptable$/i },
        { id: 'graded', label: 'Graded', re: /^graded\b.*$/i },
        { id: 'ungraded', label: 'Ungraded', re: /^ungraded\b.*$/i },
    ];

    // Goes by the text itself, not eBay's class names, which vary between
    // layouts. Looks at every short piece of text on the card except the
    // title. Brand/specs can share the line ("Brand New · HP") or sit on a
    // line above, so the last piece that is a condition wins. null = none.
    function getCardCondition(card) {
        const titleEl = card.querySelector(TITLE_SELECTOR);
        let found = null;
        const check = (raw) => {
            if (!raw || raw.length > 200) return;
            for (const piece of raw.split(/[·•|]/)) {
                const text = piece.replace(/[\u200B-\u200F\u2060\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
                if (!text || text.length > 60) continue;
                const cond = CONDITIONS.find((c) => c.re.test(text));
                if (cond) { found = { id: cond.id, text }; return; }
            }
        };
        const walker = document.createTreeWalker(card, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
            acceptNode: (n) => (n === titleEl || (n.nodeType === 1 && n.matches('.ebf-own, script, style, svg'))
                ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
        });
        while (walker.nextNode()) {
            const n = walker.currentNode;
            if (n.nodeType === 3) check(n.data);
            // A label split across several tags
            else if (n.childElementCount && !(titleEl && n.contains(titleEl))) check(n.textContent);
        }
        return found;
    }

    function applyCardFilters() {
        const items = getResultItems();
        const condCounts = {};

        // Pass 1: price and title filters
        const shown = [];
        const hiddenBy = new Map();
        const useStock = state.markStock || state.hideStock;
        let stockCards = 0;
        const found = { price: [], dup: [], repeats: [], keepTitle: [], keepPrice: [], stock: [] };
        items.forEach((card) => {
            const cond = getCardCondition(card)?.id;
            if (cond) condCounts[cond] = (condCounts[cond] || 0) + 1;
            const stock = useStock && isStockPhoto(card);
            if (stock) { stockCards++; found.stock.push(card); }
            const priceRange = cardHasPriceRange(card);
            if (priceRange) found.price.push(card);
            setStockMark(card, state.markStock && stock);
            const hide =
                (state.hideStock && stock) ||
                (cond && state.hideConditions.includes(cond)) ||
                (state.hidePriceRanges && priceRange) ||
                (state.hideNonMatchingTitles && !titleMatchesAllowlist(card)) ||
                (state.hideMatchingTitles && titleMatchesBlocklist(card));
            hiddenBy.set(card, !!hide);
            if (!hide) shown.push(card);
        });

        // Pass 2: duplicate photos, among the listings still showing, so a
        // group's "first" is never one the other filters already hid
        const dupInfo = (state.markDupes || state.hideDupes) ? computeDuplicateGroups(shown) : new Map();
        let dupCards = 0;
        let dupHidden = 0;
        const dupGroups = new Set();
        const groups = new Map(); // group number → its listings
        items.forEach((card) => {
            const info = dupInfo.get(card);
            setDupMark(card, state.markDupes ? info : null);
            if (!info) return;
            dupCards++;
            dupGroups.add(info.group);
            if (!groups.has(info.group)) groups.set(info.group, []);
            groups.get(info.group).push(card);
        });
        groups.forEach((group, number) => {
            // Cheapest first, so that's the one that stays; ties keep the page's order
            const cost = new Map(group.map((card) => [card, totalCost(card)]));
            const cards = [...group].sort((x, y) => (cost.get(x) === cost.get(y) ? 0 : cost.get(x) - cost.get(y)));
            found.dup.push(cards);
            if (!state.hideDupes || cards.length < state.dupMin) return;
            const kept = new Set();
            const titles = new Set();
            const prices = new Set();
            const byTitle = [];
            const byPrice = [];
            let hidden = 0;
            cards.forEach((card, i) => {
                // A repeat matches a listing already kept on the photo, plus
                // the title and price when those are ticked
                const key = repeatKey(card, number);
                if (kept.has(key)) { hiddenBy.set(card, true); hidden++; return; }
                kept.add(key);
                // Which option saved it, for the "View" links
                const title = titleKey(card);
                const price = priceKey(card);
                if (i && state.dupKeepTitle && !titles.has(title)) byTitle.push(card);
                if (i && state.dupKeepPrice && !prices.has(price)) byPrice.push(card);
                titles.add(title);
                prices.add(price);
            });
            dupHidden += hidden;
            if (hidden) found.repeats.push(cards);
            // Beside the cheapest of the group, to compare with
            if (byTitle.length) found.keepTitle.push([cards[0], ...byTitle]);
            if (byPrice.length) found.keepPrice.push([cards[0], ...byPrice]);
        });
        updateViewLinks(found, { repeats: dupHidden });

        updateConditionList(condCounts);

        let hiddenCards = 0;
        items.forEach((card) => {
            if (hiddenBy.get(card)) {
                if (card.getAttribute(HIDE_ATTR) !== 'card') card.setAttribute(HIDE_ATTR, 'card');
                hiddenCards++;
            } else if (card.hasAttribute(HIDE_ATTR)) {
                card.removeAttribute(HIDE_ATTR);
            }
        });
        const noConditions = items.length > 0 && Object.keys(condCounts).length === 0;
        return { total: items.length, hiddenCards, dupCards, dupHidden, dupGroups: dupGroups.size, stockCards, noConditions };
    }

    // ---------- Search: "View" links, to spot-check an option ----------
    // Each opens a window with just the listings that option found.
    // `grouped` ones hold lists of listings that share a photo.
    const VIEWS = {
        price: { title: 'Price-range listings', on: () => true },
        dup: { title: 'Listings that share a photo', grouped: true, on: () => state.markDupes },
        repeats: { title: 'Hidden repeats, beside the ones kept', grouped: true, on: () => state.hideDupes },
        keepTitle: { title: 'Repeats kept for a different title', grouped: true, on: () => state.hideDupes && state.dupKeepTitle },
        keepPrice: { title: 'Repeats kept for a different price', grouped: true, on: () => state.hideDupes && state.dupKeepPrice },
        group: { title: 'Listings with this photo', grouped: true, on: () => false }, // from a listing's own bar
        stock: { title: 'Possible stock photos', on: () => state.markStock || state.hideStock },
    };
    const viewLinks = {};
    let viewData = {};

    function updateViewLinks(found, counts) {
        viewData = found;
        Object.entries(viewLinks).forEach(([key, link]) => {
            const list = found[key];
            const n = counts[key] ?? (key === 'keepTitle' || key === 'keepPrice'
                ? list.reduce((sum, g) => sum + g.length - 1, 0) : list.flat().length);
            link.style.display = n && VIEWS[key].on() ? '' : 'none';
            const text = `View ${n}`;
            if (link.textContent !== text) link.textContent = text;
        });
    }

    // Puts the link at the right-hand end of an option's line
    function withView(label, key) {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:flex-start;gap:8px;';
        label.style.flex = '1';
        const link = document.createElement('button');
        link.type = 'button';
        link.title = `${VIEWS[key].title}: opens them in their own window`;
        link.style.cssText = 'display:none;flex:none;padding:0;margin:0;border:0;background:none;color:#0064d2;font:12px/16px Arial,sans-serif;text-decoration:underline;white-space:nowrap;cursor:pointer;';
        link.addEventListener('click', () => openView(key));
        viewLinks[key] = link;
        row.append(label, link);
        return row;
    }

    function openView(key, lists = VIEWS[key].grouped ? viewData[key] : [viewData[key] || []]) {
        const width = Math.min(1100, screen.availWidth - 80);
        const height = Math.min(850, screen.availHeight - 80);
        let doc = null;
        try {
            const w = window.open('', `ebf-view-${key}`, `popup,width=${width},height=${height}`);
            doc = w?.document;
            if (doc?.body) {
                doc.title = VIEWS[key].title;
                doc.body.style.cssText = 'margin:0;background:#f4f5f7;';
                doc.body.replaceChildren(buildView(doc, key, lists));
                w.focus();
                return;
            }
        } catch { /* no window to be had: show it on the page instead */ }
        const d = document.createElement('dialog');
        d.className = 'ebf-own';
        d.setAttribute('aria-label', VIEWS[key].title);
        d.style.cssText = 'width:1100px;max-width:calc(100vw - 32px);max-height:88vh;box-sizing:border-box;padding:0;margin:auto;overflow:auto;border:0;border-radius:10px;background:#f4f5f7;';
        const close = makeButton('Close', () => d.close());
        close.style.cssText += 'position:sticky;top:0;z-index:1;margin:0;border-radius:0;';
        d.append(close, buildView(document, key, lists));
        d.addEventListener('mousedown', (e) => { if (e.target === d) d.close(); });
        d.addEventListener('close', () => d.remove());
        document.body.appendChild(d);
        d.showModal();
    }

    // Styled through each element, as eBay's page rules may refuse a <style>
    function buildView(doc, key, lists) {
        const el = (tag, css, text = '') => {
            const n = doc.createElement(tag);
            n.style.cssText = css;
            n.textContent = text;
            return n;
        };
        const view = VIEWS[key];
        const wrap = el('div', 'padding:20px;color:#191919;font:14px/1.4 Arial,sans-serif;text-align:left;');
        const grid = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:14px;';
        let count = 0;

        const tile = (card) => {
            const data = scrapeCard(card);
            if (!data) return null;
            count++;
            const [, title, condition, price, shipping, , , , url] = data;
            const hidden = card.getAttribute(HIDE_ATTR) === 'card';
            const box = el('div', `position:relative;background:#fff;border:1px solid #ddd;border-radius:10px;overflow:hidden;`);
            const link = () => {
                const a = el('a', 'display:block;color:#0654ba;text-decoration:none;');
                a.href = url;
                a.target = '_blank';
                a.rel = 'noopener';
                return a;
            };
            const pic = link();
            const img = el('img', 'display:block;width:100%;height:220px;object-fit:contain;background:#eceef1;');
            const known = getCardImage(card);
            const src = known ? known.thumb.replace(/s-l\d+/, 's-l500') : card.querySelector('img')?.src;
            if (src) img.src = src;
            img.alt = '';
            pic.appendChild(img);
            const info = el('div', 'padding:10px 12px;');
            const name = link();
            name.textContent = title;
            name.style.cssText += 'margin-bottom:4px;font-weight:bold;overflow-wrap:anywhere;';
            info.append(name, el('div', 'font-size:16px;font-weight:bold;', price),
                el('div', 'color:#555;font-size:13px;', [condition, shipping].filter(Boolean).join(' · ')));
            box.append(pic, info, el('span', `position:absolute;top:8px;left:8px;padding:2px 9px;border-radius:10px;color:#fff;font-size:12px;font-weight:bold;background:${hidden ? '#c00' : '#2a7d3f'};`,
                hidden ? 'Hidden' : 'Showing'));
            return box;
        };

        const heading = el('h1', 'margin:0 0 4px;font-size:22px;');
        wrap.append(heading, el('p', 'margin:0 0 16px;color:#555;',
            'From the results loaded so far. "Hidden" and "Showing" say what your filters did with each one when you opened this.'));
        (lists || []).forEach((cards, i) => {
            const tiles = cards.map(tile).filter(Boolean);
            if (!tiles.length) return;
            if (view.grouped) wrap.appendChild(el('h2', `margin:${i ? 26 : 0}px 0 10px;font-size:15px;`, `Same photo, ${tiles.length} listings`));
            const box = el('div', grid);
            box.append(...tiles);
            wrap.appendChild(box);
        });
        heading.textContent = view.grouped ? view.title : `${view.title} (${count})`;
        if (!count) wrap.appendChild(el('p', '', 'Nothing here right now.'));
        return wrap;
    }

    // ---------- Search and watchlist: WatchCount button ----------
    // WatchCount's search box takes item numbers; this is its search link
    const watchCountUrl = (id) => `https://www.watchcount.com/live/${id}/-/all?site=EBAY_US`;

    function applyWatchCountButtons() {
        if (!page.search && !page.watchlist) return;
        const listings = page.search ? getResultItems() : document.querySelectorAll(WATCH_ITEM_SELECTOR);
        listings.forEach((el) => {
            let btn = el.querySelector('a.ebf-wc');
            const id = el.querySelector('a[href*="/itm/"]')?.href.match(/\/itm\/(?:[^/?]+\/)?(\d+)/)?.[1];
            const titleEl = el.querySelector(page.search ? TITLE_SELECTOR : '.m-item-3-col__title');
            if (!state.watchCount || !id || !titleEl || getCardTitle(el) === 'Shop on eBay') { btn?.remove(); return; }
            if (!btn) {
                btn = document.createElement('a');
                btn.className = 'ebf-own ebf-wc';
                btn.target = '_blank';
                btn.rel = 'noopener noreferrer';
                btn.textContent = 'Open Listing in WatchCount';
                btn.title = 'Opens WatchCount.com in a new tab';
                btn.addEventListener('click', (e) => e.stopPropagation()); // don't open the listing too
                (titleEl.closest('a') || titleEl).after(btn);
            }
            const url = watchCountUrl(id);
            if (btn.href !== url) btn.href = url;
        });
    }

    // ---------- Search: duplicate photos ----------
    // Two checks: the same eBay image ID (the very same uploaded file), and a
    // 64-bit "difference hash" of a small thumbnail, which also catches the
    // same photo uploaded again, resized or recompressed, even by another seller.
    const HASH_DISTANCE = 6; // max differing bits out of 64 to count as the same photo
    const DUP_COLORS = ['#d62728', '#1f77b4', '#2ca02c', '#9467bd', '#ff7f0e', '#17becf', '#e377c2', '#8c564b'];
    const dup = { hashes: new Map(), stock: new Map(), pending: new Set(), queue: [], active: 0 };

    function getCardImage(card) {
        const img = card.querySelector('img.s-card__image, .s-item__image img, img');
        const src = img ? (img.currentSrc || img.src || img.getAttribute('data-src') || '') : '';
        const m = src.match(/^https:\/\/i\.ebayimg\.com\/(?:thumbs\/)?images\/g\/([^/]+)\//);
        if (!m) return null; // placeholder or not loaded yet
        return { id: m[1], thumb: src.replace(/\?.*$/, '').replace(/s-l\d+/, 's-l225') };
    }

    function queueHash(info) {
        if (dup.hashes.has(info.id) || dup.pending.has(info.id)) return;
        dup.pending.add(info.id);
        dup.queue.push(info);
        pumpHashQueue();
    }

    function pumpHashQueue() {
        while (dup.active < 4 && dup.queue.length) {
            const info = dup.queue.shift();
            dup.active++;
            fetchHash(info.thumb).then((found) => {
                dup.stock.set(info.id, !!found?.stock);
                dup.hashes.set(info.id, found ? found.bits : null); // null if it failed, so we don't retry forever
                dup.pending.delete(info.id);
                dup.active--;
                pumpHashQueue();
                scheduleReapply();
            });
        }
    }

    // Image bytes come through Tampermonkey because eBay's image server
    // doesn't allow pages to read pixels from its pictures directly
    function fetchHash(url) {
        return new Promise((resolve) => {
            GM_xmlhttpRequest({
                method: 'GET', url, responseType: 'blob', timeout: 15000,
                onload: (r) => {
                    if (r.status !== 200 || !r.response) return resolve(null);
                    dHash(r.response).then(resolve, () => resolve(null));
                },
                onerror: () => resolve(null),
                ontimeout: () => resolve(null),
            });
        });
    }

    async function dHash(blob) {
        const bmp = await createImageBitmap(blob);
        const stock = looksLikeStock(bmp);
        // Shrink in two steps so the 9x8 result isn't aliased
        const mid = document.createElement('canvas');
        mid.width = 36; mid.height = 32;
        const mctx = mid.getContext('2d');
        mctx.imageSmoothingQuality = 'high';
        mctx.drawImage(bmp, 0, 0, 36, 32);
        if (bmp.close) bmp.close();
        const small = document.createElement('canvas');
        small.width = 9; small.height = 8;
        const sctx = small.getContext('2d', { willReadFrequently: true });
        sctx.imageSmoothingQuality = 'high';
        sctx.drawImage(mid, 0, 0, 9, 8);
        const px = sctx.getImageData(0, 0, 9, 8).data;
        const lum = (x, y) => { const i = (y * 9 + x) * 4; return px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114; };
        let bits = '';
        for (let y = 0; y < 8; y++) {
            for (let x = 0; x < 8; x++) bits += lum(x, y) > lum(x + 1, y) ? '1' : '0';
        }
        return { bits, stock };
    }

    // ---------- Search: likely stock photos ----------
    // A stock picture sits on a perfectly even, bright background. A real
    // photo has shadows, uneven light and grain in its corners, even on white
    // paper. It's a good guess, not proof: a seller who cuts out the
    // background gets the same look.
    const STOCK_MIN_LIGHT = 225; // background brightness, out of 255
    const STOCK_MAX_GRAIN = 0.7; // how much the background may vary
    function looksLikeStock(bmp) {
        const w = bmp.width;
        const h = bmp.height;
        if (w < 40 || h < 40) return false;
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.fillStyle = '#fff'; // behind see-through pictures
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(bmp, 0, 0);
        const px = ctx.getImageData(0, 0, w, h).data;
        const lum = (x, y) => { const i = (y * w + x) * 4; return px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114; };

        // Average and unevenness of a patch in each corner
        const size = Math.max(5, Math.round(Math.min(w, h) * 0.08));
        const flat = [[1, 1], [w - size - 1, 1], [1, h - size - 1], [w - size - 1, h - size - 1]].map(([x0, y0]) => {
            let sum = 0;
            let squares = 0;
            for (let y = y0; y < y0 + size; y++) for (let x = x0; x < x0 + size; x++) { const v = lum(x, y); sum += v; squares += v * v; }
            const n = size * size;
            const mean = sum / n;
            return { mean, grain: Math.sqrt(Math.max(0, squares / n - mean * mean)) };
        }).filter((c) => c.grain <= STOCK_MAX_GRAIN && c.mean >= STOCK_MIN_LIGHT);
        // Three of the four have to be even and alike; the item may reach into one
        const back = flat.map((c) => c.mean).sort((a, b) => a - b)[Math.floor(flat.length / 2)];
        if (flat.filter((c) => Math.abs(c.mean - back) <= 1).length < 3) return false;

        // A real photo with plain bars added at the sides, or above and
        // below, has even corners too. There, the picture runs the whole
        // way across with dead straight edges.
        const item = (x, y) => Math.abs(lum(x, y) - back) > 8;
        const share = (n, test) => { let c = 0; for (let i = 0; i < n; i++) if (test(i)) c++; return c / n; };
        const barred = (across, along, at) => {
            let a = 0;
            let b = across - 1;
            while (a < b && share(along, (i) => at(a, i)) < 0.05) a++;
            while (b > a && share(along, (i) => at(b, i)) < 0.05) b--;
            if (a < 3 && b > across - 4) return false; // no bars
            const edge = (from, step) => Math.max(...[0, 1, 2, 3].map((k) => share(along, (i) => at(Math.max(0, Math.min(across - 1, from + k * step)), i))));
            return edge(a, 1) > 0.93 && edge(b, -1) > 0.93;
        };
        return !barred(w, h, (x, y) => item(x, y)) && !barred(h, w, (y, x) => item(x, y));
    }

    function isStockPhoto(card) {
        const img = getCardImage(card);
        if (!img) return false;
        queueHash(img);
        return dup.stock.get(img.id) === true;
    }

    function setStockMark(card, on) {
        const badge = card.querySelector(':scope > .ebf-stock-badge');
        if (!on) {
            badge?.remove();
            if (card.hasAttribute('data-ebf-stock')) card.removeAttribute('data-ebf-stock');
            return;
        }
        if (badge) { placeStockMark(card, badge); return; }
        const b = document.createElement('div');
        b.className = 'ebf-own ebf-dup-badge ebf-stock-badge';
        b.textContent = 'Possible Stock Image?';
        card.setAttribute('data-ebf-stock', '');
        card.prepend(b);
        placeStockMark(card, b);
    }

    // Centered along the bottom of the picture. Measured, as the picture sits
    // in different places in eBay's list and grid layouts.
    function placeStockMark(card, badge) {
        const img = card.querySelector('img.s-card__image, .s-item__image img, img');
        let r = img?.getBoundingClientRect();
        if (!r || r.width < 60 || r.height < 60) return; // hidden or not laid out yet
        // Use the frame around it: a wide picture doesn't fill its square
        const side = Math.max(r.width, r.height) + 4;
        for (let el = img.parentElement; el && el !== card; el = el.parentElement) {
            const f = el.getBoundingClientRect();
            if (f.width > side || f.height > side) break;
            if (f.width >= r.width && f.height >= r.height) r = f;
        }
        const c = card.getBoundingClientRect();
        setStyles(badge, {
            left: Math.round(r.left + r.width / 2 - c.left - card.clientLeft) + 'px',
            top: Math.round(r.bottom - 40 - c.top - card.clientTop) + 'px',
            transform: 'translateX(-50%)',
        });
    }

    function hamming(a, b) {
        let d = 0;
        for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++;
        return d;
    }

    function computeDuplicateGroups(cards) {
        const entries = cards.map((card) => ({ card, img: getCardImage(card) })).filter((e) => e.img);
        entries.forEach((e) => queueHash(e.img));

        // Union-find: join cards with the same image ID or a near-identical hash
        const parent = entries.map((_, i) => i);
        const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
        const union = (a, b) => { parent[find(a)] = find(b); };

        const firstById = new Map();
        entries.forEach((e, i) => {
            if (firstById.has(e.img.id)) union(i, firstById.get(e.img.id));
            else firstById.set(e.img.id, i);
        });
        const hashed = [...firstById.entries()]
            .map(([id, i]) => ({ i, h: dup.hashes.get(id) }))
            .filter((u) => u.h);
        for (let a = 0; a < hashed.length; a++) {
            for (let b = a + 1; b < hashed.length; b++) {
                if (hamming(hashed[a].h, hashed[b].h) <= HASH_DISTANCE) union(hashed[a].i, hashed[b].i);
            }
        }

        const groups = new Map();
        entries.forEach((e, i) => {
            const root = find(i);
            if (!groups.has(root)) groups.set(root, []);
            groups.get(root).push(e.card);
        });

        const result = new Map();
        let n = 0;
        groups.forEach((group) => {
            if (group.length < 2) return;
            const color = DUP_COLORS[n % DUP_COLORS.length];
            n++;
            group.forEach((card) => result.set(card, { group: n, color, size: group.length }));
        });
        return result;
    }

    // Colored outline plus a "Same photo ×N" badge; matching colors = same group.
    // Only touches the page when something changed, so it can't loop with
    // the page-change observer.
    function setDupMark(card, info) {
        let badge = card.querySelector(':scope > .ebf-dup-badge:not(.ebf-stock-badge)');
        if (!info) {
            if (badge) badge.remove();
            card.querySelector(':scope > .ebf-dup-bar')?.remove();
            if (card.hasAttribute('data-ebf-dup')) {
                card.removeAttribute('data-ebf-dup');
                ['outline', 'outline-offset', 'margin-top', 'margin-bottom', 'padding-bottom'].forEach((p) => card.style.removeProperty(p));
            }
            return;
        }
        const text = `Same photo ×${info.size}`;
        if (!badge) {
            badge = document.createElement('div');
            badge.className = 'ebf-own ebf-dup-badge';
            card.prepend(badge);
        }
        if (badge.textContent !== text) badge.textContent = text;
        let bar = card.querySelector(':scope > .ebf-dup-bar');
        if (!bar) {
            bar = document.createElement('button');
            bar.type = 'button';
            bar.className = 'ebf-own ebf-dup-bar';
            bar.title = 'Opens them side by side in their own window';
            bar.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                const group = (viewData.dup || []).find((cards) => cards.includes(card));
                if (group) openView('group', [group]);
            });
            card.appendChild(bar);
        }
        const others = info.size - 1;
        const barText = others === 1 ? 'Compare with the other listing using this photo' : `Compare with the ${others} other listings using this photo`;
        if (bar.textContent !== barText) bar.textContent = barText;
        if (badge.dataset.color !== info.color) {
            badge.dataset.color = info.color;
            badge.style.background = info.color;
        }
        if (card.getAttribute('data-ebf-dup') !== info.color) {
            if (!card.hasAttribute('data-ebf-dup')) {
                // Room for the bar, and for the outline between neighbors
                const now = getComputedStyle(card);
                card.style.setProperty('padding-bottom', (parseFloat(now.paddingBottom) || 0) + 34 + 'px');
                ['margin-top', 'margin-bottom'].forEach((p) => {
                    if ((parseFloat(now.getPropertyValue(p)) || 0) < 24) card.style.setProperty(p, '24px');
                });
            }
            card.setAttribute('data-ebf-dup', info.color);
            card.style.setProperty('outline', `3px solid ${info.color}`);
            card.style.setProperty('outline-offset', '5px'); // clear of the picture and text
        }
    }

    // Title as a set of words: capitals, punctuation and word order don't
    // count as a difference
    function titleKey(card) {
        const words = getCardTitle(card).toLowerCase().normalize('NFKC').replace(/^new listing\s*/, '')
            .replace(/opens in a new window or tab/g, '').match(/[\p{L}\p{N}]+(?:\.\d+)?/gu) || [];
        return [...new Set(words)].sort().join(' ');
    }

    // Item price without delivery: "229.00", or "5.99-14.99" for a range
    function priceKey(card) {
        const text = card.querySelector('.s-card__price, .s-item__price')?.textContent ||
            getCardTextWithoutTitle(card).match(new RegExp(`${CUR}\\s*${NUM}`, 'i'))?.[0] || '';
        return (text.match(/\d[\d.,]*/g) || []).map((n) => n.replace(/[.,]$/, '')).join('-');
    }

    // Price plus delivery, to find the cheapest. The low end of a range;
    // last in line when there's no price to read.
    function totalCost(card) {
        const number = (t) => parseFloat((t || '').replace(/,(?=\d{3})/g, ''));
        const price = number(priceKey(card).split('-')[0]);
        if (isNaN(price)) return Infinity;
        const delivery = getCardTextWithoutTitle(card).match(/\+\s*(?:US\s*)?\$\s*(\d[\d.,]*)\s*(?:delivery|shipping|postage)/i);
        return Math.round((price + (number(delivery?.[1]) || 0)) * 100);
    }

    // Repeats with the same key are the same listing as far as hiding goes.
    // Anything that can't be read counts as different, so it stays visible.
    let unreadable = 0;
    function repeatKey(card, group) {
        const parts = [group];
        if (state.dupKeepTitle) parts.push(titleKey(card) || `?${++unreadable}`);
        if (state.dupKeepPrice) parts.push(priceKey(card) || `?${++unreadable}`);
        return parts.join('|');
    }

    function hashesInProgress() {
        return dup.pending.size;
    }

    // ---------- Junk modules (all pages) ----------
    function isProtected(el) {
        if (!page.search) {
            return el.matches(PROTECT_SELECTOR_MYEBAY) || !!el.querySelector(PROTECT_SELECTOR_MYEBAY);
        }
        return el.matches(PROTECT_SELECTOR) ||
            !!el.querySelector(PROTECT_SELECTOR) ||
            !!el.closest(CARD_SELECTOR + ', div.m-item-3'); // part of a real listing
    }

    // Turn the editable phrase list into regexes (cached until the text changes)
    let junkCache = { src: null, res: [] };
    function getJunkRegexes() {
        if (junkCache.src === state.junkPhrases) return junkCache.res;
        const res = state.junkPhrases.split('\n').map((l) => l.trim()).filter(Boolean).map((phrase) => {
            const pattern = phrase
                .replace(/[.+?^${}()|[\]\\]/g, '\\$&')   // treat everything literally…
                .replace(/\*/g, '.*')                      // …except * = anything
                .replace(/['’]/g, "['’]");                  // straight or curly apostrophe
            return new RegExp(pattern, 'i');
        });
        junkCache = { src: state.junkPhrases, res };
        return res;
    }

    // Extra CSS selectors to always hide; invalid lines are skipped
    let selCache = { src: null, list: [], bad: [] };
    function getExtraSelectors() {
        if (selCache.src === state.junkSelectors) return selCache;
        const list = [];
        const bad = [];
        state.junkSelectors.split('\n').map((l) => l.trim()).filter(Boolean).forEach((sel) => {
            try { document.querySelector(sel); list.push(sel); } catch { bad.push(sel); }
        });
        selCache = { src: state.junkSelectors, list, bad };
        return selCache;
    }

    function hasJunkPhrase(text) {
        const t = text.replace(/\s+/g, ' ');
        return getJunkRegexes().some((re) => re.test(t));
    }

    function looksLikeJunk(el, sections) {
        // Search pages: only the start of the block, where the module heading is
        if (page.search) return hasJunkPhrase((el.textContent || '').slice(0, 400));
        // My eBay: the whole block, or the module wrapped around it, since
        // the heading often sits outside the carousel itself
        if (hasJunkPhrase(el.textContent || '')) return true;
        const wrap = el.parentElement?.closest('section, div[id^="placement"], div[data-viewport]');
        return !!wrap && !isProtected(wrap) &&
            sections.filter((sec) => wrap.contains(sec.heading)).length < 2 && hasJunkPhrase(wrap.textContent || '');
    }

    // ---------- Page sections (all pages) ----------
    // A section is a heading like "Related Searches" plus the block under it.
    // Found by structure rather than eBay's class names. Used to hide sections
    // on the list, and to offer them in "Click sections to hide".
    const SECTION_HEADINGS = 'h2, h3, h4, [role="heading"]:not(h1)';
    const NOT_A_SECTION = [
        '.ebf-own', '#' + PANEL_ID, CARD_SELECTOR, '.srp-rail__left',
        '#gh', '.gh-header', 'header[role="banner"]', 'footer', '#glbfooter', '[role="dialog"]',
        '.app-conversations__wrapper', '.app-conversations__subcontainer', '.msg-content-view',
    ].join(', ');
    const RESULTS_LIST = 'ul.srp-results, #srp-river-results';
    const SECTION_LIMITS = [
        'body', 'main', '[role="main"]', 'h1', '#gh', '.gh-header', '#glbfooter',
        '.s-pagination', 'nav.pagination', FILTER_ROW_SELECTOR, '#' + PANEL_ID,
    ].join(', ');

    function sectionTitle(h) {
        const clone = h.cloneNode(true);
        clone.querySelectorAll('.clipped, .ebf-own, svg, style, script').forEach((n) => n.remove());
        return clone.textContent.replace(/\s+/g, ' ').trim();
    }

    // The title of one product or tile, rather than of a whole section
    function isTileTitle(h) {
        if (h.querySelector('a[href*="/itm/"]')) return true;
        const link = h.closest('a');
        if (link && (h.tagName !== 'H2' || /\/itm\//.test(link.href) || link.querySelector('img'))) return true;
        const tile = h.closest('li, [role="listitem"]');
        if (page.home) {
            // One of a row of similar boxes, each with a title of its own
            const hrefs = (el) => new Set([...el.querySelectorAll('a[href]')].map((a) => a.href)).size;
            for (let el = h; el.parentElement && !el.matches('main, body') && hrefs(el) <= 2; el = el.parentElement) {
                const alike = [...el.parentElement.children]
                    .filter((o) => o.tagName === el.tagName && o.className === el.className && o.querySelector(SECTION_HEADINGS));
                if (el !== h && alike.length >= 3) return true;
            }
        }
        if (tile && new Set([...tile.querySelectorAll('a[href]')].map((a) => a.href)).size === 1) return true;
        let el = h.parentElement;
        while (el && !el.querySelector('a[href*="/itm/"]')) el = el.parentElement;
        if (!el || el.matches('body, main')) return false;
        const ids = new Set([...el.querySelectorAll('a[href*="/itm/"]')].map((a) => a.pathname));
        return ids.size === 1;
    }

    // The small line under a title, e.g. "Recommended for you"
    function sectionSubtitle(h) {
        for (const el of [h.nextElementSibling, h.parentElement?.nextElementSibling]) {
            if (!el || el.querySelector('a, img, button') || el.matches('a, img, button, .ebf-own')) continue;
            const text = el.textContent.replace(/\s+/g, ' ').trim();
            if (text.length > 2 && text.length <= 80) return text;
        }
        return '';
    }

    // Home page: a store's ad strip is named after whichever store it is that
    // day, so go by its button instead
    const STORE_AD = 'Shop store on eBay';
    const isStoreAd = (els) => {
        const text = els.map((el) => el.textContent).join(' ').replace(/\s+/g, ' ');
        return text.length < 600 && text.toLowerCase().includes(STORE_AD.toLowerCase());
    };

    // Home page: blocks with no title at all, like banners. They sit beside
    // the titled sections, and are remembered by a CSS selector.
    function findUntitledBlocks(sections) {
        const taken = sections.flatMap((sec) => sec.els);
        const blocks = new Set();
        const looked = new Set();
        taken.forEach((start) => {
            for (let p = start.parentElement; p && p !== document.body && !looked.has(p); p = p.parentElement) {
                looked.add(p);
                [...p.children].forEach((el) => {
                    if (taken.some((t) => el.contains(t) || t.contains(el))) return;
                    if (el.matches(NOT_A_SECTION) || el.matches(SECTION_LIMITS) || el.querySelector(SECTION_LIMITS)) return;
                    if (el.querySelector('#gh, footer, #glbfooter') || !el.querySelector('img, video, a, picture')) return;
                    blocks.add(el);
                });
            }
        });
        const list = [...blocks];
        const others = [...taken, ...list];
        return list.map((el) => {
            if (isStoreAd([el])) return { title: STORE_AD, subtitle: '', heading: el, els: [el], untitled: true };
            return { title: '', subtitle: '', heading: el, els: [el], untitled: true, selector: selectorFor(el, others) };
        }).filter((sec) => sec.title || sec.selector);
    }

    // A selector that fits this block and none of the others; '' if there isn't one
    function selectorFor(el, others) {
        const steady = (c) => /^[a-z][\w-]*$/i.test(c) && !/\d{3,}/.test(c);
        const classes = (n) => [...n.classList].filter(steady).map((c) => '.' + c);
        const tag = el.tagName.toLowerCase();
        const fits = (sel) => {
            const hits = [...document.querySelectorAll(sel)];
            return hits.includes(el) && !hits.some((n) => n !== el && others.some((o) => o !== el && (n.contains(o) || o.contains(n))));
        };
        const tries = [];
        if (steady(el.id)) tries.push('#' + el.id);
        const own = classes(el);
        tries.push(...own.map((c) => tag + c));
        if (own.length > 1) tries.push(tag + own.join(''));
        const inner = new Set([...el.querySelectorAll('[class]')].slice(0, 40).flatMap(classes));
        inner.forEach((c) => tries.push(`${tag}${own.join('')}:has(${c})`));
        return tries.find((sel) => { try { return fits(sel); } catch { return false; } }) || '';
    }

    // [{ title, subtitle, heading, els }], where els is what to hide: usually one block
    function findSections() {
        const heads = [...document.querySelectorAll(SECTION_HEADINGS)].filter((h) => {
            if (h.closest(NOT_A_SECTION)) return false;
            const len = h.textContent.trim().length;
            return len > 2 && len <= 150 && !isTileTitle(h);
        });
        // With no results list to go by, treat every listing as a real result
        const limits = SECTION_LIMITS + ', ' + (!page.search ? PROTECT_SELECTOR_MYEBAY
            : document.querySelector(RESULTS_LIST) ? RESULTS_LIST : CARD_SELECTOR);
        const offLimits = (el, own) => el.matches(limits) || !!el.querySelector(limits) ||
            heads.some((o) => o !== own && el.contains(o));
        const hasContent = (el) => !!el.querySelector('img, a[href*="/itm/"]') ||
            el.querySelectorAll('a, button, summary, [role="button"]').length >= 3;

        const sections = [];
        heads.forEach((h) => {
            const title = sectionTitle(h);
            if (title.length < 3) return;
            // Smallest block holding the heading and its content…
            let el = h;
            while (el && !hasContent(el)) {
                el = el.parentElement;
                if (!el || offLimits(el, h)) el = null;
            }
            // …plus any wrappers around just that, so no gap is left behind
            const widen = (from) => {
                let e = from;
                while (e.parentElement && e.parentElement.childElementCount === 1 && !offLimits(e.parentElement, h)) e = e.parentElement;
                return e;
            };
            const subtitle = page.home ? sectionSubtitle(h) : '';
            if (el) { sections.push({ title, subtitle, heading: h, els: [widen(el)] }); return; }
            // Heading and content side by side, with other sections around them
            let top = h;
            while (top.parentElement && !offLimits(top.parentElement, h)) top = top.parentElement;
            const els = [top];
            let next = top.nextElementSibling;
            for (let i = 0; i < 3 && next && !next.matches('.ebf-own') && !offLimits(next, h); i++) {
                els.push(next);
                if (hasContent(next)) break;
                next = next.nextElementSibling;
            }
            sections.push({ title, subtitle, heading: h, els });
        });
        if (page.home) {
            sections.forEach((sec) => { if (isStoreAd(sec.els)) Object.assign(sec, { title: STORE_AD, subtitle: '' }); });
            sections.push(...findUntitledBlocks(sections));
        }
        return sections;
    }

    const sectionIsJunk = (sec) => (!!sec.title && hasJunkPhrase(sec.title)) || (!!sec.subtitle && hasJunkPhrase(sec.subtitle));

    function applyJunkFilter() {
        document.querySelectorAll(`[${HIDE_ATTR}="junk"]`).forEach((el) => el.removeAttribute(HIDE_ATTR));
        if (!state.hideJunk) return 0;
        let hidden = 0;
        const hide = (el) => {
            if (isProtected(el) || el.closest(`[${HIDE_ATTR}]`)) return;
            el.setAttribute(HIDE_ATTR, 'junk');
            hidden++;
        };
        // findSections already keeps clear of the real results
        const sections = findSections();
        const junk = sections.filter((sec) => sectionIsJunk(sec));
        const kept = sections.filter((sec) => !junk.includes(sec));
        junk.forEach((sec) => {
            const els = sec.els.filter((el) => !el.closest(`[${HIDE_ATTR}]`));
            els.forEach((el) => el.setAttribute(HIDE_ATTR, 'junk'));
            if (els.length) hidden++;
        });
        if (page.search) document.querySelectorAll(JUNK_SELECTORS.join(',')).forEach(hide);
        const extra = getExtraSelectors().list;
        if (extra.length) document.querySelectorAll(extra.join(',')).forEach(hide);
        // On the home page nearly every section says "Sponsored" somewhere, so
        // only titles count there
        if (!page.home) document.querySelectorAll(RECS_SELECTORS.join(',')).forEach((el) => {
            // A block holding several sections is dealt with section by section
            if (kept.some((sec) => el.contains(sec.heading)) && junk.some((sec) => el.contains(sec.heading))) return;
            if (looksLikeJunk(el, sections)) hide(el);
        });
        if (!page.search) {
            document.querySelectorAll(MYEBAY_JUNK_SELECTORS.join(',')).forEach(hide);
        }
        return hidden;
    }

    // ---------- Shared helpers ----------
    function toCSV(rows) {
        const cell = (v) => {
            const s = String(v ?? '');
            return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
        };
        // BOM so Excel reads £ / € correctly
        return '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
    }

    function downloadFile(content, filename, type) {
        const url = URL.createObjectURL(new Blob([content], { type }));
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
    }

    function escapeHtml(s) {
        return String(s ?? '').replace(/[&<>"']/g, (c) =>
            ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function safeFilePart(s) {
        return String(s).trim().replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'export';
    }

    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    // ---------- Search: CSV export ----------
    async function scrollToBottom() {
        const height = () => document.documentElement.scrollHeight;
        const step = window.innerHeight * 0.8;
        for (let pos = 0; pos < height(); pos += step) {
            window.scrollTo(0, pos);
            setMsg(`Scrolling to load all results… ${Math.min(100, Math.round((pos / height()) * 100))}%`);
            await sleep(700);
        }
        // Keep going until the page stops growing
        let last = height();
        let stable = 0;
        while (stable < 3) {
            window.scrollTo(0, height());
            await sleep(900);
            if (height() === last) stable++;
            else { stable = 0; last = height(); }
        }
        window.scrollTo(0, 0);
        await sleep(500);
    }

    function scrapeCard(card) {
        const link = card.querySelector('a[href*="/itm/"]');
        if (!link) return null;
        const url = link.href.split('?')[0];

        const title = (getCardTitle(card) || link.getAttribute('aria-label') || '')
            .replace(/^New Listing\s*/i, '')
            .replace(/Opens in a new window or tab\.?/gi, '')
            .trim();
        if (!title || title === 'Shop on eBay') return null;

        const text = (sel) => card.querySelector(sel)?.textContent.replace(/\s+/g, ' ').trim() || '';
        const price = text('.s-card__price, .s-item__price');
        const condition = getCardCondition(card)?.text || text('.s-card__subtitle, .s-item__subtitle .SECONDARY_INFO, .s-item__subtitle');

        const attrs = [...card.querySelectorAll('.s-card__attribute-row, .ghno__attribute-row, .s-item__detail')]
            .map((r) => r.textContent.replace(/\s+/g, ' ').trim());
        const shipping = attrs.find((t) => /free delivery|free shipping|\+\s*\$\d/i.test(t)) ||
                         attrs.find((t) => /delivery|shipping/i.test(t)) || '';
        const location = attrs.find((t) => /^Located/i.test(t))?.replace(/^Located( in)?\s*/i, '') || '';
        const seller = attrs.find((t) => /% positive/i.test(t)) || '';
        const sold = attrs.find((t) => /sold|watching|\bbids?\b/i.test(t)) || '';
        const itemId = url.match(/\/itm\/(?:[^/]+\/)?(\d+)/)?.[1] || '';

        return [itemId, title, condition, price, shipping, location, seller, sold, url];
    }

    async function exportSearchCSV(btn) {
        btn.disabled = true;
        btn.textContent = 'Working…';
        try {
            await scrollToBottom();
            applyFilters(); // catch listings that loaded while scrolling
            // Only listings the filters are showing
            const rows = getResultItems()
                .filter((card) => !card.closest(`[${HIDE_ATTR}]`))
                .map(scrapeCard)
                .filter(Boolean);
            if (!rows.length) {
                alert('No listings found to export.\nIf your filters are hiding everything, loosen them and try again.');
                return;
            }
            const header = ['Item ID', 'Title', 'Condition', 'Price', 'Shipping', 'Location', 'Seller', 'Sold/Bids', 'URL'];
            const q = new URLSearchParams(location.search).get('_nkw') || 'results';
            downloadFile(toCSV([header, ...rows]),
                `ebay-${safeFilePart(q)}-${new Date().toISOString().slice(0, 10)}.csv`,
                'text/csv;charset=utf-8;');
            setMsg(`Exported ${rows.length} listing(s).`, 4000);
            btn.textContent = `Export search CSV (${rows.length})`;
        } finally {
            btn.disabled = false;
            if (btn.textContent === 'Working…') btn.textContent = 'Export search CSV';
        }
    }

    // ---------- Watchlist: CSV and HTML export ----------
    // One array per loaded item, in the order of the CSV columns
    function scrapeWatchlist() {
        const rows = [];
        document.querySelectorAll(WATCH_ITEM_SELECTOR).forEach((block) => {
            const titleA = block.querySelector('h3.m-item-3-col__title a');
            const title = titleA?.textContent.trim() || '';
            const url = titleA?.href || '';
            if (!title || !url.includes('/itm/')) return;

            let price = block.querySelector('div.m-item--price span.BOLD')?.textContent.trim() ||
                        block.querySelector('div.m-item--price')?.textContent.replace(/\s+/g, ' ').trim() || '';
            price = price.replace(/Or Buy It Now.*$/i, '').trim();

            const seller = block.querySelector('div.seller-info a.PSEUDOLINK')?.textContent.trim() || '';
            const feedback = block.querySelector('div.seller-info a[href*="feedback_profile"]')
                ?.textContent.trim().match(/\d+(?:\.\d+)?% \([\d,]+\)/)?.[0] || '';
            const condition = block.querySelector('.variations li span.m-item-3-col__text')?.textContent.trim() || '';
            const shipping = block.querySelector('[data-testid="logistics-cost"]')?.textContent.trim() || '';
            const watching = block.querySelector('.hotness .DEFAULT')?.textContent.trim() || '';

            let ended = '';
            if (/ended/i.test(block.querySelector('span.signal--time-sensitive')?.textContent || '')) ended = 'Yes';
            else if (/relisted/i.test(title)) ended = 'Relisted';

            const img = block.querySelector('div.m-image img');
            let imgUrl = img?.getAttribute('data-imgurl') || img?.src || '';
            if (imgUrl.startsWith('//')) imgUrl = 'https:' + imgUrl;

            rows.push([title, price, seller, feedback, condition, shipping, watching, ended, url, imgUrl]);
        });
        return rows;
    }

    const exportWatchlistCSV = (btn) => runExport(btn, async () => {
        await scrollToBottom(); // loads every item
        const rows = scrapeWatchlist();
        if (!rows.length) {
            setMsg('');
            alert('No watchlist items found on this page.');
            return;
        }
        const header = ['Title', 'Price', 'Seller', 'Feedback', 'Condition', 'Shipping', 'Watching', 'Ended/Relisted', 'URL', 'Image URL'];
        downloadFile(toCSV([header, ...rows]), `ebay-watchlist-${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv;charset=utf-8;');
        setMsg(`Exported ${rows.length} item(s).`, 4000);
    });

    // Fetch a picture as a data: URL so it can be saved inside the HTML file.
    // Gives '' on failure; the export then links to eBay's copy instead.
    function fetchImageData(url) {
        return new Promise((resolve) => {
            if (!/^https:\/\/i\.ebayimg\.com\//.test(url)) return resolve('');
            GM_xmlhttpRequest({
                method: 'GET', url, responseType: 'blob', timeout: 15000,
                onload: (r) => {
                    if (r.status !== 200 || !r.response) return resolve('');
                    const reader = new FileReader();
                    reader.onload = () => {
                        const data = String(reader.result);
                        if (data.startsWith('data:image/')) return resolve(data);
                        // Some setups drop the type; browsers work it out from the bytes
                        resolve(data.replace(/^data:[^;,]*/, 'data:image/jpeg'));
                    };
                    reader.onerror = () => resolve('');
                    reader.readAsDataURL(r.response);
                },
                onerror: () => resolve(''),
                ontimeout: () => resolve(''),
            });
        });
    }

    // Turn picture links into saved pictures, a few at a time
    async function savePictures(urls) {
        const pics = urls.map((u) => u.replace(/\/s-l\d+\./, '/s-l300.'));
        let next = 0;
        let done = 0;
        let missed = 0;
        const worker = async () => {
            while (next < pics.length) {
                const i = next++;
                const data = await fetchImageData(pics[i]);
                if (data) pics[i] = data;
                else missed++;
                setMsg(`Saving pictures… ${++done}/${pics.length}`);
            }
        };
        await Promise.all([1, 2, 3, 4].map(worker));
        return { pics, missed };
    }

    async function exportWatchlistHTML(btn) {
        btn.disabled = true;
        btn.textContent = 'Working…';
        try {
            await scrollToBottom(); // loads every item and its picture
            const rows = scrapeWatchlist();
            if (!rows.length) {
                setMsg('');
                alert('No watchlist items found on this page.');
                return;
            }

            const { pics, missed } = await savePictures(rows.map((r) => r[9]));
            downloadFile(buildWatchlistHTML(rows, pics),
                `ebay-watchlist-${new Date().toISOString().slice(0, 10)}.html`, 'text/html;charset=utf-8;');
            setMsg(`Exported ${rows.length} item(s).` +
                (missed ? ` ${missed} picture(s) couldn't be saved inside the file.` : ''), 6000);
        } catch (err) {
            setMsg('');
            reportError('exporting watchlist', err);
        } finally {
            btn.disabled = false;
            btn.textContent = 'Export watchlist (HTML)';
        }
    }

    function buildWatchlistHTML(rows, pics) {
        const e = escapeHtml;
        const cards = rows.map(([title, price, seller, feedback, condition, shipping, watching, ended, url], i) => {
            const id = url.match(/\/itm\/(?:[^/?]+\/)?(\d+)/)?.[1];
            const link = e(id ? `https://www.ebay.com/itm/${id}` : url);
            const pic = /^(https:|data:image\/)/.test(pics[i]) ? `<img src="${e(pics[i])}" alt="" loading="lazy">` : '<span>No picture</span>';
            const line = (cls, text) => (text ? `<div class="${cls}">${e(text)}</div>` : '');
            const amount = price.replace(/,(?=\d{3})/g, '').match(/\d+(?:\.\d+)?/)?.[0] || '';
            return `<article class="card${ended === 'Yes' ? ' ended' : ''}" data-price="${amount}" data-seller="${e(seller)}">
  <a class="pic" href="${link}" target="_blank" rel="noopener" tabindex="-1">${pic}${ended ? `<b class="tag">${ended === 'Yes' ? 'Ended' : 'Relisted'}</b>` : ''}</a>
  <div class="info">
    <div class="c wide"><a class="title" href="${link}" target="_blank" rel="noopener">${e(title)}</a></div>
    <div class="c">${line('price', price)}${line('', shipping)}</div>
    <div class="c">${line('', condition)}</div>
    <div class="c">${line('', watching)}</div>
    <div class="c">${line('', seller)}${line('small', feedback)}</div>
  </div>
</article>`;
        }).join('\n');
        const endedCount = rows.filter((r) => r[7] === 'Yes').length;
        return buildListPage({
            name: 'Watchlist',
            key: 'ebayWatchlist.',
            sub: `${rows.length} item${rows.length === 1 ? '' : 's'}${endedCount ? `, ${endedCount} ended` : ''}`,
            cards,
            hideLabel: endedCount ? 'Hide ended' : '',
            sorts: [['', 'Watchlist order']],
            columns: [['Item', 'minmax(0,1fr)'], ['Price', '150px'], ['Condition', '130px'], ['Watching', '120px'], ['Seller', '170px']],
        });
    }

    // The page around the cards: search box, sorting, grid/list, styles.
    // `sub` and `cards` are HTML; everything else is plain text.
    function buildListPage({ name, key, sub, cards, hideLabel, sorts, columns }) {
        const e = escapeHtml;
        const date = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
        const options = [...sorts, ['price', 'Price: low to high'], ['price-desc', 'Price: high to low'],
            ['name', 'Name: A to Z'], ['name-desc', 'Name: Z to A'], ['seller', 'Seller: A to Z']]
            .map(([value, label]) => `  <option value="${value}">${label}</option>`).join('\n');

        return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>eBay ${name} – ${e(date)}</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;padding:24px;background:#f4f5f7;color:#191919;font:14px/1.45 Arial,sans-serif}
  header,main{max-width:1400px;margin:0 auto}
  h1{margin:0;font-size:24px}
  .sub{color:#555;margin:4px 0 14px}
  .tools{display:flex;flex-wrap:wrap;gap:14px;align-items:center;margin-bottom:18px}
  .tools input[type=search]{width:280px;max-width:100%;height:36px;padding:0 12px;border:1px solid #bbb;border-radius:8px;font:inherit}
  main{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:16px}
  .card{display:flex;flex-direction:column;background:#fff;border:1px solid #ddd;border-radius:10px;overflow:hidden}
  .card[hidden]{display:none}
  .pic{position:relative;display:flex;align-items:center;justify-content:center;aspect-ratio:1;background:#fafafa;color:#777;text-decoration:none}
  .pic img{width:100%;height:100%;object-fit:contain}
  .tag{position:absolute;top:8px;left:8px;padding:2px 9px;border-radius:10px;background:#444;color:#fff;font-size:12px}
  .ended .pic img{opacity:.5}
  .info{padding:12px;color:#555;overflow-wrap:anywhere}
  .title{display:block;margin-bottom:6px;color:#0654ba;font-weight:bold;text-decoration:none}
  .title:hover{text-decoration:underline}
  .price{color:#191919;font-size:18px;font-weight:bold}
  .small{font-size:12px}
  .c:empty,.head{display:none}
  .info a:not(.title){color:#0654ba}
  .tools select,.views button{height:36px;padding:0 12px;border:1px solid #bbb;border-radius:8px;background:#fff;color:#191919;font:inherit;cursor:pointer}
  .views{display:flex}
  .views button:first-child{border-radius:8px 0 0 8px}
  .views button:last-child{border-radius:0 8px 8px 0;border-left:0}
  .views button[aria-pressed=true]{background:#0654ba;border-color:#0654ba;color:#fff}
  main.list{display:block;background:#fff;border:1px solid #ddd;border-radius:10px;overflow:clip}
  .list .card{flex-direction:row;align-items:center;gap:14px;padding:8px 14px;border:0;border-bottom:1px solid #e5e5e5;border-radius:0}
  .list .pic{flex:none;width:72px;border-radius:6px;overflow:hidden;font-size:11px;text-align:center}
  .list .tag{top:auto;bottom:0;left:0;right:0;padding:1px 0;border-radius:0;font-size:11px;text-align:center}
  .list .info{flex:1;min-width:0;padding:0;display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 16px}
  .list .wide{flex:1 0 100%}
  .list .title{margin:0}
  .list .price{font-size:16px}
  @media (min-width:960px){
    .list .card,.list .head{display:grid;grid-template-columns:72px ${columns.map((c) => c[1]).join(' ')};gap:0 16px;align-items:center;padding:8px 14px}
    .list .card[hidden]{display:none}
    .list .info{display:contents}
    .list .c{display:block;min-width:0;overflow-wrap:anywhere;color:#555}
    .list .lbl{display:none}
    .list .head{position:sticky;top:0;z-index:1;background:#eef0f3;border-bottom:1px solid #ddd;color:#444;font-size:12px;font-weight:bold}
  }
  @media print{body{background:#fff;padding:0}.tools{display:none}.card{break-inside:avoid}main:not(.list){grid-template-columns:repeat(4,1fr)}}
</style></head><body>
<header><h1>eBay ${name}</h1>
<div class="sub">${sub} · saved ${e(date)}</div>
<div class="tools"><input type="search" id="q" placeholder="Find in this list" aria-label="Find in this list">
<label>Sort by <select id="s">
${options}
</select></label>
<div class="views" role="group" aria-label="Layout"><button type="button" data-view="grid" aria-pressed="false">Grid</button><button type="button" data-view="list" aria-pressed="true">List</button></div>
${hideLabel ? `<label><input type="checkbox" id="h"> ${hideLabel}</label>` : ''}<span id="n" role="status"></span></div></header>
<main class="list">
<div class="head"><span></span>${columns.map((c) => `<span>${c[0]}</span>`).join('')}</div>
${cards}
</main>
<script>
  const q = document.getElementById('q'), h = document.getElementById('h'), n = document.getElementById('n');
  const cards = [...document.querySelectorAll('.card')];
  const run = () => {
    const words = q.value.toLowerCase().split(/\\s+/).filter(Boolean);
    let shown = 0;
    cards.forEach((c) => {
      const text = c.textContent.toLowerCase();
      c.hidden = (h && h.checked && c.classList.contains('ended')) || !words.every((w) => text.includes(w));
      if (!c.hidden) shown++;
    });
    n.textContent = shown < cards.length ? 'Showing ' + shown + ' of ' + cards.length : '';
  };
  q.addEventListener('input', run);
  if (h) h.addEventListener('change', run);

  const main = document.querySelector('main'), s = document.getElementById('s');
  const name = (c) => c.querySelector('.title').textContent.trim();
  const az = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
  // Items with no price or seller go last, whichever way it's sorted
  const blankLast = (a, b, cmp) => (!a || !b ? (a ? 0 : 1) - (b ? 0 : 1) : cmp(a, b));
  const sorts = {
    'price': (a, b) => blankLast(a.dataset.price, b.dataset.price, (x, y) => x - y),
    'price-desc': (a, b) => blankLast(a.dataset.price, b.dataset.price, (x, y) => y - x),
    'newest': (a, b) => blankLast(a.dataset.date, b.dataset.date, (x, y) => az(y, x)),
    'oldest': (a, b) => blankLast(a.dataset.date, b.dataset.date, az),
    'name': (a, b) => az(name(a), name(b)),
    'name-desc': (a, b) => az(name(b), name(a)),
    'seller': (a, b) => blankLast(a.dataset.seller, b.dataset.seller, az),
  };
  // Browser storage only remembers the choices; the page works without it
  const save = (k, v) => { try { localStorage.setItem('${key}' + k, v); } catch (e) {} };
  const load = (k) => { try { return localStorage.getItem('${key}' + k) || ''; } catch (e) { return ''; } };
  const sort = () => main.append(...(sorts[s.value] ? [...cards].sort(sorts[s.value]) : cards));
  const buttons = [...document.querySelectorAll('.views button')];
  const setView = (v) => {
    main.classList.toggle('list', v === 'list');
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === v)));
  };
  s.addEventListener('change', () => { sort(); save('sort', s.value); });
  buttons.forEach((b) => b.addEventListener('click', () => { setView(b.dataset.view); save('view', b.dataset.view); }));
  if (sorts[load('sort')]) { s.value = load('sort'); sort(); }
  setView(load('view') === 'grid' ? 'grid' : 'list');
</script></body></html>`;
    }

    // ---------- Watchlist: restore from a backup ----------
    // eBay can't import a watchlist, so a second tab opens each listing in
    // turn and presses eBay's own "Add to watchlist" button. The job is kept
    // in Tampermonkey's storage, so it can be stopped and continued.
    // job: { items: [{ id, title, result }], i, tries, run, status, skipped, note }
    //   status: 'ready', 'running', 'paused' or 'done'
    //   result: 'added', 'already', 'ended' or 'failed'
    const RESTORE_KEY = 'restoreJob';
    const RESTORE_MARK = 'ebfRestore';
    const RESTORE_PAUSE = 2000;   // wait between listings, in ms
    const RESTORE_MAX_FAILS = 3;  // failures in a row before it stops by itself

    const getJob = () => GM_getValue(RESTORE_KEY, null);
    // Always change the latest copy, as two tabs use it
    function updateJob(change) {
        const job = getJob();
        if (!job) return null;
        change(job);
        GM_setValue(RESTORE_KEY, job);
        return job;
    }
    // The part after ? makes the browser really reload; the part after #
    // survives being redirected
    const restoreUrl = (job) => `https://www.ebay.com/itm/${job.items[job.i].id}?ebf=${job.run}#${RESTORE_MARK}=${job.run}`;

    function parseCSV(text) {
        const src = text.replace(/^\uFEFF/, '');
        const first = src.split(/\r?\n/, 1)[0];
        const sep = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
        const rows = [[]];
        let cell = '';
        let quoted = false;
        for (let i = 0; i < src.length; i++) {
            const c = src[i];
            if (quoted) {
                if (c !== '"') cell += c;
                else if (src[i + 1] === '"') { cell += '"'; i++; }
                else quoted = false;
            } else if (c === '"') quoted = true;
            else if (c === sep) { rows.at(-1).push(cell); cell = ''; }
            else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); }
            else if (c !== '\r') cell += c;
        }
        rows.at(-1).push(cell);
        return rows;
    }

    // Reads either kind of watchlist backup; null when it isn't one
    function readBackup(text) {
        const idOf = (url) => (url || '').match(/\/itm\/(?:[^/?]+\/)?(\d+)/)?.[1] || '';
        let items;
        if (/^\s*<!doctype html/i.test(text)) {
            const doc = new DOMParser().parseFromString(text, 'text/html');
            if (!/^eBay Watchlist/.test(doc.title)) return null;
            items = [...doc.querySelectorAll('.card')].map((c) => {
                const a = c.querySelector('a.title');
                return { id: idOf(a?.getAttribute('href')), title: a?.textContent.trim() || '', ended: c.classList.contains('ended') };
            });
        } else {
            const [head, ...rows] = parseCSV(text);
            const col = (name) => head.findIndex((h) => h.trim() === name);
            const [t, u, e] = [col('Title'), col('URL'), col('Ended/Relisted')];
            if (t < 0 || u < 0 || e < 0) return null;
            items = rows.map((r) => ({ id: idOf(r[u]), title: r[t] || '', ended: r[e] === 'Yes' }));
        }
        return items.filter((it) => it.id);
    }

    function chooseBackup(btn) {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.csv,.html,.htm';
        input.multiple = true;
        input.addEventListener('change', () => runExport(btn, async () => {
            const found = new Map();
            for (const file of input.files) {
                const items = readBackup(await file.text());
                if (!items) { alert(`"${file.name}" isn't a watchlist backup made by this script.`); return; }
                items.forEach((it) => { if (!found.has(it.id) || !it.ended) found.set(it.id, it); });
            }
            if (!found.size) { alert('No listings found in that file.'); return; }
            await scrollToBottom(); // so everything you already watch is known
            setMsg('');
            const have = new Set(scrapeWatchlist().map((r) => r[8].match(/\/itm\/(?:[^/?]+\/)?(\d+)/)?.[1]));
            const all = [...found.values()];
            const already = all.filter((it) => have.has(it.id)).length;
            const ended = all.filter((it) => !have.has(it.id) && it.ended).length;
            // Bottom of the list first, so the top one is the newest again
            const items = all.filter((it) => !have.has(it.id) && !it.ended).reverse().map(({ id, title }) => ({ id, title }));
            const skipped = [already && `${already} already on your watchlist`, ended && `${ended} had already ended`].filter(Boolean).join(', ');
            if (!items.length) { alert(`Nothing to add: ${skipped}.`); return; }
            GM_setValue(RESTORE_KEY, { items, i: 0, tries: 0, run: 0, status: 'ready', skipped, note: '' });
            renderRestore();
        }));
        input.click();
    }

    // Has to run straight from a click, or the browser blocks the new tab
    function startRestore() {
        const job = updateJob((j) => {
            // Tried twice and never got through: leave that one out
            if (j.tries >= 2) { j.items[j.i].result = 'failed'; j.i++; j.tries = 0; }
            j.run = Date.now();
            j.note = '';
            j.status = j.i < j.items.length ? 'running' : 'done';
            if (j.status === 'running') j.tries++;
        });
        if (job?.status === 'running' && !window.open(restoreUrl(job), RESTORE_MARK)) {
            updateJob((j) => { j.status = 'paused'; j.tries--; j.note = 'Your browser blocked the new tab. Allow pop-ups for eBay, then continue.'; });
        }
        renderRestore();
    }

    function stopRestore() {
        updateJob((j) => { if (j.status === 'running') j.status = 'paused'; });
        renderRestore();
    }

    function restoreSummary(job) {
        const n = (res) => job.items.filter((it) => it.result === res).length;
        return [`${n('added')} added`, n('already') && `${n('already')} already watched`,
            n('ended') && `${n('ended')} ended or gone`, n('failed') && `${n('failed')} couldn't be added`].filter(Boolean).join(', ');
    }

    // The restore part of the watchlist panel
    function renderRestore() {
        if (!restoreBox) return;
        const job = getJob();
        const key = JSON.stringify(job && [job.status, job.i, job.run, job.note]);
        if (restoreShown === key) return;
        restoreShown = key;
        restoreBox.replaceChildren();
        if (!job) {
            const b = makeButton('Restore watchlist from backup', chooseBackup);
            b.title = 'Choose a CSV or HTML file saved with the buttons above';
            restoreBox.appendChild(b);
            return;
        }
        const box = document.createElement('div');
        box.style.cssText = 'padding:8px;margin-bottom:8px;border:1px solid #0064d2;border-radius:4px;font-size:12px;line-height:1.4;';
        const line = (t) => { const d = document.createElement('div'); d.textContent = t; d.style.marginBottom = '6px'; box.appendChild(d); };
        const discard = (label) => makeButton(label, () => { GM_setValue(RESTORE_KEY, null); renderRestore(); });
        const left = job.items.length - job.i;
        if (job.status === 'ready') {
            line(`Ready to add ${left} listing${left === 1 ? '' : 's'}.${job.skipped ? ` Left out: ${job.skipped}.` : ''}`);
            line('A new tab will open them one by one and press "Add to watchlist". Leave it open until it finishes.');
            box.append(makeButton('Start', startRestore), discard('Cancel'));
        } else if (job.status === 'running') {
            line(`Restoring… ${job.i} of ${job.items.length} done, in the other tab.`);
            line('If it gets stuck, check that tab, then press Stop and Continue. A listing that sticks twice is skipped.');
            box.append(makeButton('Stop', stopRestore));
        } else if (job.status === 'paused') {
            line(`Paused with ${left} left. So far: ${restoreSummary(job)}.`);
            if (job.note) line(job.note);
            box.append(makeButton('Continue', startRestore), discard('Give up on the rest'));
        } else {
            line(`Finished: ${restoreSummary(job)}. Refresh this page to see them.`);
            const missed = job.items.filter((it) => it.result === 'failed' || it.result === 'ended');
            if (missed.length) {
                line('Not added:');
                const list = document.createElement('div');
                list.style.cssText = 'max-height:140px;overflow-y:auto;margin-bottom:8px;';
                missed.forEach((it) => {
                    const a = document.createElement('a');
                    a.href = `https://www.ebay.com/itm/${it.id}`;
                    a.target = '_blank';
                    a.rel = 'noopener';
                    a.textContent = `${it.title || it.id}${it.result === 'ended' ? ' (ended)' : ''}`;
                    a.style.cssText = 'display:block;margin-bottom:4px;color:#0064d2;';
                    list.appendChild(a);
                });
                box.appendChild(list);
            }
            if (job.items.some((it) => it.result === 'failed')) {
                box.append(makeButton('Try the failed ones again', () => {
                    updateJob((j) => {
                        j.items = j.items.filter((it) => it.result === 'failed').map(({ id, title }) => ({ id, title }));
                        Object.assign(j, { i: 0, tries: 0, skipped: '' });
                    });
                    startRestore();
                }));
            }
            box.append(discard('OK'));
        }
        box.lastElementChild.style.marginBottom = '0';
        restoreBox.appendChild(box);
    }

    // This listing's own watch button. Only looks in the places eBay keeps
    // it: the hearts in "similar items" strips belong to other listings.
    function findWatchButton() {
        const places = '.x-watch-action, [data-testid="x-watch-action"], .x-watch-heart, [data-testid="x-watch-heart"], #watchBtn_btn, [id^="watchBtn_btn"], .x-watch-heart-btn';
        for (const place of document.querySelectorAll(places)) {
            const btns = place.matches('a, button') ? [place] : place.querySelectorAll('a, button');
            for (const el of btns) {
                const label = `${el.getAttribute('aria-label') || ''} ${el.textContent}`;
                if (/add to watch\s*list|^\s*watch\s*$/i.test(label)) return { el, watching: false };
                if (/watching|remove from watch|unwatch/i.test(label)) return { el, watching: true };
            }
        }
        return null;
    }

    // Listing page, in the tab doing the restoring
    async function runRestoreStep() {
        const fromUrl = location.hash.match(new RegExp(`${RESTORE_MARK}=(\\d+)`))?.[1];
        let run = fromUrl;
        try { // backup, in case eBay tidies the marker out of the address
            if (fromUrl) sessionStorage.setItem(RESTORE_MARK, fromUrl);
            else run = sessionStorage.getItem(RESTORE_MARK);
        } catch { /* the address alone will do */ }
        const mine = () => { const j = getJob(); return !!j && j.status === 'running' && String(j.run) === run; };
        if (!run || !mine()) return;

        const job = getJob();
        const item = job.items[job.i];
        const note = showNote(`Restoring your watchlist: ${job.i + 1} of ${job.items.length}`);
        const stop = document.createElement('button');
        stop.type = 'button';
        stop.textContent = 'Stop';
        stop.style.cssText = 'display:block;margin-top:8px;padding:4px 14px;border:1px solid #0064d2;border-radius:4px;background:#fff;color:#0064d2;font:bold 13px Arial,sans-serif;cursor:pointer;';
        stop.addEventListener('click', (e) => {
            e.stopPropagation();
            stopRestore();
            note.textContent = 'Stopped. You can continue from your watchlist page.';
        });
        note.appendChild(stop);

        let result = 'failed';
        const here = location.pathname.match(/\/itm\/(?:[^/]+\/)?(\d+)/)?.[1];
        if (here !== item.id) {
            result = 'ended'; // eBay sent us to a different listing instead
        } else {
            const btn = await waitFor(findWatchButton, 8000);
            if (!mine()) return;
            const gone = /(listing|auction|bidding|item)\s+(was |has |is |on this item has )?(ended|sold|no longer available)/i;
            if (btn?.watching) result = 'already';
            else if (btn) {
                await sleep(500); // the button can be there before it works
                if (!mine()) return;
                findWatchButton()?.el.click();
                if (await waitFor(() => findWatchButton()?.watching, 8000)) result = 'added';
            } else if (gone.test((document.querySelector('main, #mainContent') || document.body).innerText.slice(0, 5000))) result = 'ended';
        }

        const next = updateJob((j) => {
            if (String(j.run) !== run || j.i !== job.i) return;
            j.items[j.i].result = result;
            j.i++;
            j.tries = 0;
            if (j.i >= j.items.length) { j.status = 'done'; return; }
            const last = j.items.slice(Math.max(0, j.i - RESTORE_MAX_FAILS), j.i);
            if (last.length === RESTORE_MAX_FAILS && last.every((it) => it.result === 'failed') && j.status === 'running') {
                j.status = 'paused';
                j.note = `Stopped because ${RESTORE_MAX_FAILS} in a row couldn't be added. Your watchlist may be full, or eBay may have changed its page.`;
            }
        });
        if (!next) return;
        if (next.status === 'done') { note.textContent = `Watchlist restored: ${restoreSummary(next)}. You can close this tab.`; return; }
        if (!mine()) { note.textContent = next.note || 'Stopped. You can continue from your watchlist page.'; return; }
        await sleep(RESTORE_PAUSE);
        if (!mine()) return;
        location.href = restoreUrl(updateJob((j) => { j.tries++; }));
    }

    // ---------- Purchases: CSV and HTML export ----------
    const ORDER_SELECTOR = '.m-order-card';

    // One entry per item, so an order with three items gives three
    function scrapePurchases() {
        const rows = [];
        const seen = new Set();
        const clean = (t) => (t || '').replace(/\s+/g, ' ').trim();
        const text = (root, sel) => {
            const el = root.querySelector(sel);
            if (!el) return '';
            const clone = el.cloneNode(true);
            clone.querySelectorAll('.clipped, .sr-only').forEach((n) => n.remove());
            return clean(clone.textContent);
        };
        const INFO = '.container-item-col__info-item-info-';

        document.querySelectorAll(ORDER_SELECTOR).forEach((card) => {
            // "Order date: … / Order total: … / Order number: …"
            const facts = {};
            card.querySelectorAll('.primary__item--item-text-label').forEach((l) => {
                facts[clean(l.textContent).replace(/:$/, '').toLowerCase()] = clean(l.nextElementSibling?.textContent);
            });
            const orderNo = facts['order number'] || card.dataset.orderId || '';
            const rawDate = facts['order date'] || '';
            const d = new Date(rawDate);
            const date = rawDate && !isNaN(d)
                ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '';
            const status = text(card, '.primaryMessage');
            const orderUrl = card.querySelector('a[data-action="VIEW_ORDER_DETAILS"], a[href*="order.ebay.com/"]')?.href || '';

            card.querySelectorAll('[input-listing-id]').forEach((item) => {
                const titleA = item.querySelector(INFO + 'title a') || item.querySelector('h3 a[href*="/itm/"]');
                const id = item.getAttribute('input-listing-id') || titleA?.href.match(/\/itm\/(?:[^/?]+\/)?(\d+)/)?.[1] || '';
                const title = clean(titleA?.textContent) || text(item, INFO + 'title');
                if (!title) return;

                // eBay can show an order in two sections; its transaction
                // number tells a repeat from buying the same thing twice
                const trans = item.querySelector('a[href*="trans" i]')?.href.match(/trans(?:action)?_?id=(\d+)/i)?.[1];
                if (trans && trans !== '0') {
                    const k = `${orderNo}/${id}/${trans}`;
                    if (seen.has(k)) return;
                    seen.add(k);
                }

                const img = item.querySelector('.m-image img, .container-item-col-img img');
                let image = img?.getAttribute('data-imgurl') || img?.src || '';
                if (image.startsWith('//')) image = 'https:' + image;
                rows.push({
                    date, rawDate, status, orderNo, orderUrl, title, image,
                    total: facts['order total'] || '',
                    price: text(item, INFO + 'additionalPrice'),
                    details: [...item.querySelectorAll(INFO + 'aspectValuesList > div')].map((n) => clean(n.textContent)).filter(Boolean).join(', '),
                    seller: text(item, INFO + 'sellerInfo a'),
                    delivery: text(item, '.fake-notice__title'),
                    returns: text(item, '.fake-notice__additionalText'),
                    note: clean(item.querySelector('.m-notes-v2 textarea')?.value),
                    tracking: item.querySelector('a[href*="/ship/trk/"]')?.href || '',
                    url: id ? `https://www.ebay.com/itm/${id}` : titleA?.href || '',
                });
            });
        });
        return rows;
    }

    const isCanceledOrRefunded = (r) => /\bcancell?ed\b|\brefund(ed| issued| sent)\b/i.test(r.status) && !/partial/i.test(r.status);

    // Adds up order totals, counting each order once; one sum per currency
    function sumOrders(rows) {
        const orders = new Set();
        const cents = new Map();
        rows.forEach((r, i) => {
            const k = r.orderNo || 'row' + i;
            if (orders.has(k)) return;
            orders.add(k);
            const m = r.total.replace(/,(?=\d{3})/g, '').match(/^(\D*)(\d+(?:\.\d+)?)/);
            if (m && !isCanceledOrRefunded(r)) cents.set(m[1], (cents.get(m[1]) || 0) + Math.round(m[2] * 100));
        });
        const sums = [...cents].map(([cur, c]) =>
            cur + (c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
        return { count: orders.size, sum: sums.join(' + ') };
    }

    const purchaseFile = (ext) => {
        // Which period eBay is showing, e.g. "2025", for the file name
        const f = purchasePeriod();
        return `ebay-purchases-${f ? safeFilePart(f).toLowerCase() + '-' : ''}${new Date().toISOString().slice(0, 10)}.${ext}`;
    };
    function purchasePeriod() {
        return document.querySelector('button[aria-label^="See orders"]')?.getAttribute('aria-label').replace(/^See orders:?\s*/i, '').trim() || '';
    }

    async function loadPurchases() {
        await scrollToBottom();
        const rows = scrapePurchases();
        if (!rows.length) {
            setMsg('');
            alert(document.querySelector(ORDER_SELECTOR)
                ? 'Found orders, but couldn\'t read them. eBay\'s layout may have changed.'
                : 'No orders found on this page.');
        }
        return rows;
    }

    async function runExport(btn, work) {
        const label = btn.textContent;
        btn.disabled = true;
        btn.textContent = 'Working…';
        try { await work(); } catch (err) { setMsg(''); reportError('exporting', err); } finally {
            btn.disabled = false;
            btn.textContent = label;
        }
    }

    const exportPurchasesCSV = (btn) => runExport(btn, async () => {
        const rows = await loadPurchases();
        if (!rows.length) return;
        const header = ['Order date', 'Title', 'Details', 'Price', 'Order total', 'Seller', 'Status', 'Delivery', 'Returns', 'Order number', 'Note', 'Item URL', 'Order URL', 'Tracking URL', 'Image URL'];
        // The order total goes on an order's first row only, so the column adds up
        const seen = new Set();
        const lines = rows.map((r) => {
            const first = !r.orderNo || !seen.has(r.orderNo);
            seen.add(r.orderNo);
            return [r.date || r.rawDate, r.title, r.details, r.price, first ? r.total : '', r.seller, r.status, r.delivery, r.returns,
                r.orderNo, r.note, r.url, r.orderUrl, r.tracking, r.image];
        });
        downloadFile(toCSV([header, ...lines]), purchaseFile('csv'), 'text/csv;charset=utf-8;');
        setMsg(`Exported ${rows.length} item(s).`, 6000);
    });

    const exportPurchasesHTML = (btn) => runExport(btn, async () => {
        const rows = await loadPurchases();
        if (!rows.length) return;
        const { pics, missed } = await savePictures(rows.map((r) => r.image));
        downloadFile(buildPurchasesHTML(rows, pics), purchaseFile('html'), 'text/html;charset=utf-8;');
        setMsg(`Exported ${rows.length} item(s).` +
            (missed ? ` ${missed} picture(s) couldn't be saved inside the file.` : ''), 6000);
    });

    function buildPurchasesHTML(rows, pics) {
        const e = escapeHtml;
        const itemsIn = {};
        rows.forEach((r) => { itemsIn[r.orderNo] = (itemsIn[r.orderNo] || 0) + 1; });
        const cards = rows.map((r, i) => {
            const off = isCanceledOrRefunded(r);
            const amount = r.price.replace(/,(?=\d{3})/g, '').match(/\d+(?:\.\d+)?/)?.[0] || '';
            const pic = /^(https:|data:image\/)/.test(pics[i]) ? `<img src="${e(pics[i])}" alt="" loading="lazy">` : '<span>No picture</span>';
            const line = (t) => (t ? `<div>${e(t)}</div>` : '');
            const link = (href, t) => (/^https:/.test(href) ? `<a href="${e(href)}" target="_blank" rel="noopener">${e(t)}</a>` : e(t));
            const n = itemsIn[r.orderNo];
            // The link says it all, so it replaces eBay's "Tracking available"
            const trackable = /^https:/.test(r.tracking) && !off;
            const total = r.total && (n > 1 || r.total !== r.price) ? `Total ${r.total}${n > 1 ? ` for ${n} items` : ''}` : '';
            return `<article class="card${off ? ' ended' : ''}" data-price="${amount}" data-date="${r.date}" data-seller="${e(r.seller)}">
  <a class="pic" href="${e(r.url)}" target="_blank" rel="noopener" tabindex="-1">${pic}${off ? `<b class="tag">${/cancel/i.test(r.status) ? 'Canceled' : 'Refunded'}</b>` : ''}</a>
  <div class="info">
    <div class="c wide"><a class="title" href="${e(r.url)}" target="_blank" rel="noopener">${e(r.title)}</a>${line(r.details)}${line(r.note && 'Note: ' + r.note)}</div>
    <div class="c">${r.price ? `<div class="price">${e(r.price)}</div>` : ''}</div>
    <div class="c">${r.rawDate ? `<div><span class="lbl">Ordered </span>${e(r.rawDate)}</div>` : ''}</div>
    <div class="c">${trackable && /^tracking available$/i.test(r.status) ? '' : line(r.status)}${line(r.delivery)}${trackable ? `<div>${link(r.tracking, 'Track package')}</div>` : ''}</div>
    <div class="c">${r.seller ? `<div><span class="lbl">Seller: </span>${e(r.seller)}</div>` : ''}</div>
    <div class="c">${r.orderNo ? `<div><span class="lbl">Order </span>${link(r.orderUrl, r.orderNo)}</div>` : ''}${line(total)}</div>
    <div class="c">${invoiceUrl(r.orderUrl) ? `<div><span class="lbl">Invoice: </span>${link(invoiceUrl(r.orderUrl, 'pdf'), 'Save PDF')}</div><div>${link(invoiceUrl(r.orderUrl), 'Print')}</div>` : ''}</div>
  </div>
</article>`;
        }).join('\n');

        const { count, sum } = sumOrders(rows);
        const offCount = new Set(rows.filter(isCanceledOrRefunded).map((r) => r.orderNo)).size;
        const period = purchasePeriod();
        return buildListPage({
            name: 'Purchases',
            key: 'ebayPurchases.',
            sub: [
                `${rows.length} item${rows.length === 1 ? '' : 's'} in ${count} order${count === 1 ? '' : 's'}`,
                period && `showing: ${e(period)}`,
                sum && `<b>Total ${e(sum)}</b>${offCount ? ` (leaving out ${offCount} canceled or refunded)` : ''}`,
            ].filter(Boolean).join(' · '),
            cards,
            hideLabel: offCount ? 'Hide canceled and refunded' : '',
            sorts: [['', 'eBay order'], ['newest', 'Date: newest first'], ['oldest', 'Date: oldest first']],
            columns: [['Item', 'minmax(0,1fr)'], ['Price', '110px'], ['Ordered', '100px'], ['Status', '180px'], ['Seller', '130px'], ['Order', '130px'], ['Invoice', '80px']],
        });
    }

    // ---------- Orders: invoice as PDF, or printed ----------
    // The buttons open the order's details page with a marker. There, the
    // script presses eBay's own "Printer friendly page", then either presses
    // "Print page" or builds a PDF from what that window shows.
    const PRINT_PARAM = 'ebfPrint';
    const PRINT_DIALOG = '[role="dialog"][aria-label="Printer friendly page"]';

    function invoiceUrl(orderUrl, how = 'print') { // or 'pdf'
        try {
            const u = new URL(orderUrl);
            if (u.origin !== 'https://order.ebay.com') return '';
            u.searchParams.set(PRINT_PARAM, how);
            return u.href;
        } catch { return ''; }
    }

    // Where the invoice button goes: under the item's "More actions" button
    function findActionSlot(card) {
        const more = [...card.querySelectorAll('[input-listing-id] button, [input-listing-id] a, [input-listing-id] [role="button"]')]
            .find((b) => /^more actions/i.test(b.textContent.trim()) && b.getBoundingClientRect().height > 0);
        if (!more) return null;
        // Step out of any wrappers drawn around just that button
        const limit = more.getBoundingClientRect().height * 1.4;
        let el = more;
        while (el.parentElement && el.parentElement !== card && el.parentElement.getBoundingClientRect().height <= limit) el = el.parentElement;
        return el;
    }

    // Purchases page: one "Print invoice" button per order
    function addInvoiceButtons() {
        document.querySelectorAll(ORDER_SELECTOR).forEach((card) => {
            const details = card.querySelector('a[data-action="VIEW_ORDER_DETAILS"]');
            if (!details || !invoiceUrl(details.href)) return;
            const slot = findActionSlot(card);
            let box = card.querySelector('.ebf-invoice');
            if (box && (!slot || box.previousElementSibling === slot)) return;
            box?.remove();
            const id = new URL(details.href).searchParams.get('orderId');
            const a = document.createElement('a');
            a.className = 'ebf-own fake-btn fake-btn--secondary'; // eBay's own button look
            a.href = invoiceUrl(details.href);
            a.target = '_blank';
            a.rel = 'noopener';
            a.textContent = 'Print invoice';
            a.title = 'Opens eBay\'s printer friendly page and the print window';
            // Backup for the marker, in case eBay drops it on the way (a sign-in, say)
            a.addEventListener('click', () => GM_setValue('printOrder', { id, how: 'print', at: Date.now() }));
            box = document.createElement(slot?.tagName === 'LI' ? 'li' : 'div');
            box.className = 'ebf-own ebf-invoice';
            if (slot) {
                box.style.cssText = 'width:100%;margin-top:8px;list-style:none;';
                a.style.cssText = 'display:flex;align-items:center;justify-content:center;width:100%;box-sizing:border-box;';
                slot.after(box);
            } else { // no such button on this order
                box.style.cssText = 'display:inline-block;margin-left:8px;';
                details.after(box);
            }
            box.appendChild(a);
        });
    }

    async function waitFor(test, ms) {
        const end = Date.now() + ms;
        for (;;) {
            const v = test();
            if (v) return v;
            if (Date.now() > end) return null;
            await sleep(150);
        }
    }

    function showNote(text) {
        document.getElementById('ebf-note')?.remove();
        const box = document.createElement('div');
        box.id = 'ebf-note';
        box.className = 'ebf-own';
        box.setAttribute('role', 'status');
        box.textContent = text;
        box.title = 'Click to dismiss';
        box.style.cssText = `position:fixed;left:16px;bottom:16px;z-index:2147483647;max-width:360px;padding:10px 14px;
            background:#fff;color:#111;border:2px solid #0064d2;border-radius:8px;font:13px/1.4 Arial,sans-serif;cursor:pointer;`;
        box.addEventListener('click', () => box.remove());
        document.body.appendChild(box);
        return box;
    }

    // Everything on eBay's printer friendly page, as plain text
    function readInvoice(root) {
        const text = (el) => {
            if (!el) return '';
            const c = el.cloneNode(true);
            c.querySelectorAll('.clipped, svg').forEach((n) => n.remove());
            return c.textContent.replace(/\s+/g, ' ').trim();
        };
        const all = (el, sel) => [...el.querySelectorAll(sel)];
        const pairs = (el) => all(el, '.eui-label-value-line').map((l) => [text(l.querySelector('dt')), text(l.querySelector('dd'))]);

        // The boxes at the top: order information, shipping address, order total
        const boxes = all(root, '.gen-table-cell').filter((c) => !c.querySelector('.item-details')).map((c) => {
            const p = pairs(c);
            return {
                heading: text(c.querySelector('h2')),
                pairs: p,
                lines: p.length ? [] : all(c, '.section-data-items p').map(text).filter(Boolean),
            };
        }).filter((b) => b.heading || b.pairs.length || b.lines.length);

        // One block per seller
        const orders = all(root, '.item-details').map((d) => ({
            heading: text(d.querySelector('.item-details-title')),
            number: text(d.querySelector('.item-details-sub-title')).replace(/^.*?:\s*/, ''),
            summary: pairs(d.querySelector('.order-sub-summary') || document.createElement('i')),
            payments: all(d, '.payment-instrument').map((p) => [
                p.querySelector('.payment-instrument-description'), p.querySelector('.charged-amount'), p.querySelector('.payment-instrument-subtext'),
            ].map(text).filter(Boolean).join('   ')),
            head: all(d, '.details-table th').map(text),
            rows: all(d, '.details-table tbody tr').map((r) => all(r, 'td').map(text)),
        }));
        const notes = [...new Set(all(root, '.section-foot-note').map(text))].filter((t) => t && !/^learn more$/i.test(t));
        const find = (label) => boxes.flatMap((b) => b.pairs).find((p) => p[0].toLowerCase() === label)?.[1] || '';
        return { boxes, orders, notes, placed: find('placed on'), seller: find('seller') };
    }

    // ebay-invoice-2026-11-20-seller-05-15468-47996.pdf
    function invoiceFileName(inv) {
        const d = new Date(inv.placed);
        const date = inv.placed && !isNaN(d)
            ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '';
        const number = inv.orders.find((o) => o.number).number;
        return ['ebay-invoice', date, inv.seller && safeFilePart(inv.seller), safeFilePart(number)].filter(Boolean).join('-') + '.pdf';
    }

    // Letter widths of the two fonts every PDF reader has built in, from
    // character 32 up, in thousandths of the font size
    const PDF_WIDTHS = {
        F1: [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,350,556,350,222,556,333,1000,556,556,333,1000,667,333,1000,350,611,350,350,222,222,333,333,350,556,1000,333,1000,500,333,944,350,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500],
        F2: [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,350,556,350,278,556,500,1000,556,556,333,1000,667,333,1000,350,611,350,350,278,278,500,500,350,556,1000,333,1000,556,333,944,350,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556],
    };
    // Characters 128–159 of the encoding PDF uses; the rest match Unicode
    const PDF_EXTRA = '€\0‚ƒ„…†‡ˆ‰Š‹Œ\0Ž\0\0‘’“”•–—˜™š›œ\0žŸ';

    // Writes a plain text PDF, US Letter size. No outside library needed.
    function buildInvoicePDF(inv) {
        const W = 612, H = 792, M = 48;
        let lost = false;
        const pages = [];
        let out = null;
        let y = 0; // distance from the top of the page
        const newPage = () => { out = []; pages.push(out); y = M; };
        const need = (h) => { if (y + h > H - M - 20) { newPage(); return true; } return false; };

        const encode = (str) => {
            let r = '';
            for (const ch of String(str).normalize('NFC')) {
                const c = ch.codePointAt(0);
                const x = PDF_EXTRA.indexOf(ch);
                if ((c >= 32 && c < 127) || (c >= 160 && c < 256)) r += ch;
                else if (x >= 0 && c) r += String.fromCharCode(128 + x);
                else if (/[\p{Cf}\p{Mn}\uFE0F]/u.test(ch)) continue; // invisible
                else { r += '?'; lost = true; }
            }
            return r;
        };
        const width = (enc, font, size) => {
            let w = 0;
            for (let i = 0; i < enc.length; i++) w += PDF_WIDTHS[font][enc.charCodeAt(i) - 32] || 556;
            return w * size / 1000;
        };
        const wrap = (str, font, size, max) => {
            const lines = [];
            let cur = '';
            for (let word of encode(str).split(' ')) {
                if (cur && width(cur + ' ' + word, font, size) > max) { lines.push(cur); cur = ''; }
                while (width(word, font, size) > max) { // one very long word
                    let n = word.length - 1;
                    while (n > 1 && width(word.slice(0, n), font, size) > max) n--;
                    lines.push(word.slice(0, n));
                    word = word.slice(n);
                }
                cur = cur ? cur + ' ' + word : word;
            }
            lines.push(cur);
            return lines;
        };
        const put = (enc, x, top, { font = 'F1', size = 10, gray = 0, right = 0 } = {}) => {
            const left = right ? right - width(enc, font, size) : x;
            out.push(`BT ${gray} g /${font} ${size} Tf ${left.toFixed(2)} ${(H - top - size).toFixed(2)} Td (${enc.replace(/[\\()]/g, '\\$&')}) Tj ET`);
        };
        const rule = (top, gray = 0.8) => out.push(`${gray} G 0.7 w ${M} ${(H - top).toFixed(2)} m ${W - M} ${(H - top).toFixed(2)} l S`);

        newPage();
        put(encode('eBay order invoice'), M, y, { font: 'F2', size: 18 });
        y += 34;

        // Boxes side by side, three to a line
        for (let i = 0; i < inv.boxes.length; i += 3) {
            const set = inv.boxes.slice(i, i + 3);
            const gap = 24;
            const cw = (W - 2 * M - gap * 2) / 3;
            const top = y;
            let bottom = y;
            set.forEach((b, n) => {
                const x = M + n * (cw + gap);
                let cy = top;
                put(encode(b.heading), x, cy, { font: 'F2', size: 11 });
                cy += 18;
                b.lines.forEach((l) => wrap(l, 'F1', 9.5, cw).forEach((t) => { put(t, x, cy, { size: 9.5 }); cy += 13; }));
                b.pairs.forEach(([k, v]) => {
                    const font = /total/i.test(k) ? 'F2' : 'F1';
                    const vals = wrap(v, font, 9.5, cw * 0.6);
                    const keys = wrap(k, font, 9.5, cw - Math.max(...vals.map((t) => width(t, font, 9.5))) - 8);
                    keys.forEach((t, j) => put(t, x, cy + j * 13, { font, size: 9.5, gray: font === 'F2' ? 0 : 0.35 }));
                    vals.forEach((t, j) => put(t, 0, cy + j * 13, { font, size: 9.5, right: x + cw }));
                    cy += Math.max(keys.length, vals.length) * 13 + 2;
                });
                bottom = Math.max(bottom, cy);
            });
            y = bottom + 16;
        }

        inv.orders.forEach((o) => {
            need(90);
            rule(y);
            y += 12;
            wrap(o.heading, 'F2', 12, W - 2 * M).forEach((t) => { put(t, M, y, { font: 'F2', size: 12 }); y += 16; });
            if (o.number) { put(encode('Order number: ' + o.number), M, y); y += 20; }

            // Item table: the name column takes whatever room is left
            const cols = o.rows.reduce((n, r) => Math.max(n, r.length), o.head.length);
            const nameCol = Math.max(0, o.head.findIndex((h) => /name|title|item$/i.test(h)));
            const small = (h) => (/quantity|qty/i.test(h) ? 52 : /price|total/i.test(h) ? 74 : 112);
            const sizes = Array.from({ length: cols }, (_, i) => (i === nameCol ? 0 : small(o.head[i] || '')));
            sizes[nameCol] = Math.max(120, W - 2 * M - sizes.reduce((a, b) => a + b, 0));
            const row = (cells, font) => {
                const wrapped = cells.map((t, i) => wrap(t, font, 9.5, sizes[i] - 10));
                const h = Math.max(...wrapped.map((l) => l.length)) * 13 + 8;
                if (need(h) && font === 'F1') row(o.head, 'F2'); // repeat the headings
                let x = M;
                wrapped.forEach((ls, i) => {
                    const last = i === cols - 1 && cols > 1;
                    ls.forEach((t, j) => put(t, x, y + 4 + j * 13, { font, size: 9.5, right: last ? W - M : 0 }));
                    x += sizes[i];
                });
                y += h;
                rule(y, font === 'F2' ? 0.6 : 0.88);
            };
            if (o.head.length) row(o.head, 'F2');
            o.rows.forEach((r) => row(r, 'F1'));
            y += 10;

            // Several sellers: each one's own totals
            if (inv.orders.length > 1) {
                o.summary.forEach(([k, v]) => { need(14); put(encode(k), W - M - 170, y, { size: 9.5 }); put(encode(v), 0, y, { size: 9.5, right: W - M }); y += 13; });
                y += 4;
            }
            o.payments.forEach((p) => wrap('Paid: ' + p, 'F1', 9.5, W - 2 * M).forEach((t) => { need(14); put(t, M, y, { size: 9.5 }); y += 13; }));
            y += 10;
        });

        inv.notes.forEach((n) => wrap(n, 'F1', 8, W - 2 * M).forEach((t) => { need(12); put(t, M, y, { size: 8, gray: 0.4 }); y += 11; }));

        // Says plainly where this came from: it isn't a file eBay issued
        const made = `Made from the eBay order page on ${new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}`;
        pages.forEach((p, i) => {
            out = p;
            put(encode(made), M, H - M + 4, { size: 8, gray: 0.45 });
            put(encode(`Page ${i + 1} of ${pages.length}`), 0, H - M + 4, { size: 8, gray: 0.45, right: W - M });
        });

        // Put the file together; every character is one byte
        const objs = [
            '<< /Type /Catalog /Pages 2 0 R >>',
            `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] >>`,
            '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
            '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
        ];
        pages.forEach((p, i) => {
            const body = p.join('\n');
            objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`,
                `<< /Length ${body.length} >>\nstream\n${body}\nendstream`);
        });
        let pdf = '%PDF-1.4\n';
        const at = objs.map((o, i) => { const pos = pdf.length; pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; return pos; });
        const xref = pdf.length;
        pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => String(n).padStart(10, '0') + ' 00000 n \n').join('')}` +
            `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
        return { bytes: Uint8Array.from(pdf, (c) => c.charCodeAt(0)), lost };
    }

    async function initOrderPage() {
        const url = new URL(location.href);
        const asked = GM_getValue('printOrder', null);
        const viaBackup = !!asked && !!asked.id && asked.id === url.searchParams.get('orderId') && Date.now() - asked.at < 120000;
        if (!url.searchParams.has(PRINT_PARAM) && !viaBackup) return;
        const wantPdf = (url.searchParams.get(PRINT_PARAM) || asked.how) === 'pdf';
        // Use the request up, so reloading this page doesn't print again
        GM_setValue('printOrder', null);
        url.searchParams.delete(PRINT_PARAM);
        history.replaceState(history.state, '', url.href);

        const note = showNote(wantPdf ? 'Saving the invoice as a PDF…' : 'Opening the printer friendly page…');
        const dialog = () => document.querySelector(PRINT_DIALOG);
        const findOpener = () => {
            const label = [...document.querySelectorAll('button, a, [role="button"], span')]
                .find((el) => !el.closest(PRINT_DIALOG) && el.textContent.trim().toLowerCase() === 'printer friendly page');
            return label && (label.closest('button, a, [role="button"]') || label);
        };

        // The button can be on the page before it works, so press again if
        // nothing opened
        const opener = await waitFor(findOpener, 20000);
        for (let i = 0; opener && i < 6 && !dialog(); i++) {
            findOpener()?.click();
            await waitFor(dialog, 2000);
        }
        const printBtn = await waitFor(() => dialog()?.querySelector('.printer-friendly-content') &&
            dialog().querySelector('button[aria-label="Print page"]'), dialog() ? 10000 : 0);
        if (!printBtn) {
            note.textContent = 'Couldn\'t open the invoice automatically. Click "Printer friendly page" at the top right, then the printer icon.';
            return;
        }
        if (wantPdf) {
            await sleep(300); // let the window finish filling in
            const inv = readInvoice(dialog());
            if (!inv.orders.some((o) => o.number) || !inv.orders.some((o) => o.rows.length)) {
                note.textContent = 'Couldn\'t read this invoice, so no PDF was saved. You can still click the printer icon and choose "Save to PDF".';
                return;
            }
            const { bytes, lost } = buildInvoicePDF(inv);
            downloadFile(bytes, invoiceFileName(inv), 'application/pdf');
            note.textContent = 'Invoice saved to your downloads.' +
                (lost ? ' Some letters or symbols couldn\'t be put in the PDF and show as "?".' : '');
            if (!lost) { // leave the tab open when there is something to read
                await sleep(3000); // let the download start
                try { window.close(); } catch { /* the tab just stays open */ }
            }
            return;
        }
        await waitFor(() => [...dialog().querySelectorAll('img')].every((i) => i.complete), 3000);
        note.remove(); // so it isn't on the printout
        printBtn.click();
    }

    // ---------- Watchlist: remove ended items ----------
    // Ticks the checkbox of every item marked ENDED (a real click, so eBay's
    // own selection logic registers it), then presses eBay's bulk Delete.
    // eBay still shows its own confirmation dialog as the final guard.
    function findEndedCheckboxes() {
        const ended = [];
        document.querySelectorAll(WATCH_ITEM_SELECTOR).forEach((block) => {
            const signal = block.querySelector('span.signal--time-sensitive');
            if (signal && /ended/i.test(signal.textContent || '')) {
                // Per-item checkboxes carry item-id; the "select all" one doesn't
                const cb = block.querySelector('input.checkbox__control[item-id], input[data-testid="checkbox"][item-id]');
                if (cb) ended.push(cb);
            }
        });
        return ended;
    }

    function removeEndedItems() {
        if (document.querySelectorAll(WATCH_ITEM_SELECTOR).length === 0) {
            alert('No watchlist items found.\nScroll down to load them, then try again.');
            return;
        }
        const ended = findEndedCheckboxes();
        if (ended.length === 0) {
            alert('No ENDED items found in the currently loaded list.\n\nScroll down to load more items, then try again.');
            return;
        }
        if (!confirm(`Found ${ended.length} ended item(s).\n\nThis will select them and press Delete. eBay will still ask you to confirm.\n\nContinue?`)) {
            return;
        }

        let clicked = 0;
        ended.forEach((cb) => {
            if (!cb.checked) { cb.click(); clicked++; }
        });
        setMsg(`Selected ${clicked} ended item(s)…`);

        // Give eBay a moment to register the selections, then press Delete
        setTimeout(() => {
            const delBtn = document.querySelector('button[data-template="DELETE_CUSTOM_LIST_ITEMS_TEMPLATE"]');
            if (!delBtn || delBtn.disabled || delBtn.getAttribute('aria-disabled') === 'true') {
                setMsg('');
                alert(`Selected ${clicked} item(s), but couldn't ${delBtn ? 'use' : 'find'} the Delete button.\nPlease click it yourself.`);
                return;
            }
            delBtn.click();
            setMsg('Delete pressed — confirm in eBay’s dialog.', 4000);
        }, 500);
    }

    // ---------- Messages: HTML export ----------
    function findConversation() {
        return document.querySelector('.app-conversations__subcontainer') ||
               document.querySelector('.app-conversations__wrapper') ||
               document.querySelector('.msg-content-view');
    }

    function isThreadLoaded() {
        const sel = ['[data-testid="message-bubble_content"]', '.app-conversation__message-bubble', '.app-conversation__message-separator'];
        return sel.filter((s) => document.querySelector(s)).length >= 2;
    }

    function exportMessagesHTML() {
        const container = findConversation();
        if (!container || !isThreadLoaded()) {
            alert('No chat loaded yet.\nClick a message to open the thread.');
            return;
        }

        const nodes = [...container.querySelectorAll('.app-conversation__message-separator, .app-conversation__message-bubble')];
        if (nodes.length === 0) { alert('No messages loaded.'); return; }
        nodes.reverse(); // eBay lists newest first

        const q = (sel) => document.querySelector(sel);
        const titleA = q('.app-base-item-card__item-title a') || q('h1 a');
        const title = titleA?.textContent.trim() || 'Unknown Item';
        const link = titleA?.href || '';
        const orderA = q('.order-id a');
        const order = q('.order-id a span')?.textContent.trim() || orderA?.textContent.trim() || 'Unknown Order';
        const orderLink = orderA?.href || '';
        const seller = q('.msg-conversation-head__section a span')?.textContent.trim() ||
                       q('.app-conversation__message-bubble__avatar a span')?.textContent.trim() || 'Unknown Seller';
        const img = q('.app-base-item-card__image img')?.src || q('.msg-conversation-head__avatar img')?.src || '';

        // Read text without eBay's screen-reader-only extras
        const cleanText = (el) => {
            if (!el) return '';
            const clone = el.cloneNode(true);
            clone.querySelectorAll('.clipped').forEach((n) => n.remove());
            return clone.textContent.trim();
        };

        let body = '';
        nodes.forEach((node) => {
            if (node.classList.contains('app-conversation__message-separator')) {
                const txt = cleanText(node);
                if (txt) body += `<div class="date-sep">${escapeHtml(txt)}</div>`;
                return;
            }
            const isSeller = node.classList.contains('app-conversation__message-bubble__grey');
            const time = cleanText(node.querySelector('.app-conversation__message-bubble__posted-time .ux-textspans'));
            // innerText keeps the message's line breaks
            const msg = node.querySelector('[data-testid="message-bubble_content"]')?.innerText.trim() || '';
            if (!msg) return;
            body += `
<div class="bubble ${isSeller ? 'seller' : 'buyer'}">
  <div class="meta"><span class="who">${isSeller ? 'Seller' : 'You'}</span><span class="time">${escapeHtml(time)}</span></div>
  <div class="text">${escapeHtml(msg).replace(/\n/g, '<br>')}</div>
</div>`;
        });

        const style = `<style>
  body{font-family:Arial,sans-serif;background:#f5f7fa;color:#222;margin:0;padding:20px}
  h1{text-align:center;margin-bottom:10px}
  .header-card{display:flex;align-items:center;background:#fff;border:1px solid #ddd;border-radius:10px;padding:12px;box-shadow:0 1px 3px rgba(0,0,0,.1);margin-bottom:25px}
  .header-card img{width:90px;height:90px;object-fit:cover;border-radius:8px;margin-right:15px}
  .header-info{flex:1}.header-info a{text-decoration:none;color:#0654ba;font-weight:bold}
  .header-meta{font-size:13px;color:#555;margin-top:4px}
  .bubble{max-width:70%;margin:10px;padding:10px 14px;border-radius:12px;line-height:1.4;word-break:break-word}
  .seller{background:#e6e6e6;margin-right:auto}.buyer{background:#cfe2ff;margin-left:auto}
  .meta{font-size:11px;color:#555;margin-bottom:4px}.who{font-weight:bold}.time{float:right;font-style:italic}
  .date-sep{text-align:center;margin:30px 0 10px;color:#666;font-size:12px;position:relative}
  .date-sep::before,.date-sep::after{content:"";position:absolute;top:50%;width:40%;height:1px;background:#ccc}
  .date-sep::before{left:0}.date-sep::after{right:0}
</style>`;

        const header = `<div class="header-card">
  ${img ? `<img src="${escapeHtml(img)}" alt="Product">` : ''}
  <div class="header-info">
    <div><a href="${escapeHtml(link)}" target="_blank">${escapeHtml(title)}</a></div>
    <div class="header-meta">Seller: ${escapeHtml(seller)}<br>Order: <a href="${escapeHtml(orderLink)}" target="_blank">${escapeHtml(order)}</a></div>
  </div>
</div>`;

        const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>eBay Conversation – ${escapeHtml(title)}</title>${style}</head><body><h1>eBay Conversation Export</h1>${header}${body}</body></html>`;
        const name = order !== 'Unknown Order' ? order : seller;
        downloadFile(html, `ebay-conversation-${safeFilePart(name)}.html`, 'text/html;charset=utf-8;');
        setMsg('Chat exported.', 4000);
    }

    // ---------- Listing page: clean link ----------
    const ITEM_BAR_ID = 'ebf-item-link';

    // https://www.ebay.com/itm/<item number>, with all the tracking removed
    function getCleanItemUrl() {
        const id = location.pathname.match(/\/itm\/(?:[^/]+\/)?(\d+)/)?.[1];
        return id ? `${location.origin}/itm/${id}` : '';
    }

    async function copyText(text) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch {
            // Older route, for when the browser refuses the one above
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.className = 'ebf-own';
            ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
            document.body.appendChild(ta);
            ta.select();
            let ok = false;
            try { ok = document.execCommand('copy'); } catch { /* reported by the button */ }
            ta.remove();
            return ok;
        }
    }

    // A small "link + Copy" line under the listing title
    function placeItemLink() {
        const url = getCleanItemUrl();
        let bar = document.getElementById(ITEM_BAR_ID);
        if (!url) { bar?.remove(); return; }

        if (!bar) {
            bar = document.createElement('div');
            bar.id = ITEM_BAR_ID;
            bar.className = 'ebf-own';
            const field = document.createElement('input');
            field.type = 'text';
            field.readOnly = true;
            field.setAttribute('aria-label', 'Clean link to this listing');
            field.style.cssText = `
                flex:1 1 auto;min-width:0;box-sizing:border-box;height:32px;padding:0 10px;margin:0;
                border:1px solid #ccc;border-radius:6px;background:#f7f7f7;color:#111;
                font:13px Arial, sans-serif;`;
            field.addEventListener('focus', () => field.select());
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = 'Copy';
            btn.style.cssText = `
                flex:none;width:76px;height:32px;padding:0;margin:0;border:0;border-radius:6px;
                background:#0064d2;color:#fff;font:bold 13px Arial, sans-serif;cursor:pointer;`;
            let timer = null;
            btn.addEventListener('click', async () => {
                const ok = await copyText(field.value);
                btn.textContent = ok ? 'Copied ✓' : 'Ctrl+C';
                if (!ok) field.focus(); // selected and ready to copy by hand
                clearTimeout(timer);
                timer = setTimeout(() => { btn.textContent = 'Copy'; }, 1800);
            });
            bar.append(field, btn);
        }
        const field = bar.querySelector('input');
        if (field.value !== url) field.value = url;

        const h1 = document.querySelector('h1.x-item-title__mainTitle, .x-item-title h1, main h1, h1');
        const anchor = h1 && (h1.closest('.x-item-title') || h1);
        const css = 'display:flex;gap:6px;align-items:center;box-sizing:border-box;';
        if (anchor) {
            if (anchor.nextElementSibling !== bar) {
                bar.style.cssText = css + 'width:100%;margin:8px 0;';
                anchor.after(bar);
            }
        } else if (bar.parentElement !== document.body) {
            // No title found: bottom-left corner instead
            bar.style.cssText = css + `position:fixed;left:16px;bottom:16px;z-index:9999;width:340px;padding:8px;
                background:#fff;border:1px solid #ccc;border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,0.2);`;
            document.body.appendChild(bar);
        }
    }

    function initItemPage() {
        const place = () => {
            try { placeItemLink(); } catch (err) { reportError('adding clean link', err); }
        };
        place();
        // eBay redraws parts of the page as it loads; put the line back if it goes
        let timer = null;
        new MutationObserver(() => {
            if (timer) return;
            timer = setTimeout(() => { timer = null; place(); }, 300);
        }).observe(document.body, { childList: true, subtree: true });
    }

    // ---------- Error reporting ----------
    // If anything fails, say so on the page (and in the console) instead of
    // silently showing nothing.
    let lastError = '';
    function reportError(where, err) {
        const msg = `${where}: ${err && err.message ? err.message : err}`;
        console.error(`[eBay Tools ${VERSION}] ${msg}`, err);
        if (msg === lastError) return;
        lastError = msg;
        let box = document.getElementById('ebf-error-box');
        if (!box) {
            box = document.createElement('div');
            box.id = 'ebf-error-box';
            box.className = 'ebf-own';
            box.style.cssText = `
                position: fixed; bottom: 16px; right: 16px; z-index: 2147483647; max-width: 420px;
                padding: 10px 12px; background: #fff3f3; border: 2px solid #c00; border-radius: 8px;
                font: 12px/1.4 Arial, sans-serif; color: #600; white-space: pre-wrap; cursor: pointer;`;
            box.title = 'Click to dismiss';
            box.addEventListener('click', () => box.remove());
            document.body.appendChild(box);
        }
        const line = (err && err.stack || '').split('\n').slice(1, 3).join('\n');
        box.textContent = `eBay Tools ${VERSION} hit an error — send this to whoever wrote the script:\n\n${msg}\n${line}`;
    }

    // ---------- Main refresh ----------
    // Each step runs on its own, so one failing can't take the panel down
    function applyFilters() {
        const step = (name, fn, fallback) => {
            try { return fn(); } catch (err) { reportError(name, err); return fallback; }
        };
        step('placing panel', placePanel);
        const counts = page.search
            ? step('filtering listings', applyCardFilters, null) || { total: 0, hiddenCards: 0, dupCards: 0, dupGroups: 0 }
            : { total: 0, hiddenCards: 0, dupCards: 0, dupGroups: 0 };
        counts.hiddenJunk = step('hiding junk', applyJunkFilter, 0);
        step('adding WatchCount buttons', applyWatchCountButtons);
        step('updating buttons', refreshPageButtons);
        if (!page.search) step('adding invoice buttons', addInvoiceButtons);
        step('updating status', () => updateStatus(counts));
    }

    // ---------- UI ----------
    let panelEl = null;
    let headerEl = null;
    let frameEl = null;              // box around the menu's contents; holds the resize corner
    let bodyEl = null;               // the contents, which scroll inside it
    let gripEl = null;
    let statusEl = null;
    let msgEl = null;
    let msgTimer = null;
    let endedBtn = null;
    let chatBtn = null;
    let purchaseBox = null;
    let clearBtn = null;
    let moreEl = null;               // "More options", on search pages
    let restoreBox = null;
    let restoreShown = '';
    let hideDupesLabel = null;
    let dupKeepBox = null;
    let suppressHeaderClick = false;
    let mode = null;                 // 'inline' (in the filter row) or 'floating'
    // Open by default (closed on the home page); remembers how you left it
    const OPEN_KEY = page.home ? 'panelOpenHome' : 'panelOpen';
    let open = GM_getValue(OPEN_KEY, !page.home);
    let inGutter = false;            // true when the panel sits in the empty space right of the results
    let stuck = false;               // true while it does, in 'inline' mode
    let inlineTop = 25;              // where the pill sits inside the filter row
    let headerCount = '';

    // What you've set by dragging: { width, height, pos: { search, other } }
    // width / height 0 = the default. A position is { side, x, y }: the
    // distance from the nearer side of the window, and from the top. Search
    // pages have their own, as the menu normally sits in the filter row there.
    const LAYOUT_KEY = 'menuLayout';
    const POS_KEY = page.search ? 'search' : 'other';
    const layout = Object.assign({ width: 0, height: 0, pos: {} }, GM_getValue(LAYOUT_KEY, {}));
    function saveLayout(change) {
        // Start from the stored copy, so another tab's changes aren't lost
        const stored = Object.assign({ width: 0, height: 0, pos: {} }, GM_getValue(LAYOUT_KEY, {}));
        change(stored);
        GM_setValue(LAYOUT_KEY, stored);
        Object.assign(layout, stored);
    }
    const MIN_WIDTH = 260;
    const MIN_HEIGHT = 140;
    const menuWidth = () => Math.max(200, Math.min(layout.width || MENU.width, window.innerWidth - 24));

    function findFilterRow() {
        const row = document.querySelector(FILTER_ROW_SELECTOR);
        if (!row || row.getBoundingClientRect().width === 0) return null;
        const carousel = row.querySelector(':scope > ' + FILTER_ROW_CAROUSEL) || row.firstElementChild;
        return carousel ? { row, carousel } : null;
    }

    // Search pages: a pill at the end of the "Popular Filters" row, with the
    // settings in a dropdown. Elsewhere, or when that row isn't on the page:
    // or once you've dragged it somewhere: a floating panel.
    function placePanel() {
        if (!panelEl) return;
        let target = null;
        try { target = page.search && !layout.pos.search ? findFilterRow() : null; } catch (err) { reportError('finding filter row', err); }
        if (target) {
            // Hang the panel off the row's right edge. eBay's own layout is
            // left alone, so the chips keep their full width.
            if (getComputedStyle(target.row).position === 'static') target.row.style.position = 'relative';
            // Once the row scrolls out of view, the menu moves to the page
            // body and is pinned to the window, if that option is on
            const stick = state.followScroll && target.row.getBoundingClientRect().top + inlineTop < MENU.top;
            const home = stick ? document.body : target.row;
            if (panelEl.parentElement !== home) home.appendChild(panelEl);
            stuck = stick;
            setMode('inline');
            layoutInline(target.row);
        } else {
            if (panelEl.parentElement !== document.body) document.body.appendChild(panelEl);
            stuck = false;
            setMode('floating');
            placeFloating();
        }
    }

    function setStyles(el, props) {
        for (const [k, v] of Object.entries(props)) if (el.style[k] !== v) el.style[k] = v;
    }

    function placeFloating() {
        const pos = layout.pos[POS_KEY];
        const width = menuWidth();
        const fixed = state.followScroll;
        let top;
        if (pos) {
            // Kept inside the window, in case it's smaller than when saved
            const x = Math.max(0, Math.min(pos.x, document.documentElement.clientWidth - width));
            top = fixed ? Math.max(0, Math.min(pos.y, window.innerHeight - 40)) : Math.max(0, pos.y);
            setStyles(panelEl, pos.side === 'left' ? { left: x + 'px', right: 'auto' } : { left: 'auto', right: x + 'px' });
        } else {
            top = floatingTop();
            setStyles(panelEl, { left: 'auto', right: MENU.right + 'px' });
        }
        setStyles(panelEl, { top: top + 'px', width: width + 'px' });
        setStyles(bodyEl, { maxHeight: menuHeight(fixed ? top + 52 : 140) });
        placeGrip(pos?.side === 'left' ? 'right' : 'left');
    }

    // The resize corner goes on whichever side is free to move
    function placeGrip(side) {
        if (gripEl.dataset.side === side) return;
        gripEl.dataset.side = side;
        const lines = 'transparent 0 5px, #888 5px 6px, transparent 6px 8px, #888 8px 9px, transparent 9px';
        setStyles(gripEl, {
            left: side === 'left' ? '0' : 'auto', right: side === 'right' ? '0' : 'auto',
            cursor: side === 'left' ? 'nesw-resize' : 'nwse-resize',
            background: `linear-gradient(${side === 'left' ? '45deg' : '315deg'}, ${lines})`,
        });
    }

    // Where eBay's header (logo, search box, Search button) ends, so the
    // floating panel starts just below it instead of on the Search button.
    // Follows the header up as you scroll, but stays MENU.top from the window top.
    // With "follow" off, this is a fixed spot on the page instead.
    function floatingTop() {
        const scrolled = state.followScroll ? 0 : window.scrollY;
        let bottom = 0;
        ['#gh', '.gh-header', '#gh-ac-box', '#gh-f', 'header'].forEach((sel) => {
            document.querySelectorAll(sel).forEach((el) => {
                if (el.closest('#' + PANEL_ID)) return;
                const r = el.getBoundingClientRect();
                if (r.height > 0 && r.height < 300 && r.top + window.scrollY < 250) bottom = Math.max(bottom, r.bottom + scrolled);
            });
        });
        // Also clear the Search button itself, whatever eBay calls the header
        const btn = document.querySelector('#gh-search-btn, #gh-btn, button[type="submit"][value="Search"]') ||
            [...document.querySelectorAll('button, input[type="submit"]')]
                .find((b) => /^search$/i.test((b.textContent || b.value || '').trim()) && b.getBoundingClientRect().top < 250);
        if (btn) bottom = Math.max(bottom, btn.getBoundingClientRect().bottom + scrolled);
        return Math.max(MENU.top, Math.round(bottom) + MENU.top);
    }

    // Pill goes in the empty space right of the results, level with the
    // chips, and its dropdown opens down into that space. If the window is
    // too narrow for that, the pill sits on the "Popular Filters" heading
    // line instead (right-aligned, above the chips) so it still covers nothing.
    function layoutInline(row) {
        const visible = (el) => el.getBoundingClientRect().height > 0;
        const chip = [...row.querySelectorAll('[class*="srp-carousel-list__item-link"]')].find(visible) ||
                     [...row.querySelectorAll('li a, li button')].find(visible);
        const rowRect = row.getBoundingClientRect();
        let offset = 25;
        let height = 32;
        if (chip) {
            const c = chip.getBoundingClientRect();
            const o = Math.round(c.top - rowRect.top);
            if (o >= 0 && o <= 120 && c.height >= 16 && c.height <= 60) {
                offset = o;
                height = Math.round(c.height);
            }
        }
        const set = setStyles;

        // Measure everything in on-screen pixels, so page/browser zoom can't skew the comparison
        const viewport = document.documentElement.getBoundingClientRect().right;
        const hr = headerEl.getBoundingClientRect();
        const scale = headerEl.offsetWidth ? hr.width / headerEl.offsetWidth : 1;
        const pillWidth = hr.width || 170 * scale;
        const gap = 16;
        if (viewport - rowRect.right - (gap + 8) * scale >= pillWidth) {
            // Right-hand gutter, same line as the chips
            set(headerEl, { height: height + 'px' });
            inlineTop = offset + MENU.moveY;
            set(panelEl, stuck
                ? { position: 'fixed', top: MENU.top + 'px', left: Math.round(rowRect.right + gap + MENU.moveX) + 'px', right: '' }
                : { position: 'absolute', top: inlineTop + 'px', left: `calc(100% + ${gap + MENU.moveX}px)`, right: '' });
            inGutter = true;
        } else {
            // Heading line, right-aligned, clear of the chips
            set(headerEl, { height: '28px' });
            inlineTop = offset - 28 - 6 + MENU.moveY;
            set(panelEl, stuck
                ? { position: 'fixed', top: MENU.top + 'px', left: '', right: Math.max(0, Math.round(viewport - rowRect.right) - MENU.moveX) + 'px' }
                : { position: 'absolute', top: inlineTop + 'px', left: '', right: -MENU.moveX + 'px' });
            inGutter = false;
        }

        // Open the dropdown rightwards if it fits, otherwise leftwards from the pill's right edge
        const p = panelEl.getBoundingClientRect();
        const width = menuWidth();
        const rightwards = viewport - p.left - 8 * scale >= width * scale;
        set(frameEl, { width: width + 'px', left: rightwards ? '0px' : '', right: rightwards ? '' : '0px' });
        set(bodyEl, { maxHeight: menuHeight(120) });
        placeGrip(rightwards ? 'right' : 'left');
    }

    const menuHeight = (spare) => {
        const most = layout.height || MENU.maxHeight;
        return `max(${MIN_HEIGHT}px, ${most > 0 ? `min(${most}px, 100vh - ${spare}px)` : `100vh - ${spare}px`})`;
    };

    function setMode(next) {
        if (mode === next) return;
        mode = next;
        if (mode === 'inline') {
            panelEl.style.cssText = `
                position: absolute; top: 25px; z-index: 1000; white-space: nowrap;
                font-family: Arial, sans-serif; font-size: 13px; color: #111; text-align: left;`;
            // Same size and shape as eBay's filter chips (32px tall, fully rounded)
            headerEl.style.cssText = `
                display: flex; align-items: center; gap: 6px; height: 32px; box-sizing: border-box;
                padding: 0 14px; border-radius: 24px; background: #0064d2; color: #fff;
                font-size: 12px; font-weight: bold; white-space: nowrap; cursor: pointer; user-select: none;`;
            frameEl.style.cssText = `
                position: absolute; top: calc(100% + 6px); left: 0; width: ${menuWidth()}px; box-sizing: border-box;
                white-space: normal; overflow: hidden;
                background: #fff; border: 1px solid #ccc; border-radius: 8px;
                box-shadow: 0 4px 16px rgba(0,0,0,0.2);`;
        } else {
            panelEl.style.cssText = `
                position: ${state.followScroll ? 'fixed' : 'absolute'}; right: ${MENU.right}px; width: ${menuWidth()}px; z-index: 9999;
                background: #fff; border: 1px solid #ccc; border-radius: 8px; overflow: hidden;
                box-shadow: 0 2px 10px rgba(0,0,0,0.2);
                font-family: Arial, sans-serif; font-size: 13px; color: #111; text-align: left;`;
            headerEl.style.cssText = `
                background: #0064d2; color: #fff; padding: 8px 10px; cursor: pointer;
                font-weight: bold; user-select: none;`;
            frameEl.style.cssText = 'position: relative;';
        }
        // Room at the bottom for the resize corner
        bodyEl.style.cssText = `box-sizing: border-box; padding: 10px 10px 18px; max-height: ${menuHeight(140)}; overflow: hidden auto;`;
        setOpen(open);
    }

    function setOpen(next) {
        if (open !== next) GM_setValue(OPEN_KEY, next);
        open = next;
        frameEl.style.display = open ? '' : 'none';
        renderHeader();
        if (mode === 'inline' && panelEl.parentElement) {
            try { placePanel(); } catch (err) { reportError('placing panel', err); }
        }
    }

    function renderHeader() {
        if (!headerEl) return;
        const arrow = mode === 'inline' ? (open ? '▴' : '▾') : (open ? '▾' : '▸');
        const label = `eBay Toolkit v${VERSION}`;
        headerEl.textContent = `${label}${headerCount ? ' · ' + headerCount : ''} ${arrow}`;
    }

    // Drag the title bar to move the menu. On search pages that takes it out
    // of the filter row; resetting puts it back.
    function makeDraggable(handle) {
        let drag = null;
        handle.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            const r = panelEl.getBoundingClientRect();
            drag = { x: e.clientX, y: e.clientY, left: r.left, top: r.top, moved: false };
        });
        document.addEventListener('mousemove', (e) => {
            if (!drag) return;
            const dx = e.clientX - drag.x;
            const dy = e.clientY - drag.y;
            if (!drag.moved && Math.hypot(dx, dy) < 4) return; // a click, not a drag
            drag.moved = true;
            e.preventDefault();
            const width = menuWidth();
            const room = document.documentElement.clientWidth;
            const left = Math.max(0, Math.min(room - width, drag.left + dx));
            const top = Math.max(0, Math.min(window.innerHeight - 40, drag.top + dy));
            // Measured from the nearer side, so it stays put there when the window changes size
            const side = left + width / 2 < room / 2 ? 'left' : 'right';
            layout.pos[POS_KEY] = {
                side,
                x: Math.round(side === 'left' ? left : room - width - left),
                y: Math.round(top + (state.followScroll ? 0 : window.scrollY)),
            };
            placePanel();
        });
        document.addEventListener('mouseup', () => {
            if (drag?.moved) {
                const pos = layout.pos[POS_KEY];
                if (pos) saveLayout((l) => { l.pos[POS_KEY] = pos; });
                suppressHeaderClick = true; // don't collapse after a drag
                setTimeout(() => { suppressHeaderClick = false; }, 0);
            }
            drag = null;
        });
    }

    // Drag the bottom corner to resize. Pulled down to the end of the
    // contents, the height goes back to fitting whatever is in the menu.
    function makeResizer() {
        const grip = document.createElement('div');
        grip.title = 'Drag to resize';
        grip.style.cssText = 'position:absolute;bottom:0;width:18px;height:18px;z-index:2;touch-action:none;';
        let start = null;
        grip.addEventListener('pointerdown', (e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            grip.setPointerCapture(e.pointerId);
            const f = frameEl.getBoundingClientRect();
            const toLeft = grip.dataset.side === 'left';
            start = {
                x: e.clientX, y: e.clientY, width: f.width, height: bodyEl.offsetHeight, dir: toLeft ? -1 : 1,
                most: Math.max(MIN_WIDTH, toLeft ? f.right - 8 : document.documentElement.clientWidth - f.left - 8),
            };
        });
        grip.addEventListener('pointermove', (e) => {
            if (!start) return;
            const dx = (e.clientX - start.x) * start.dir;
            const dy = e.clientY - start.y;
            if (dx) layout.width = Math.round(Math.max(MIN_WIDTH, Math.min(start.most, start.width + dx)));
            if (dy) {
                const height = Math.round(Math.max(MIN_HEIGHT, start.height + dy));
                layout.height = height >= bodyEl.scrollHeight ? 0 : height;
            }
            placePanel();
        });
        const finish = () => {
            if (!start) return;
            start = null;
            const { width, height } = layout;
            saveLayout((l) => { l.width = width; l.height = height; });
        };
        grip.addEventListener('pointerup', finish);
        grip.addEventListener('pointercancel', finish);
        return grip;
    }

    // Size, position and what's folded open, back to how it comes
    function resetLayout() {
        saveLayout((l) => { l.width = 0; l.height = 0; l.pos = {}; });
        GM_setValue('panelOpen', true);
        GM_setValue('panelOpenHome', false);
        GM_setValue('condOpen', false);
        GM_setValue('moreOpen', false);
        condOpen = false;
        updateConditionList(condCounts);
        if (moreEl) moreEl.open = false;
        mode = null; // redo the menu's styles from scratch
        placePanel();
        setOpen(!page.home);
        setMsg('Menu size and position reset.', 4000);
    }

    // Everything that hides listings. Clearing only unticks these: the words
    // in the keyword boxes stay, ready to be switched on again.
    const HIDING = ['hideNonMatchingTitles', 'hideMatchingTitles', 'hidePriceRanges', 'hideDupes', 'hideStock'];
    const checkboxes = {};
    const anyHiding = () => HIDING.some((k) => state[k]) || state.hideConditions.length > 0;

    function clearFilters() {
        if (!anyHiding()) return;
        HIDING.forEach((k) => {
            state[k] = false;
            GM_setValue(k, false);
            if (checkboxes[k]) checkboxes[k].checked = false;
        });
        state.hideConditions = [];
        GM_setValue('hideConditions', []);
        condRows.forEach(({ cb }) => { cb.checked = false; });
        applyFilters();
        setMsg('Filters off. Your keywords are still in the boxes.', 5000);
    }

    function makeCheckbox(text, key, extraCss = '') {
        const label = document.createElement('label');
        label.style.cssText = 'display:flex;align-items:center;gap:6px;margin-bottom:8px;cursor:pointer;' + extraCss;
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = state[key];
        checkboxes[key] = cb;
        cb.style.margin = '0';
        cb.addEventListener('change', () => {
            state[key] = cb.checked;
            GM_setValue(key, state[key]);
            applyFilters();
        });
        label.appendChild(cb);
        label.appendChild(document.createTextNode(text));
        return label;
    }

    // Two-column "Hide these conditions" list. The number is how many of the
    // loaded results have that condition, hidden or not.
    // Only the first two show until it's opened, with a note of what's ticked.
    const condRows = new Map();
    const COND_SHOWN = 2;
    let condOpen = GM_getValue('condOpen', false);
    let condToggle = null;
    let condNote = null;
    let condCounts = {};
    function buildConditionList() {
        const wrap = document.createElement('div');
        wrap.setAttribute('role', 'group');
        wrap.setAttribute('aria-label', 'Item conditions to hide');
        const head = document.createElement('div');
        head.textContent = 'Item Conditions to Hide:';
        head.style.cssText = 'font-weight:bold;margin-bottom:6px;';
        const grid = document.createElement('div');
        grid.style.cssText = 'display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px 6px;margin-bottom:8px;font-size:12px;';
        CONDITIONS.forEach((c) => {
            const label = document.createElement('label');
            label.style.cssText = 'display:flex;align-items:center;gap:5px;cursor:pointer;min-width:0;';
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.style.margin = '0';
            cb.checked = state.hideConditions.includes(c.id);
            const name = document.createElement('span');
            name.textContent = c.label;
            cb.addEventListener('change', () => {
                state.hideConditions = state.hideConditions.filter((id) => id !== c.id);
                if (cb.checked) state.hideConditions.push(c.id);
                GM_setValue('hideConditions', state.hideConditions);
                applyFilters();
            });
            label.append(cb, name);
            grid.appendChild(label);
            condRows.set(c.id, { label, name, cb, cond: c });
        });
        condToggle = document.createElement('button');
        condToggle.type = 'button';
        condToggle.style.cssText = 'display:block;padding:0;margin:0 0 8px;border:0;background:none;color:#0064d2;font:12px Arial,sans-serif;cursor:pointer;';
        condToggle.addEventListener('click', () => {
            condOpen = !condOpen;
            GM_setValue('condOpen', condOpen);
            updateConditionList(condCounts);
        });
        condNote = document.createElement('div');
        condNote.style.cssText = 'margin:0 0 8px;padding:4px 8px;border-left:3px solid #0064d2;background:#eef5ff;font-size:12px;';
        wrap.append(head, grid, condToggle, condNote);
        updateConditionList({});
        return wrap;
    }

    function updateConditionList(counts) {
        condCounts = counts;
        const setText = (el, text) => { if (el && el.textContent !== text) el.textContent = text; };
        const ticked = CONDITIONS.filter((c) => state.hideConditions.includes(c.id));
        setText(condToggle, condOpen ? '▾ Show fewer conditions' : '▸ Show all conditions');
        condToggle?.setAttribute('aria-expanded', String(condOpen));
        if (condNote) {
            setText(condNote, `Hidden conditions: ${ticked.map((c) => c.label).join(', ')}`);
            condNote.style.display = ticked.length ? '' : 'none';
        }
        condRows.forEach(({ label, name, cond }, id) => {
            const n = counts[id] || 0;
            const show = CONDITIONS.indexOf(cond) < COND_SHOWN ||
                (condOpen && (cond.always || n > 0 || state.hideConditions.includes(id)));
            label.style.display = show ? 'flex' : 'none';
            label.style.color = n ? '#111' : '#767676';
            const text = n ? `${cond.label} (${n})` : cond.label;
            if (name.textContent !== text) name.textContent = text;
        });
    }

    // On/off heading, its keyword box, and whether all or any of the words count
    function makeKeywordFilter(title, onKey, textKey, modeKey, placeholder, modeTip) {
        const wrap = document.createElement('div');
        wrap.style.cssText = 'margin-bottom:10px;';
        const head = makeCheckbox(title, onKey, 'font-weight:bold;margin-bottom:5px;');
        const input = document.createElement('input');
        input.type = 'text';
        input.value = state[textKey];
        input.placeholder = placeholder;
        input.setAttribute('aria-label', title);
        input.style.cssText = 'flex:1;min-width:0;box-sizing:border-box;height:28px;padding:0 8px;margin:0;border:1px solid #bbb;border-radius:4px;font:13px Arial,sans-serif;';
        input.addEventListener('input', () => {
            state[textKey] = input.value;
            GM_setValue(textKey, state[textKey]);
            applyFilters();
        });
        const match = document.createElement('select');
        match.setAttribute('aria-label', `${title} which words have to match`);
        match.title = modeTip;
        match.style.cssText = 'flex:none;height:28px;padding:0 4px;margin:0;border:1px solid #bbb;border-radius:4px;background:#fff;color:#111;font:12px Arial,sans-serif;cursor:pointer;';
        [['and', 'all of these'], ['or', 'any of these']].forEach(([value, text]) => match.add(new Option(text, value)));
        match.value = state[modeKey];
        match.addEventListener('change', () => {
            state[modeKey] = match.value;
            GM_setValue(modeKey, match.value);
            applyFilters();
        });
        const line = document.createElement('div');
        line.style.cssText = 'display:flex;gap:6px;';
        line.append(input, match);
        wrap.append(head, line);
        return wrap;
    }

    function makeButton(text, onClick) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = text;
        b.style.cssText = `
            display:block;box-sizing:border-box;width:100%;max-width:100%;padding:6px 8px;margin:0 0 8px;
            border:1px solid #0064d2;border-radius:4px;background:#fff;color:#0064d2;
            font:inherit;font-weight:bold;cursor:pointer;`;
        b.addEventListener('mouseenter', () => { if (!b.disabled) b.style.background = '#eef5ff'; });
        b.addEventListener('mouseleave', () => { b.style.background = '#fff'; });
        b.addEventListener('click', () => { if (!b.disabled) onClick(b); });
        return b;
    }

    function setButtonEnabled(b, enabled, title) {
        b.style.opacity = enabled ? '1' : '0.5';
        b.style.cursor = enabled ? 'pointer' : 'not-allowed';
        b.title = title || '';
    }

    // Saves a textarea's contents shortly after you stop typing
    function makeTextArea(key, rows, placeholder) {
        const ta = document.createElement('textarea');
        ta.value = state[key];
        ta.rows = rows;
        ta.placeholder = placeholder || '';
        ta.spellcheck = false;
        ta.wrap = 'off'; // one entry per visible line
        ta.style.cssText = `
            width:100%;box-sizing:border-box;padding:4px 6px;border:1px solid #bbb;border-radius:4px;
            font:12px/1.4 Consolas, Menlo, monospace;resize:vertical;margin-bottom:4px;`;
        let t = null;
        ta.addEventListener('input', () => {
            clearTimeout(t);
            t = setTimeout(() => {
                state[key] = ta.value;
                GM_setValue(key, state[key]);
                applyFilters();
            }, 400);
        });
        return ta;
    }

    // ---------- Sections to hide: the list, and picking them on the page ----------
    let junkCheckbox = null;
    let phraseBox = null;

    const getPhrases = () => state.junkPhrases.split('\n').map((l) => l.trim()).filter(Boolean);

    function savePhrases(list) {
        const seen = new Set();
        const added = list.length > getPhrases().length;
        state.junkPhrases = list.map((p) => p.replace(/\s+/g, ' ').trim())
            .filter((p) => p && !seen.has(p.toLowerCase()) && seen.add(p.toLowerCase())).join('\n');
        GM_setValue('junkPhrases', state.junkPhrases);
        if (added) turnOnJunk();
        applyFilters();
    }

    function turnOnJunk() { // hiding something means you want hiding on
        if (state.hideJunk) return;
        state.hideJunk = true;
        GM_setValue('hideJunk', true);
        if (junkCheckbox) junkCheckbox.checked = true;
    }

    // Several lines pasted at once. A list of titles gives one box each; a
    // whole section copied off the page gives just its title.
    function titlesFromPaste(lines) {
        if (lines.length < 2) return lines;
        const flat = (t) => t.replace(/\s+/g, ' ').toLowerCase();
        const sections = findSections();
        const whole = sections.find((sec) => {
            const text = flat(sec.els.map((el) => el.textContent).join(' '));
            return lines.some((l) => flat(l) === flat(sec.title)) && lines.every((l) => text.includes(flat(l)));
        });
        if (whole) return [whole.title];
        if (lines.some((l) => /[$£€]\s*\d/.test(l))) { // product text in there too
            const titles = lines.filter((l) => sections.some((sec) => flat(sec.title) === flat(l)));
            return titles.length ? titles : [lines[0]];
        }
        return lines;
    }

    // One text box per phrase, with an empty one at the end to paste into
    function renderPhraseList() {
        if (!phraseBox) return;
        phraseBox.replaceChildren();
        const inputs = () => [...phraseBox.querySelectorAll('input')];
        const commit = () => savePhrases(inputs().map((i) => i.value));
        const addRow = (value, after) => {
            const row = document.createElement('div');
            row.style.cssText = 'display:flex;gap:4px;margin-bottom:4px;';
            const input = document.createElement('input');
            input.type = 'text';
            input.value = value;
            input.placeholder = 'Paste a section title here';
            input.setAttribute('aria-label', 'Section title to hide');
            input.style.cssText = 'flex:1;min-width:0;box-sizing:border-box;height:26px;padding:0 6px;margin:0;border:1px solid #bbb;border-radius:4px;font:12px Arial,sans-serif;';
            const del = document.createElement('button');
            del.type = 'button';
            del.textContent = '×';
            del.title = 'Remove from the list';
            del.setAttribute('aria-label', 'Remove from the list');
            del.style.cssText = 'flex:none;width:26px;height:26px;padding:0;margin:0;border:1px solid #bbb;border-radius:4px;background:#fff;color:#900;font:bold 15px/1 Arial,sans-serif;cursor:pointer;';
            const showDel = () => { del.style.visibility = input.value.trim() ? 'visible' : 'hidden'; };
            const ensureBlank = () => { if (inputs().at(-1)?.value.trim()) addRow(''); };

            input.addEventListener('input', () => { showDel(); ensureBlank(); });
            // Saved when you leave the box or press Enter, not on every
            // letter: a half-typed word would match far too much
            input.addEventListener('change', commit);
            input.addEventListener('keydown', (e) => {
                e.stopPropagation(); // keep eBay's shortcuts out of it
                if (e.key !== 'Enter') return;
                e.preventDefault();
                commit();
                inputs().at(-1).focus();
            });
            input.addEventListener('paste', (e) => {
                const lines = (e.clipboardData?.getData('text/plain') || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
                if (lines.length < 2) { setTimeout(commit, 0); return; }
                e.preventDefault();
                const titles = titlesFromPaste(lines);
                if (!input.value.trim()) input.value = titles.shift();
                let last = row;
                titles.forEach((t) => { last = addRow(t, last); });
                showDel();
                ensureBlank();
                commit();
            });
            del.addEventListener('click', () => { row.remove(); ensureBlank(); commit(); });
            showDel();
            row.append(input, del);
            if (after) after.after(row); else phraseBox.appendChild(row);
            return row;
        };
        getPhrases().forEach((p) => addRow(p));
        addRow('');
    }

    let selectorBox = null;
    const getSelectors = () => state.junkSelectors.split('\n').map((l) => l.trim()).filter(Boolean);
    function saveSelectors(list) {
        state.junkSelectors = [...new Set(list)].join('\n');
        GM_setValue('junkSelectors', state.junkSelectors);
        if (selectorBox) selectorBox.value = state.junkSelectors;
        applyFilters();
    }

    // Pick mode: outlines every section on the page with a Hide button beside
    // its title. Drawn on a layer of its own, so eBay's page isn't touched.
    let picker = null;

    function startPicker() {
        if (picker) { stopPicker(); return; }
        const layer = document.createElement('div');
        layer.className = 'ebf-own';
        layer.style.cssText = 'position:absolute;top:0;left:0;width:0;height:0;z-index:900;';
        const bar = document.createElement('div');
        bar.className = 'ebf-own';
        bar.setAttribute('role', 'status');
        bar.style.cssText = `position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:2147483646;
            display:flex;align-items:center;gap:10px;max-width:calc(100vw - 32px);box-sizing:border-box;padding:10px 14px;
            background:#fff;color:#111;border:2px solid #0064d2;border-radius:10px;box-shadow:0 2px 12px rgba(0,0,0,.3);font:13px/1.4 Arial,sans-serif;`;
        const text = document.createElement('span');
        const barBtn = (label, fn) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = label;
            b.style.cssText = 'flex:none;height:28px;padding:0 12px;border:1px solid #0064d2;border-radius:6px;background:#fff;color:#0064d2;font:bold 13px Arial,sans-serif;cursor:pointer;';
            b.addEventListener('click', fn);
            return b;
        };
        const undone = [];
        const undo = barBtn('Undo', () => {
            const last = undone.pop();
            if (!last) return;
            if (last.selector) saveSelectors(getSelectors().filter((x) => x !== last.selector));
            else savePhrases(getPhrases().filter((p) => p.toLowerCase() !== last.title.toLowerCase()));
            renderPhraseList();
            drawPicker();
        });
        const done = barBtn('Done', stopPicker);
        bar.append(text, undo, done);
        document.body.append(layer, bar);
        const onKey = (e) => { if (e.key === 'Escape') stopPicker(); };
        document.addEventListener('keydown', onKey);
        // eBay loads sections as you scroll, so keep the outlines up to date
        picker = { layer, bar, text, undo, undone, onKey, marks: new Map(), timer: setInterval(drawPicker, 400) };
        drawPicker();
    }

    function stopPicker() {
        if (!picker) return;
        clearInterval(picker.timer);
        document.removeEventListener('keydown', picker.onKey);
        picker.layer.remove();
        picker.bar.remove();
        picker = null;
    }

    function drawPicker() {
        if (!picker) return;
        const { layer, marks, undone } = picker;
        const origin = layer.getBoundingClientRect();
        const live = new Set();
        const sections = findSections().filter((sec) => !sec.heading.closest('.m-order-card') &&
            !sec.els.every((el) => el.closest(`[${HIDE_ATTR}]`)));
        const makeBtn = () => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'ebf-own ebf-pick-btn';
            return btn;
        };
        const hideByTitle = (title) => {
            if (!getPhrases().some((p) => p.toLowerCase() === title.toLowerCase())) undone.push({ title });
            turnOnJunk();
            savePhrases([...getPhrases(), title]);
            renderPhraseList();
            drawPicker();
        };
        sections.forEach((sec) => {
            const rects = sec.els.map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0);
            if (!rects.length) return;
            const left = Math.min(...rects.map((r) => r.left));
            const top = Math.min(...rects.map((r) => r.top));
            const right = Math.max(...rects.map((r) => r.right));
            const bottom = Math.max(...rects.map((r) => r.bottom));
            let t;
            if (sec.untitled) {
                if (bottom - top < 30 || right - left < 100) return;
                t = { right: left - 4, top: top + 8, height: 28 }; // top left corner
            } else {
                const range = document.createRange();
                range.selectNodeContents(sec.heading);
                t = range.getBoundingClientRect();
                if (!t.width || !t.height) return;
            }
            live.add(sec.heading);
            let mark = marks.get(sec.heading);
            if (!mark) {
                const box = document.createElement('div');
                box.className = 'ebf-own ebf-pick-box';
                const btn = makeBtn();
                btn.textContent = 'Hide';
                const all = makeBtn();
                mark = { box, btn, all, sec };
                const m = mark;
                btn.addEventListener('click', () => {
                    if (m.sec.title) { hideByTitle(m.sec.title); return; }
                    undone.push({ title: 'untitled block', selector: m.sec.selector });
                    turnOnJunk();
                    saveSelectors([...getSelectors(), m.sec.selector]);
                    drawPicker();
                });
                all.addEventListener('click', () => hideByTitle(m.sec.subtitle));
                layer.append(box, btn, all);
                marks.set(sec.heading, mark);
            }
            mark.sec = sec;
            mark.btn.setAttribute('aria-label', `Hide "${sec.title || 'untitled block'}"`);
            Object.assign(mark.box.style, {
                left: left - origin.left - 6 + 'px', top: top - origin.top - 6 + 'px',
                width: right - left + 12 + 'px', height: bottom - top + 12 + 'px',
            });
            const x = Math.max(4, Math.min(t.right + 12, document.documentElement.clientWidth - 70));
            const y = t.top + t.height / 2 - 14 - origin.top + 'px';
            Object.assign(mark.btn.style, { left: x - origin.left + 'px', top: y });
            // Titles under "Recommended for you" change from visit to visit,
            // so offer to hide everything that has that line
            const alike = sec.subtitle ? sections.filter((o) => o.subtitle === sec.subtitle).length : 0;
            const label = `Hide all "${sec.subtitle}"`;
            if (mark.all.textContent !== label) mark.all.textContent = label;
            Object.assign(mark.all.style, { display: alike > 1 ? '' : 'none', left: x - origin.left + 66 + 'px', top: y });
        });
        marks.forEach((mark, h) => {
            if (live.has(h)) return;
            mark.box.remove();
            mark.btn.remove();
            mark.all.remove();
            marks.delete(h);
        });
        const last = undone.at(-1);
        const msg = last ? `Hidden: ${last.title}`
            : live.size ? 'Scroll down and click Hide on any section you don\'t want.'
                : 'No sections found yet. Scroll down to load them.';
        if (picker.text.textContent !== msg) picker.text.textContent = msg;
        picker.undo.style.display = last ? '' : 'none';
    }

    function buildJunkEditor() {
        const outer = document.createElement('div');
        const pick = makeButton('Click sections to hide', startPicker);
        pick.title = 'Puts a Hide button on every section of this page';
        outer.appendChild(pick);

        const wrap = document.createElement('details');
        wrap.style.cssText = 'margin-bottom:8px;';
        const sum = document.createElement('summary');
        sum.textContent = 'Edit hidden sections list';
        sum.style.cssText = 'cursor:pointer;color:#0064d2;font-size:12px;margin-bottom:6px;';
        const help = document.createElement('div');
        help.textContent = 'Paste a section\'s title into the empty box at the bottom. * = anything.';
        help.style.cssText = 'font-size:11px;color:#666;margin-bottom:6px;';
        phraseBox = document.createElement('div');
        phraseBox.style.cssText = 'max-height:220px;overflow-y:auto;margin-bottom:4px;';
        renderPhraseList();
        wrap.addEventListener('toggle', () => { if (wrap.open) phraseBox.scrollTop = phraseBox.scrollHeight; });

        const reset = document.createElement('a');
        reset.href = '#';
        reset.textContent = 'Reset to defaults';
        reset.style.cssText = 'font-size:11px;color:#0064d2;display:inline-block;margin-bottom:8px;';
        reset.addEventListener('click', (e) => {
            e.preventDefault();
            if (!confirm('Replace your list with the defaults?')) return;
            state.junkPhrases = DEFAULT_JUNK_PHRASES;
            GM_setValue('junkPhrases', state.junkPhrases);
            renderPhraseList();
            applyFilters();
        });

        const help2 = document.createElement('div');
        help2.textContent = 'Advanced: always hide anything matching these CSS selectors (one per line). Untitled blocks you hide are kept here too.';
        help2.style.cssText = 'font-size:11px;color:#666;margin-bottom:4px;';
        selectorBox = makeTextArea('junkSelectors', 3, 'e.g. .srp-river-answer--BANNER');
        wrap.append(sum, help, phraseBox, reset, help2, selectorBox);
        outer.appendChild(wrap);
        return outer;
    }

    // ---------- Quick searches: a search and its filters under one name ----------
    // [{ name, url, filters }]: url holds the keywords and eBay's own filters
    // (it keeps them all in the address), filters holds this script's.
    const QUICK_KEY = 'quickSearches';
    const QUICK_FILTERS = ['hidePriceRanges', 'hideNonMatchingTitles', 'titleKeywords', 'titleMode',
        'hideMatchingTitles', 'blockKeywords', 'blockMode', 'caseSensitive', 'wholeWords',
        'hideConditions', 'markDupes', 'hideDupes', 'dupMin', 'dupKeepTitle', 'dupKeepPrice', 'markStock', 'hideStock'];
    // Page number, tracking and leftovers of the previous search
    const NOT_SAVED_PARAMS = ['_pgn', '_skc', '_from', '_trksid', '_trkparms', '_odkw', '_osacat', '_blrs', 'rt'];

    let quickBox = null;   // the button in the menu
    let quickDialog = null; // the window it opens
    const getQuick = () => [].concat(GM_getValue(QUICK_KEY, []));
    const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

    function currentSearchUrl() {
        const u = new URL(location.href);
        NOT_SAVED_PARAMS.forEach((p) => u.searchParams.delete(p));
        return u.pathname + u.search;
    }

    function saveQuick(name) {
        const list = getQuick();
        const entry = {
            name: name.trim(),
            url: currentSearchUrl(),
            filters: Object.fromEntries(QUICK_FILTERS.map((k) => [k, state[k]])),
        };
        const at = list.findIndex((q) => sameName(q.name, name));
        if (at >= 0) {
            if (!confirm(`Replace "${list[at].name}" with this search and its filters?`)) return false;
            list[at] = entry;
        } else list.push(entry);
        GM_setValue(QUICK_KEY, list);
        renderQuick(`Saved "${entry.name}".`);
        return true;
    }

    // keepKeywords: same filters, but on whatever is being searched for now
    function runQuick(q, keepKeywords) {
        const u = new URL(q.url, 'https://www.ebay.com');
        if (keepKeywords) {
            const words = new URLSearchParams(location.search).get('_nkw');
            if (words) u.searchParams.set('_nkw', words);
            else u.searchParams.delete('_nkw');
        }
        QUICK_FILTERS.forEach((k) => { if (k in q.filters) GM_setValue(k, q.filters[k]); });
        location.assign(u.href); // the page that loads picks the settings up
    }

    // Plain summary, one line per thing saved
    function describeQuick(q) {
        const u = new URL(q.url, 'https://www.ebay.com');
        const f = q.filters;
        const own = [...u.searchParams.keys()].filter((k) => !['_nkw', '_sacat', '_dcat', '_ipg', '_sop'].includes(k)).length;
        return [
            `Search: ${u.searchParams.get('_nkw') || '(no keywords)'}`,
            own && `eBay filters: ${own}`,
            f.hideNonMatchingTitles && f.titleKeywords && `Only with: ${f.titleKeywords}`,
            f.hideMatchingTitles && f.blockKeywords && `Without: ${f.blockKeywords}`,
            f.hidePriceRanges && 'No price ranges',
            f.hideDupes && 'No repeated photos',
            f.hideStock && 'No stock photos',
            f.hideConditions?.length && `Hidden conditions: ${CONDITIONS.filter((c) => f.hideConditions.includes(c.id)).map((c) => c.label).join(', ')}`,
        ].filter(Boolean).join('\n');
    }

    // Redraws the menu button, and the window if it's open
    function renderQuick(message = '') {
        if (!quickBox) return;
        const n = getQuick().length;
        quickBox.style.display = n || page.search ? '' : 'none';
        quickBox.querySelector('button').textContent = n ? `Quick Search Menu (${n})` : 'Quick Search Menu';
        if (quickDialog) fillQuickDialog(message);
    }

    function openQuickDialog() {
        if (quickDialog) return;
        const d = document.createElement('dialog');
        quickDialog = d;
        d.id = 'ebf-quick';
        d.className = 'ebf-own';
        d.setAttribute('aria-label', 'Quick Search Menu');
        d.style.cssText = `width:520px;max-width:calc(100vw - 32px);max-height:80vh;box-sizing:border-box;padding:0;margin:auto;
            overflow:auto;border:0;border-radius:10px;background:#fff;color:#111;box-shadow:0 8px 40px rgba(0,0,0,.4);
            font:13px/1.4 Arial,sans-serif;text-align:left;`;
        // The content fills the window, so a press on the dialog itself is outside it
        d.addEventListener('mousedown', (e) => { if (e.target === d) d.close(); });
        d.addEventListener('close', () => { d.remove(); quickDialog = null; });
        document.body.appendChild(d);
        fillQuickDialog();
        d.showModal();
    }

    function fillQuickDialog(message = '') {
        const list = getQuick();
        const el = (tag, css, text = '') => {
            const n = document.createElement(tag);
            n.style.cssText = css;
            n.textContent = text;
            return n;
        };
        const small = (text, title, onClick, css = '') => {
            const b = makeButton(text, onClick);
            b.title = title;
            b.style.cssText += 'width:auto;flex:none;margin:0;padding:0 12px;height:30px;' + css;
            return b;
        };
        const wrap = el('div', 'padding:16px;');
        const top = el('div', 'display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;');
        const x = small('×', 'Close', () => quickDialog.close(), 'width:30px;padding:0;border-color:#bbb;color:#444;font-size:16px;');
        x.setAttribute('aria-label', 'Close');
        top.append(el('div', 'font-size:18px;font-weight:bold;', 'Quick Search Menu'), x);
        wrap.appendChild(top);

        let input = null;
        if (page.search) {
            const form = el('div', 'display:flex;gap:6px;margin-bottom:12px;padding:10px;border-radius:8px;background:#eef5ff;');
            input = el('input', 'flex:1;min-width:0;box-sizing:border-box;height:30px;padding:0 8px;margin:0;border:1px solid #bbb;border-radius:4px;background:#fff;font:13px Arial,sans-serif;');
            input.type = 'text';
            input.maxLength = 60;
            input.placeholder = 'Name for the search you\'re on now';
            input.setAttribute('aria-label', 'Name for this quick search');
            const save = () => {
                if (!input.value.trim()) { input.style.borderColor = '#c00'; input.focus(); return; }
                saveQuick(input.value); // redraws this window when it saves
            };
            input.addEventListener('input', () => { input.style.borderColor = '#bbb'; });
            input.addEventListener('keydown', (e) => {
                e.stopPropagation();
                if (e.key === 'Enter') { e.preventDefault(); save(); }
            });
            form.append(input, small('Save this search', 'Saves the search and all its filters under this name', save));
            wrap.appendChild(form);
        }
        const note = el('div', `margin-bottom:10px;color:#0064d2;${message ? '' : 'display:none;'}`, message);
        note.setAttribute('role', 'status');
        wrap.appendChild(note);

        if (!list.length) wrap.appendChild(el('div', 'color:#666;', 'Nothing saved yet.'));
        list.forEach((q) => {
            const row = el('div', 'display:flex;gap:6px;align-items:center;padding:10px 0;border-top:1px solid #eee;');
            const info = el('div', 'flex:1;min-width:0;overflow-wrap:anywhere;');
            info.append(el('div', 'font-size:14px;font-weight:bold;', q.name),
                el('div', 'color:#666;font-size:12px;', describeQuick(q).split('\n').join(' · ')));
            const run = small('Search', 'Run this search with its filters', () => runQuick(q, false));
            run.setAttribute('aria-label', `Search ${q.name}`);
            row.append(info, run);
            if (page.search) {
                const use = small('Filters only', 'Keep what you\'re searching for now, and use these filters', () => runQuick(q, true), 'font-weight:normal;');
                use.setAttribute('aria-label', `Use only the filters from ${q.name}`);
                row.appendChild(use);
            }
            const del = small('×', 'Delete', () => {
                if (!confirm(`Delete the quick search "${q.name}"?`)) return;
                GM_setValue(QUICK_KEY, getQuick().filter((o) => !sameName(o.name, q.name)));
                renderQuick(`Deleted "${q.name}".`);
            }, 'width:30px;padding:0;border-color:#bbb;color:#900;font-size:16px;');
            del.setAttribute('aria-label', `Delete ${q.name}`);
            row.appendChild(del);
            wrap.appendChild(row);
        });
        quickDialog.replaceChildren(wrap);
    }

    function sectionDivider() {
        const d = document.createElement('div');
        d.style.cssText = 'border-top:1px solid #eee;margin:4px 0 8px;';
        return d;
    }

    function buildUI() {
        if (document.getElementById(PANEL_ID)) return;

        panelEl = document.createElement('div');
        panelEl.id = PANEL_ID;
        headerEl = document.createElement('div');
        headerEl.title = 'Click to open or close, drag to move';
        frameEl = document.createElement('div');
        bodyEl = document.createElement('div');
        gripEl = makeResizer();
        frameEl.append(bodyEl, gripEl);

        const menuTitle = document.createElement('div');
        menuTitle.textContent = 'eBay Search Tools';
        menuTitle.style.cssText = 'font-size:15px;font-weight:bold;text-align:center;margin-bottom:8px;';
        bodyEl.appendChild(menuTitle);

        if (page.search || page.home) {
            quickBox = document.createElement('div');
            const quickBtn = makeButton('Quick Search Menu', openQuickDialog);
            quickBtn.title = 'Save this search and its filters, or run a saved one';
            quickBox.append(quickBtn, sectionDivider());
            bodyEl.appendChild(quickBox);
            renderQuick();
        }

        if (page.search) {
            bodyEl.appendChild(makeKeywordFilter('Hide listings without keywords:',
                'hideNonMatchingTitles', 'titleKeywords', 'titleMode', 'e.g. 512, nvme',
                'Separate words with commas. All: a title needs every one to stay. Any: one is enough.'));
            bodyEl.appendChild(makeKeywordFilter('Hide listings containing keywords:',
                'hideMatchingTitles', 'blockKeywords', 'blockMode', 'e.g. sata, adapter',
                'Separate words with commas. Any: one is enough to hide a listing. All: it takes every one.'));
            const words = makeCheckbox('Whole words only', 'wholeWords');
            words.title = 'For both keyword boxes. "2" matches "Pixel 2" but not "128GB" or "2a"';
            bodyEl.appendChild(words);
            bodyEl.appendChild(sectionDivider());
            bodyEl.appendChild(buildConditionList());
            bodyEl.appendChild(sectionDivider());
            bodyEl.appendChild(withView(makeCheckbox('Hide price-range listings', 'hidePriceRanges'), 'price'));
            const markLabel = makeCheckbox('Mark listings that share a photo', 'markDupes');
            markLabel.title = 'Outlines listings whose main photo matches another listing; same color = same photo';
            bodyEl.appendChild(withView(markLabel, 'dup'));
            hideDupesLabel = makeCheckbox('Hide repeats (keep the cheapest)', 'hideDupes', 'margin-left:20px;');
            hideDupesLabel.title = 'Cheapest counts delivery when the results show it';
            bodyEl.appendChild(withView(hideDupesLabel, 'repeats'));
            // Only shown while repeats are being hidden
            dupKeepBox = document.createElement('div');
            dupKeepBox.style.cssText = 'margin-left:40px;';
            const keepTitle = makeCheckbox('Keep if the title is different', 'dupKeepTitle');
            keepTitle.title = 'Capitals, punctuation and word order don\'t count as different';
            const keepPrice = makeCheckbox('Keep if the price is different', 'dupKeepPrice');
            keepPrice.title = 'Compares the item price, not the delivery cost';
            const least = document.createElement('label');
            least.style.cssText = 'display:flex;align-items:center;gap:6px;margin-bottom:8px;';
            least.title = 'Photos shared by fewer listings than this are left alone';
            const min = document.createElement('input');
            min.type = 'number';
            min.min = 2;
            min.max = 99;
            min.value = state.dupMin;
            min.setAttribute('aria-label', 'How many listings must share a photo');
            min.style.cssText = 'width:48px;box-sizing:border-box;height:24px;padding:0 4px;margin:0;border:1px solid #bbb;border-radius:4px;font:13px Arial,sans-serif;';
            min.addEventListener('input', () => {
                const n = parseInt(min.value, 10);
                if (!(n >= 2)) return; // still typing
                state.dupMin = n;
                GM_setValue('dupMin', n);
                applyFilters();
            });
            min.addEventListener('change', () => { min.value = state.dupMin; });
            least.append('Only if', min, 'or more share it');
            dupKeepBox.append(least, withView(keepTitle, 'keepTitle'), withView(keepPrice, 'keepPrice'));
            bodyEl.appendChild(dupKeepBox);
            const stockLabel = makeCheckbox('Mark possible stock photos', 'markStock');
            stockLabel.title = 'A guess, from how even the picture\'s background is. Try this before hiding them';
            bodyEl.append(withView(stockLabel, 'stock'), makeCheckbox('Hide possible stock photos', 'hideStock', 'margin-left:20px;'));
        }

        if (page.watchlist) {
            const exportBtn = makeButton('Export watchlist CSV', exportWatchlistCSV);
            exportBtn.title = 'Scrolls to load every item, then downloads a spreadsheet file. Can be restored later';
            bodyEl.appendChild(exportBtn);
            const htmlBtn = makeButton('Export watchlist (HTML)', exportWatchlistHTML);
            htmlBtn.title = 'Scrolls to load every item, then saves a page with pictures and links. Can be restored later';
            bodyEl.appendChild(htmlBtn);
            restoreBox = document.createElement('div');
            bodyEl.appendChild(restoreBox);
            renderRestore();
            setInterval(renderRestore, 1500); // follows the tab doing the work
            endedBtn = makeButton('Remove ended items', removeEndedItems);
            bodyEl.appendChild(endedBtn);
            bodyEl.appendChild(makeCheckbox('Show WatchCount button on listings', 'watchCount'));
        }

        if (!page.watchlist && !page.search && !page.messages && !page.home) {
            // Shown on the purchases page, and wherever else eBay lists orders
            purchaseBox = document.createElement('div');
            const csvBtn = makeButton('Export purchases CSV', exportPurchasesCSV);
            csvBtn.title = 'Scrolls to load every order, then downloads a spreadsheet file';
            const htmlBtn = makeButton('Export purchases (HTML)', exportPurchasesHTML);
            htmlBtn.title = 'Scrolls to load every order, then saves a page with pictures and links';
            purchaseBox.append(csvBtn, htmlBtn, sectionDivider());
            purchaseBox.style.display = page.purchases ? '' : 'none';
            bodyEl.appendChild(purchaseBox);
        }

        if (page.messages) {
            chatBtn = makeButton('Export chat (HTML)', exportMessagesHTML);
            bodyEl.appendChild(chatBtn);
        }

        msgEl = document.createElement('div');
        msgEl.style.cssText = 'display:none;margin:8px 0;color:#0064d2;font-size:12px;';
        statusEl = document.createElement('div');
        statusEl.style.cssText = 'margin:8px 0;color:#666;font-size:12px;';

        // Search pages have the most in them, so the set-and-forget options
        // are folded away there. Elsewhere they are most of the menu.
        let rest = bodyEl;
        if (page.search) {
            const exportBtn = makeButton('Export search CSV', exportSearchCSV);
            exportBtn.title = 'Scrolls to load every result, then downloads the listings your filters are showing';
            clearBtn = makeButton('Clear filters', clearFilters);
            const line = document.createElement('div');
            line.style.cssText = 'display:flex;gap:6px;margin:4px 0 8px;';
            exportBtn.style.cssText += 'flex:1;width:auto;margin:0;white-space:nowrap;';
            clearBtn.style.cssText += 'flex:none;width:auto;margin:0;';
            line.append(exportBtn, clearBtn);

            rest = moreEl = document.createElement('details');
            rest.open = GM_getValue('moreOpen', false);
            rest.addEventListener('toggle', () => GM_setValue('moreOpen', rest.open));
            const sum = document.createElement('summary');
            sum.textContent = 'More options';
            sum.style.cssText = 'cursor:pointer;color:#0064d2;font-weight:bold;margin-bottom:8px;';
            rest.append(sum, makeCheckbox('Case sensitive keywords', 'caseSensitive'),
                makeCheckbox('Show WatchCount button on listings', 'watchCount'));
            bodyEl.append(msgEl, statusEl, line, sectionDivider(), rest);
        }

        if (page.watchlist || page.messages) bodyEl.appendChild(sectionDivider());
        const junkLabel = makeCheckbox('Hide junk sections (FAQ / AI / promos / recs)', 'hideJunk');
        junkCheckbox = junkLabel.querySelector('input');
        rest.append(junkLabel, buildJunkEditor(), sectionDivider());
        const follow = makeCheckbox('Keep this menu on screen when I scroll', 'followScroll', 'margin-bottom:0;');
        follow.title = 'Off: the menu stays at the top of the page';
        follow.querySelector('input').addEventListener('change', () => {
            mode = null; // redo the menu's styles from scratch
            placePanel();
        });
        rest.appendChild(follow);
        const reset = document.createElement('button');
        reset.type = 'button';
        reset.textContent = 'Reset menu size and position';
        reset.title = 'Also folds everything back to how it was at first. Your filters and lists are kept';
        reset.style.cssText = 'display:block;padding:0;margin:10px 0 0;border:0;background:none;color:#0064d2;font:12px Arial,sans-serif;cursor:pointer;';
        reset.addEventListener('click', resetLayout);
        rest.appendChild(reset);
        if (!page.search) bodyEl.append(msgEl, statusEl);

        headerEl.addEventListener('click', () => {
            if (suppressHeaderClick) { suppressHeaderClick = false; return; }
            setOpen(!open);
        });
        makeDraggable(headerEl);

        // Only when the dropdown has to overlap the listings (narrow window):
        // close it on an outside click. In the right-hand space it stays open.
        document.addEventListener('mousedown', (e) => {
            if (mode === 'inline' && !inGutter && open && !panelEl.contains(e.target) && !quickDialog?.contains(e.target)) setOpen(false);
        }, true);

        panelEl.appendChild(headerEl);
        panelEl.appendChild(frameEl);
        placePanel();
    }

    // Labels and enabled state that depend on what's loaded on the page
    function refreshPageButtons() {
        if (purchaseBox) purchaseBox.style.display = page.purchases || document.querySelector(ORDER_SELECTOR) ? '' : 'none';
        if (dupKeepBox) dupKeepBox.style.display = state.hideDupes ? '' : 'none';
        if (clearBtn) {
            const on = anyHiding();
            setButtonEnabled(clearBtn, on, on ? 'Untick every filter and show all listings' : 'No filters are on');
        }
        if (endedBtn) {
            const n = findEndedCheckboxes().length;
            endedBtn.textContent = n ? `Remove ended items (${n})` : 'Remove ended items';
            setButtonEnabled(endedBtn, n > 0,
                n ? 'Select every item marked ENDED and press Delete' : 'No ended items in the loaded list');
        }
        if (chatBtn) {
            const loaded = isThreadLoaded();
            setButtonEnabled(chatBtn, loaded,
                loaded ? 'Export the open conversation as an HTML file' : 'Open a message thread to enable');
        }
    }

    // Short-lived progress / result line, separate from the listing count
    function setMsg(text, clearAfterMs) {
        if (!msgEl) return;
        clearTimeout(msgTimer);
        msgEl.textContent = text;
        msgEl.style.display = text ? 'block' : 'none';
        if (text && clearAfterMs) msgTimer = setTimeout(() => setMsg(''), clearAfterMs);
    }

    function updateStatus({ total, hiddenCards, hiddenJunk, dupCards, dupHidden, dupGroups, stockCards, noConditions }) {
        if (!statusEl) return;
        headerCount = page.search && total ? `${total - hiddenCards}/${total}` : '';
        renderHeader();

        if (OLD_PANEL_IDS.some((id) => document.getElementById(id))) {
            statusEl.textContent = '⚠ An older eBay script (Filter v1.4 or Tools Panel) is also running. Turn it off in Tampermonkey.';
            statusEl.style.color = '#c00';
            if (mode === 'inline' && !open) headerEl.textContent += ' ⚠';
            return;
        }
        statusEl.style.color = '#666';
        if (page.search && total === 0) {
            statusEl.textContent = '⚠ No listings detected — eBay layout may have changed.';
            statusEl.style.color = '#c00';
            return;
        }
        const lines = [];
        const pending = hashesInProgress();
        const checking = pending ? ` • checking ${pending} more photo${pending === 1 ? '' : 's'}…` : '';
        if (state.markStock || state.hideStock) {
            lines.push(`${stockCards || 'No'} Possible stock photo${stockCards === 1 ? '' : 's'}${state.hideStock && stockCards ? ' hidden' : ''}${checking}`);
        }
        if (state.markDupes || state.hideDupes) {
            let line = dupCards
                ? `${dupCards} listings share a photo (${dupGroups} group${dupGroups === 1 ? '' : 's'})${dupHidden ? `, ${dupHidden} hidden` : ''}`
                : 'No shared photos found';
            lines.push(line + (state.markStock || state.hideStock ? '' : checking));
        }
        if (noConditions && state.hideConditions.length) lines.push('⚠ Couldn\'t read the condition on any listing, so that filter isn\'t hiding anything.');
        if (hiddenJunk > 0) lines.push(`${hiddenJunk} junk section${hiddenJunk === 1 ? '' : 's'} hidden`);
        if (page.search && state.caseSensitive && ((state.hideNonMatchingTitles && state.titleKeywords) || (state.hideMatchingTitles && state.blockKeywords))) {
            lines.push('Keywords are case sensitive (see More options)');
        }
        const bad = getExtraSelectors().bad;
        if (bad.length) lines.push(`⚠ Skipped invalid selector(s): ${bad.join(', ')}`);
        statusEl.textContent = lines.join('\n');
        statusEl.style.whiteSpace = 'pre-line';
        statusEl.style.display = lines.length ? '' : 'none';
    }

    // ---------- Observe dynamic content ----------
    let reapplyTimer = null;
    function scheduleReapply() {
        if (reapplyTimer) return; // already queued
        reapplyTimer = setTimeout(() => {
            reapplyTimer = null;
            applyFilters();
        }, 200);
    }

    function startObserver() {
        // React to any page change: prices, recs and message threads load late
        const observer = new MutationObserver((mutations) => {
            // Ignore changes we made ourselves (the panel, photo badges)
            const ours = (n) => n.nodeType === 1 && (n.id === PANEL_ID || n.classList.contains('ebf-own'));
            const outsidePanel = mutations.some((m) =>
                m.addedNodes.length &&
                !m.target.closest?.('.ebf-own, #' + PANEL_ID) &&
                ![...m.addedNodes].every(ours));
            if (outsidePanel) scheduleReapply();
        });
        observer.observe(document.body, { childList: true, subtree: true });
    }

    // ---------- Init ----------
    function init() {
        console.log(`[eBay Tools ${VERSION}] starting on`, location.pathname);
        if (page.order) {
            initOrderPage().catch((err) => reportError('printing invoice', err));
            return; // order pages only get the invoice printing
        }
        if (page.item) {
            initItemPage();
            runRestoreStep().catch((err) => reportError('restoring watchlist', err));
            return; // listing pages only get the clean link (and restoring)
        }
        try { buildUI(); } catch (err) { reportError('building panel', err); return; }
        applyFilters();
        setTimeout(applyFilters, 500);
        setTimeout(applyFilters, 1500);
        startObserver();
        window.addEventListener('resize', scheduleReapply); // the filter row can come and go with window size
        let scrollQueued = false;
        window.addEventListener('scroll', () => {
            if (scrollQueued || !state.followScroll) return;
            scrollQueued = true;
            requestAnimationFrame(() => {
                scrollQueued = false;
                try { placePanel(); } catch (err) { reportError('placing panel', err); }
            });
        }, { passive: true });
    }

    if (document.readyState === 'complete' || document.readyState === 'interactive') {
        init();
    } else {
        window.addEventListener('DOMContentLoaded', init);
    }
})();