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
// NATURAL PAGE TURN (leaf engine)
// =========================

const reduceMotion =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const LEAF_MS = 950;
const LEAF_EASE = "cubic-bezier(.45,.05,.3,1)";
let isTurning = false;

function makeLeafClone(page) {
    const leaf = page.cloneNode(true);
    leaf.removeAttribute("id");
    leaf.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
    leaf.classList.remove("active");
    leaf.classList.add("codex-leaf");
    leaf.setAttribute("aria-hidden", "true");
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

function finishTurn(cleanup) {
    cleanup.forEach((el) => el && el.remove());
    isTurning = false;
}

function turnTo(targetPage) {

    if (!archivesOpen || isTurning) return;
    if (targetPage < 0 || targetPage >= pages.length) return;
    if (targetPage === currentPage) return;

    const forward = targetPage > currentPage;
    const oldPage = pages[currentPage];

    playPageTurnSound();

    book.classList.add("leaf-mode");
    book.classList.remove("turn-next", "turn-prev");

    if (reduceMotion || typeof oldPage.animate !== "function") {
        currentPage = targetPage;
        updateBook();
        return;
    }

    isTurning = true;

    // Freeze the current page as a leaf before the layout changes
    const leaf = makeLeafClone(oldPage);

    currentPage = targetPage;
    updateBook();

    const newPage = pages[currentPage];
    const cleanup = [leaf];

    // Wider pages need a farther camera so the leaf doesn't balloon out of the book
    const persp = Math.round(Math.max(1600, oldPage.offsetWidth * 3.4)) + "px";

    if (forward) {
        // The current page lifts from its right edge and turns over the spine,
        // revealing the next page beneath it.
        book.appendChild(leaf);
        const shade = addOverlay(leaf, "leaf-shade");
        const cast = addOverlay(newPage, "leaf-cast");
        cleanup.push(cast);

        leaf.animate([
            { transform: `perspective(${persp}) rotateY(0deg)`, boxShadow: "0 8px 20px rgba(0,0,0,.2)" },
            { transform: `perspective(${persp}) rotateY(-12deg)`, offset: .18 },
            { transform: `perspective(${persp}) rotateY(-55deg)`, boxShadow: "18px 10px 40px rgba(0,0,0,.45)", offset: .6 },
            { transform: `perspective(${persp}) rotateY(-91deg)`, boxShadow: "30px 10px 50px rgba(0,0,0,.0)" }
        ], { duration: LEAF_MS, easing: LEAF_EASE, fill: "forwards" });

        shade.animate([
            { opacity: 0 },
            { opacity: .15, offset: .2 },
            { opacity: .55 }
        ], { duration: LEAF_MS, easing: LEAF_EASE, fill: "forwards" });

        const castAnim = cast.animate([
            { opacity: .75, transform: "translateX(0)" },
            { opacity: .45, transform: "translateX(-35%)", offset: .6 },
            { opacity: 0, transform: "translateX(-80%)" }
        ], { duration: LEAF_MS, easing: LEAF_EASE, fill: "forwards" });

        castAnim.onfinish = () => finishTurn(cleanup);

    } else {
        // The previous page comes back out of the spine and settles
        // over the current page, which stays visible underneath.
        leaf.classList.add("codex-leaf-under");
        book.insertBefore(leaf, book.firstChild);
        const under = addOverlay(leaf, "leaf-cast leaf-cast-under");
        const shade = addOverlay(newPage, "leaf-shade");
        cleanup.push(shade);

        newPage.style.zIndex = "3";

        under.animate([
            { opacity: 0 },
            { opacity: .7 }
        ], { duration: LEAF_MS, easing: LEAF_EASE, fill: "forwards" });

        shade.animate([
            { opacity: .55 },
            { opacity: .2, offset: .6 },
            { opacity: 0 }
        ], { duration: LEAF_MS, easing: LEAF_EASE, fill: "forwards" });

        const pageAnim = newPage.animate([
            { transform: `perspective(${persp}) rotateY(-91deg)`, boxShadow: "30px 10px 50px rgba(0,0,0,0)" },
            { transform: `perspective(${persp}) rotateY(-50deg)`, boxShadow: "18px 10px 40px rgba(0,0,0,.45)", offset: .45 },
            { transform: `perspective(${persp}) rotateY(-8deg)`, offset: .85 },
            { transform: `perspective(${persp}) rotateY(0deg)`, boxShadow: "0 10px 30px rgba(0,0,0,.45)" }
        ], { duration: LEAF_MS, easing: LEAF_EASE });

        pageAnim.onfinish = () => {
            newPage.style.zIndex = "";
            finishTurn(cleanup);
        };
    }

    // Safety net if an animation is interrupted (tab hidden, etc.)
    setTimeout(() => {
        if (isTurning) {
            newPage.style.zIndex = "";
            finishTurn(cleanup);
        }
    }, LEAF_MS + 600);
}

// NEXT

nextBtn.addEventListener("click", () => {
    turnTo(currentPage + 1);
});


// PREVIOUS

prevBtn.addEventListener("click", () => {
    turnTo(currentPage - 1);
});


// SWIPE (mobile)

let touchStartX = 0;
let touchStartY = 0;
let touchTracking = false;

book.addEventListener("touchstart", (event) => {
    if (!archivesOpen || event.touches.length !== 1) return;
    touchStartX = event.touches[0].clientX;
    touchStartY = event.touches[0].clientY;
    touchTracking = true;
}, { passive: true });

book.addEventListener("touchend", (event) => {
    if (!touchTracking) return;
    touchTracking = false;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - touchStartX;
    const dy = touch.clientY - touchStartY;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    turnTo(dx < 0 ? currentPage + 1 : currentPage - 1);
}, { passive: true });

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