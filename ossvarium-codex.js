const enterCodex = document.getElementById("enterCodex");
const book = document.querySelector(".book");

const pages = document.querySelectorAll(".page");

const prevBtn = document.getElementById("prevPage");
const nextBtn = document.getElementById("nextPage");
const pageCounter = document.getElementById("pageCounter");
const contentsBtn = document.getElementById("contentsBtn");
const codexContents = document.getElementById("codexContents");

let currentPage = Number(localStorage.getItem("ossvariumCodexPage")) || 0;
let archivesOpen = false;

// ---------------------------------
// PAGE TURN SOUND (Real Recorded MP3)
// ---------------------------------
const pageTurnAudio = new Audio('assets/audio/page-flip.mp3');
pageTurnAudio.preload = 'auto';

function playPageTurnSound() {
    try {
        pageTurnAudio.currentTime = 0;
        pageTurnAudio.playbackRate = 0.95 + Math.random() * 0.10; // τυχαία διακύμανση για ρεαλισμό
        pageTurnAudio.volume = 0.85;
        pageTurnAudio.play().catch(() => {});
    } catch (e) {
        // Αποφυγή σφάλματος αν μπλοκαριστεί από autoplay restrictions
    }
}



// OPEN ARCHIVES

enterCodex.addEventListener("click", () => {

    playPageTurnSound();

    archivesOpen = true;

    book.classList.add("open");

    document.body.classList.add("archives-open");

    updateBook();

});


// UPDATE PAGES

function updateBook() {

    if (!archivesOpen) {
        return;
    }

    pages.forEach((page, index) => {

        page.classList.toggle(
            "active",
            index === currentPage
        );

    });

    pageCounter.textContent =
        `Page ${currentPage + 1} / ${pages.length}`;

    prevBtn.disabled = currentPage === 0;

    nextBtn.disabled =
        currentPage === pages.length - 1;

    localStorage.setItem("ossvariumCodexPage", currentPage);

}

// =========================
// NATURAL PAGE TURN (curling leaf engine)
// The turning page is cut into thin vertical strips chained along the
// spine. Each strip bends a little more than the one before it, so the
// parchment curves like real paper instead of turning as a stiff board.
// =========================

const reduceMotion =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const LEAF_MS = 1050;
const SPINE_END = -92;   // where the leaf ends (edge-on over the spine)
const MAX_BEND = 78;     // how strongly the paper curls mid-turn (deg)
let isTurning = false;

function stripIds(el) {
    el.removeAttribute("id");
    el.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
    el.setAttribute("aria-hidden", "true");
    return el;
}

function makeLeafClone(page) {
    const leaf = stripIds(page.cloneNode(true));
    leaf.classList.remove("active");
    leaf.classList.add("codex-leaf");
    leaf.style.top = page.offsetTop + "px";
    leaf.style.left = page.offsetLeft + "px";
    leaf.style.width = page.offsetWidth + "px";
    leaf.style.height = page.offsetHeight + "px";
    return leaf;
}

function addOverlay(target, className) {
    const el = document.createElement("div");
    el.className = className;
    el.setAttribute("aria-hidden", "true");
    target.appendChild(el);
    return el;
}

// Build a curling copy of a page. set(v): 0 = lying flat, 1 = turned away.
function buildCurl(page) {
    const W = page.offsetWidth;
    const H = page.offsetHeight;
    const N = W < 520 ? 16 : 22;
    const sw = W / N;

    const root = document.createElement("div");
    root.className = "codex-curl";
    root.setAttribute("aria-hidden", "true");
    root.style.top = page.offsetTop + "px";
    root.style.left = page.offsetLeft + "px";
    root.style.width = W + "px";
    root.style.height = H + "px";
    root.style.perspective = Math.round(Math.max(1500, W * 3.2)) + "px";

    const strips = [];
    const shades = [];
    let parent = root;

    for (let i = 0; i < N; i++) {
        const strip = document.createElement("div");
        strip.className = "curl-strip";
        strip.style.left = (i === 0 ? 0 : sw) + "px";
        strip.style.width = sw + "px";
        strip.style.height = H + "px";

        const face = document.createElement("div");
        face.className = "curl-face";
        // +1px overlap hides hairline seams between strips
        face.style.width = (sw + (i < N - 1 ? 1 : 0)) + "px";

        const copy = stripIds(page.cloneNode(true));
        copy.classList.remove("active");
        copy.classList.add("codex-curl-page");
        copy.style.left = (-i * sw) + "px";
        copy.style.width = W + "px";
        copy.style.height = H + "px";
        face.appendChild(copy);

        const shade = addOverlay(face, "curl-shade");

        const back = document.createElement("div");
        back.className = "curl-back";
        back.style.width = (sw + (i < N - 1 ? 1 : 0)) + "px";

        strip.appendChild(face);
        strip.appendChild(back);
        parent.appendChild(strip);
        parent = strip;

        strips.push(strip);
        shades.push(shade);
    }

    // Bend is concentrated toward the free edge, like paper lifted by its corner
    const weights = strips.map((_, i) => Math.pow(i / (N - 1), 1.8));
    const wSum = weights.reduce((a, b) => a + b, 0) || 1;

    function set(v) {
        v = Math.min(1, Math.max(0, v));
        const spine = SPINE_END * v;
        // The edge leads early in the turn, then the curl relaxes
        const bend = MAX_BEND * Math.sin(Math.PI * Math.pow(v, 0.72));
        let total = 0;
        let prevShade = null;

        strips.forEach((strip, i) => {
            const a = i === 0 ? spine : -bend * weights[i] / wSum;
            total += a;
            strip.style.transform = `rotateY(${a.toFixed(2)}deg)`;
            // Shade blends smoothly from the previous strip so no bands show
            const s = (0.03 + Math.abs(Math.sin(total * Math.PI / 180)) * 0.42).toFixed(3);
            const from = prevShade === null ? s : prevShade;
            shades[i].style.background =
                `linear-gradient(90deg, rgba(30,12,4,${from}), rgba(30,12,4,${s}))`;
            prevShade = s;
        });

        root.style.filter = v > 0.02
            ? `drop-shadow(${(14 * Math.sin(Math.PI * v)).toFixed(1)}px 8px 14px rgba(0,0,0,${(0.4 * Math.sin(Math.PI * v)).toFixed(2)}))`
            : "none";
    }

    set(0);
    return { el: root, set };
}

const easeInOut = (t) => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const easeOut = (t) => 1 - Math.pow(1 - t, 3);

// Start a turn toward targetPage. Returns a controller driven by
// progress p (0 = not turned, 1 = turn complete), for buttons and drags.
function beginTurn(targetPage) {

    if (!archivesOpen || isTurning) return null;
    if (targetPage < 0 || targetPage >= pages.length) return null;
    if (targetPage === currentPage) return null;

    const forward = targetPage > currentPage;
    const fromPage = currentPage;
    const oldPage = pages[currentPage];

    playPageTurnSound();

    book.classList.add("leaf-mode");
    book.classList.remove("turn-next", "turn-prev");

    if (reduceMotion || !window.requestAnimationFrame) {
        currentPage = targetPage;
        updateBook();
        return null;
    }

    isTurning = true;

    const cleanup = [];
    let curl;
    let cast;
    let hidden = null;

    if (forward) {
        // Curl a copy of the current page away, revealing the next page
        curl = buildCurl(oldPage);
        currentPage = targetPage;
        updateBook();
        book.appendChild(curl.el);
        cast = addOverlay(pages[currentPage], "leaf-cast");
    } else {
        // The previous page curls back out of the spine over the current one
        const under = makeLeafClone(oldPage);
        under.classList.add("codex-leaf-static");
        currentPage = targetPage;
        updateBook();
        hidden = pages[currentPage];
        curl = buildCurl(hidden);
        hidden.style.visibility = "hidden";
        book.appendChild(under);
        book.appendChild(curl.el);
        cast = addOverlay(under, "leaf-cast");
        cleanup.push(under);
    }
    cleanup.push(curl.el, cast);

    let progress = 0;
    let raf = 0;
    let done = false;

    function set(p) {
        progress = Math.min(1, Math.max(0, p));
        const v = forward ? progress : 1 - progress;
        curl.set(v);
        cast.style.opacity = (0.7 * (1 - v) * Math.min(1, v * 6)).toFixed(3);
    }

    function teardown(commit) {
        if (done) return;
        done = true;
        cancelAnimationFrame(raf);
        cleanup.forEach((el) => el && el.remove());
        if (hidden) hidden.style.visibility = "";
        if (!commit) {
            currentPage = fromPage;
            updateBook();
        }
        isTurning = false;
    }

    function end(commit, duration, ease) {
        const from = progress;
        const to = commit ? 1 : 0;
        const ms = Math.max(160, (duration || LEAF_MS) * Math.abs(to - from));
        const fn = ease || easeOut;
        const start = performance.now();

        function frame(now) {
            const t = Math.min(1, (now - start) / ms);
            set(from + (to - from) * fn(t));
            if (t < 1) raf = requestAnimationFrame(frame);
            else teardown(commit);
        }
        raf = requestAnimationFrame(frame);

        // Safety net if frames stop (tab hidden, WebView paused)
        setTimeout(() => teardown(commit), ms + 700);
    }

    set(0);
    return { set, end, forward };
}

function turnTo(targetPage) {
    const turn = beginTurn(targetPage);
    if (turn) turn.end(true, LEAF_MS, easeInOut);
}

// NEXT

nextBtn.addEventListener("click", () => {
    if (!isTurning && currentPage < pages.length - 1) turnTo(currentPage + 1);
});


// PREVIOUS

prevBtn.addEventListener("click", () => {
    if (!isTurning && currentPage > 0) turnTo(currentPage - 1);
});


// DRAG TO TURN (mobile): the page follows the finger

let touchStartX = 0;
let touchStartY = 0;
let touchLastX = 0;
let touchLastT = 0;
let touchVel = 0;
let touchMode = null;   // null | "drag" | "scroll"
let dragTurn = null;

book.addEventListener("touchstart", (event) => {
    if (!archivesOpen || isTurning || event.touches.length !== 1) {
        touchMode = "scroll";
        return;
    }
    touchStartX = touchLastX = event.touches[0].clientX;
    touchStartY = event.touches[0].clientY;
    touchLastT = performance.now();
    touchVel = 0;
    touchMode = null;
    dragTurn = null;
}, { passive: true });

book.addEventListener("touchmove", (event) => {
    if (touchMode === "scroll") return;
    const t = event.touches[0];
    const dx = t.clientX - touchStartX;
    const dy = t.clientY - touchStartY;

    if (touchMode === null) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        if (Math.abs(dx) < Math.abs(dy) * 1.3) {
            touchMode = "scroll";
            return;
        }
        const target = dx < 0 ? currentPage + 1 : currentPage - 1;
        dragTurn = beginTurn(target);
        if (!dragTurn) {
            touchMode = "scroll";
            return;
        }
        touchMode = "drag";
    }

    event.preventDefault();

    const now = performance.now();
    const dt = Math.max(1, now - touchLastT);
    touchVel = (t.clientX - touchLastX) / dt;   // px per ms
    touchLastX = t.clientX;
    touchLastT = now;

    const width = book.offsetWidth || 360;
    const dist = dragTurn.forward ? -dx : dx;
    dragTurn.set(dist / (width * 0.85));
}, { passive: false });

function endDrag() {
    if (touchMode !== "drag" || !dragTurn) {
        touchMode = null;
        return;
    }
    const width = book.offsetWidth || 360;
    const dist = dragTurn.forward ? touchStartX - touchLastX : touchLastX - touchStartX;
    const flick = dragTurn.forward ? -touchVel : touchVel;
    const p = dist / (width * 0.85);
    const commit = p > 0.33 || (flick > 0.45 && p > 0.06);
    dragTurn.end(commit, LEAF_MS * 0.8, easeOut);
    dragTurn = null;
    touchMode = null;
}

book.addEventListener("touchend", endDrag, { passive: true });
book.addEventListener("touchcancel", endDrag, { passive: true });

// =========================
// CODEX CONTENTS
// =========================

if (contentsBtn && codexContents) {

    contentsBtn.addEventListener("click", () => {

        codexContents.classList.toggle("open");

    });

}

const chapterLinks = document.querySelectorAll(".chapter-link");

chapterLinks.forEach((chapter) => {

    chapter.addEventListener("click", () => {

        const targetPage = Number(chapter.dataset.page);

        codexContents.classList.remove("open");

        turnTo(targetPage);

    });

});


function updateCatacombLevel() {

    const catacombLevel =
        document.getElementById("catacombLevel");

    if (!catacombLevel) return;

    const collected =
        JSON.parse(
            localStorage.getItem("ossvariumCollection") || "[]"
        );

    const xp = collected.length * 100;

    let level = "INITIATE";
    let icon = "🕯️";

    if (xp >= 100) {
        level = "CRYPT WALKER";
        icon = "💀";
    }

    if (xp >= 300) {
        level = "RELIC HUNTER";
        icon = "⚔️";
    }

    if (xp >= 500) {
        level = "CATACOMB KEEPER";
        icon = "🏛️";
    }

    if (xp >= 1000) {
        level = "ARCHIVE LEGEND";
        icon = "👑";
    }

    catacombLevel.innerHTML = `
        ${icon} ${level}
        <br><br>
        ⭐ ${xp} XP
        <br><br>
        🗝️ ${collected.length} RELICS COLLECTED
    `;
}

updateCatacombLevel();