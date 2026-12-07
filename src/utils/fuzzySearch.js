// Typo-tolerant search for short titles (topics). No dependencies.
//
// - Case and accent insensitive ("č" = "c")
// - Cyrillic and Latin are interchangeable ("budzet" finds "Буџет")
// - Typos allowed: 1 mistake for words of 4+ letters, 2 for 8+ letters
//   (swapped letters count as one mistake: "budegt" -> "budget")
// - Every word typed must match some word of the title (prefix, substring or typo)

const CYR_TO_LAT = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', ѓ: 'gj', е: 'e', ж: 'zh', з: 'z', ѕ: 'dz',
    и: 'i', ј: 'j', к: 'k', л: 'l', љ: 'lj', м: 'm', н: 'n', њ: 'nj', о: 'o', п: 'p',
    р: 'r', с: 's', т: 't', ќ: 'kj', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', џ: 'dz',
    ш: 'sh', ё: 'e', й: 'j', щ: 'sht', ъ: 'a', ы: 'y', ь: '', э: 'e', ю: 'ju', я: 'ja',
    ђ: 'dj', ћ: 'c', є: 'e', і: 'i', ї: 'i', ґ: 'g',
};

// Latin digraphs people type for Macedonian letters, folded to one form
const LATIN_FOLDS = [
    [/dzh|dž/g, 'dz'], [/gj|dj|ǵ/g, 'gj'], [/kj|ḱ/g, 'kj'],
    [/zh|ž/g, 'zh'], [/ch|č|ć/g, 'ch'], [/sh|š/g, 'sh'],
];

export function normalize(text) {
    let s = String(text || '').toLowerCase();
    s = Array.from(s, ch => (ch in CYR_TO_LAT ? CYR_TO_LAT[ch] : ch)).join('');
    for (const [re, rep] of LATIN_FOLDS) s = s.replace(re, rep);
    s = s.normalize('NFD').replace(/[̀-ͯ]/g, '');
    // Collapse digraphs to one plain letter, so "izvestaj", "izveštaj" and
    // "извештај" are identical and one typo is always one edit
    return s
        .replace(/dz/g, 'z').replace(/gj/g, 'g').replace(/kj/g, 'k')
        .replace(/zh/g, 'z').replace(/ch/g, 'c').replace(/sh/g, 's')
        .replace(/lj/g, 'l').replace(/nj/g, 'n');
}

// Combining marks stay inside a word, so the original title and its
// normalized form split into the same words (needed for highlighting)
// Word characters: digits, Latin (incl. accented), Greek, Cyrillic, combining marks.
// Plain ranges instead of \p{L} so even old browsers (iOS < 11.3) can parse it.
const WORD_RE = /[0-9A-Za-zªµºÀ-ÖØ-öø-ʯ̀-ͯͰ-ϿЀ-ԯḀ-ỿ]+/g;

export function tokenize(text) {
    return normalize(text).match(WORD_RE) || [];
}

function allowedTypos(len) {
    if (len < 4) return 0;
    if (len < 8) return 1;
    return 2;
}

// Optimal string alignment distance with an early exit above `max`
function editDistance(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev2 = null;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
        const cur = [i];
        let rowMin = i;
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
            if (prev2 && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                v = Math.min(v, prev2[j - 2] + 1);
            }
            cur.push(v);
            if (v < rowMin) rowMin = v;
        }
        if (rowMin > max) return max + 1;
        prev2 = prev;
        prev = cur;
    }
    return prev[b.length];
}

// How well one typed word matches one title word. 0 = no match, higher = better.
function wordScore(q, w) {
    if (w === q) return 100;
    if (w.startsWith(q)) return 90;
    if (q.length >= 3 && w.includes(q)) return 70;
    const max = allowedTypos(q.length);
    if (max === 0) return 0;
    // Whole word with typos ("budegt" ~ "budget")
    const d = editDistance(q, w, max);
    if (d <= max) return 60 - d * 10;
    // Beginning of a longer word with typos ("budegt" ~ "budgetski")
    if (w.length > q.length) {
        const dp = editDistance(q, w.slice(0, q.length), max);
        if (dp <= max) return 50 - dp * 10;
    }
    return 0;
}

/**
 * Match a query against a title.
 * Returns null if it doesn't match, otherwise { score, words } where `words`
 * is the set of indexes of title words that matched (for highlighting).
 */
export function matchTitle(query, title) {
    const qTokens = tokenize(query);
    if (qTokens.length === 0) return { score: 0, words: new Set() };
    const tTokens = tokenize(title);
    const words = new Set();
    let score = 0;
    for (const q of qTokens) {
        let best = 0;
        let bestIdx = -1;
        tTokens.forEach((w, i) => {
            const s = wordScore(q, w);
            if (s > best) { best = s; bestIdx = i; }
        });
        if (best === 0) return null;
        words.add(bestIdx);
        score += best;
    }
    return { score: score / qTokens.length, words };
}

/**
 * Fast version of matchTitle for searching many titles at once (Sessions page).
 *
 * Tokenize every title once with tokenize(title) and keep the result, then for
 * each query build one matcher and call it per title:
 *
 *   const match = createMatcher(query);
 *   const m = match(titleTokens);   // same result as matchTitle(query, title)
 *
 * The matcher remembers the score of every title word it has already seen, so
 * common words ("одлука", "за", "општина") are compared only once per query.
 */
export function createMatcher(query) {
    const qTokens = tokenize(query);
    const caches = qTokens.map(() => new Map());
    return function match(tTokens) {
        if (qTokens.length === 0) return { score: 0, words: new Set() };
        const words = new Set();
        let score = 0;
        for (let qi = 0; qi < qTokens.length; qi++) {
            const q = qTokens[qi];
            const cache = caches[qi];
            let best = 0;
            let bestIdx = -1;
            for (let i = 0; i < tTokens.length; i++) {
                const w = tTokens[i];
                let s = cache.get(w);
                if (s === undefined) {
                    s = wordScore(q, w);
                    cache.set(w, s);
                }
                if (s > best) {
                    best = s;
                    bestIdx = i;
                    if (s === 100) break; // exact word: nothing scores higher
                }
            }
            if (best === 0) return null;
            words.add(bestIdx);
            score += best;
        }
        return { score: score / qTokens.length, words };
    };
}

/**
 * Split the original title into parts for rendering, marking matched words.
 * Word indexes line up with tokenize() because normalization never splits or
 * joins words.
 */
export function highlightParts(title, matchedWords) {
    const text = String(title || '');
    if (!matchedWords || matchedWords.size === 0) return [{ text, match: false }];
    const parts = [];
    let last = 0;
    let idx = 0;
    // exec loop instead of matchAll: works on older Safari/iOS too
    const re = new RegExp(WORD_RE.source, 'g');
    let m;
    while ((m = re.exec(text)) !== null) {
        if (matchedWords.has(idx)) {
            if (m.index > last) parts.push({ text: text.slice(last, m.index), match: false });
            parts.push({ text: m[0], match: true });
            last = m.index + m[0].length;
        }
        idx++;
    }
    if (last < text.length) parts.push({ text: text.slice(last), match: false });
    return parts;
}
