const panels = ["diary", "stats", "settings", "journey"];
const labels = { diary: "Дневник", stats: "Статистика", settings: "Профиль", journey: "Поездка" };
const byId = (id) => document.getElementById(id);
export function createWorkspace(actions) {
    const dock = byId("dock"), mobile = matchMedia("(max-width:767px)");
    const nodes = { diary: byId("sheet"), stats: byId("stats-window"), settings: byId("settings-panel"), journey: byId("journey-window") };
    nodes.stats.append(byId("analytics"));
    const stack = [];
    const minimized = new Set();
    const frames = new Map();
    const journeyBtn = document.createElement("button");
    journeyBtn.type = "button";
    journeyBtn.dataset.section = "journey";
    journeyBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="3" y="6" width="18" height="15" rx="4"/><path d="M9 6V3h6v3M8 7v13m8-13v13"/></svg><span></span>';
    dock.append(journeyBtn);
    const front = () => stack[stack.length - 1];
    function place(id) {
        if (mobile.matches)
            return;
        const node = nodes[id], margin = 14, left = 184, width = innerWidth - left - margin, height = innerHeight - 2 * margin;
        const w = Math.min(width, { diary: 400, stats: 760, settings: 436, journey: 548 }[id]);
        const h = Math.min(height, id === "stats" ? 820 : 760);
        const x = id === "journey" ? left + Math.max(0, (width - w - (stack.includes("diary") ? 412 : 0)) / 2)
            : id === "stats" ? left + (width - w) / 2 : innerWidth - w - margin;
        const f = frames.get(id) || { x, y: (innerHeight - h) / 2, w, h };
        const fw = Math.min(width, Math.max(350, f.w)), fh = Math.min(height, Math.max(320, f.h));
        const fx = Math.max(left, Math.min(innerWidth - margin - fw, f.x)), fy = Math.max(margin, Math.min(innerHeight - margin - fh, f.y));
        for (const [key, value] of Object.entries({ x: fx, y: fy, w: fw, h: fh }))
            node.style.setProperty("--win-" + key, value + "px");
    }
    function sync() {
        const active = front() || "map", diary = stack.includes("diary");
        document.body.dataset.section = diary ? "diary" : "map";
        document.body.dataset.front = active;
        journeyBtn.hidden = !stack.includes("journey") && !minimized.has("journey");
        panels.forEach(id => {
            const node = nodes[id], index = stack.indexOf(id);
            node.classList.toggle("window-open", index >= 0);
            node.classList.toggle("window-top", active === id);
            node.style.setProperty("--win-z", String(40 + index));
            if (id === "stats" || id === "journey")
                node.hidden = index < 0;
            if (id === "settings")
                node.classList.toggle("on", index >= 0);
            if (index >= 0)
                place(id);
        });
        dock.querySelectorAll("button[data-section]").forEach(b => {
            const id = b.dataset.section;
            b.classList.toggle("on", active === id);
            b.classList.toggle("running", stack.includes(id) || minimized.has(id));
            b.setAttribute("aria-current", active === id ? "page" : "false");
        });
    }
    function remove(id) {
        const i = stack.indexOf(id);
        if (i >= 0)
            stack.splice(i, 1);
    }
    function focus(id) {
        if (front() === id)
            return;
        remove(id);
        stack.push(id);
        minimized.delete(id);
        sync();
    }
    function open(id) {
        const wasOpen = stack.includes(id);
        focus(id);
        if (!wasOpen) {
            if (id === "settings")
                actions.settings();
            if (id === "stats")
                actions.stats();
            if (id === "journey")
                actions.journey();
            if (id === "diary")
                actions.section("diary");
        }
    }
    function close(id, hide = false) {
        remove(id);
        if (hide)
            minimized.add(id);
        else {
            minimized.delete(id);
            if (id === "journey")
                actions.endTrip();
            if (nodes[id].classList.contains("window-full"))
                maximize(id);
        }
        sync();
        if (id === "diary")
            actions.section("map");
        if (front())
            nodes[front()].focus({ preventScroll: true });
        else
            dock.querySelector('[data-section="map"]').focus({ preventScroll: true });
    }
    function desktop() {
        stack.forEach(id => minimized.add(id));
        stack.length = 0;
        sync();
        actions.section("map");
    }
    function maximize(id) {
        const full = nodes[id].classList.toggle("window-full");
        const button = nodes[id].querySelector(".window-bar button:nth-of-type(2)");
        button.dataset.i18nTitle = full ? "Восстановить" : "Развернуть";
        button.title = actions.t(button.dataset.i18nTitle);
        button.setAttribute("aria-label", button.title);
        place(id);
    }
    function bindPointer(id, handle, resize) {
        const node = nodes[id];
        handle.addEventListener("pointerdown", e => {
            if (mobile.matches || node.classList.contains("window-full") || e.button !== 0 || e.target.closest("button"))
                return;
            const start = node.getBoundingClientRect();
            handle.setPointerCapture(e.pointerId);
            let tick = 0;
            handle.onpointermove = ev => {
                const dx = ev.clientX - e.clientX, dy = ev.clientY - e.clientY;
                frames.set(id, resize ? { x: start.x, y: start.y, w: Math.min(innerWidth - 14 - start.x, start.width + dx), h: Math.min(innerHeight - 14 - start.y, start.height + dy) }
                    : { x: start.x + dx, y: start.y + dy, w: start.width, h: start.height });
                if (!tick)
                    tick = requestAnimationFrame(() => { tick = 0; place(id); });
            };
            handle.onlostpointercapture = () => { handle.onpointermove = null; };
        });
    }
    panels.forEach(id => {
        const node = nodes[id];
        node.classList.add("desk-window");
        node.tabIndex = -1;
        const bar = document.createElement("div");
        bar.className = "window-bar";
        const title = document.createElement("strong");
        title.dataset.i18n = labels[id];
        title.textContent = actions.t(labels[id]);
        title.id = "win-title-" + id;
        node.setAttribute("aria-labelledby", title.id);
        bar.append(title);
        const controls = [
            ["Свернуть", "M4 10h12", () => close(id, true)],
            ["Развернуть", "M4 8V4h4m4 0h4v4m0 4v4h-4m-4 0H4v-4", () => maximize(id)],
            ["Закрыть", "M5 5l10 10M5 15 15 5", () => close(id)]
        ];
        controls.forEach(([label, path, click]) => {
            const b = document.createElement("button");
            b.type = "button";
            b.title = actions.t(label);
            b.dataset.i18nTitle = label;
            b.setAttribute("aria-label", b.title);
            b.innerHTML = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + path + '"/></svg>';
            b.onclick = click;
            bar.append(b);
        });
        const grip = document.createElement("div");
        grip.className = "window-grip";
        node.prepend(bar);
        node.append(grip);
        node.addEventListener("pointerdown", () => { if (stack.includes(id))
            focus(id); }, true);
        node.addEventListener("focusin", () => { if (stack.includes(id))
            focus(id); });
        bar.ondblclick = e => { if (!mobile.matches && !e.target.closest("button"))
            maximize(id); };
        bindPointer(id, bar, false);
        bindPointer(id, grip, true);
    });
    // Other profile actions may dismiss settings when entering the account or switching maps.
    new MutationObserver(() => {
        const on = nodes.settings.classList.contains("on");
        if (on && !stack.includes("settings"))
            focus("settings");
        else if (!on && stack.includes("settings"))
            close("settings");
    }).observe(nodes.settings, { attributes: true, attributeFilter: ["class"] });
    dock.addEventListener("click", e => {
        const btn = e.target.closest("button[data-section]");
        if (!btn)
            return;
        const id = btn.dataset.section;
        if (id === "map")
            desktop();
        else if (panels.includes(id))
            open(id);
    });
    byId("set-account").onclick = () => byId("account-btn").click();
    document.addEventListener("keydown", ev => {
        if (ev.key !== "Escape" || ev.defaultPrevented)
            return;
        if (document.querySelector("#account-panel.on,#countries-panel.on,#visit-confirm.on,#modal.on,.suggest.on,#pick-banner.on"))
            return;
        if (byId("trip-window").classList.contains("on"))
            actions.cancelEditor();
        else if (front())
            close(front());
    });
    const editor = byId("trip-window");
    new MutationObserver(() => {
        const editing = editor.classList.contains("on");
        for (const node of [...Object.values(nodes), dock, byId("map"), byId("upcoming")])
            node.inert = editing;
        if (!editing && front() && !byId("pick-banner").classList.contains("on"))
            nodes[front()].focus({ preventScroll: true });
    }).observe(editor, { attributes: true, attributeFilter: ["class"] });
    window.addEventListener("resize", () => stack.forEach(place));
    sync();
    return { open, close, desktop, visible: (id) => stack.includes(id),
        setTitle: (text) => { journeyBtn.querySelector("span").textContent = text; journeyBtn.title = text; } };
}
