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
let pileMode = false;
let pileZ = 0;
let openId = null;
let dwellTimer = null;

const $ = (sel) => document.querySelector(sel);
const serverNow = () => Date.now() + offset;
const fade = (t) => Math.max(floor, 1 - (serverNow() - t) / (decayDays * 86400000));

function setupScrollReveals() {
    const targets = document.querySelectorAll(
        '.hero, .history-section, .gallery, .map-section, .epigraph-section, .methods'
    );
    if (!targets.length ||
        !('IntersectionObserver' in window) ||
        window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        return;
    }

    targets.forEach((target) => target.classList.add('scroll-reveal'));
    const observer = new IntersectionObserver((entries, currentObserver) => {
        entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            entry.target.classList.add('scroll-revealed');
            currentObserver.unobserve(entry.target);
        });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0 });

    document.documentElement.classList.add('scroll-reveal-ready');
    targets.forEach((target) => observer.observe(target));
}
setupScrollReveals();

function setupHistoryFloppy() {
    const floppy = document.querySelector('.history-floppy');
    if (!floppy) return;

    const front = floppy.querySelector('.history-floppy-front');
    const back = floppy.querySelector('.history-floppy-back');
    if (!front || !back) return;

    floppy.addEventListener('click', () => {
        const isFlipped = floppy.classList.toggle('is-flipped');
        floppy.setAttribute('aria-pressed', String(isFlipped));
        floppy.setAttribute(
            'aria-label',
            isFlipped
                ? 'The conflict and this archive. Flip back to read about the period before the conflict.'
                : 'Before the conflict. Flip to read about the conflict and this archive.'
        );
        front.setAttribute('aria-hidden', String(isFlipped));
        back.setAttribute('aria-hidden', String(!isFlipped));
    });
}
setupHistoryFloppy();

function setupPoemHoverTranslation() {
    const poem = document.querySelector('.poem-text');
    if (!poem) return;

    let touchHideTimer;
    let activeLine = null;
    poem.querySelectorAll('.poem-line').forEach((line) => {
        line.dataset.spanish = line.textContent;
    });

    function showTranslation(line) {
        if (activeLine !== line) {
            if (activeLine) {
                activeLine.textContent = activeLine.dataset.spanish;
                activeLine.classList.remove('is-translated');
            }
            activeLine = line;
            activeLine.textContent = activeLine.dataset.translation;
            activeLine.classList.add('is-translated');
        }
    }

    function hideTranslation() {
        if (activeLine) {
            activeLine.textContent = activeLine.dataset.spanish;
            activeLine.classList.remove('is-translated');
        }
        activeLine = null;
    }

    function lineAtTarget(target) {
        if (!(target instanceof Element)) return null;
        const line = target.closest('.poem-line');
        return line && poem.contains(line) ? line : null;
    }

    poem.addEventListener('pointermove', (event) => {
        if (event.pointerType === 'touch') return;
        window.clearTimeout(touchHideTimer);
        const line = lineAtTarget(event.target);
        if (line) {
            showTranslation(line);
        }
    });

    poem.addEventListener('pointerleave', (event) => {
        if (event.pointerType !== 'touch') hideTranslation();
    });

    poem.addEventListener('pointerdown', (event) => {
        if (event.pointerType !== 'touch') return;
        const line = lineAtTarget(event.target);
        if (!line) {
            return;
        }

        window.clearTimeout(touchHideTimer);
        showTranslation(line);
        touchHideTimer = window.setTimeout(hideTranslation, 3000);
    });
}
setupPoemHoverTranslation();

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

function fileType(c) {
    return typeof c.type === 'string' && c.type ? c.type : 'massacre';
}
function fileTypeLabel(type) {
    const labels = {
        massacre: 'Massacre',
        image: 'Image',
        'missing-persons-poster': 'Missing persons poster'
    };
    return Object.hasOwn(labels, type) ? labels[type] : 'Archive item';
}

function enablePileDrag(button, item, list) {
    let drag = null;

    button.addEventListener('pointerdown', (event) => {
        if (!pileMode || event.button !== 0) return;

        const listRect = list.getBoundingClientRect();
        const itemRect = item.getBoundingClientRect();
        drag = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            left: itemRect.left - listRect.left - list.clientLeft,
            top: itemRect.top - listRect.top - list.clientTop,
            moved: false
        };
        item.style.setProperty('--pile-z', String(++pileZ));
        button.setPointerCapture(event.pointerId);
    });

    button.addEventListener('pointermove', (event) => {
        if (!drag || drag.pointerId !== event.pointerId) return;
        const dx = event.clientX - drag.startX;
        const dy = event.clientY - drag.startY;
        if (!drag.moved && Math.hypot(dx, dy) > 4) {
            drag.moved = true;
            button.classList.add('dragging');
        }
        if (!drag.moved) return;

        const maxLeft = Math.max(0, list.clientWidth - item.offsetWidth);
        const maxTop = Math.max(0, list.clientHeight - item.offsetHeight);
        item.style.left = `${Math.max(0, Math.min(maxLeft, drag.left + dx))}px`;
        item.style.top = `${Math.max(0, Math.min(maxTop, drag.top + dy))}px`;
    });

    const endDrag = (event) => {
        if (!drag || drag.pointerId !== event.pointerId) return;
        button.classList.remove('dragging');
        if (button.hasPointerCapture(event.pointerId)) {
            button.releasePointerCapture(event.pointerId);
        }
        drag = null;
    };
    button.addEventListener('pointerup', endDrag);
    button.addEventListener('pointercancel', endDrag);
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
        li.style.setProperty('--pile-x', `${22 + Math.random() * 35}%`);
        li.style.setProperty('--pile-y', `${8 + Math.random() * 42}%`);
        li.style.setProperty('--pile-rotation', `${(Math.random() - 0.5) * 26}deg`);
        li.style.setProperty('--pile-z', String(++pileZ));
        const b = el('button', 'floppy');
        b.type = 'button';
        b.dataset.id = c.id;

        const shutter = el('span', 'shutter');
        shutter.setAttribute('aria-hidden', 'true');
        const label = el('span', 'label');
        const cardType = fileType(c) === 'missing-persons-poster'
            ? 'Missing poster'
            : fileTypeLabel(fileType(c));
        label.append(
            el('span', 'code', cardType),
            el('span', 'name', c.title),
            el('span', 'meta', `${placeLine(c)} \u00b7 ${dateLine(c)}`)
        );
        b.append(shutter, label);
        b.addEventListener('click', (event) => {
            if (!pileMode || event.detail === 0) openCase(c.id);
        });
        b.addEventListener('dblclick', () => {
            if (pileMode) openCase(c.id);
        });
        enablePileDrag(b, li, ul);
        li.append(b);
        ul.append(li);
        buttons[c.id] = b;
    }
    built = true;
}

const viewHint = $('#view-hint');
const galleryHint = viewHint.textContent;

$('#view-toggle').addEventListener('click', (event) => {
    pileMode = !pileMode;
    $('#index').classList.toggle('pile', pileMode);
    event.currentTarget.setAttribute('aria-pressed', String(pileMode));
    viewHint.textContent = pileMode ? viewHint.dataset.pileHint : galleryHint;
    event.currentTarget.title = viewHint.textContent;
});

// ---------- fade state, once per second ----------
function tick() {
    if (!built) return;
    let sum = 0, n = 0;

    for (const c of cases) {
        const s = state[c.id];
        if (!s) continue;
        const m = fade(s.lastVisitedAt);
        buttons[c.id].style.setProperty('--m', m.toFixed(3));
        sum += m;
        n += 1;
    }

    const neglect = n ? (1 - sum / n) / (1 - floor) : 0;
    document.documentElement.style.setProperty('--neglect', neglect.toFixed(3));
}
setInterval(tick, 1000);

// ---------- case file dialog ----------
const isUrl = (u) => typeof u === 'string' && /^https?:\/\//.test(u);
const isMediaSrc = (src) => {
    if (typeof src !== 'string') return false;
    const value = src.trim();
    return value.length > 0 &&
        (/^https?:\/\//i.test(value) || (!value.startsWith('//') && !/^[a-z][a-z\d+.-]*:/i.test(value)));
};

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
    const type = fileType(c);
    const isImage = type === 'image';
    const isPoster = type === 'missing-persons-poster';
    const isMedia = isImage || isPoster;

    // header
    $('#p-type').textContent = fileTypeLabel(type);
    $('#p-title').textContent = c.title;
    $('#p-where').textContent = placeLine(c);
    $('#p-date').textContent = dateLine(c);
    $('#p-victims').textContent = victimsLine(c);
    const place = c.place || {};
    show('#p-where', [place.community, place.municipio, place.departamento].some(Boolean));
    show('#fact-date', !!(c.date && c.date.year));
    const v = c.victims || {};
    show('#fact-victims', !isMedia && ['total', 'named', 'unnamed'].some((key) => v[key] != null));

    // images and missing-persons posters share one media template
    const media = c.media || {};
    $('#p-media-heading').textContent = isPoster ? 'Missing persons poster' : 'Image';
    const mediaImage = $('#p-media-image');
    const mediaPlaceholder = $('#p-media-placeholder');
    const hasMediaSrc = isMediaSrc(media.src);
    if (isMedia && hasMediaSrc) {
        mediaImage.onerror = () => {
            if (openId !== id) return;
            mediaImage.hidden = true;
            mediaPlaceholder.textContent = 'The image for this file could not be loaded.';
            mediaPlaceholder.hidden = false;
        };
        mediaImage.src = media.src.trim();
        mediaImage.alt = typeof media.alt === 'string' && media.alt.trim() ? media.alt : c.title;
        mediaImage.hidden = false;
        mediaPlaceholder.textContent = '';
        mediaPlaceholder.hidden = true;
    } else {
        mediaImage.onerror = null;
        mediaImage.removeAttribute('src');
        mediaImage.alt = '';
        mediaImage.hidden = true;
        mediaPlaceholder.textContent = isMedia ? 'Add a valid media.src path to display this file.' : '';
        mediaPlaceholder.hidden = !isMedia;
    }
    const caption = typeof media.caption === 'string' ? media.caption : '';
    $('#p-media-caption').textContent = caption;
    $('#p-media-caption').hidden = !isMedia || !caption.trim();
    show('#sec-media', isMedia);

    // summary / description
    $('#p-summary-heading').textContent = isPoster ? 'Poster details' : isImage ? 'Description' : 'What happened';
    $('#p-summary').textContent = c.summary || '';
    show('#sec-summary', !isMedia || !!c.summary);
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
    $('#p-names-heading').textContent = isPoster
        ? 'People listed on this poster'
        : isImage ? 'People shown' : 'Remembered by name';
    show('#sec-names', (c.names || []).length > 0);

    // absence made literal: one solid white square per victim not named in this file.
    // If the record gives no explicit "unnamed" count, use total minus the names we hold.
    const slots = $('#p-slots');
    slots.replaceChildren();
    const unnamed = Number.isFinite(v.unnamed)
        ? v.unnamed
        : Number.isFinite(v.total)
            ? Math.max(0, v.total - (c.names || []).length)
            : null;
    const hasSlots = !isMedia && Number.isFinite(unnamed) && unnamed > 0;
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
    show('#sec-context', !isMedia && !!r.context);
    $('#p-after').textContent = r.aftermath || '';
    show('#sec-after', !isMedia && !!r.aftermath);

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
    const progress = $('#dwell-progress');
    progress.style.setProperty('--dwell-ms', `${DWELL_MS}ms`);
    progress.classList.remove('run', 'done');
    void progress.offsetWidth; // restart the CSS animation
    progress.classList.add('run');
    $('#dwell-text').textContent = 'Stay with this file for a few seconds and it counts as a visit.';

    dwellTimer = setTimeout(() => {
        if (openId === id && document.visibilityState === 'visible') {
            socket.emit('visit', id);
            progress.classList.remove('run');
            progress.classList.add('done');
            $('#dwell-text').textContent = 'Counted. Everyone with the archive open sees this file brighten.';
        }
    }, DWELL_MS);
}

$('#panel').addEventListener('close', () => {
    clearTimeout(dwellTimer);
    $('#dwell-progress').classList.remove('run');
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