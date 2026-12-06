/* map.js: department map of massacres and disappearances. Load AFTER app.js.
   Wrapped in a function so it cannot clash with app.js globals. */
(function () {
    const root = document.getElementById("data");
    if (!root) return;
    const $ = (s) => root.querySelector(s);
    const NS = "http://www.w3.org/2000/svg";

    /* ------------------------------------------------------------
       DATA. Edit here.
       massacres: CEH count per department (all forces). null = not loaded.
       verify: true = from a secondary source, check against the CEH map.
       disappeared: non-negative whole-number count from your database
         (number or numeric string); it scales the department fill.
         Leave it null or omit it when no department count is available.
       iso = ISO code that matches the GeoJSON shapeISO property.
       ------------------------------------------------------------ */
    const DEPTS = [
        { id: "altaverapaz", name: "Alta Verapaz", iso: "GT-AV", massacres: 61, disappeared: 160 },
        { id: "bajaverapaz", name: "Baja Verapaz", iso: "GT-BV", massacres: 28, disappeared: 243 },
        { id: "chimaltenango", name: "Chimaltenango", iso: "GT-CM", massacres: 70, disappeared: 287 },
        { id: "chiquimula", name: "Chiquimula", iso: "GT-CQ", massacres: 8, verify: true, disappeared: 60 },
        { id: "elprogreso", name: "El Progreso", iso: "GT-PR", massacres: null, disappeared: 20 },
        { id: "escuintla", name: "Escuintla", iso: "GT-ES", massacres: 2, verify: true, disappeared: 238 },
        { id: "guatemala", name: "Guatemala", iso: "GT-GU", massacres: 3, verify: true, disappeared: 2172 },
        { id: "huehuetenango", name: "Huehuetenango", iso: "GT-HU", massacres: 88, disappeared: 101 },
        { id: "izabal", name: "Izabal", iso: "GT-IZ", massacres: 2, verify: true, disappeared: 77 },
        { id: "jalapa", name: "Jalapa", iso: "GT-JA", massacres: null, disappeared: 36 },
        { id: "jutiapa", name: "Jutiapa", iso: "GT-JU", massacres: null, disappeared: 45 },
        { id: "peten", name: "Petén", iso: "GT-PE", massacres: 13, verify: true, disappeared: 284 },
        { id: "quetzaltenango", name: "Quetzaltenango", iso: "GT-QZ", massacres: 5, verify: true, disappeared: 148 },
        { id: "quiche", name: "Quiché", iso: "GT-QC", massacres: 344, disappeared: 644 },
        { id: "retalhuleu", name: "Retalhuleu", iso: "GT-RE", massacres: 1, verify: true, disappeared: 59 },
        { id: "sacatepequez", name: "Sacatepéquez", iso: "GT-SA", massacres: null, disappeared: 29 },
        { id: "sanmarcos", name: "San Marcos", iso: "GT-SM", massacres: 15, disappeared: 268 },
        { id: "santarosa", name: "Santa Rosa", iso: "GT-SR", massacres: null, disappeared: 60 },
        { id: "solola", name: "Sololá", iso: "GT-SO", massacres: 13, verify: true, disappeared: 96 },
        { id: "suchitepequez", name: "Suchitepéquez", iso: "GT-SU", massacres: 2, verify: true, disappeared: 196 },
        { id: "totonicapan", name: "Totonicapán", iso: "GT-TO", massacres: 1, verify: true, disappeared: 27 },
        { id: "zacapa", name: "Zacapa", iso: "GT-ZA", massacres: 1, verify: true, disappeared: 50 }
    ];

    const departmentsById = new Map(DEPTS.map((department) => [department.id, department]));
    const departmentsByIso = new Map(DEPTS.map((department) => [department.iso, department]));
    const GEO_URL = "/map/geoBoundaries-GTM-ADM1.geojson";
    let geo = null, project = null;
    const view = { w: 400, h: 420 };

    const state = { lang: "en", layer: "massacres", selected: null, hover: null };
    const text = (key) => root.dataset[`${key}${state.lang === "es" ? "Es" : "En"}`];
    const polygonsOf = (geometry) =>
        geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;

    function setupProjection(fc) {
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        fc.features.forEach((f) => {
            polygonsOf(f.geometry).forEach((polygon) => {
                polygon.forEach((ring) => {
                    ring.forEach(([x, y]) => {
                        x0 = Math.min(x0, x);
                        x1 = Math.max(x1, x);
                        y0 = Math.min(y0, y);
                        y1 = Math.max(y1, y);
                    });
                });
            });
        });
        const k = Math.cos(((y0 + y1) / 2) * Math.PI / 180);
        const sc = 400 / ((x1 - x0) * k);
        view.h = (y1 - y0) * sc;
        project = (lon, lat) => [(lon - x0) * k * sc, (y1 - lat) * sc];
    }
    function pathOf(f) {
        return polygonsOf(f.geometry).map((polygon) =>
            polygon.map((ring) => {
                const points = ring.map(([x, y]) =>
                    project(x, y).map((n) => n.toFixed(1)).join(",")).join("L");
                return `M${points}Z`;
            }).join("")
        ).join("");
    }
    const svgElement = (name, attrs) => {
        const element = document.createElementNS(NS, name);
        for (const [key, value] of Object.entries(attrs)) {
            element.setAttribute(key, value);
        }
        return element;
    };

    function parseDisappearanceCount(department) {
        if (department.disappeared == null) return null;
        const rawCount = department.disappeared;
        const count = typeof rawCount === "string" && rawCount.trim() !== ""
            ? Number(rawCount.trim())
            : rawCount;
        if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) {
            throw new Error(`Invalid disappearance count for ${department.id}: expected a non-negative whole number.`);
        }
        return count;
    }

    const disappearanceCounts = new Map(
        DEPTS.map((department) => [department.id, parseDisappearanceCount(department)])
    );
    const maxM = Math.max(...DEPTS.map((d) => d.massacres || 0));
    const maxD = Math.max(...disappearanceCounts.values());
    const intensityM = (d) => (d.massacres ? d.massacres / maxM : 0);
    const intensityD = (d) => {
        const count = disappearanceCounts.get(d.id) ?? 0;
        return maxD ? count / maxD : 0;
    };
    const baseColor = [20, 21, 20];
    const massacreColor = [224, 96, 111];
    const disappearanceColor = [143, 184, 232];
    const colorStrength = (intensity) => intensity > 0 ? 0.18 + 0.82 * Math.sqrt(intensity) : 0;

    function fillFor(d) {
        const m = colorStrength(state.layer === "disappeared" ? 0 : intensityM(d));
        const disappearance = colorStrength(state.layer === "massacres" ? 0 : intensityD(d));
        const total = m + disappearance;
        if (!total) return `rgb(${baseColor.join(", ")})`;

        const amount = Math.min(1, total);
        const target = massacreColor.map((channel, i) =>
            (channel * m + disappearanceColor[i] * disappearance) / total);
        return `rgb(${baseColor.map((channel, i) =>
            Math.round(channel + (target[i] - channel) * amount)).join(", ")})`;
    }

    function renderFills() {
        root.querySelectorAll(".cd-dept").forEach((path) => {
            const d = departmentsById.get(path.dataset.id);
            if (d) path.style.fill = fillFor(d);
        });
    }

    /* ---------- draw the map once ---------- */
    function buildMap() {
        const svg = $("#cd-svg");
        svg.replaceChildren();
        svg.setAttribute("viewBox", `0 0 ${view.w} ${Math.round(view.h)}`);

        geo.features.forEach((f) => {
            const d = departmentsByIso.get(f.properties.shapeISO);
            if (!d) return;
            const p = svgElement("path", {
                class: "cd-dept",
                d: pathOf(f),
                "data-id": d.id,
                "aria-label": d.name,
                "aria-pressed": "false",
                "fill-rule": "evenodd",
                tabindex: 0,
                role: "button"
            });
            p.style.fill = fillFor(d);
            p.addEventListener("click", () => select(d.id));
            p.addEventListener("mouseenter", () => preview(d.id));
            p.addEventListener("mouseleave", () => preview(null));
            p.addEventListener("focus", () => preview(d.id));
            p.addEventListener("blur", () => preview(null));
            p.addEventListener("keydown", (e) => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    select(d.id);
                }
            });
            svg.append(p);
        });
    }

    /* ---------- text + panel ---------- */
    function renderPanel() {
        const panel = $("#cd-panel-content");
        panel.replaceChildren();
        const activeId = state.hover || state.selected;
        root.querySelectorAll(".cd-dept").forEach((p) =>
            p.setAttribute("data-active", String(p.dataset.id === activeId)));
        const d = departmentsById.get(activeId);
        if (!d) {
            const p = document.createElement("p");
            p.textContent = text("hint");
            panel.append(p);
            return;
        }
        const h = document.createElement("h3");
        h.textContent = d.name;
        panel.append(h);
        const addMetric = (tag, valueText) => {
            const p = document.createElement("p");
            const s = document.createElement("span");
            s.className = "cd-tag";
            s.textContent = tag;
            const value = document.createElement("span");
            value.className = "cd-value";
            value.textContent = valueText;
            p.append(s, value);
            panel.append(p);
        };
        const countLabel = (count, prefix) =>
            `${count} ${text(`${prefix}${count === 1 ? "Singular" : "Plural"}`)}`;
        if (state.layer !== "disappeared") {
            const massacreCount = Number.isFinite(d.massacres)
                ? countLabel(d.massacres, "m")
                : text("m0");
            addMetric(root.querySelector('[data-layer="massacres"]').textContent, massacreCount);
        }
        if (state.layer !== "massacres") {
            const count = disappearanceCounts.get(d.id);
            const disappearance = count == null
                ? text("d0")
                : countLabel(count, "d");
            addMetric(root.querySelector('[data-layer="disappeared"]').textContent, disappearance);
        }
    }

    function renderText() {
        root.querySelectorAll("[data-es]").forEach((node) => {
            node.dataset.en ??= node.textContent;
            node.textContent = node.dataset[state.lang] || node.dataset.en;
        });
        root.querySelectorAll(".cd-layers button").forEach((b) =>
            b.setAttribute("aria-pressed", String(b.dataset.layer === state.layer)));
        $("#cd-svg").dataset.layer = state.layer;
        $(".cd-mapwrap").dataset.layer = state.layer;
        renderFills();
        root.querySelectorAll(".cd-dept").forEach((h) =>
            h.setAttribute("aria-pressed", String(h.dataset.id === state.selected)));
    }

    function select(id) { state.selected = id; state.hover = null; renderText(); renderPanel(); }
    function preview(id) { state.hover = id; renderPanel(); }

    root.querySelectorAll(".cd-layers button").forEach((b) =>
        b.addEventListener("click", () => { state.layer = b.dataset.layer; renderText(); renderPanel(); }));

    fetch(GEO_URL)
        .then((r) => {
            if (!r.ok) throw new Error(`GeoJSON request failed: ${r.status}`);
            return r.json();
        })
        .then((fc) => {
            geo = fc;
            setupProjection(fc);
            buildMap();
            renderText();
            renderPanel();
        })
        .catch(() => {
            renderText();
            $("#cd-panel-content").textContent = text("loadError");
        });
})();