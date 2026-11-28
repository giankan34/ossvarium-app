/* ==========================================================
   OSSVARIUM CATACOMB RADIO — UNIVERSAL FLOATING PLAYER ENGINE
   ========================================================== */

(function () {
    // If we are on radio.html itself, radio.html has its own full console.
    // We only attach cross-page session state persistence so radio.html broadcasts its state!
    const isRadioPage = window.location.pathname.endsWith("radio.html");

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
            if (!playlist || playlist.length === 0) return;
            const currentTrack = playlist[currentIndex] || {};
            const currentTime = globalAudio ? globalAudio.currentTime : 0;
            const state = {
                isPlaying: userWantsPlaying,
                currentIndex: currentIndex,
                currentTime: currentTime,
                timestamp: Date.now(),
                track: currentTrack,
                ...extra
            };
            sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        } catch (e) {}
    }

    // If on radio.html, sync with its native audio and exit
    if (isRadioPage) {
        window.addEventListener("DOMContentLoaded", () => {
            const radioAudio = document.getElementById("radioAudio") || document.querySelector("audio");
            if (!radioAudio) return;

            // Broadcast radio state to other pages on timeupdate/play/pause
            radioAudio.addEventListener("timeupdate", () => {
                if (!radioAudio.paused) {
                    try {
                        const titleEl = document.getElementById("radioTrackTitle") || document.getElementById("floatingTrackTitle");
                        const artistEl = document.getElementById("radioArtistName") || document.getElementById("floatingArtistName");
                        const coverEl = document.getElementById("floatingCover") || document.getElementById("radioCover");
                        const buyEl = document.getElementById("floatingBuyLink");

                        const state = {
                            isPlaying: true,
                            currentTime: radioAudio.currentTime,
                            timestamp: Date.now(),
                            track: {
                                title: titleEl ? titleEl.textContent : "OSSVARIUM RADIO",
                                artist: artistEl ? artistEl.textContent : "Underground Transmission",
                                cover: coverEl ? coverEl.src : "images/ui/ossvarium-crest.png",
                                audio: radioAudio.currentSrc || radioAudio.src,
                                buyHref: buyEl ? buyEl.href : "",
                                buyVisible: buyEl ? buyEl.style.display !== "none" : false
                            }
                        };
                        sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
                    } catch (e) {}
                }
            });

            radioAudio.addEventListener("pause", () => {
                try {
                    const saved = getSavedState() || {};
                    saved.isPlaying = false;
                    saved.currentTime = radioAudio.currentTime;
                    saved.timestamp = Date.now();
                    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
                } catch (e) {}
            });
        });
        return; // radio.html handles its own DOM and controls
    }

    // ----------------------------------------------------
    // INJECT FLOATING BAR ON NON-RADIO PAGES
    // ----------------------------------------------------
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

    // ----------------------------------------------------
    // EVENT LISTENERS FOR CONTROLS
    // ----------------------------------------------------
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

    // ----------------------------------------------------
    // PLAYBACK CONTROLS
    // ----------------------------------------------------
    function togglePlay() {
        if (!globalAudio) initAudio();
        if (!playlist || playlist.length === 0) return;

        const playBtn = document.getElementById("floatingPlayBtn");
        if (playBtn) playBtn.classList.remove("needs-gesture");

        if (isPlaying) {
            userWantsPlaying = false;
            globalAudio.pause();
        } else {
            userWantsPlaying = true;
            // If src not set, load current track
            if (!globalAudio.src || globalAudio.src === "" || globalAudio.src.endsWith("#")) {
                loadTrack(currentIndex, true);
            } else {
                globalAudio.play().catch(e => console.warn("Audio play blocked:", e));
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
        currentIndex = index;
        const track = playlist[currentIndex];
        if (!track || !track.audio) return;

        if (!globalAudio) initAudio();
        globalAudio.src = track.audio;

        // Update UI
        const fTitle = document.getElementById("floatingTrackTitle");
        const fArtist = document.getElementById("floatingArtistName");
        const fCover = document.getElementById("floatingCover");
        const fBuy = document.getElementById("floatingBuyLink");

        if (fTitle) fTitle.textContent = track.title;
        if (fArtist) fArtist.textContent = track.artist;
        if (fCover && track.cover) fCover.src = track.cover;

        if (fBuy) {
            if (track.relicId) {
                const price = Number(track.supportPi || 0);
                fBuy.innerHTML = `⚡ BUY${price > 0 ? ` · ${price}π` : ''}`;
                fBuy.href = `release.html?id=${encodeURIComponent(track.relicId)}&track=${encodeURIComponent(track.title)}&action=buy`;
                fBuy.style.display = "inline-flex";
            } else {
                fBuy.style.display = "none";
            }
        }

        showBar();
        saveState({ track: track });

        if (autoPlay) {
            globalAudio.play().catch(() => {
                const playBtn = document.getElementById("floatingPlayBtn");
                if (playBtn) playBtn.classList.add("needs-gesture");
                enableGestureResume();
            });
        }
    }

    function initAudio() {
        if (globalAudio) return;
        globalAudio = new Audio();

        globalAudio.addEventListener("play", () => {
            isPlaying = true;
            userWantsPlaying = true;
            const playBtn = document.getElementById("floatingPlayBtn");
            const dot = document.getElementById("floatingOnAirDot");
            if (playBtn) {
                playBtn.innerHTML = "❚❚";
                playBtn.classList.remove("needs-gesture");
            }
            if (dot) dot.classList.add("pulsing");
            showBar();
            saveState();
        });

        globalAudio.addEventListener("pause", () => {
            isPlaying = false;
            // Note: userWantsPlaying is only set to false on explicit user pause
            const playBtn = document.getElementById("floatingPlayBtn");
            const dot = document.getElementById("floatingOnAirDot");
            if (playBtn) playBtn.innerHTML = "▶";
            if (dot) dot.classList.remove("pulsing");
            saveState();
        });

        globalAudio.addEventListener("timeupdate", () => {
            const current = globalAudio.currentTime;
            const duration = globalAudio.duration;
            const fill = document.getElementById("floatingProgressFill");
            if (fill && duration > 0) {
                fill.style.width = `${(current / duration) * 100}%`;
            }
        });

        globalAudio.addEventListener("ended", () => {
            playNext();
        });

        // Save state before leaving page
        window.addEventListener("beforeunload", () => {
            saveState();
        });
    }

    // ----------------------------------------------------
    // AUTOPLAY POLICY / GESTURE RESUME
    // ----------------------------------------------------
    function enableGestureResume() {
        const onFirstGesture = () => {
            if (globalAudio && !isPlaying) {
                globalAudio.play().catch(e => console.warn(e));
            }
            document.removeEventListener("click", onFirstGesture);
            document.removeEventListener("touchstart", onFirstGesture);
        };
        document.addEventListener("click", onFirstGesture, { once: true });
        document.addEventListener("touchstart", onFirstGesture, { once: true });
    }

    // ----------------------------------------------------
    // LOAD PLAYLIST & RESTORE SESSION STATE
    // ----------------------------------------------------
    async function fetchPlaylist() {
        try {
            // Try API first
            let res = await fetch("/api/approved-relics");
            let data = null;
            if (res.ok) {
                data = await res.json();
            }
            if (!data || !Array.isArray(data.relics) || data.relics.length === 0) {
                // Fallback to static data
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

    // Hook homepage radio badge to start player right away
    function setupHomepageTriggers() {
        const triggers = document.querySelectorAll(".radio-pill-box, .catacomb-radio-badge, a[href='radio.html']");
        triggers.forEach(el => {
            // If it is a direct play badge or banner
            if (el.classList.contains("catacomb-radio-badge") || el.classList.contains("radio-pill-box")) {
                el.addEventListener("click", (e) => {
                    // If floating bar not playing, start it inline
                    if (!isPlaying) {
                        e.preventDefault();
                        showBar();
                        togglePlay();
                    }
                });
            }
        });
    }

    // ----------------------------------------------------
    // INITIALIZATION ON DOM READY
    // ----------------------------------------------------
    async function init() {
        injectFloatingBar();
        await fetchPlaylist();
        setupHomepageTriggers();

        // Check if there was an active radio session
        const saved = getSavedState();
        if (saved && saved.track) {
            // Find track in playlist or prepend saved track
            let foundIdx = playlist.findIndex(t => t.audio === saved.track.audio || t.title === saved.track.title);
            if (foundIdx === -1 && saved.track.audio) {
                playlist.unshift(saved.track);
                foundIdx = 0;
            }
            if (foundIdx >= 0) currentIndex = foundIdx;

            initAudio();
            const track = playlist[currentIndex] || saved.track;

            // Update UI elements
            const fTitle = document.getElementById("floatingTrackTitle");
            const fArtist = document.getElementById("floatingArtistName");
            const fCover = document.getElementById("floatingCover");
            const fBuy = document.getElementById("floatingBuyLink");

            if (fTitle) fTitle.textContent = track.title;
            if (fArtist) fArtist.textContent = track.artist;
            if (fCover && track.cover) fCover.src = track.cover;

            if (fBuy && track.relicId) {
                const price = Number(track.supportPi || 0);
                fBuy.innerHTML = `⚡ BUY${price > 0 ? ` · ${price}π` : ''}`;
                fBuy.href = `release.html?id=${encodeURIComponent(track.relicId)}&track=${encodeURIComponent(track.title)}&action=buy`;
                fBuy.style.display = "inline-flex";
            }

            // If it was playing recently (within last 30 minutes)
            const elapsed = (Date.now() - (saved.timestamp || Date.now())) / 1000;
            if (saved.isPlaying && elapsed < 1800) {
                userWantsPlaying = true;
                showBar();
                globalAudio.src = track.audio;
                const resumeTime = (saved.currentTime || 0) + Math.min(elapsed, 2);
                globalAudio.currentTime = resumeTime;

                // Try to play automatically
                globalAudio.play().then(() => {
                    isPlaying = true;
                }).catch(() => {
                    // Browser blocked autoplay: show pulsing button and wait for user's next tap
                    const playBtn = document.getElementById("floatingPlayBtn");
                    if (playBtn) playBtn.classList.add("needs-gesture");
                    enableGestureResume();
                });
            }
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();
