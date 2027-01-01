/* Search that understands a few things a plain word match doesn't: different names for the same thing,
   spans of years, and small spelling slips. All rules are in this file - nothing is sent anywhere. */
(function (root) {
  const norm = s => ' ' + String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['\u2019]s\b/g, '').replace(/['\u2019]/g, '').replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
  // Each line is one idea. Any phrase on it finds all the others. years: dates that count as well.
  const GROUPS = [
    { years: [1914, 1918], words: 'ww1, wwi, ww 1, ww i, ww one, first world war, 1st world war, world war 1, world war i, world war one, great war, 1914 18, 1914 1918, 14 18 war' },
    { years: [1939, 1945], words: 'ww2, wwii, ww 2, ww ii, ww two, second world war, 2nd world war, world war 2, world war ii, world war two, 1939 45, 1939 1945, 39 45 war' },
    { years: [1837, 1901], words: 'victorian, victorian era, victorian times' }, { years: [1901, 1910], words: 'edwardian, edwardian era, edwardian times' },
    { years: [1919, 1938], words: 'interwar, inter war, between the wars' },
    { words: 'wedding, marriage, married, bride, groom, bridegroom, bridesmaid, wedding day' }, { words: 'christmas, xmas, yuletide, boxing day, christmas dinner' },
    { words: 'christening, baptism, baptised, christened' }, { words: 'funeral, burial, buried' }, { words: 'grave, graves, gravestone, headstone, tombstone, graveyard, cemetery, churchyard' },
    { words: 'birthday, bday' }, { words: 'honeymoon, newlyweds' }, { words: 'graduation, graduated, degree ceremony' },
    { words: 'holiday, holidays, vacation, hols' }, { words: 'beach, seaside, sea, coast, shore, sands' }, { words: 'car, motor car, motorcar, automobile, motor' }, { words: 'bike, bicycle, cycle, cycling' },
    { words: 'train, railway, steam train, railway station' }, { words: 'boat, ship, ferry' }, { words: 'plane, aeroplane, airplane, aircraft' },
    { words: 'church, chapel' }, { words: 'school, classroom, schoolchildren, pupils, class photo' }, { words: 'teacher, lecturer, teaching' },
    { words: 'army, soldier, soldiers, regiment, infantry' }, { words: 'navy, sailor, sailors, royal navy' }, { words: 'raf, air force, airman, airmen, royal air force' },
    { words: 'grandma, granny, gran, nan, nana, nanna, grandmother' }, { words: 'grandad, granddad, grandpa, gramps, grampy, grampa, grandfather' }, { words: 'mum, mother, mom, mummy' }, { words: 'dad, father, daddy' },
    { words: 'baby, infant, newborn, babies' }, { words: 'child, children, kids, kid' }, { words: 'dog, dogs, puppy' }, { words: 'cat, cats, kitten' },
    { words: 'garden, gardens, back garden, gardening' }, { words: 'greenhouse, glasshouse' }, { words: 'party, celebration, get together' }, { words: 'picnic, picnics' }, { words: 'paper hats, party hats, paper crowns' }
  ].map(g => ({ years: g.years, words: g.words.split(',').map(norm) }));
  const LONG = GROUPS.flatMap((g, i) => g.words.map(w => [w, i])).sort((a, b) => b[0].length - a[0].length);
  const TENS = { twenties: 1920, thirties: 1930, forties: 1940, fifties: 1950, sixties: 1960, seventies: 1970, eighties: 1980, nineties: 1990 };
  const SKIP = new Set('the a an of at in on and with for to from during our my photo photos picture pictures of by is are was were any all some showing show find me us taken when where there together near around image images'.split(' '));

  // Turn a photo's text and date into something quick to check
  function index(text, year, who) {
    const t = norm(text), g = new Set(); GROUPS.forEach((x, i) => { if (x.words.some(w => t.includes(w))) g.add(i); });
    return { t, g, year, who: new Set(who || []), words: new Set(t.trim().split(' ').filter(Boolean)) };
  }
  const stem = w => w.length > 4 ? w.replace(/(ies)$/, 'y').replace(/(s)$/, '') : w;
  function slips(a, b, max) {                        // spelling distance, counting swapped neighbours as one slip
    if (Math.abs(a.length - b.length) > max) return max + 1; let p = [], q = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) { const r = [i]; for (let j = 1; j <= b.length; j++) { r[j] = Math.min(q[j] + 1, r[j - 1] + 1, q[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) r[j] = Math.min(r[j], p[j - 2] + 1); } p = q; q = r; }
    return q[b.length];
  }
  // Read what was typed. vocab: every word used in the archive plus the words above, for catching slips.
  // people: [[name or other name, person id]]. A name that belongs to someone means that person, not everyone with a similar title.
  function parse(query, vocab, people = []) {
    let s = norm(query); const tests = [], notes = [], full = query.toLowerCase();
    const years = (re, f) => { const m = re.exec(full); if (!m) return; const [a, b] = f(m), n = norm(m[0]); if (!s.includes(n)) return; tests.push(d => d.year >= a && d.year <= b); s = s.replace(n, ' | '); }, Y = '(1[89]\\d\\d|20\\d\\d)', dec = x => /^\d\ds?$/.test(x.replace(/s$/, '')) ? 1900 + parseInt(x) : TENS[x] || parseInt(x);
    years(new RegExp('\\bbetween (?:the )?' + Y + 's? and (?:the )?' + Y + '(s?)\\b'), m => [+m[1], +m[2] + (m[3] ? 9 : 0)]);
    years(new RegExp('\\b(?:before|pre) ' + Y + '\\b'), m => [0, m[1] - 1]); years(new RegExp('\\b(?:after|since) ' + Y + '\\b'), m => [+m[1] + (/since/.test(m[0]) ? 0 : 1), 9999]);
    years(/\b(early|mid|late)[- ](?:the )?((?:1[89]|20)\d0s|[2-9]0s|twenties|thirties|forties|fifties|sixties|seventies|eighties|nineties)\b/, m => { const t = dec(m[2]), [a, b] = { early: [0, 4], mid: [3, 7], late: [5, 9] }[m[1]]; return [t + a, t + b]; });
    const mine = new Map(); for (const [n, i] of people) { const k = norm(n); if (k.trim()) mine.set(k, [...(mine.get(k) || []), i]); }
    for (const [k, ids] of [...mine].sort((a, b) => b[0].length - a[0].length)) while (s.includes(k)) { tests.push(d => ids.some(i => d.who.has(i)) || d.t.includes(k)); s = s.replace(k, ' | '); }
    const span = /\b(1[89]\d\d|20\d\d)\s*(?:-|\u2013|to)\s*(\d{4}|\d\d)\b/.exec(full);
    const take = () => { for (const [w, i] of LONG) if (s.includes(w)) { const y = GROUPS[i].years; tests.push(d => d.g.has(i) || !!(y && d.year && d.year >= y[0] && d.year <= y[1])); s = s.replace(w, ' | '); return true; } return false; };
    while (take());
    if (span && s.includes(norm(span[0]))) { const a = +span[1], b = span[2].length === 2 ? +(span[1].slice(0, 2) + span[2]) : +span[2]; tests.push(d => d.year >= a && d.year <= b); s = s.replace(norm(span[0]), ' | '); }
    const words = s.split(/[ |]+/).filter(Boolean), keep = words.filter(w => !SKIP.has(w));
    for (let w of keep.length || tests.length ? keep : words) {
      const ten = TENS[w] || (/^(1[89]\d0|20\d0)s$/.test(w) ? parseInt(w) : /^[2-9]0s$/.test(w) ? 1900 + parseInt(w) : 0); if (ten) { tests.push(d => d.year >= ten && d.year < ten + 10 || d.t.includes(' ' + w + ' ')); continue; }
      const named = x => mine.get(' ' + x + ' '), byName = (ids, x) => d => ids.some(i => d.who.has(i)) || d.t.includes(' ' + x + ' '); if (named(stem(w))) { tests.push(byName(named(stem(w)), stem(w))); continue; }
      const hit = x => d => d.t.includes(' ' + x); let st = stem(w);
      if (![...vocab].some(v => v.startsWith(st)) && w.length > 3 && !/\d/.test(w)) {
        const max = w.length > 7 ? 2 : 1; let best = null, bd = max + 1; for (const v of vocab) { if (v[0] !== w[0] && v.length < 5) continue; const k = Math.min(slips(w, v, max), v.length > w.length + 1 && w.length > 4 ? slips(w, v.slice(0, w.length), 1) + .5 : 9); if (k < bd) { bd = k; best = v; } }
        if (best) { notes.push([w, best]); if (named(best)) { tests.push(byName(named(best), best)); continue; } const gi = GROUPS.findIndex(g => g.words.includes(' ' + best + ' ')); if (gi >= 0) { const y = GROUPS[gi].years; tests.push(d => d.g.has(gi) || !!(y && d.year >= y[0] && d.year <= y[1])); continue; } st = stem(best); }
      }
      tests.push(hit(st));
    }
    return { match: d => tests.every(f => f(d)), notes };
  }
  const ours = new Set(GROUPS.flatMap(g => g.words).filter(w => !w.trim().includes(' ') && w.length > 5).map(w => w.trim()));
  const vocabulary = docs => { const v = new Set(ours); for (const d of docs) for (const w of d.words) v.add(w); return v; };
  root.Finder = { index, parse, vocabulary };
})(typeof self !== 'undefined' ? self : globalThis);
