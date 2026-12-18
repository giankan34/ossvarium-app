/* ==========================================================
   OSSVARIUM CATACOMB RADIO — UNIVERSAL FLOATING PLAYER ENGINE
   ========================================================== */

(function () {
    const isRadioPage = window.location.pathname.endsWith("radio.html") || 
                        window.location.pathname.endsWith("/radio") ||
                        window.location.pathname.includes("radio.html");
    const STORAGE_KEY = "ossvarium_catacomb_radio";

    let globalAudio = null;
    let playlist = [];
    let currentIndex = -1;
    let currentTrack = null;
    let isPlaying = false;
    let userWantsPlaying = false;
    let floatingDismissed = false;

    // Cache for resolved streaming presigned URLs
    const streamUrlCache = new Map();

    // Helper: read state from localStorage (persistent in Pi Browser WebView) with sessionStorage fallback
    function getSavedState() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY) || sessionStorage.getItem(STORAGE_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch (e) {
            return null;
        }
    }

    // Helper: save state to localStorage / sessionStorage
    function saveState(extra = {}) {
        try {
            const trackToSave = extra.track || currentTrack || getSavedState()?.track || null;
            if (!trackToSave) return;
            const currentTime = globalAudio ? (globalAudio.currentTime || 0) : (extra.currentTime || 0);
            const state = {
                isPlaying: isPlaying || userWantsPlaying,
                currentIndex: currentIndex,
                currentTime: currentTime,
                timestamp: Date.now(),
                track: trackToSave,
                ...extra
            };
            localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); 
            try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch(e){}
        } catch (e) {}
    }

    // Helper: resolve streaming presigned URL for protected uploads with in-memory caching
    async function resolveAudioUrl(track) {
        if (!track || !track.audio) return "";
        let url = track.audio;
        if (url.startsWith("http://") || url.startsWith("https://")) {
            return url;
        }
        const cacheKey = `${track.relicId || ""}::${track.title || ""}::${url}`;
        if (streamUrlCache.has(cacheKey)) {
            return streamUrlCache.get(cacheKey);
        }
        if (url.startsWith("uploads/")) {
            try {
                const relicParam = encodeURIComponent(track.relicId || "");
                const trackParam = encodeURIComponent(track.title || "");
                const res = await fetch(`/api/my-purchases?relicId=${relicParam}&trackTitle=${trackParam}&mode=stream`);
                if (res.ok) {
                    const data = await res.json();
                    if (data.audioUrl) {
                        streamUrlCache.set(cacheKey, data.audioUrl);
                        return data.audioUrl;
                    }
                }
            } catch (err) {
                console.warn("Failed to resolve audio stream URL:", err);
            }
        }
        return url;
    }

    function prefetchTrackAudio(track) {
        if (!track || !track.audio || !track.audio.startsWith("uploads/")) return;
        resolveAudioUrl(track).catch(() => {});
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
                    const relicLinkEl = document.getElementById("radioRelicLink");

                    let relicId = "";
                    if (relicLinkEl && relicLinkEl.href) {
                        const m = relicLinkEl.href.match(/id=([^&]+)/);
                        if (m) relicId = decodeURIComponent(m[1]);
                    }

                    const audioSrc = audio.currentSrc || audio.src;
                    if (!audioSrc) return;

                    const state = {
                        isPlaying: !audio.paused,
                        currentTime: audio.currentTime || 0,
                        timestamp: Date.now(),
                        track: {
                            title: titleEl ? titleEl.textContent.trim() : "OSSVARIUM RADIO",
                            artist: artistEl ? artistEl.textContent.trim() : "Underground Transmission",
                            cover: coverEl ? coverEl.src : "images/ui/ossvarium-crest.png",
                            audio: audioSrc,
                            relicId: relicId,
                            buyHref: buyEl ? buyEl.href : "",
                            buyVisible: buyEl ? (buyEl.style.display !== "none") : false
                        }
                    };
                    localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); 
                    try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch(e){}
                } catch (e) {}
            }

            audio.addEventListener("timeupdate", () => {
                if (!audio.paused) syncFromRadioDom();
            });

            audio.addEventListener("play", () => {
                syncFromRadioDom();
                const bar = document.getElementById("floatingRadioBar");
                if (bar && window.scrollY > 100) bar.classList.add("visible");
            });

            audio.addEventListener("pause", () => {
                try {
                    const saved = getSavedState() || {};
                    saved.isPlaying = false;
                    saved.currentTime = audio.currentTime || 0;
                    saved.timestamp = Date.now();
                    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved)); 
                    try { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(saved)); } catch(e){}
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

    async function togglePlay() {
        if (!globalAudio) initAudio();
        const playBtn = document.getElementById("floatingPlayBtn");
        if (playBtn) playBtn.classList.remove("needs-gesture");

        if (isPlaying) {
            userWantsPlaying = false;
            globalAudio.pause();
        } else {
            userWantsPlaying = true;
            if (!currentTrack && playlist.length > 0) {
                await loadTrack(0, true);
                return;
            }
            if (currentTrack && (!globalAudio.src || globalAudio.src === "" || globalAudio.src.endsWith("#") || globalAudio.error || globalAudio.src.includes("/uploads/"))) {
                const streamUrl = await resolveAudioUrl(currentTrack);
                globalAudio.src = streamUrl;
                currentTrack.audio = streamUrl;
            }
            try {
                await globalAudio.play();
                isPlaying = true;
                updatePlayBtnUI(true);
            } catch (e) {
                console.warn("Audio play blocked or error:", e);
                if (playBtn) playBtn.classList.add("needs-gesture");
                enableGestureResume();
            }
        }
    }

    function playNext() {
        if (!playlist || playlist.length === 0) return;
        let nextIdx = currentIndex + 1;
        if (nextIdx >= playlist.length) {
            // End of the round: new smart shuffle, without repeating the artist that just played
            playlist = smartShuffle(playlist, currentTrack ? currentTrack.artist : "");
            saveOrder();
            nextIdx = 0;
        }
        loadTrack(nextIdx, true);
    }

    function playPrev() {
        if (!playlist || playlist.length === 0) return;
        if (globalAudio && globalAudio.currentTime > 3) {
            globalAudio.currentTime = 0;
            return;
        }
        const prevIdx = (currentIndex - 1 + playlist.length) % playlist.length;
        loadTrack(prevIdx, true);
    }

    async function loadTrack(index, autoPlay = false) {
        if (!playlist || playlist.length === 0) return;
        currentIndex = (index + playlist.length) % playlist.length;
        const track = playlist[currentIndex];
        if (!track) return;

        currentTrack = track;
        if (!globalAudio) initAudio();

        updateTrackUI(track);
        showBar();

        const playUrl = await resolveAudioUrl(track);
        if (!playUrl || playUrl.startsWith("uploads/")) {
            console.warn("Unable to resolve stream audio URL for track:", track.title);
            return;
        }

        globalAudio.src = playUrl;
        currentTrack.audio = playUrl;
        saveState({ track: currentTrack, currentIndex: currentIndex });

        // Proactively prefetch the NEXT track into cache so skipping is instant
        const nextIdx = (currentIndex + 1) % playlist.length;
        if (playlist[nextIdx]) {
            prefetchTrackAudio(playlist[nextIdx]);
        }

        if (autoPlay) {
            userWantsPlaying = true;
            try {
                await globalAudio.play();
                isPlaying = true;
                updatePlayBtnUI(true);
            } catch (e) {
                console.warn("Audio play notice:", e);
                const playBtn = document.getElementById("floatingPlayBtn");
                if (playBtn) playBtn.classList.add("needs-gesture");
                enableGestureResume();
            }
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
            if (track.buyHref) {
                fBuy.href = track.buyHref;
                fBuy.innerHTML = "⚡ BUY";
                fBuy.style.display = "inline-flex";
            } else if (track.relicId) {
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

        globalAudio.addEventListener("error", () => {
            console.warn("Global audio element error");
            if (currentTrack) {
                const cacheKey = `${currentTrack.relicId || ""}::${currentTrack.title || ""}::${currentTrack.audio || ""}`;
                streamUrlCache.delete(cacheKey);
            }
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

        // Pause global radio player if another audio element on the page plays (e.g. preview in release.html)
        document.addEventListener("play", (e) => {
            if (e.target !== globalAudio && isPlaying) {
                globalAudio.pause();
            }
        }, true);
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

    // Smart shuffle: random order, but never two tracks of the same artist in a row when avoidable.
    // avoidArtist = artist of the track that just played (so a new round doesn't repeat it either).
    function smartShuffle(list, avoidArtist) {
        const norm = s => String(s || "").trim().toLowerCase();
        const groups = new Map();
        list.forEach(t => {
            const k = norm(t.artist);
            if (!groups.has(k)) groups.set(k, []);
            groups.get(k).push(t);
        });
        groups.forEach(arr => {
            for (let i = arr.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [arr[i], arr[j]] = [arr[j], arr[i]];
            }
        });
        const out = [];
        let last = norm(avoidArtist);
        let remaining = list.length;
        while (remaining > 0) {
            const keys = [...groups.keys()].filter(k => groups.get(k).length > 0);
            let candidates = keys.filter(k => k !== last);
            if (candidates.length === 0) candidates = keys;
            // If one artist holds more than half of what's left, it must go now or it will clump at the end
            const maxKey = candidates.reduce((a, b) => groups.get(b).length > groups.get(a).length ? b : a);
            let pick;
            if (groups.get(maxKey).length * 2 > remaining) {
                pick = maxKey;
            } else {
                const total = candidates.reduce((s, k) => s + groups.get(k).length, 0);
                let r = Math.random() * total;
                pick = candidates[candidates.length - 1];
                for (const k of candidates) {
                    r -= groups.get(k).length;
                    if (r < 0) { pick = k; break; }
                }
            }
            out.push(groups.get(pick).pop());
            last = pick;
            remaining--;
        }
        return out;
    }

    const ORDER_KEY = "ossvarium_catacomb_order";
    const trackKey = t => `${String(t.artist || "").trim().toLowerCase()}::${String(t.title || "").trim().toLowerCase()}`;

    function saveOrder() {
        try { localStorage.setItem(ORDER_KEY, JSON.stringify(playlist.map(trackKey))); } catch (e) {}
    }

    // Keep the same shuffled order while moving between pages; reshuffle only if the catalog changed
    function restoreOrShuffle(tracks) {
        let ordered = null;
        try {
            const saved = JSON.parse(localStorage.getItem(ORDER_KEY) || "null");
            if (Array.isArray(saved) && saved.length === tracks.length) {
                const byKey = new Map(tracks.map(t => [trackKey(t), t]));
                const list = saved.map(k => byKey.get(k));
                if (list.every(Boolean) && new Set(saved).size === saved.length) ordered = list;
            }
        } catch (e) {}
        const result = ordered || smartShuffle(tracks, currentTrack ? currentTrack.artist : "");
        playlist = result;
        if (!ordered) saveOrder();
        // Point at the track that is playing now (it may have come from radio.html)
        if (currentTrack) {
            const idx = result.findIndex(t => trackKey(t) === trackKey(currentTrack));
            currentIndex = idx >= 0 ? idx : -1;
        }
        return result;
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
                                    relicId: r.relic_id || r.id || "",
                                    supportPi: t.support_pi || r.support_pi || 0
                                });
                            }
                        });
                    }
                });
            }

            playlist = restoreOrShuffle(tracks);

            // Proactively prefetch the first 2 tracks for immediate responsive playback
            if (playlist.length > 0) {
                prefetchTrackAudio(playlist[0]);
                if (playlist.length > 1) prefetchTrackAudio(playlist[1]);
            }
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
            currentTrack = saved.track;
            if (typeof saved.currentIndex === "number") {
                currentIndex = saved.currentIndex;
            }
            updateTrackUI(currentTrack);
            initAudio();

            // Set source
            if (currentTrack.audio && !currentTrack.audio.startsWith("uploads/")) {
                globalAudio.src = currentTrack.audio;
            }

            const elapsed = (Date.now() - (saved.timestamp || Date.now())) / 1000;
            // Only auto-resume if it was actively playing within the last 30 minutes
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
        if (!currentTrack && playlist.length > 0) {
            currentIndex = 0;
            currentTrack = playlist[0];
            updateTrackUI(currentTrack);
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }
})();