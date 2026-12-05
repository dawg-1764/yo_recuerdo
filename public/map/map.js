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
       disappearedMajor: true = department the CEH names as a main area of
         forced disappearances (the CEH gives no per-department counts).
       disappeared: put a real number here if you get one; it then replaces
         the flag and scales the department fill by value.
       iso = ISO code that matches the GeoJSON shapeISO property.
       ------------------------------------------------------------ */
    const DEPTS = [
        { id: "peten", name: "Petén", iso: "GT-PE", massacres: 13, verify: true },
        { id: "huehuetenango", name: "Huehuetenango", iso: "GT-HU", massacres: 88, disappearedMajor: true },
        { id: "quiche", name: "Quiché", iso: "GT-QC", massacres: 344, disappearedMajor: true },
        { id: "altaverapaz", name: "Alta Verapaz", iso: "GT-AV", massacres: 61, disappearedMajor: true },
        { id: "izabal", name: "Izabal", iso: "GT-IZ", massacres: 2, verify: true },
        { id: "sanmarcos", name: "San Marcos", iso: "GT-SM", massacres: 15, disappearedMajor: true },
        { id: "totonicapan", name: "Totonicapán", iso: "GT-TO", massacres: null },
        { id: "bajaverapaz", name: "Baja Verapaz", iso: "GT-BV", massacres: 28 },
        { id: "zacapa", name: "Zacapa", iso: "GT-ZA", massacres: 1, verify: true },
        { id: "quetzaltenango", name: "Quetzaltenango", iso: "GT-QZ", massacres: 5, verify: true },
        { id: "solola", name: "Sololá", iso: "GT-SO", massacres: 13, verify: true },
        { id: "chimaltenango", name: "Chimaltenango", iso: "GT-CM", massacres: 70, disappearedMajor: true },
        { id: "elprogreso", name: "El Progreso", iso: "GT-PR", massacres: null },
        { id: "chiquimula", name: "Chiquimula", iso: "GT-CQ", massacres: 8, verify: true },
        { id: "retalhuleu", name: "Retalhuleu", iso: "GT-RE", massacres: 1, verify: true },
        { id: "suchitepequez", name: "Suchitepéquez", iso: "GT-SU", massacres: 2, verify: true },
        { id: "sacatepequez", name: "Sacatepéquez", iso: "GT-SA", massacres: null },
        { id: "guatemala", name: "Guatemala", iso: "GT-GU", massacres: 3, verify: true, disappearedMajor: true },
        { id: "jalapa", name: "Jalapa", iso: "GT-JA", massacres: null },
        { id: "escuintla", name: "Escuintla", iso: "GT-ES", massacres: 2, verify: true },
        { id: "santarosa", name: "Santa Rosa", iso: "GT-SR", massacres: null },
        { id: "jutiapa", name: "Jutiapa", iso: "GT-JU", massacres: null }
    ];

    const GEO_URL = "/map/geoBoundaries-GTM-ADM1.geojson";
    let geo = null, project = null;
    const view = { w: 400, h: 420 };

    const STR = {
        en: {
            title: "Where it happened",
            lede: "Department color reflects the number of documented massacres or disappearances where figures are available. Select a department to see the documented record.",
            layerM: "Massacres", layerD: "Disappearances", layerB: "Both",
            less: "Fewer", more: "More",
            hint: "Select a department to see its documented figures.",
            loadError: "The map could not be loaded. Serve the site from a web server (not file://) and check that /map/geoBoundaries-GTM-ADM1.geojson is available.",
            mLabel: "Massacres", dLabel: "Disappearances",
            mSingular: "documented massacre",
            mPlural: "documented massacres",
            dSingular: "documented disappearance",
            dPlural: "documented disappearances",
            m0: "No department massacre count available.",
            dMainArea: "CEH main area; no department count published.",
            d0: "No department disappearance count available.",
            note: "Massacre fills follow CEH counts by department. The CEH does not publish disappearance counts by department; it names the main areas (Quiché, Alta Verapaz, Chimaltenango, San Marcos, Huehuetenango and Guatemala City), so those departments use equal intensity. Department boundaries: geoBoundaries (simplified).",
            link: "Explore every disappearance case in the CiiDH dashboard",
            sources: "Sources: CEH, Guatemala: Memory of Silence (1999); CiiDH, Dashboard of persons disappeared during the Internal Armed Conflict."
        },
        es: {
            title: "Dónde ocurrió",
            lede: "El color de cada departamento refleja la cantidad de masacres o desapariciones documentadas cuando hay cifras disponibles. Seleccione un departamento para ver los datos documentados.",
            layerM: "Masacres", layerD: "Desapariciones", layerB: "Ambas",
            less: "Menos", more: "Más",
            hint: "Seleccione un departamento para ver sus cifras documentadas.",
            loadError: "No se pudo cargar el mapa. Sirva el sitio desde un servidor web (no file://) y verifique que /map/geoBoundaries-GTM-ADM1.geojson esté disponible.",
            mLabel: "Masacres", dLabel: "Desapariciones",
            mSingular: "masacre documentada",
            mPlural: "masacres documentadas",
            dSingular: "desaparición documentada",
            dPlural: "desapariciones documentadas",
            m0: "No hay cifra departamental de masacres.",
            dMainArea: "Zona principal según la CEH; sin cifra departamental.",
            d0: "No hay cifra departamental de desapariciones.",
            note: "Los rellenos de masacres siguen las cifras de la CEH por departamento. La CEH no publica cifras de desapariciones por departamento; señala las zonas principales (Quiché, Alta Verapaz, Chimaltenango, San Marcos, Huehuetenango y la ciudad de Guatemala), por eso esos departamentos usan la misma intensidad. Límites departamentales: geoBoundaries (simplificados).",
            link: "Explore cada caso de desaparición en el tablero del CiiDH",
            sources: "Fuentes: CEH, Guatemala: Memoria del Silencio (1999); CiiDH, Tablero de personas desaparecidas por el Conflicto Armado Interno."
        }
    };

    const state = { lang: "en", layer: "massacres", selected: null, hover: null };
    const t = (k) => STR[state.lang][k];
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
    const el = (name, attrs) => {
        const n = document.createElementNS(NS, name);
        for (const k in attrs) n.setAttribute(k, attrs[k]);
        return n;
    };

    const maxM = Math.max(...DEPTS.map((d) => d.massacres || 0));
    const numD = DEPTS.map((d) => d.disappeared || 0);
    const maxD = Math.max(...numD);
    const intensityM = (d) => (d.massacres ? d.massacres / maxM : 0);
    const intensityD = (d) =>
        Number.isFinite(d.disappeared)
            ? (maxD ? d.disappeared / maxD : 0)
            : d.disappearedMajor ? 0.4 : 0;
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
            const d = DEPTS.find((dept) => dept.id === path.dataset.id);
            if (d) path.style.fill = fillFor(d);
        });
    }

    /* ---------- draw the map once ---------- */
    function buildMap() {
        const svg = $("#cd-svg");
        svg.replaceChildren();
        svg.setAttribute("viewBox", `0 0 ${view.w} ${Math.round(view.h)}`);

        geo.features.forEach((f) => {
            const d = DEPTS.find((x) => x.iso === f.properties.shapeISO);
            if (!d) return;
            const p = el("path", {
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
        const d = DEPTS.find((x) => x.id === activeId);
        if (!d) {
            const p = document.createElement("p");
            p.textContent = t("hint");
            panel.append(p);
            return;
        }
        const h = document.createElement("h3");
        h.textContent = d.name;
        panel.append(h);
        const block = (tag, text) => {
            const p = document.createElement("p");
            const s = document.createElement("span");
            s.className = "cd-tag";
            s.textContent = tag;
            const value = document.createElement("span");
            value.className = "cd-value";
            value.textContent = text;
            p.append(s, value);
            panel.append(p);
        };
        const countLabel = (count, singular, plural) =>
            `${count} ${t(count === 1 ? singular : plural)}`;
        if (state.layer !== "disappeared") {
            block(t("mLabel"), Number.isFinite(d.massacres)
                ? countLabel(d.massacres, "mSingular", "mPlural")
                : t("m0"));
        }
        if (state.layer !== "massacres") {
            const disappearance = Number.isFinite(d.disappeared)
                ? countLabel(d.disappeared, "dSingular", "dPlural")
                : d.disappearedMajor ? t("dMainArea") : t("d0");
            block(t("dLabel"), disappearance);
        }
    }

    function renderText() {
        document.querySelectorAll("#data [data-i18n]").forEach((n) => (n.textContent = t(n.dataset.i18n)));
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
            $("#cd-panel-content").textContent = t("loadError");
        });
})();