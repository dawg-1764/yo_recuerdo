// lib/memory.js
// Static case data lives in data/cases.json (versioned, rebuilt from sources).
// Dynamic state lives separately: { [caseId]: { lastVisitedAt, visitCount } }.
// Fade is COMPUTED from time, never stored, so restarts don't matter.

const FLOOR = 0.15; // an entry never fades below this
const DECAY_DAYS = Number(process.env.DECAY_DAYS || 0.001); // use ~0.01 for demos
const DAY = 86400000;
const COOLDOWN_MS = 10 * 60 * 1000; // one counted visit per socket per case

function fade(lastVisitedAt, now = Date.now(), decayDays = DECAY_DAYS) {
    const days = (now - lastVisitedAt) / DAY;
    return Math.max(FLOOR, 1 - days / decayDays);
}

// 0 = everything recently attended to, 1 = everything faded to the floor.
// This one number drives the page glitch, and later TouchDesigner.
function globalNeglect(state, now = Date.now()) {
    const ids = Object.keys(state);
    if (!ids.length) return 0;
    const avg =
        ids.reduce((sum, id) => sum + fade(state[id].lastVisitedAt, now), 0) /
        ids.length;
    return (1 - avg) / (1 - FLOOR);
}

// Create state for any case that has none yet. With stagger = true, spread
// lastVisitedAt across the decay window so a demo shows a range of fades.
function seedState(cases, state = {}, { stagger = false, now = Date.now() } = {}) {
    for (const c of cases) {
        if (!state[c.id]) {
            const age = stagger ? Math.random() * DECAY_DAYS * DAY : 0;
            state[c.id] = { lastVisitedAt: now - age, visitCount: 0 };
        }
    }
    return state;
}

function registerSockets(io, state, save) {
    io.on('connection', (socket) => {
        const counted = {}; // caseId -> last counted time, for this socket only

        // Clients compute fade locally from serverNow + lastVisitedAt.
        socket.emit('init', {
            serverNow: Date.now(),
            floor: FLOOR,
            decayDays: DECAY_DAYS,
            state,
        });

        // Client emits this only after sustained attention (e.g. 4s dwell).
        socket.on('visit', (id) => {
            if (typeof id !== 'string' || !state[id]) return;
            const now = Date.now();
            if (counted[id] && now - counted[id] < COOLDOWN_MS) return;
            counted[id] = now;

            state[id].lastVisitedAt = now;
            state[id].visitCount += 1;
            save(); // debounce this if you write to disk

            io.emit('visited', { id, ...state[id], serverNow: now });
        });
    });
}

module.exports = { FLOOR, DECAY_DAYS, fade, globalNeglect, seedState, registerSockets };