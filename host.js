/* ==========================================================
   OSSVARIUM RADIO — HOST PANEL
   Email login (no Pi), episodes as YouTube link or MP3 upload.
   ========================================================== */
(function () {
    const SESSION_KEY = "ossvariumHostSession";
    const MP3_MAX_BYTES = 100 * 1024 * 1024;
    let pendingEmail = "";

    const $ = id => document.getElementById(id);

    function esc(value) {
        return String(value ?? "")
            .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }

    function showMsg(el, text, kind) {
        el.textContent = text;
        el.className = "msg " + (kind || "");
        el.hidden = !text;
    }

    function getSession() {
        try {
            const raw = localStorage.getItem(SESSION_KEY);
            if (!raw) return null;
            const data = JSON.parse(raw);
            if (!data.token || !data.expiresAt || Date.now() >= new Date(data.expiresAt).getTime()) {
                localStorage.removeItem(SESSION_KEY);
                return null;
            }
            return data;
        } catch (_) {
            return null;
        }
    }

    function clearSession() {
        localStorage.removeItem(SESSION_KEY);
    }

    async function api(body) {
        const session = getSession();
        const res = await fetch("/api/submit-relic", {
            method: "POST",
            headers: Object.assign(
                { "Content-Type": "application/json" },
                session ? { "x-creator-session": session.token } : {}
            ),
            body: JSON.stringify(body)
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401 && session) {
            clearSession();
            showLogin("Your login expired. Please log in again.");
            throw new Error("Login expired");
        }
        if (!res.ok || !data.success) {
            throw new Error(data.error || "Something went wrong. Please try again.");
        }
        return data;
    }

    function showLogin(message) {
        $("loginPanel").hidden = false;
        $("hostPanel").hidden = true;
        $("statusPanel").hidden = true;
        $("emailForm").hidden = false;
        $("codeForm").hidden = true;
        showMsg($("loginMsg"), message || "", message ? "error" : "");
    }

    function statusText(status) {
        return {
            published: "LIVE ON RADIO",
            pending: "AWAITING APPROVAL",
            hidden: "HIDDEN BY ADMIN",
            rejected: "NOT APPROVED"
        }[status] || String(status || "").toUpperCase();
    }

    function renderEpisodes(episodes) {
        const box = $("episodeList");
        if (!episodes || !episodes.length) {
            box.innerHTML = '<p class="episode-meta">No episodes yet.</p>';
            return;
        }
        box.innerHTML = episodes.map(ep => {
            const date = new Date(ep.published_at || ep.created_at).toLocaleDateString();
            const type = ep.media_type === "youtube" ? (ep.has_audio ? "YouTube + MP3" : "YouTube") : "MP3";
            const bands = Array.isArray(ep.bands) && ep.bands.length ? " · " + ep.bands.map(esc).join(", ") : "";
            return '<div class="episode">' +
                '<div>' +
                    '<div class="episode-title">' + esc(ep.title) + '</div>' +
                    '<div class="episode-meta">' + type + ' · ' + esc(date) + bands + '</div>' +
                    '<div style="margin-top:6px;"><span class="badge ' + esc(ep.status) + '">' + statusText(ep.status) + '</span></div>' +
                '</div>' +
                '<button type="button" class="btn btn-small" data-remove="' + Number(ep.id) + '">REMOVE</button>' +
            '</div>';
        }).join("");
    }

    async function loadPanel() {
        try {
            const data = await api({ action: "host_panel" });
            $("loginPanel").hidden = true;

            if (!data.host || data.host.status !== "approved") {
                const status = data.host ? data.host.status : null;
                let html;
                if (!status) {
                    html = "<p>There is no host account for <strong>" + esc(data.email) + "</strong> yet.</p>" +
                        '<p>Send your show from <a href="radio.html" style="color:#c5a059;">HOST A SHOW</a> on the Radio page. Once it is approved, log in here with the same email.</p>';
                } else if (status === "pending") {
                    html = "<p>Your host application for <strong>" + esc(data.email) + "</strong> is awaiting approval.</p><p>You will be able to publish episodes as soon as it is approved.</p>";
                } else {
                    html = "<p>The host account for <strong>" + esc(data.email) + "</strong> is not active.</p><p>Contact <a href=\"mailto:contact@ossvarium.com\" style=\"color:#c5a059;\">contact@ossvarium.com</a> for help.</p>";
                }
                html += '<p><button type="button" class="btn btn-small" id="statusLogoutBtn">LOG OUT</button></p>';
                $("statusPanel").innerHTML = html;
                $("statusPanel").hidden = false;
                $("hostPanel").hidden = true;
                $("statusLogoutBtn").onclick = () => { clearSession(); showLogin(); };
                return;
            }

            $("statusPanel").hidden = true;
            $("hostPanel").hidden = false;
            $("hostWho").textContent = data.host.host_name + " (" + data.email + ")";
            $("publishNote").textContent = data.host.trusted
                ? "Your episodes go live on Ossvarium Radio as soon as you publish them."
                : "Your episodes appear on Ossvarium Radio after the Archon approves them.";
            renderEpisodes(data.episodes);
        } catch (err) {
            if (err.message !== "Login expired") showLogin(err.message);
        }
    }

    // ---------- Login ----------
    $("emailForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const email = $("hostEmailInput").value.trim().toLowerCase();
        const btn = $("sendCodeBtn");
        btn.disabled = true;
        btn.textContent = "SENDING...";
        try {
            const res = await fetch("/api/submit-relic", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ action: "send_email_verification", email, purpose: "radio_host" })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.success) throw new Error(data.error || "The code could not be sent.");
            pendingEmail = email;
            $("emailForm").hidden = true;
            $("codeForm").hidden = false;
            $("hostCodeInput").value = "";
            $("hostCodeInput").focus();
            showMsg($("loginMsg"), "We sent a 6-digit code to " + email + ".", "ok");
        } catch (err) {
            showMsg($("loginMsg"), err.message, "error");
        } finally {
            btn.disabled = false;
            btn.textContent = "SEND LOGIN CODE";
        }
    });

    $("codeForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const btn = $("verifyCodeBtn");
        btn.disabled = true;
        btn.textContent = "CHECKING...";
        try {
            const res = await fetch("/api/submit-relic", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    action: "verify_email_code",
                    email: pendingEmail,
                    code: $("hostCodeInput").value.trim()
                })
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok || !data.creatorSession) throw new Error(data.error || "Invalid or expired code.");
            localStorage.setItem(SESSION_KEY, JSON.stringify({
                token: data.creatorSession,
                expiresAt: data.expiresAt,
                email: pendingEmail
            }));
            showMsg($("loginMsg"), "", "");
            await loadPanel();
        } catch (err) {
            showMsg($("loginMsg"), err.message, "error");
        } finally {
            btn.disabled = false;
            btn.textContent = "ENTER THE BOOTH";
        }
    });

    $("changeEmailBtn").addEventListener("click", () => showLogin());
    $("logoutBtn").addEventListener("click", () => { clearSession(); showLogin(); });

    // ---------- Episode form ----------
    function currentType() {
        const checked = document.querySelector('input[name="mediaType"]:checked');
        return checked ? checked.value : "youtube";
    }

    document.querySelectorAll('input[name="mediaType"]').forEach(input => {
        input.addEventListener("change", () => {
            const isMp3 = currentType() === "mp3";
            $("youtubeGroup").hidden = isMp3;
            $("mp3Group").hidden = !isMp3;
            $("audioVersionGroup").hidden = isMp3;
        });
    });

    function uploadWithProgress(url, file, onProgress) {
        return new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open("PUT", url);
            xhr.setRequestHeader("Content-Type", "audio/mpeg");
            xhr.upload.onprogress = (e) => {
                if (e.lengthComputable) onProgress(e.loaded / e.total);
            };
            xhr.onload = () => (xhr.status >= 200 && xhr.status < 300)
                ? resolve()
                : reject(new Error("Upload failed (" + xhr.status + ")"));
            xhr.onerror = () => reject(new Error("Upload failed. Check your connection and try again."));
            xhr.send(file);
        });
    }

    async function uploadMp3(file) {
        const btn = $("submitEpisodeBtn");
        const bar = $("uploadProgress");
        const fill = bar.querySelector("div");
        const isMp3 = file.type === "audio/mpeg" || /\.mp3$/i.test(file.name);
        if (!isMp3) throw new Error("Only MP3 files are accepted.");
        if (file.size > MP3_MAX_BYTES) throw new Error("This MP3 is larger than 100 MB.");

        btn.textContent = "PREPARING UPLOAD...";
        const session = getSession();
        const urlRes = await fetch("/api/audio-upload-url", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "x-creator-session": session ? session.token : ""
            },
            body: JSON.stringify({
                uploadPurpose: "podcast",
                fileName: file.name,
                contentType: "audio/mpeg",
                fileSize: file.size
            })
        });
        const urlData = await urlRes.json().catch(() => ({}));
        if (!urlRes.ok || !urlData.uploadUrl) throw new Error(urlData.error || "Upload could not start.");

        bar.hidden = false;
        fill.style.width = "0%";
        btn.textContent = "UPLOADING 0%";
        await uploadWithProgress(urlData.uploadUrl, file, (ratio) => {
            const pct = Math.round(ratio * 100);
            fill.style.width = pct + "%";
            btn.textContent = "UPLOADING " + pct + "%";
        });
        return urlData.objectKey;
    }

    $("episodeForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const msg = $("episodeMsg");
        const btn = $("submitEpisodeBtn");
        const bar = $("uploadProgress");
        const fill = bar.querySelector("div");
        const mediaType = currentType();

        const payload = {
            action: "host_submit_episode",
            mediaType,
            title: $("titleInput").value.trim(),
            description: $("descInput").value.trim(),
            bands: $("bandsInput").value.split(",").map(b => b.trim()).filter(Boolean).slice(0, 6),
            consent: $("consentInput").checked
        };

        if (!payload.consent) {
            showMsg(msg, "Please confirm the permission checkbox.", "error");
            return;
        }

        btn.disabled = true;
        showMsg(msg, "", "");

        try {
            if (mediaType === "youtube") {
                payload.youtubeUrl = $("youtubeUrlInput").value.trim();
                if (!payload.youtubeUrl) throw new Error("Please paste the YouTube link.");
                const audioFile = $("audioVersionInput").files[0];
                if (audioFile) payload.audioKey = await uploadMp3(audioFile);
                btn.textContent = "PUBLISHING...";
            } else {
                const file = $("mp3Input").files[0];
                if (!file) throw new Error("Please choose an MP3 file.");
                payload.audioKey = await uploadMp3(file);
                btn.textContent = "PUBLISHING...";
            }

            const data = await api(payload);
            renderEpisodes(data.episodes);
            $("episodeForm").reset();
            $("youtubeGroup").hidden = false;
            $("mp3Group").hidden = true;
            $("audioVersionGroup").hidden = false;
            showMsg(msg, data.episode && data.episode.status === "published"
                ? "Your episode is live on Ossvarium Radio."
                : "Your episode was sent and is awaiting approval.", "ok");
        } catch (err) {
            if (err.message !== "Login expired") showMsg(msg, err.message, "error");
        } finally {
            btn.disabled = false;
            btn.textContent = "PUBLISH EPISODE";
            bar.hidden = true;
        }
    });

    $("episodeList").addEventListener("click", async (e) => {
        const btn = e.target.closest("[data-remove]");
        if (!btn) return;
        if (!confirm("Remove this episode from Ossvarium Radio?")) return;
        btn.disabled = true;
        try {
            const data = await api({ action: "host_remove_episode", episodeId: Number(btn.dataset.remove) });
            renderEpisodes(data.episodes);
        } catch (err) {
            btn.disabled = false;
            if (err.message !== "Login expired") alert(err.message);
        }
    });

    // ---------- Start ----------
    if (getSession()) {
        loadPanel();
    } else {
        showLogin();
    }
})();