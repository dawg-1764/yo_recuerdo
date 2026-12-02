// public/client.js
// Static case data comes from /api/cases. Dynamic state (lastVisitedAt, visitCount)
// comes over the socket. Fade is computed here from the server's clock.

const DWELL_MS = 4000; // time with a case file open before it counts as a visit

const socket = io();
const casesReady = fetch('/api/cases').then((r) => r.json());

let cases = [];
let byId = {};
let buttons = {};
let state = {};
let offset = 0;        // serverNow - Date.now()
let floor = 0.15;
let decayDays = 30;
let built = false;
let openId = null;
let dwellTimer = null;

const $ = (sel) => document.querySelector(sel);
const serverNow = () => Date.now() + offset;
const fade = (t) => Math.max(floor, 1 - (serverNow() - t) / (decayDays * 86400000));

function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
}
const dash = (v) => (v == null || v === '' ? '\u2014' : v);

function placeLine(c) {
    const p = c.place || {};
    const parts = [p.community, p.municipio, p.departamento].filter(Boolean);
    return parts.length ? parts.join(', ') : '\u2014';
}
function dateLine(c) {
    const d = c.date || {};
    if (!d.year) return '\u2014';
    const parts = [d.year];
    if (d.month && d.precision !== 'year') parts.push(String(d.month).padStart(2, '0'));
    if (d.day && d.precision === 'day') parts.push(String(d.day).padStart(2, '0'));
    return parts.join('-');
}
function victimsLine(c) {
    const v = c.victims || {};
    const total = v.total != null ? v.total : null;
    const bits = [];
    if (total != null) bits.push(`${total} total`);
    if (v.named != null) bits.push(`${v.named} named`);
    if (v.unnamed != null) bits.push(`${v.unnamed} not named`);
    return bits.length ? bits.join(' \u00b7 ') : '\u2014';
}

// ---------- build the index ----------
function build() {
    const ul = $('#index');
    ul.replaceChildren();
    buttons = {};
    byId = {};
    for (const c of cases) {
        byId[c.id] = c;
        const li = document.createElement('li');
        const b = el('button', 'floppy');
        b.type = 'button';
        b.dataset.id = c.id;
        // Screen readers get the full information regardless of visual fade.
        b.setAttribute('aria-label', `${c.title}. ${placeLine(c)}. ${dateLine(c)}.`);

        const shutter = el('span', 'shutter');
        shutter.setAttribute('aria-hidden', 'true');
        const label = el('span', 'label');
        label.setAttribute('aria-hidden', 'true');
        label.append(
            el('span', 'code', c.code),
            el('span', 'name', c.title),
            el('span', 'meta', `${placeLine(c)} \u00b7 ${dateLine(c)}`)
        );
        b.append(shutter, label);
        b.addEventListener('click', () => openCase(c.id));
        li.append(b);
        ul.append(li);
        buttons[c.id] = b;
    }
    built = true;
}

// ---------- fade + ledger, once per second ----------
function tick() {
    if (!built) return;
    let bright = 0, fading = 0, atFloor = 0, sum = 0, n = 0;

    for (const c of cases) {
        const s = state[c.id];
        if (!s) continue;
        const m = fade(s.lastVisitedAt);
        buttons[c.id].style.setProperty('--m', m.toFixed(3));
        sum += m;
        n += 1;
        if (m >= 0.66) bright += 1;
        else if (m <= floor + 0.001) atFloor += 1;
        else fading += 1;
    }

    const neglect = n ? (1 - sum / n) / (1 - floor) : 0;
    document.documentElement.style.setProperty('--neglect', neglect.toFixed(3));

    $('#n-total').textContent = cases.length;
    $('#n-bright').textContent = bright;
    $('#n-fading').textContent = fading;
    $('#n-floor').textContent = atFloor;
    $('#n-neglect').textContent = `${Math.round(neglect * 100)}%`;
}
setInterval(tick, 1000);

// ---------- case file dialog ----------
const isUrl = (u) => typeof u === 'string' && /^https?:\/\//.test(u);

function link(text, url) {
    const a = el('a', null, text);
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener';
    return a;
}
const show = (sel, on) => { $(sel).hidden = !on; };

function openCase(id) {
    const c = byId[id];
    if (!c) return;
    openId = id;
    const r = c.research || {};
    const src = c.source || {};

    // header
    $('#p-code').textContent = c.code;
    $('#p-title').textContent = c.title;
    $('#p-where').textContent = placeLine(c);
    $('#p-date').textContent = dateLine(c);
    $('#p-victims').textContent = victimsLine(c);

    // what happened
    $('#p-summary').textContent = c.summary || '';
    const sl = $('#p-summary-link');
    if (isUrl(src.url)) {
        sl.href = src.url;
        sl.textContent = `Read the original record (${src.name})`;
        sl.hidden = false;
    } else {
        sl.hidden = true;
    }

    // remembered by name
    const names = $('#p-names');
    names.replaceChildren();
    (c.names || []).forEach((nm) => names.append(el('li', null, nm.label || nm)));
    show('#sec-names', (c.names || []).length > 0);

    // absence made literal: one solid white square per victim not named in this file.
    // If the record gives no explicit "unnamed" count, use total minus the names we hold.
    const slots = $('#p-slots');
    slots.replaceChildren();
    const v = c.victims || {};
    const unnamed = Number.isFinite(v.unnamed)
        ? v.unnamed
        : Number.isFinite(v.total)
            ? Math.max(0, v.total - (c.names || []).length)
            : null;
    const hasSlots = Number.isFinite(unnamed) && unnamed > 0;
    if (hasSlots) {
        const frag = document.createDocumentFragment();
        for (let i = 0; i < unnamed; i++) frag.append(document.createElement('i'));
        slots.append(frag);
        $('#p-slots-text').textContent =
            unnamed === 1 ? '1 person not named in this file.' : `${unnamed} people not named in this file.`;
    }
    show('#sec-slots', hasSlots);

    // context and afterwards
    $('#p-context').textContent = r.context || '';
    show('#sec-context', !!r.context);
    $('#p-after').textContent = r.aftermath || '';
    show('#sec-after', !!r.aftermath);

    // sources: the primary record first, then further reading
    const sources = $('#p-sources');
    sources.replaceChildren();
    if (src.name) {
        const li = document.createElement('li');
        const label = `${src.name} \u00b7 ${dash(src.ref)}`;
        li.append(isUrl(src.url) ? link(label, src.url) : document.createTextNode(label));
        sources.append(li);
    }
    (r.references || []).forEach((ref) => {
        if (!isUrl(ref.url)) return;
        const li = document.createElement('li');
        li.append(link(ref.label, ref.url));
        sources.append(li);
    });
    show('#sec-sources', sources.children.length > 0);

    // notes: a string or a list of short statements
    const notes = $('#p-notes');
    notes.replaceChildren();
    const noteList = Array.isArray(c.notes) ? c.notes : c.notes ? [c.notes] : [];
    noteList.forEach((n) => {
        const li = document.createElement('li');
        const i = n.indexOf(': ');
        if (i > 0 && i < 20) {
            const rest = n.slice(i + 2);
            li.append(el('span', 'note-label', n.slice(0, i)), rest.charAt(0).toUpperCase() + rest.slice(1));
        } else {
            li.append(n);
        }
        notes.append(li);
    });
    show('#sec-notes', noteList.length > 0);

    $('#panel').showModal();
    startDwell(id);
}

function startDwell(id) {
    clearTimeout(dwellTimer);
    const bar = $('#dwell');
    bar.style.setProperty('--dwell-ms', `${DWELL_MS}ms`);
    bar.classList.remove('run', 'done');
    void bar.offsetWidth; // restart the CSS animation
    bar.classList.add('run');
    $('#dwell-text').textContent = 'Stay with this file for a few seconds and it counts as a visit.';

    dwellTimer = setTimeout(() => {
        if (openId === id && document.visibilityState === 'visible') {
            socket.emit('visit', id);
            bar.classList.add('done');
            $('#dwell-text').textContent = 'Counted. Everyone with the archive open sees this file brighten.';
        }
    }, DWELL_MS);
}

$('#panel').addEventListener('close', () => {
    clearTimeout(dwellTimer);
    openId = null;
});

// ---------- sockets ----------
socket.on('init', async (msg) => {
    offset = msg.serverNow - Date.now();
    floor = msg.floor;
    decayDays = msg.decayDays;
    state = msg.state;
    cases = await casesReady;
    if (!built) build();
    tick();
});

socket.on('visited', (msg) => {
    offset = msg.serverNow - Date.now();
    state[msg.id] = { lastVisitedAt: msg.lastVisitedAt, visitCount: msg.visitCount };
    const b = buttons[msg.id];
    if (b) {
        b.classList.remove('pulse');
        void b.offsetWidth;
        b.classList.add('pulse');
    }
    tick();
});