/* ==========================================================
   OSSVARIUM CATACOMB RADIO — UNIVERSAL FLOATING PLAYER ENGINE
   ========================================================== */

(function () {
    const isRadioPage = window.location.pathname.endsWith("radio.html") || window.location.pathname.endsWith("/radio");
    const STORAGE_KEY = "ossvarium_catacomb_radio";

    let globalAudio = null;
    let playlist = [];
    let currentIndex = 0;
    let isPlaying = false;
    let userWantsPlaying = false;
    let floatingDismissed = false;

    // Helper: read state from sessionStorage
    function getSavedState() {
        try {
            const raw = sessionStorage.getItem(STORAGE_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (e) {
            return null;
        }
    }

    // Helper: save state to sessionStorage
    function saveState(extra = {}) {
        try {
            const track = (playlist && playlist[currentIndex]) || extra.track || (getSavedState()?.track) || null;
            if (!track) return;
            const currentTime = globalAudio ? (globalAudio.currentTime || 0) : (extra.currentTime || 0);
            const state = {
                isPlaying: isPlaying || userWantsPlaying,
                currentIndex: currentIndex,
                currentTime: currentTime,
                timestamp: Date.now(),
                track: track,
                ...extra
            };
            sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        } catch (e) {}
    }

    // ====================================================
    // RADIO.HTML INTEGRATION HOOK
    // ====================================================
    if (isRadioPage) {
        function hookRadioEngine() {
            const getAudioFn = window.getRadioAudio;
            if (typeof getAudioFn !== "function") {
                setTimeout(hookRadioEngine, 80);
                return;
            }

            const audio = getAudioFn();
            if (!audio) {
                setTimeout(hookRadioEngine, 80);
                return;
            }

            function syncFromRadioDom() {
                try {
                    const titleEl = document.getElementById("radioTrackTitle") || document.getElementById("floatingTrackTitle");
                    const artistEl = document.getElementById("radioArtistName") || document.getElementById("floatingArtistName");
                    const coverEl = document.getElementById("radioCover") || document.getElementById("floatingCover");
                    const buyEl = document.getElementById("floatingBuyLink") || document.getElementById("radioBuyTrackLink");

                    const state = {
                        isPlaying: !audio.paused,
                        currentTime: audio.currentTime || 0,
                        timestamp: Date.now(),
                        track: {
                            title: titleEl ? titleEl.textContent.trim() : "OSSVARIUM RADIO",
                            artist: artistEl ? artistEl.textContent.trim() : "Underground Transmission",
                            cover: coverEl ? coverEl.src : "images/ui/ossvarium-crest.png",
                            audio: audio.currentSrc || audio.src,
                            buyHref: buyEl ? buyEl.href : "",
                            buyVisible: buyEl ? (buyEl.style.display !== "none") : false
                        }
                    };
                    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
                } catch (e) {}
            }

            audio.addEventListener("timeupdate", () => {
                if (!audio.paused) syncFromRadioDom();
            });

            audio.addEventListener("play", () => {
                syncFromRadioDom();
                // Also ensure floating mini-player is visible on radio if scrolled or requested
                const bar = document.getElementById("floatingRadioBar");
                if (bar && window.scrollY > 100) bar.classList.add("visible");
            });

            audio.addEventListener("pause", () => {
                try {
                    const saved = getSavedState() || {};
                    saved.isPlaying = false;
                    saved.currentTime = audio.currentTime || 0;
                    saved.timestamp = Date.now();
                    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
                } catch (e) {}
            });
        }

        if (document.readyState === "loading") {
            document.addEventListener("DOMContentLoaded", hookRadioEngine);
        } else {
            hookRadioEngine();
        }
        return; // radio.html has its own console and floating bar markup
    }

    // ====================================================
    // NON-RADIO PAGES (INDEX, CATALOG, RELEASE, ETC.)
    // ====================================================

    function injectFloatingBar() {
        if (document.getElementById("floatingRadioBar")) return;

        const bar = document.createElement("div");
        bar.id = "floatingRadioBar";
        bar.className = "floating-radio-bar";
        bar.setAttribute("aria-label", "Floating Catacomb Radio Player");

        bar.innerHTML = `
            <div class="floating-progress-rail" id="floatingProgressRail" title="Seek">
                <div class="floating-progress-fill" id="floatingProgressFill"></div>
            </div>
            <div class="floating-bar-inner">
                <a href="radio.html" class="floating-track-info" title="Open Catacomb Radio Console">
                    <div class="floating-cover-wrap">
                        <img id="floatingCover" src="images/ui/ossvarium-crest.png" alt="Cover" class="floating-cover">
                        <span class="floating-onair-dot" id="floatingOnAirDot"></span>
                    </div>
                    <div class="floating-text">
                        <div class="floating-title" id="floatingTrackTitle">OSSVARIUM RADIO</div>
                        <div class="floating-artist" id="floatingArtistName">66.6 MHz // Underground</div>
                    </div>
                </a>
                <div class="floating-controls">
                    <button class="floating-btn" id="floatingPrevBtn" title="Previous Track" aria-label="Previous">⏮</button>
                    <button class="floating-btn floating-play-btn" id="floatingPlayBtn" title="Play / Pause" aria-label="Play/Pause">▶</button>
                    <button class="floating-btn" id="floatingNextBtn" title="Next Track" aria-label="Next">⏭</button>
                </div>
                <div class="floating-actions">
                    <a href="#" id="floatingBuyLink" class="floating-buy-link" style="display:none;">⚡ BUY</a>
                    <button class="floating-dismiss-btn" id="floatingDismissBtn" title="Dismiss mini player" aria-label="Dismiss">✕</button>
                </div>
            </div>
        `;

        document.body.appendChild(bar);
        attachBarEventListeners();
    }

    function attachBarEventListeners() {
        const playBtn = document.getElementById("floatingPlayBtn");
        const prevBtn = document.getElementById("floatingPrevBtn");
        const nextBtn = document.getElementById("floatingNextBtn");
        const dismissBtn = document.getElementById("floatingDismissBtn");
        const rail = document.getElementById("floatingProgressRail");

        if (playBtn) playBtn.addEventListener("click", togglePlay);
        if (prevBtn) prevBtn.addEventListener("click", playPrev);
        if (nextBtn) nextBtn.addEventListener("click", playNext);
        if (dismissBtn) dismissBtn.addEventListener("click", dismissBar);

        if (rail) {
            rail.addEventListener("click", (e) => {
                if (!globalAudio || !globalAudio.duration) return;
                const rect = rail.getBoundingClientRect();
                const pos = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                globalAudio.currentTime = pos * globalAudio.duration;
            });
        }
    }

    function dismissBar() {
        floatingDismissed = true;
        const bar = document.getElementById("floatingRadioBar");
        if (bar) bar.classList.remove("visible");
        document.body.classList.remove("has-floating-player");
    }

    function showBar() {
        if (floatingDismissed) return;
        const bar = document.getElementById("floatingRadioBar");
        if (bar) bar.classList.add("visible");
        document.body.classList.add("has-floating-player");
    }

    function togglePlay() {
        if (!globalAudio) initAudio();
        const playBtn = document.getElementById("floatingPlayBtn");
        if (playBtn) playBtn.classList.remove("needs-gesture");

        if (isPlaying) {
            userWantsPlaying = false;
            globalAudio.pause();
        } else {
            userWantsPlaying = true;
            if (!globalAudio.src || globalAudio.src === "" || globalAudio.src.endsWith("#")) {
                loadTrack(currentIndex, true);
            } else {
                globalAudio.play().then(() => {
                    isPlaying = true;
                    updatePlayBtnUI(true);
                }).catch(e => {
                    console.warn("Audio play blocked by browser:", e);
                    if (playBtn) playBtn.classList.add("needs-gesture");
                });
            }
        }
    }

    function playNext() {
        if (!playlist || playlist.length === 0) return;
        currentIndex = (currentIndex + 1) % playlist.length;
        loadTrack(currentIndex, true);
    }

    function playPrev() {
        if (!playlist || playlist.length === 0) return;
        if (globalAudio && globalAudio.currentTime > 3) {
            globalAudio.currentTime = 0;
            return;
        }
        currentIndex = (currentIndex - 1 + playlist.length) % playlist.length;
        loadTrack(currentIndex, true);
    }

    function loadTrack(index, autoPlay = false) {
        if (!playlist || playlist.length === 0) return;
        currentIndex = (index + playlist.length) % playlist.length;
        const track = playlist[currentIndex];
        if (!track || !track.audio) return;

        if (!globalAudio) initAudio();
        globalAudio.src = track.audio;

        updateTrackUI(track);
        showBar();
        saveState({ track: track });

        if (autoPlay) {
            userWantsPlaying = true;
            globalAudio.play().then(() => {
                isPlaying = true;
                updatePlayBtnUI(true);
            }).catch(() => {
                const playBtn = document.getElementById("floatingPlayBtn");
                if (playBtn) playBtn.classList.add("needs-gesture");
                enableGestureResume();
            });
        }
    }

    function updateTrackUI(track) {
        if (!track) return;
        const fTitle = document.getElementById("floatingTrackTitle");
        const fArtist = document.getElementById("floatingArtistName");
        const fCover = document.getElementById("floatingCover");
        const fBuy = document.getElementById("floatingBuyLink");

        if (fTitle) fTitle.textContent = track.title || "OSSVARIUM RADIO";
        if (fArtist) fArtist.textContent = track.artist || "Underground Transmission";
        if (fCover && track.cover) fCover.src = track.cover;

        if (fBuy) {
            if (track.relicId) {
                const price = Number(track.supportPi || 0);
                fBuy.innerHTML = `⚡ BUY${price > 0 ? ` · ${price}π` : ""}`;
                fBuy.href = `release.html?id=${encodeURIComponent(track.relicId)}&track=${encodeURIComponent(track.title || "")}&action=buy`;
                fBuy.style.display = "inline-flex";
            } else {
                fBuy.style.display = "none";
            }
        }
    }

    function updatePlayBtnUI(playing) {
        const playBtn = document.getElementById("floatingPlayBtn");
        const dot = document.getElementById("floatingOnAirDot");
        if (playBtn) {
            playBtn.innerHTML = playing ? "❚❚" : "▶";
            if (playing) playBtn.classList.remove("needs-gesture");
        }
        if (dot) {
            if (playing) dot.classList.add("pulsing");
            else dot.classList.remove("pulsing");
        }
    }

    function initAudio() {
        if (globalAudio) return;
        globalAudio = new Audio();
        globalAudio.preload = "auto";

        globalAudio.addEventListener("play", () => {
            isPlaying = true;
            userWantsPlaying = true;
            updatePlayBtnUI(true);
            showBar();
            saveState();
        });

        globalAudio.addEventListener("pause", () => {
            isPlaying = false;
            updatePlayBtnUI(false);
            saveState();
        });

        globalAudio.addEventListener("timeupdate", () => {
            const current = globalAudio.currentTime || 0;
            const duration = globalAudio.duration || 0;
            const fill = document.getElementById("floatingProgressFill");
            if (fill && duration > 0) {
                fill.style.width = `${(current / duration) * 100}%`;
            }
        });

        globalAudio.addEventListener("ended", () => {
            playNext();
        });

        window.addEventListener("beforeunload", () => {
            saveState();
        });
    }

    function enableGestureResume() {
        const onFirstGesture = () => {
            if (globalAudio && userWantsPlaying && globalAudio.paused) {
                globalAudio.play().then(() => {
                    isPlaying = true;
                    updatePlayBtnUI(true);
                }).catch(e => console.warn(e));
            }
            document.removeEventListener("click", onFirstGesture);
            document.removeEventListener("touchstart", onFirstGesture);
        };
        document.addEventListener("click", onFirstGesture, { once: true, passive: true });
        document.addEventListener("touchstart", onFirstGesture, { once: true, passive: true });
    }

    async function fetchPlaylist() {
        try {
            let res = await fetch("/api/approved-relics");
            let data = null;
            if (res.ok) data = await res.json();

            if (!data || !Array.isArray(data.relics) || data.relics.length === 0) {
                res = await fetch("/data/releases.json");
                if (res.ok) data = await res.json();
            }

            const rawList = data ? (data.relics || data.releases || data) : [];
            const tracks = [];

            if (Array.isArray(rawList)) {
                rawList.forEach(r => {
                    if (r && Array.isArray(r.tracks)) {
                        r.tracks.forEach(t => {
                            if (t && t.audio) {
                                tracks.push({
                                    title: t.title || "Unknown Track",
                                    artist: r.artist || "Underground Artist",
                                    audio: t.audio,
                                    cover: r.cover_image || r.cover || "images/ui/ossvarium-crest.png",
                                    relicId: r.id || r.relic_id || "",
                                    supportPi: t.support_pi || r.support_pi || 0
                                });
                            }
                        });
                    }
                });
            }

            playlist = tracks;
        } catch (e) {
            console.warn("Failed to load Catacomb playlist:", e);
        }
    }

    async function init() {
        injectFloatingBar();

        const saved = getSavedState();

        // Always show the bar docked at bottom so the user has the universal player available!
        showBar();

        if (saved && saved.track) {
            updateTrackUI(saved.track);
            initAudio();
            globalAudio.src = saved.track.audio;

            const elapsed = (Date.now() - (saved.timestamp || Date.now())) / 1000;
            if (saved.isPlaying && elapsed < 1800) {
                userWantsPlaying = true;
                const resumeTime = Math.max(0, (saved.currentTime || 0) + Math.min(elapsed, 2));
                try { globalAudio.currentTime = resumeTime; } catch (e) {}

                // Attempt auto-resume
                globalAudio.play().then(() => {
                    isPlaying = true;
                    updatePlayBtnUI(true);
                }).catch(() => {
                    // Browser requires user gesture to play audio on new page load
                    const playBtn = document.getElementById("floatingPlayBtn");
                    if (playBtn) playBtn.classList.add("needs-gesture");
                    enableGestureResume();
                });
            }
        }

        await fetchPlaylist();

        // If no saved track was loaded, display the first track of playlist
        if (!saved && playlist.length > 0) {
            currentIndex = 0;
            updateTrackUI(playlist[0]);
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
