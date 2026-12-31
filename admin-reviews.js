function escapeHtml(value) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function safeExternalUrl(value) {
    try {
        const url = new URL(String(value || "").trim());

        if (!["https:", "http:"].includes(url.protocol)) {
            return "";
        }

        return escapeHtml(url.href);
    } catch {
        return "";
    }
}

async function unlockAdmin() {

    const password =
        document.getElementById("adminPassword").value;

    const error =
        document.getElementById("adminError");

    error.style.display = "none";

    try {

        const response =
            await fetch("/api/admin-login", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    password: password
                })
            });

        const result =
            await response.json();

        if (!response.ok) {
            throw new Error(
                result.error || "Login failed"
            );
        }

        document.getElementById(
            "adminGate"
        ).style.display = "none";

        document.getElementById(
            "adminContent"
        ).style.display = "block";

        

        loadPendingRelics();
        loadPendingMerch();
        loadSalesOverview();

    } catch (error) {

        console.error(
            "OSSVARIUM admin login error:",
            error
        );

        document.getElementById(
            "adminError"
        ).style.display = "block";
    }
}

async function getPrivateImageUrl(objectKey) {
    if (!objectKey) {
        return "";
    }

    if (!objectKey.startsWith("artist-images/")) {
        return objectKey;
    }

    const response = await fetch(
        "/api/audio-upload-url?objectKey=" +
        encodeURIComponent(objectKey)
    );

    const result = await response.json();

    if (!response.ok) {
        throw new Error(
            result.error ||
            "Failed to load private image"
        );
    }

    return result.imageUrl;
}

async function loadPendingRelics() {

    const container =
        document.getElementById("pendingRelics");

    let submissions = [];

try {

    const response =
        await fetch("/api/pending-relics");

    const result =
        await response.json();

    if (!response.ok) {
        throw new Error(
            result.error ||
            "Failed to load pending relics"
        );
    }

    submissions =
        await Promise.all(
            result.relics.map(async item => ({

            id: item.id,
            relicId: item.relic_id,

            artist: item.artist,
            release: item.release_title,

            country: item.country,
            genre: item.genre,
            year: item.release_year,

            description: item.description,
            bio: item.bio,

            cover: await getPrivateImageUrl(item.cover),

            artistImage: await getPrivateImageUrl(item.artist_image),

            banner:await getPrivateImageUrl(item.banner),

            pricePi: item.price_eur,
            contactEmail: item.contact_email,

            bandcamp:
                item.links?.bandcamp || "",

            spotify:
                item.links?.spotify || "",

            youtube:
                item.links?.youtube || "",

            instagram:
                item.links?.instagram || "",

            facebook:
                item.links?.facebook || "",

            website:
                item.links?.website || "",

            merch:
                item.links?.merch || "",

            tracks:
                item.tracks || [],

            status:
                item.status

        })));

} catch (error) {

    console.error(
        "ADMIN pending relics error:",
        error
    );

    container.innerHTML = `
        <p class="submission-text">
            ☠ DATABASE CONNECTION FAILED ☠
        </p>
    `;

    return;
}

    if (submissions.length === 0) {

        container.innerHTML = `
            <p class="submission-text">
                ☠ NO RELICS AWAITING JUDGEMENT ☠
            </p>
        `;

        return;
    }

    container.innerHTML =
        submissions.map(submission => `

            <div class="review-relic-card">

                <h2>${escapeHtml(submission.artist)}</h2>

                <h3>${escapeHtml(submission.release)}</h3>

                <p>🌍 ${escapeHtml(submission.country)}</p>

                <p>☠ ${escapeHtml(submission.genre)}</p>

                <p>
                    ${escapeHtml(submission.year || "Unknown year")}
                </p>

                <p>
                    ☠ Price:
                    €${submission.priceEur || "0"}
                </p>

                ${
                    submission.cover
                    ? `
                        <img
                        src="${escapeHtml(submission.cover)}"
                        class="review-cover"
                        alt="${escapeHtml(submission.release)}"
                    `
                    : ""
                }

                ${
                    submission.trackInfo
                    ? `<p>${submission.trackInfo}</p>`
                    : ""
                }

                ${
                    submission.officialLink
                    ? `
                        <p>
                            <a
                            href="${submission.officialLink}"
                            target="_blank">
                                OFFICIAL LINK
                            </a>
                        </p>
                    `
                    : ""
                }

                <p>
                    Contact:
                    ${escapeHtml(submission.contactEmail)}
                </p>

                ${submission.description
? `
<p>
    <b>DESCRIPTION</b>
    <br>
    ${escapeHtml(submission.description)}
</p>
`
: ""}

${submission.bio
? `
<p>
    <b>ARTIST BIO</b>
    <br>
    ${escapeHtml(submission.bio)}
</p>
`
: ""}

${submission.artistImage
? `
<p>
    <b>ARTIST IMAGE</b>
</p>

<img
    src="${escapeHtml(submission.artistImage)}"
    class="review-cover"
    alt="${escapeHtml(submission.artist)}"
`
: ""}

${submission.banner
? `
<p>
    <b>ARTIST BANNER</b>
</p>

<img
    src="${escapeHtml(submission.banner)}"
    class="review-cover"
    alt="${escapeHtml(submission.artist)} banner"
`
: ""}

<div class="review-links">

    ${submission.bandcamp
    ? `<a class="submit-btn" href="${safeExternalUrl(submission.bandcamp)}" target="_blank">BANDCAMP</a>`
    : ""}

    ${submission.spotify
    ? `<a class="submit-btn" href="${safeExternalUrl(submission.spotify)}"
 target="_blank">SPOTIFY</a>`
    : ""}

    ${submission.youtube
    ? `<a class="submit-btn" href="${safeExternalUrl(submission.youtube)}"
 target="_blank">YOUTUBE</a>`
    : ""}

    ${submission.instagram
    ? `<a class="submit-btn" href="${safeExternalUrl(submission.instagram)}"
 target="_blank">INSTAGRAM</a>`
    : ""}

    ${submission.facebook
    ? `<a class="submit-btn" href="${safeExternalUrl(submission.facebook)}"
 target="_blank">FACEBOOK</a>`
    : ""}

    ${submission.website
    ? `<a class="submit-btn" href="${safeExternalUrl(submission.website)}"
 target="_blank">WEBSITE</a>`
    : ""}

    ${submission.merch
    ? `<a class="submit-btn" href="${safeExternalUrl(submission.merch)}" target="_blank">MERCH</a>`
    : ""}

</div>

${submission.tracks && submission.tracks.length
? `
<div class="review-tracklist">

    <h3>🎵 TRACKLIST</h3>

    ${submission.tracks.map((track,index) => `

        <div class="review-track">

            ${String(index + 1).padStart(2,"0")}
            —
            ${escapeHtml(track.title)}

            <br>

            ${
    track.forSale
    ? `Price: €${escapeHtml(track.priceEur || 0)}`
    : "Not for individual sale"
}

            ${
    track.audio
    ? `
        <br>
        <button
            type="button"
            class="submit-btn"
            onclick="playAdminTrack(this, ${escapeHtml(JSON.stringify(track.audio))})"
        >
            ▶ PLAY TRACK
        </button>
        <audio controls preload="none" style="display:none; width:100%; margin-top:10px;"></audio>
    `
    : ""
}

        </div>

    `).join("")}

</div>
`
: ""}

                <div class="review-actions">

                    <button
                    class="submit-btn"
                    onclick="approveRelic(${submission.id})">
                        ⚔ APPROVE ⚔
                    </button>

                    <button
                    class="submit-btn"
                    onclick="rejectRelic(${submission.id})">
                        ☠ REJECT ☠
                    </button>

                </div>

            </div>

        `).join("");
}

async function approveRelic(id) {

    try {

        const response =
            await fetch("/api/review-relic", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
               body: JSON.stringify({
    id: id,
    action: "approve"
})
            });

        const result =
            await response.json();

        if (!response.ok) {
            throw new Error(
                result.error || "Approval failed"
            );
        }

        alert(
            "⚔ RELIC APPROVED ⚔\n\n" +
            result.relic.relic_id +
            "\n" +
            result.relic.artist +
            " — " +
            result.relic.release_title
        );

        loadPendingRelics();

    } catch (error) {

        console.error(
            "OSSVARIUM approve relic error:",
            error
        );

        alert(
            "Approval failed.\n\n" +
            error.message
        );
    }
}

async function rejectRelic(id) {

    try {

        
const response = await fetch("/api/review-relic", {
    method: "POST",
    headers: {
        "Content-Type": "application/json"
    },
    body: JSON.stringify({
        id: id,
        action: "reject"
    })
});


        const result =
            await response.json();

        if (!response.ok) {
            throw new Error(
                result.error || "Rejection failed"
            );
        }

        alert(
            "☠ RELIC REJECTED ☠\n\n" +
            "PENDING SUBMISSION" +
            "\n" +
            result.relic.artist +
            " — " +
            result.relic.release_title
        );

        loadPendingRelics();

    } catch (error) {

        console.error(
            "OSSVARIUM reject relic error:",
            error
        );

        alert(
            "Rejection failed.\n\n" +
            error.message
        );
    }
}


async function checkAdminSession() {

    try {

        const response =
            await fetch("/api/admin-status");

        const result =
            await response.json();

        if (result.admin === true) {

            document.getElementById(
                "adminGate"
            ).style.display = "none";

            document.getElementById(
                "adminContent"
            ).style.display = "block";

            loadPendingRelics();
            loadPendingMerch();
            loadSalesOverview();
            updateRadioPendingBadge(Number(result.pendingRadio) || 0);

        }

    } catch (error) {

        console.error(
            "OSSVARIUM admin session check error:",
            error
        );

    }

}


window.addEventListener(
    "DOMContentLoaded",
    checkAdminSession
);

async function playAdminTrack(button, objectKey) {
    const player = button.parentElement.querySelector("audio");

    if (!player) return;

    try {
        button.disabled = true;
        button.textContent = "LOADING...";

        const response = await fetch(
            "/api/admin-status?action=audio-preview&objectKey=" +
            encodeURIComponent(objectKey)
        );

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.error || "Audio preview failed");
        }

        player.src = result.audioUrl;
        player.style.display = "block";

        await player.play();

        button.textContent = "▶ PLAY TRACK";
    } catch (error) {
        console.error("Admin audio preview:", error);
        alert(error.message);
        button.textContent = "▶ PLAY TRACK";
    } finally {
        button.disabled = false;
    }
}


async function loadPendingMerch() {
    const container = document.getElementById("pendingMerch");
    if (!container) return;

    container.innerHTML = `
        <p class="submission-text">
            ☠ LOADING PENDING MERCH ☠
        </p>
    `;

    try {
        const response = await fetch(
            "/api/admin-status?action=pending-merch",
            { credentials: "same-origin" }
        );

        if (!response.ok) {
            throw new Error("Failed to load pending merch");
        }

        const data = await response.json();
        const products = data.products || [];

        if (products.length === 0) {
            container.innerHTML = `
                <p class="submission-text">
                    ☠ NO MERCH AWAITING JUDGEMENT ☠
                </p>
            `;
            return;
        }

        container.innerHTML = products.map(product => `
            <div class="submission-card">
                <h2>${escapeHtml(product.product_name)}</h2>
                <p><strong>Artist:</strong> ${escapeHtml(product.artist_name)}</p>
                <p><strong>Type:</strong> ${escapeHtml(product.product_type)}</p>
                <p><strong>Price:</strong> ${escapeHtml(String(Number(product.price_pi)))} Pi</p>
                <p><strong>Quantity:</strong> ${escapeHtml(product.quantity)}</p>
                <p><strong>Status:</strong> PENDING</p>
                <div
    class="admin-merch-photos"
    data-merch-id="${Number(product.id)}"
    style="display:flex; flex-wrap:wrap; gap:12px; margin-top:15px;">
</div>
                <div style="display:flex; gap:12px; margin-top:20px;">
    <button
        type="button"
        onclick="reviewMerch(${Number(product.id)}, 'approve')">
        ☠ APPROVE MERCH
    </button>

    <button
        type="button"
        onclick="reviewMerch(${Number(product.id)}, 'reject')">
        ✕ REJECT MERCH
    </button>
</div>
            </div>
        `).join("");

        for (const product of products) {
    const photoContainer = Array.from(
        container.querySelectorAll(".admin-merch-photos")
    ).find(element =>
        element.dataset.merchId === String(product.id)
    );

    if (!photoContainer) continue;

    const photos = Array.isArray(product.photos)
        ? product.photos
        : [];

    for (const photoKey of photos) {
        try {
            const response = await fetch(
                "/api/admin-status?action=merch-preview&objectKey=" +
                encodeURIComponent(photoKey),
                { credentials: "same-origin" }
            );

            if (!response.ok) {
                throw new Error("Merch photo preview failed");
            }

            const result = await response.json();

            const img = document.createElement("img");
            img.src = result.imageUrl;
            img.alt = "Merch product photo";
            img.loading = "lazy";
            img.style.width = "120px";
            img.style.height = "120px";
            img.style.objectFit = "contain";

            photoContainer.appendChild(img);

        } catch (error) {
            console.error("Admin merch photo error:", error);
        }
    }
}

    } catch (error) {
        console.error("Pending merch error:", error);

        container.innerHTML = `
            <p class="submission-text">
                ERROR LOADING PENDING MERCH
            </p>
        `;
    }
}


async function reviewMerch(id, action) {
    if (action !== "approve" && action !== "reject") return;

    const confirmed = confirm(
        action === "approve"
            ? "Approve this merch product?"
            : "Reject this merch product?"
    );

    if (!confirmed) return;

    try {
        const response = await fetch("/api/admin-status", {
            method: "POST",
            credentials: "same-origin",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ id, action })
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.error || "Merch review failed");
        }

        alert(
            action === "approve"
                ? "☠ MERCH APPROVED ☠"
                : "☠ MERCH REJECTED ☠"
        );

        await loadPendingMerch();

    } catch (error) {
        console.error("Merch review error:", error);
        alert("Failed to review merch: " + error.message);
    }
}

/* ==========================================================
   OSSVARIUM ADMIN TABS & SALES / PAYOUTS MANAGEMENT
   ========================================================== */

function switchAdminTab(tabName) {
    const tabs = ["judgement", "sales", "users", "transfers", "radio", "newsletter"];
    tabs.forEach(t => {
        const pane = document.getElementById("tab" + t.charAt(0).toUpperCase() + t.slice(1));
        const btn = document.getElementById("tabBtn" + t.charAt(0).toUpperCase() + t.slice(1));
        if (pane) {
            pane.style.display = (t === tabName) ? "block" : "none";
        }
        if (btn) {
            if (t === tabName) {
                btn.style.background = "#792020";
                btn.style.color = "#ffffff";
                btn.style.borderColor = "#c62828";
            } else {
                btn.style.background = "#200b0b";
                btn.style.color = "#e5b9b9";
                btn.style.borderColor = "#592020";
            }
        }
    });

    if (tabName === "sales" || tabName === "users") {
        loadSalesOverview();
    }

    if (tabName === "transfers") {
        loadTransferCandidates();
    }

    if (tabName === "newsletter") {
        loadNewsletterOverview();
    }

    if (tabName === "radio") {
        loadRadioOverview();
    }
}

let cachedSalesData = null;

async function loadSalesOverview() {
    try {
        const response = await fetch("/api/admin-status?action=sales-overview", {
            credentials: "same-origin"
        });

        if (!response.ok) {
            throw new Error("Failed to load sales data: HTTP " + response.status);
        }

        const data = await response.json();
        if (!data || !data.success) {
            throw new Error(data.error || "Sales overview query failed");
        }

        cachedSalesData = data;
        renderSalesOverview(data);

    } catch (err) {
        console.error("OSSVARIUM loadSalesOverview error:", err);
        const artistContainer = document.getElementById("artistBreakdownContainer");
        if (artistContainer) {
            artistContainer.innerHTML = `<p style="color:#c62828; text-align:center; padding:20px;">⚠️ Failed to load sales ledger: ${escapeHtml(err.message)}</p>`;
        }
    }
}

function renderSalesOverview(data) {
    const ov = data.overview || {};

        const statPaidOut = document.getElementById("statPaidOutPi");
    const statOwedBalance = document.getElementById("statOwedBalancePi");
    if (statPaidOut) statPaidOut.textContent = (ov.totalPaidOutPi ?? 0).toFixed(4) + " π";
    if (statOwedBalance) statOwedBalance.textContent = (ov.totalOwedBalancePi ?? 0).toFixed(4) + " π";

    // Band Breakdown & Payouts
    renderBandBreakdown(data.bandBreakdown || []);

    // Payouts History
    renderPayoutHistory(data.payoutHistory || []);


    // 1. Stat cards
    const statGross = document.getElementById("statGrossPi");
    const statArtistShare = document.getElementById("statArtistSharePi");
    const statFee = document.getElementById("statFeePi");
    const statOrders = document.getElementById("statOrdersCount");
    const statBreakdown = document.getElementById("statBreakdown");

    if (statGross) statGross.textContent = (ov.grossPi ?? 0).toFixed(4) + " π";
    if (statArtistShare) statArtistShare.textContent = (ov.artistSharePi ?? 0).toFixed(4) + " π";
    if (statFee) statFee.textContent = (ov.ossvariumFeePi ?? 0).toFixed(4) + " π";
    if (statOrders) {
        const totalCount = (ov.countPurchases || 0) + (ov.countSupports || 0) + (ov.countMerchOrders || 0);
        statOrders.textContent = `${totalCount} total transactions`;
    }
    if (statBreakdown) {
        statBreakdown.innerHTML = `
            <div>🎵 <b>Tracks:</b> ${ov.countTracks || 0}</div>
            <div>📀 <b>Full Releases:</b> ${ov.countFullReleases || 0}</div>
            <div>🤝 <b>Direct Tips:</b> ${ov.countSupports || 0}</div>
            ${ov.countMerchOrders ? `<div>👕 <b>Merch Orders:</b> ${ov.countMerchOrders}</div>` : ""}
        `;
    }

    // 2. Artist Royalties Table
    const artistContainer = document.getElementById("artistBreakdownContainer");
    if (artistContainer) {
        const list = data.artistBreakdown || [];
        if (list.length === 0) {
            artistContainer.innerHTML = `<p style="text-align:center; color:#888; padding:20px;">No relics or artists recorded in the database.</p>`;
        } else {
            artistContainer.innerHTML = `
                <table style="width:100%; border-collapse:collapse; background:#0d0606; border:1px solid #592020; border-radius:6px; font-size:13px; color:#e5d5d5;">
                    <thead>
                        <tr style="background:#200b0b; color:#e5b9b9; font-family:'Cinzel',serif;">
                            <th style="padding:10px; border-bottom:1px solid #592020; text-align:left;">ARTIST / BAND</th>
                            <th style="padding:10px; border-bottom:1px solid #592020; text-align:left;">RELEASE</th>
                            <th style="padding:10px; border-bottom:1px solid #592020; text-align:right;">GROSS (π)</th>
                            <th style="padding:10px; border-bottom:1px solid #592020; text-align:right; color:#4caf50;">ARTIST OWED (90%)</th>
                            <th style="padding:10px; border-bottom:1px solid #592020; text-align:right; color:#c62828;">VAULT (10%)</th>
                            <th style="padding:10px; border-bottom:1px solid #592020; text-align:center;">SALES / TIPS</th>
                            <th style="padding:10px; border-bottom:1px solid #592020; text-align:left;">CREATOR INFO</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${list.map(item => `
                            <tr style="border-bottom:1px solid #220b0b;">
                                <td style="padding:10px; font-weight:bold; color:#fff;">${escapeHtml(item.artist)}</td>
                                <td style="padding:10px; color:#ccc;">${escapeHtml(item.releaseTitle)} <small style="color:#777;">(${escapeHtml(item.relicId)})</small></td>
                                <td style="padding:10px; text-align:right; font-weight:bold; color:#d4af37;">${Number(item.grossPi || 0).toFixed(4)} π</td>
                                <td style="padding:10px; text-align:right; font-weight:bold; color:#4caf50;">${Number(item.artistSharePi || 0).toFixed(4)} π</td>
                                <td style="padding:10px; text-align:right; color:#e57373;">${Number(item.ossvariumFeePi || 0).toFixed(4)} π</td>
                                <td style="padding:10px; text-align:center;">
                                    ${item.purchasesCount || 0} sales | ${item.supportsCount || 0} tips
                                </td>
                                <td style="padding:10px; font-size:11px;">
                                    ${item.creatorPiUid ? `<span style="color:#81c784;">UID: ${escapeHtml(item.creatorPiUid.slice(0, 12))}...</span><br>` : `<span style="color:#e57373;">No Pi UID</span><br>`}
                                    ${item.contactEmail ? `<span style="color:#aaa;">✉ ${escapeHtml(item.contactEmail)}</span>` : ""}
                                </td>
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            `;
        }
    }

    // 3. Recent Transactions Ledger
    const txContainer = document.getElementById("recentTransactionsContainer");
    if (txContainer) {
        const txList = data.recentTransactions || [];
        if (txList.length === 0) {
            txContainer.innerHTML = `<p style="text-align:center; color:#888; padding:20px;">No purchases or tips recorded yet.</p>`;
        } else {
            txContainer.innerHTML = `
                <table style="width:100%; border-collapse:collapse; background:#0d0606; border:1px solid #592020; border-radius:6px; font-size:12px; color:#e5d5d5;">
                    <thead>
                        <tr style="background:#200b0b; color:#e5b9b9; font-family:'Cinzel',serif;">
                            <th style="padding:10px; border-bottom:1px solid #592020; text-align:left;">DATE</th>
                            <th style="padding:10px; border-bottom:1px solid #592020; text-align:left;">TYPE</th>
                            <th style="padding:10px; border-bottom:1px solid #592020; text-align:left;">ITEM / TRACK</th>
                            <th style="padding:10px; border-bottom:1px solid #592020; text-align:left;">ARTIST</th>
                            <th style="padding:10px; border-bottom:1px solid #592020; text-align:left;">BUYER UID</th>
                            <th style="padding:10px; border-bottom:1px solid #592020; text-align:right;">AMOUNT (π)</th>
                            <th style="padding:10px; border-bottom:1px solid #592020; text-align:right; color:#4caf50;">ARTIST (90%)</th>
                            <th style="padding:10px; border-bottom:1px solid #592020; text-align:left;">TXID</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${txList.map(tx => {
                            const dateStr = tx.created_at ? new Date(tx.created_at).toLocaleString() : "--";
                            let typeBadge = "";
                            if (tx.type === "support") {
                                typeBadge = `<span style="background:#311b92; color:#b39ddb; padding:2px 6px; border-radius:4px; font-size:10px;">TIP</span>`;
                            } else if (tx.track_title === "__FULL_RELEASE__") {
                                typeBadge = `<span style="background:#1b5e20; color:#a5d6a7; padding:2px 6px; border-radius:4px; font-size:10px;">FULL RELEASE</span>`;
                            } else {
                                typeBadge = `<span style="background:#263238; color:#cfd8dc; padding:2px 6px; border-radius:4px; font-size:10px;">TRACK</span>`;
                            }

                            return `
                                <tr style="border-bottom:1px solid #1a0808;">
                                    <td style="padding:8px 10px; color:#aaa; white-space:nowrap;">${escapeHtml(dateStr)}</td>
                                    <td style="padding:8px 10px;">${typeBadge}</td>
                                    <td style="padding:8px 10px; font-weight:bold; color:#fff;">${escapeHtml(tx.track_title === "__FULL_RELEASE__" ? (tx.release_title || "Full Release") : (tx.track_title || "--"))}</td>
                                    <td style="padding:8px 10px; color:#ccc;">${escapeHtml(tx.artist || "--")}</td>
                                    <td style="padding:8px 10px; font-family:monospace; font-size:11px; color:#90caf9;">${escapeHtml((tx.buyer_uid || "").slice(0, 16))}...</td>
                                    <td style="padding:8px 10px; text-align:right; font-weight:bold; color:#d4af37;">${Number(tx.amount_pi || 0).toFixed(4)} π</td>
                                    <td style="padding:8px 10px; text-align:right; font-weight:bold; color:#4caf50;">${Number(tx.artist_share_pi || 0).toFixed(4)} π</td>
                                    <td style="padding:8px 10px; font-family:monospace; font-size:11px; color:#aaa;" title="${escapeHtml(tx.txid || '')}">
                                        ${tx.txid ? `<a href="https://minepi.com/blockexplorer/tx/${encodeURIComponent(tx.txid)}" target="_blank" style="color:#ce93d8; text-decoration:none;">${escapeHtml(tx.txid.slice(0, 8))}...</a>` : "--"}
                                    </td>
                                </tr>
                            `;
                        }).join("")}
                    </tbody>
                </table>
            `;
        }
    }

    // 4. Pioneer Logins Table
    const pioneerContainer = document.getElementById("pioneerLoginsContainer");
    if (pioneerContainer) {
        const pList = data.pioneerLogins || [];
        if (pList.length === 0) {
            pioneerContainer.innerHTML = `<p style="text-align:center; color:#888; padding:20px;">No authenticated pioneers logged yet. Activity will appear as users authenticate and sync their collection.</p>`;
        } else {
            pioneerContainer.innerHTML = `
                <table style="width:100%; border-collapse:collapse; background:#0d0606; border:1px solid #592020; border-radius:6px; font-size:12px; color:#e5d5d5;">
                    <thead>
                        <tr style="background:#200b0b; color:#e5b9b9; font-family:'Cinzel',serif;">
                            <th style="padding:10px; border-bottom:1px solid #592020; text-align:left;">PIONEER USERNAME</th>
                            <th style="padding:10px; border-bottom:1px solid #592020; text-align:left;">PI UID</th>
                            <th style="padding:10px; border-bottom:1px solid #592020; text-align:left;">LAST SEEN</th>
                            <th style="padding:10px; border-bottom:1px solid #592020; text-align:center;">LOGIN SESSIONS</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${pList.map(p => `
                            <tr style="border-bottom:1px solid #1a0808;">
                                <td style="padding:8px 10px; font-weight:bold; color:#81c784;">@${escapeHtml(p.username || "Pioneer")}</td>
                                <td style="padding:8px 10px; font-family:monospace; font-size:11px; color:#aaa;">${escapeHtml(p.pi_uid)}</td>
                                <td style="padding:8px 10px; color:#ccc;">${p.last_seen_at ? new Date(p.last_seen_at).toLocaleString() : "--"}</td>
                                <td style="padding:8px 10px; text-align:center; font-weight:bold; color:#d4af37;">${p.login_count || 1}</td>
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            `;
        }
    }

    // 5. Verified Buyers Table
    const buyersContainer = document.getElementById("knownBuyersContainer");
    if (buyersContainer) {
        const bList = data.knownBuyers || [];
        if (bList.length === 0) {
            buyersContainer.innerHTML = `<p style="text-align:center; color:#888; padding:20px;">No purchases recorded yet.</p>`;
        } else {
            buyersContainer.innerHTML = `
                <table style="width:100%; border-collapse:collapse; background:#0d0606; border:1px solid #592020; border-radius:6px; font-size:12px; color:#e5d5d5;">
                    <thead>
                        <tr style="background:#200b0b; color:#e5b9b9; font-family:'Cinzel',serif;">
                            <th style="padding:10px; border-bottom:1px solid #592020; text-align:left;">BUYER PI UID</th>
                            <th style="padding:10px; border-bottom:1px solid #592020; text-align:center;">PURCHASES COUNT</th>
                            <th style="padding:10px; border-bottom:1px solid #592020; text-align:right;">TOTAL SPENT (π)</th>
                            <th style="padding:10px; border-bottom:1px solid #592020; text-align:left;">LAST ORDER</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${bList.map(b => `
                            <tr style="border-bottom:1px solid #1a0808;">
                                <td style="padding:8px 10px; font-family:monospace; font-size:11px; color:#90caf9;">${escapeHtml(b.user_uid)}</td>
                                <td style="padding:8px 10px; text-align:center; font-weight:bold; color:#fff;">${b.orders_count || 1}</td>
                                <td style="padding:8px 10px; text-align:right; font-weight:bold; color:#d4af37;">${Number(b.total_spent_pi || 0).toFixed(4)} π</td>
                                <td style="padding:8px 10px; color:#ccc;">${b.last_order_at ? new Date(b.last_order_at).toLocaleString() : "--"}</td>
                            </tr>
                        `).join("")}
                    </tbody>
                </table>
            `;
        }
    }
}

/* ==========================================================
   OSSVARIUM BAND BALANCES & PAYOUT MODAL HANDLERS
   ========================================================== */

function renderBandBreakdown(bands) {
    const container = document.getElementById("bandBreakdownContainer");
    if (!container) return;

    if (!bands || bands.length === 0) {
        container.innerHTML = `<p style="text-align:center; color:#888; padding:20px;">No bands or artists recorded in the database.</p>`;
        return;
    }

    container.innerHTML = `
        <table style="width:100%; border-collapse:collapse; background:#0d0606; border:1px solid #592020; border-radius:6px; font-size:13px; color:#e5d5d5;">
            <thead>
                <tr style="background:#200b0b; color:#e5b9b9; font-family:'Cinzel',serif;">
                    <th style="padding:10px; border-bottom:1px solid #592020; text-align:left;">ARTIST / BAND</th>
                    <th style="padding:10px; border-bottom:1px solid #592020; text-align:left;">RELEASES</th>
                    <th style="padding:10px; border-bottom:1px solid #592020; text-align:right;">LIFETIME 90% (π)</th>
                    <th style="padding:10px; border-bottom:1px solid #592020; text-align:right; color:#81d4fa;">PAID OUT (π)</th>
                    <th style="padding:10px; border-bottom:1px solid #592020; text-align:right; color:#4caf50;">OWED NOW (π)</th>
                    <th style="padding:10px; border-bottom:1px solid #592020; text-align:center;">STATUS</th>
                    <th style="padding:10px; border-bottom:1px solid #592020; text-align:center;">ACTION</th>
                </tr>
            </thead>
            <tbody>
                ${bands.map(b => {
                    const isPaidUp = (b.owedBalancePi || 0) <= 0.00001;
                    const releasesText = b.releases && b.releases.length > 0
                        ? b.releases.map(r => `${escapeHtml(r.releaseTitle)} <small style="color:#777;">(${escapeHtml(r.relicId)})</small>`).join("<br>")
                        : "<span style='color:#777;'>No releases</span>";

                    const statusBadge = isPaidUp
                        ? `<span style="background:#1b5e20; color:#a5d6a7; padding:3px 8px; border-radius:4px; font-size:11px; font-weight:bold;">PAID UP ✓</span>`
                        : `<span style="background:#4a1212; border:1px solid #c62828; color:#ff8a80; padding:3px 8px; border-radius:4px; font-size:11px; font-weight:bold;">PENDING</span>`;

                    const owedDisplay = isPaidUp
                        ? `<span style="color:#888;">0.0000 π</span>`
                        : `<span style="color:#4caf50; font-weight:bold; font-size:15px; text-shadow:0 0 10px rgba(76,175,80,0.35);">${Number(b.owedBalancePi).toFixed(4)} π</span>`;

                    const artistNameSafe = escapeHtml(b.artist);
                    const creatorUidSafe = escapeHtml(b.creatorPiUid || "");

                    return `
                        <tr style="border-bottom:1px solid #220b0b;">
                            <td style="padding:10px; font-weight:bold; color:#fff;">
                                ${artistNameSafe}
                                ${b.creatorPiUid ? `<br><small style="color:#81c784; font-weight:normal; font-family:monospace;">UID: ${escapeHtml(b.creatorPiUid.slice(0, 14))}...</small>` : (b.contactEmail ? `<br><small style="color:#aaa; font-weight:normal;">✉ ${escapeHtml(b.contactEmail)}</small>` : '')}
                            </td>
                            <td style="padding:10px; font-size:12px; color:#ccc;">${releasesText}</td>
                            <td style="padding:10px; text-align:right; font-weight:bold; color:#d4af37;">${Number(b.lifetimeEarnedPi || 0).toFixed(4)} π</td>
                            <td style="padding:10px; text-align:right; color:#81d4fa;">${Number(b.paidOutPi || 0).toFixed(4)} π</td>
                            <td style="padding:10px; text-align:right;">${owedDisplay}</td>
                            <td style="padding:10px; text-align:center;">${statusBadge}</td>
                            <td style="padding:10px; text-align:center;">
                                <button type="button" class="submit-btn" onclick="openPayoutModal('${artistNameSafe.replace(/'/g, "\\'")}', ${Number(b.owedBalancePi || 0)}, '${creatorUidSafe.replace(/'/g, "\\'")}')" style="padding:6px 14px; font-size:11px; background:${isPaidUp ? '#200b0b' : '#2e7d32'}; border-color:${isPaidUp ? '#592020' : '#4caf50'}; color:${isPaidUp ? '#aaa' : '#fff'}; cursor:pointer;">
                                    💸 PAYOUT
                                </button>
                            </td>
                        </tr>
                    `;
                }).join("")}
            </tbody>
        </table>
    `;
}

function renderPayoutHistory(payouts) {
    const container = document.getElementById("payoutHistoryContainer");
    if (!container) return;

    if (!payouts || payouts.length === 0) {
        container.innerHTML = `<p style="text-align:center; color:#888; padding:20px;">No artist payouts recorded yet. Click <b>PAYOUT</b> in the table above to log a payment.</p>`;
        return;
    }

    container.innerHTML = `
        <table style="width:100%; border-collapse:collapse; background:#0d0606; border:1px solid #592020; border-radius:6px; font-size:12px; color:#e5d5d5;">
            <thead>
                <tr style="background:#200b0b; color:#e5b9b9; font-family:'Cinzel',serif;">
                    <th style="padding:10px; border-bottom:1px solid #592020; text-align:left;">DATE</th>
                    <th style="padding:10px; border-bottom:1px solid #592020; text-align:left;">ARTIST / BAND</th>
                    <th style="padding:10px; border-bottom:1px solid #592020; text-align:right; color:#4caf50;">AMOUNT (π)</th>
                    <th style="padding:10px; border-bottom:1px solid #592020; text-align:center;">METHOD</th>
                    <th style="padding:10px; border-bottom:1px solid #592020; text-align:left;">TXID / REF</th>
                    <th style="padding:10px; border-bottom:1px solid #592020; text-align:left;">NOTES</th>
                    <th style="padding:10px; border-bottom:1px solid #592020; text-align:center;">ACTION</th>
                </tr>
            </thead>
            <tbody>
                ${payouts.map(p => {
                    const dateStr = p.created_at ? new Date(p.created_at).toLocaleString() : "--";
                    const txLink = p.txid
                        ? `<a href="https://minepi.com/blockexplorer/tx/${encodeURIComponent(p.txid)}" target="_blank" style="color:#ce93d8; text-decoration:none; font-family:monospace;">${escapeHtml(p.txid.slice(0, 10))}... ↗</a>`
                        : `<span style="color:#666;">--</span>`;

                    const artistSafe = escapeHtml(p.artist || "Unknown");

                    return `
                        <tr style="border-bottom:1px solid #1a0808;">
                            <td style="padding:8px 10px; color:#aaa; white-space:nowrap;">${escapeHtml(dateStr)}</td>
                            <td style="padding:8px 10px; font-weight:bold; color:#fff;">${artistSafe}</td>
                            <td style="padding:8px 10px; text-align:right; font-weight:bold; color:#4caf50;">${Number(p.amount_pi || 0).toFixed(4)} π</td>
                            <td style="padding:8px 10px; text-align:center;">
                                <span style="background:#263238; color:#cfd8dc; padding:2px 6px; border-radius:4px; font-size:10px;">${escapeHtml((p.payout_method || 'pi').toUpperCase())}</span>
                            </td>
                            <td style="padding:8px 10px;">${txLink}</td>
                            <td style="padding:8px 10px; color:#ccc; font-size:11px;">${escapeHtml(p.notes || "--")}</td>
                            <td style="padding:8px 10px; text-align:center;">
                                <button type="button" onclick="deletePayoutRecord(${p.id}, '${artistSafe.replace(/'/g, "\\'")}', ${Number(p.amount_pi || 0)})" style="background:#3e1212; border:1px solid #792020; color:#ff8a80; padding:3px 8px; border-radius:4px; font-size:10px; cursor:pointer;">
                                    ❌ Undo
                                </button>
                            </td>
                        </tr>
                    `;
                }).join("")}
            </tbody>
        </table>
    `;
}

let currentPayoutOwed = 0;
let currentPayoutArtist = "";
let currentPayoutCreatorUid = "";

function openPayoutModal(artist, owedAmount, creatorPiUid) {
    currentPayoutArtist = artist;
    currentPayoutOwed = Math.max(0, Number(owedAmount || 0));
    currentPayoutCreatorUid = creatorPiUid || "";

    const modal = document.getElementById("payoutModal");
    const artistInput = document.getElementById("payoutArtistInput");
    const owedDisplay = document.getElementById("payoutOwedDisplay");
    const amountInput = document.getElementById("payoutAmountInput");
    const uidNote = document.getElementById("payoutCreatorUidNote");
    const txidInput = document.getElementById("payoutTxidInput");
    const notesInput = document.getElementById("payoutNotesInput");

    if (artistInput) artistInput.value = artist;
    if (owedDisplay) owedDisplay.textContent = currentPayoutOwed.toFixed(4) + " π";
    if (amountInput) {
        amountInput.value = currentPayoutOwed > 0 ? currentPayoutOwed.toFixed(4) : "0.5000";
    }
    if (uidNote) {
        uidNote.textContent = creatorPiUid ? `Linked Pi UID: ${creatorPiUid}` : "No Pi UID linked (Guest / Manual payout)";
    }
    if (txidInput) txidInput.value = "";
    if (notesInput) notesInput.value = "";

    if (modal) {
        modal.style.display = "flex";
    }
}

function fillFullPayoutAmount() {
    const amountInput = document.getElementById("payoutAmountInput");
    if (amountInput && currentPayoutOwed > 0) {
        amountInput.value = currentPayoutOwed.toFixed(4);
    }
}

function closePayoutModal() {
    const modal = document.getElementById("payoutModal");
    if (modal) {
        modal.style.display = "none";
    }
}

async function submitPayoutRecord() {
    const amountInput = document.getElementById("payoutAmountInput");
    const methodSelect = document.getElementById("payoutMethodSelect");
    const txidInput = document.getElementById("payoutTxidInput");
    const notesInput = document.getElementById("payoutNotesInput");
    const submitBtn = document.getElementById("submitPayoutBtn");

    const amount = Number(amountInput?.value);
    if (!Number.isFinite(amount) || amount <= 0) {
        alert("Please enter a valid positive payout amount.");
        return;
    }

    const payload = {
        action: "record-payout",
        artist: currentPayoutArtist,
        amount_pi: amount,
        payout_method: methodSelect?.value || "pi",
        txid: txidInput?.value?.trim() || null,
        notes: notesInput?.value?.trim() || null,
        creator_pi_uid: currentPayoutCreatorUid || null
    };

    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = "RECORDING...";
    }

    try {
        const response = await fetch("/api/admin-status?action=record-payout", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify(payload)
        });

        const data = await response.json();
        if (!response.ok || !data.success) {
            throw new Error(data.error || "Failed to record payout");
        }

        alert(`✅ Payout of ${amount.toFixed(4)} π recorded for ${currentPayoutArtist}!\nOwed balance has been updated.`);
        closePayoutModal();
        await loadSalesOverview();

    } catch (err) {
        console.error("submitPayoutRecord error:", err);
        alert("⚠️ Failed to record payout: " + err.message);
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = "☠ CONFIRM PAYOUT ☠";
        }
    }
}

async function deletePayoutRecord(payoutId, artist, amount) {
    if (!confirm(`Are you sure you want to undo/delete this payout of ${Number(amount).toFixed(4)} π to ${artist}?\n\nThe amount will be restored to their owed balance.`)) {
        return;
    }

    try {
        const response = await fetch("/api/admin-status?action=delete-payout", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({ action: "delete-payout", payoutId })
        });

        const data = await response.json();
        if (!response.ok || !data.success) {
            throw new Error(data.error || "Failed to delete payout record");
        }

        alert(`✅ Payout record undone. Balance restored for ${artist}.`);
        await loadSalesOverview();

    } catch (err) {
        console.error("deletePayoutRecord error:", err);
        alert("⚠️ Failed to undo payout: " + err.message);
    }
}


// ===== RELIC TRANSFER TO ARTIST =====
let pendingTransfer = null;

async function loadTransferCandidates() {
    const select = document.getElementById("transferRelicSelect");
    const logBox = document.getElementById("transferLogContainer");
    try {
        const response = await fetch("/api/admin-status?action=transfer-candidates", {
            credentials: "same-origin"
        });
        const data = await response.json();
        if (!response.ok || !data.success) {
            throw new Error(data.error || "Failed to load relics");
        }

        select.innerHTML = '<option value="">— Select relic —</option>' +
            data.relics.map(r =>
                `<option value="${escapeHtml(r.relic_id)}">${escapeHtml(r.relic_id)} · ${escapeHtml(r.artist)} — ${escapeHtml(r.release_title)} (${escapeHtml(r.contact_email || "no email")})</option>`
            ).join("");

        if (!data.transfers.length) {
            logBox.innerHTML = '<p style="text-align:center; color:#888; padding:20px;">No transfers yet.</p>';
        } else {
            logBox.innerHTML = `
                <table style="width:100%; border-collapse:collapse; font-size:12px; color:#e5d5d5;">
                    <thead><tr style="color:#a58a7f; text-align:left;">
                        <th style="padding:6px;">DATE</th><th style="padding:6px;">RELIC</th>
                        <th style="padding:6px;">FROM</th><th style="padding:6px;">TO</th>
                        <th style="padding:6px;">PROFILE</th>
                    </tr></thead>
                    <tbody>${data.transfers.map(t => `
                        <tr style="border-top:1px solid #331515;">
                            <td style="padding:6px;">${escapeHtml(new Date(t.created_at).toLocaleString())}</td>
                            <td style="padding:6px;">${escapeHtml(t.relic_id)} · ${escapeHtml(t.artist)} — ${escapeHtml(t.release_title)}</td>
                            <td style="padding:6px;">${escapeHtml(t.from_email || "—")}</td>
                            <td style="padding:6px;">${escapeHtml(t.to_email)}</td>
                            <td style="padding:6px;">${t.profile_moved ? "moved" : "—"}</td>
                        </tr>`).join("")}
                    </tbody>
                </table>`;
        }
    } catch (err) {
        console.error("loadTransferCandidates error:", err);
        select.innerHTML = '<option value="">Could not load relics</option>';
        logBox.innerHTML = `<p style="text-align:center; color:#c62828; padding:20px;">${escapeHtml(err.message)}</p>`;
    }
}

async function checkRelicTransfer() {
    const relicId = document.getElementById("transferRelicSelect").value;
    const email = document.getElementById("transferEmailInput").value.trim();
    const box = document.getElementById("transferSummary");
    pendingTransfer = null;

    if (!relicId || !email) {
        alert("Select a relic and enter the artist email.");
        return;
    }

    box.style.display = "block";
    box.innerHTML = "Checking account...";

    try {
        const response = await fetch(
            "/api/admin-status?action=transfer-lookup&relicId=" +
            encodeURIComponent(relicId) + "&email=" + encodeURIComponent(email),
            { credentials: "same-origin" }
        );
        const data = await response.json();
        if (!response.ok || !data.success) {
            throw new Error(data.error || "Check failed");
        }

        const s = data.summary;
        pendingTransfer = { relicId: s.relicId, email: s.toEmail };

        box.innerHTML = `
            <div><b>RELIC:</b> ${escapeHtml(s.relicId)} · ${escapeHtml(s.artist)} — ${escapeHtml(s.releaseTitle)}</div>
            <div><b>FROM:</b> ${escapeHtml(s.fromEmail || "—")}${s.fromHasPi ? " (+ Pi account)" : ""}</div>
            <div><b>TO:</b> ${escapeHtml(s.toEmail)}${s.toArtistName ? " · " + escapeHtml(s.toArtistName) : ""}${s.toHasPi ? " (+ Pi linked)" : ""}</div>
            <div><b>EXISTING SALES:</b> ${Number(s.existingSales) || 0}${s.existingSales ? " — their history will show in the new owner's My Relics" : ""}</div>
            <div><b>PROFILE:</b> ${escapeHtml(s.profileNote)}</div>
            <div style="text-align:center; margin-top:14px;">
                <button type="button" class="submit-btn" id="transferConfirmBtn" onclick="confirmRelicTransfer()" style="padding:9px 20px; font-size:12px; background:#792020; border-color:#c62828;">
                    ☠ CONFIRM TRANSFER ☠
                </button>
            </div>`;
    } catch (err) {
        box.innerHTML = `<span style="color:#ff8a80;">⚠️ ${escapeHtml(err.message)}</span>`;
    }
}

async function confirmRelicTransfer() {
    if (!pendingTransfer) return;
    const { relicId, email } = pendingTransfer;

    if (!confirm(`Transfer ${relicId} to ${email}?\n\nThe new owner will manage it from My Relics.`)) {
        return;
    }

    const btn = document.getElementById("transferConfirmBtn");
    if (btn) {
        btn.disabled = true;
        btn.textContent = "TRANSFERRING...";
    }

    try {
        const response = await fetch("/api/admin-status?action=transfer-relic", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({ relicId, email, confirm: true })
        });
        const data = await response.json();
        if (!response.ok || !data.success) {
            throw new Error(data.error || "Transfer failed");
        }

        alert(`✅ ${relicId} now belongs to ${email}.`);
        pendingTransfer = null;
        document.getElementById("transferSummary").style.display = "none";
        document.getElementById("transferEmailInput").value = "";
        await loadTransferCandidates();
    } catch (err) {
        alert("⚠️ Transfer failed: " + err.message);
        if (btn) {
            btn.disabled = false;
            btn.textContent = "☠ CONFIRM TRANSFER ☠";
        }
    }
}

/* ==========================================================
   📻 RADIO SHOWS (hosts & episodes)
   ========================================================== */

let radioAdminAudio = null;

function radioStatusBadge(status) {
    const colors = {
        published: "#2e7d32", pending: "#c5a059", hidden: "#8b1e1e",
        rejected: "#8b1e1e", approved: "#2e7d32", suspended: "#8b1e1e"
    };
    const c = colors[status] || "#555";
    return `<span style="display:inline-block; border:1px solid ${c}; color:#fff; font-size:10px; letter-spacing:1px; padding:2px 7px; border-radius:3px;">${escapeHtml(String(status || "").toUpperCase())}</span>`;
}

function radioBtn(label, onclick, color) {
    return `<button type="button" onclick="${onclick}" style="background:${color || "#200b0b"}; border:1px solid #592020; color:#fff; font-size:11px; padding:5px 10px; border-radius:4px; cursor:pointer; margin:2px;">${label}</button>`;
}

function radioEpisodeMedia(ep) {
    const parts = [];
    if (ep.media_type === "youtube" && /^[A-Za-z0-9_-]{11}$/.test(ep.youtube_id || "")) {
        parts.push(`<a href="https://www.youtube.com/watch?v=${escapeHtml(ep.youtube_id)}" target="_blank" rel="noopener noreferrer" style="color:#d4af37;">▶ YouTube</a>`);
    }
    if (ep.audio_key) {
        const mb = ep.audio_size ? ` (${(Number(ep.audio_size) / 1048576).toFixed(1)} MB)` : "";
        parts.push(`<button type="button" onclick="previewRadioEpisode(this, ${Number(ep.id)})" style="background:#200b0b; border:1px solid #592020; color:#d4af37; font-size:11px; padding:4px 9px; border-radius:4px; cursor:pointer;">▶ MP3${mb}</button>`);
    }
    return parts.length ? parts.join('<div style="height:4px;"></div>') : "—";
}

function radioEpisodeRow(ep, withActions) {
    const bands = Array.isArray(ep.bands) && ep.bands.length ? ep.bands.map(escapeHtml).join(", ") : "—";
    const actions = [];
    if (ep.status !== "published") actions.push(radioBtn("✔ PUBLISH", `updateRadioEpisode(${Number(ep.id)}, 'publish')`, "#2e7d32"));
    if (ep.status === "published") actions.push(radioBtn("🚫 HIDE", `updateRadioEpisode(${Number(ep.id)}, 'hide')`, "#792020"));
    if (ep.status === "pending") actions.push(radioBtn("✖ REJECT", `updateRadioEpisode(${Number(ep.id)}, 'reject')`, "#792020"));
    return `
        <tr style="border-top:1px solid #331515; vertical-align:top;">
            <td style="padding:6px;">${escapeHtml(new Date(ep.created_at).toLocaleString())}</td>
            <td style="padding:6px;"><strong>${escapeHtml(ep.title)}</strong>${ep.description ? `<div style="color:#999; font-size:11px; margin-top:3px; max-width:320px;">${escapeHtml(ep.description).slice(0, 300)}</div>` : ""}</td>
            <td style="padding:6px;">${escapeHtml(ep.host_name)}<div style="color:#888; font-size:11px;">${escapeHtml(ep.host_email)}</div></td>
            <td style="padding:6px;">${radioEpisodeMedia(ep)}</td>
            <td style="padding:6px;">${bands}</td>
            <td style="padding:6px;">${radioStatusBadge(ep.status)}</td>
            <td style="padding:6px; white-space:nowrap;">${withActions ? actions.join("") : ""}</td>
        </tr>`;
}

function radioEpisodeTable(episodes) {
    if (!episodes.length) {
        return '<p style="text-align:center; color:#888; padding:20px;">None.</p>';
    }
    return `
        <table style="width:100%; border-collapse:collapse; font-size:12px; color:#e5d5d5; text-align:left;">
            <thead><tr style="color:#a58a7f;">
                <th style="padding:6px;">SUBMITTED</th><th style="padding:6px;">EPISODE</th>
                <th style="padding:6px;">HOST</th><th style="padding:6px;">MEDIA</th>
                <th style="padding:6px;">BANDS</th><th style="padding:6px;">STATUS</th><th style="padding:6px;"></th>
            </tr></thead>
            <tbody>${episodes.map(ep => radioEpisodeRow(ep, true)).join("")}</tbody>
        </table>`;
}

async function loadRadioOverview() {
    const pendingBox = document.getElementById("radioPendingEpisodes");
    const hostsBox = document.getElementById("radioHostsContainer");
    const allBox = document.getElementById("radioAllEpisodes");
    try {
        const response = await fetch("/api/admin-status?action=radio-overview", { credentials: "same-origin" });
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.error || "Failed to load radio shows");

        const pending = data.episodes.filter(ep => ep.status === "pending");
        pendingBox.innerHTML = radioEpisodeTable(pending);
        allBox.innerHTML = radioEpisodeTable(data.episodes.filter(ep => ep.status !== "pending"));
        updateRadioPendingBadge(pending.length);

        if (!data.hosts.length) {
            hostsBox.innerHTML = '<p style="text-align:center; color:#888; padding:20px;">No hosts yet.</p>';
        } else {
            hostsBox.innerHTML = `
                <table style="width:100%; border-collapse:collapse; font-size:12px; color:#e5d5d5; text-align:left;">
                    <thead><tr style="color:#a58a7f;">
                        <th style="padding:6px;">HOST</th><th style="padding:6px;">SHOW</th>
                        <th style="padding:6px;">DEMO</th><th style="padding:6px;">EPISODES</th>
                        <th style="padding:6px;">STATUS</th><th style="padding:6px;">TRUSTED</th><th style="padding:6px;"></th>
                    </tr></thead>
                    <tbody>${data.hosts.map(h => {
                        const demo = safeExternalUrl(h.demo_url);
                        const actions = [];
                        if (h.status !== "approved") actions.push(radioBtn("✔ APPROVE", `updateRadioHost(${Number(h.id)}, {status:'approved'})`, "#2e7d32"));
                        if (h.status === "pending") actions.push(radioBtn("✖ REJECT", `updateRadioHost(${Number(h.id)}, {status:'rejected'})`, "#792020"));
                        if (h.status === "approved") actions.push(radioBtn("⛔ SUSPEND", `updateRadioHost(${Number(h.id)}, {status:'suspended'})`, "#792020"));
                        return `
                        <tr style="border-top:1px solid #331515; vertical-align:top;">
                            <td style="padding:6px;"><strong>${escapeHtml(h.host_name)}</strong><div style="color:#888; font-size:11px;">${escapeHtml(h.email)}</div>${h.pi_wallet ? `<div style="color:#888; font-size:10px; font-family:monospace;">${escapeHtml(h.pi_wallet)}</div>` : ""}</td>
                            <td style="padding:6px;">${escapeHtml(h.show_title || "—")}${h.genre ? `<div style="color:#888; font-size:11px;">${escapeHtml(h.genre)}</div>` : ""}</td>
                            <td style="padding:6px;">${demo ? `<a href="${demo}" target="_blank" rel="noopener noreferrer" style="color:#d4af37;">link ↗</a>` : "—"}</td>
                            <td style="padding:6px;">${Number(h.published_count)} live · ${Number(h.pending_count)} waiting</td>
                            <td style="padding:6px;">${radioStatusBadge(h.status)}</td>
                            <td style="padding:6px;">
                                <label style="display:flex; align-items:center; gap:6px; cursor:pointer;">
                                    <input type="checkbox" ${h.trusted ? "checked" : ""} onchange="updateRadioHost(${Number(h.id)}, {trusted:this.checked})"> ${h.trusted ? "ON" : "OFF"}
                                </label>
                            </td>
                            <td style="padding:6px; white-space:nowrap;">${actions.join("")}</td>
                        </tr>`;
                    }).join("")}</tbody>
                </table>`;
        }
    } catch (err) {
        console.error("loadRadioOverview error:", err);
        const html = `<p style="text-align:center; color:#c62828; padding:20px;">${escapeHtml(err.message)}</p>`;
        pendingBox.innerHTML = html;
        hostsBox.innerHTML = "";
        allBox.innerHTML = "";
    }
}

function updateRadioPendingBadge(count) {
    const badge = document.getElementById("radioPendingBadge");
    if (!badge) return;
    badge.textContent = String(count || 0);
    badge.style.display = count > 0 ? "inline-block" : "none";
}

async function radioAdminPost(action, payload) {
    const response = await fetch("/api/admin-status?action=" + action, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.success) throw new Error(data.error || "Action failed");
    return data;
}

async function updateRadioHost(hostId, changes) {
    try {
        await radioAdminPost("radio-host-update", Object.assign({ hostId }, changes));
    } catch (err) {
        alert(err.message);
    }
    loadRadioOverview();
}

async function updateRadioEpisode(episodeId, op) {
    if (op !== "publish" && !confirm(op === "hide" ? "Hide this episode from the Radio?" : "Reject this episode?")) return;
    try {
        await radioAdminPost("radio-episode-update", { episodeId, op });
    } catch (err) {
        alert(err.message);
    }
    loadRadioOverview();
}

async function addRadioHost() {
    const hostName = document.getElementById("radioAddName").value.trim();
    const email = document.getElementById("radioAddEmail").value.trim();
    const showTitle = document.getElementById("radioAddShow").value.trim();
    const trusted = document.getElementById("radioAddTrusted").checked;
    if (!hostName || !email) {
        alert("Host name and email are required.");
        return;
    }
    try {
        await radioAdminPost("radio-host-add", { hostName, email, showTitle, trusted });
        document.getElementById("radioAddName").value = "";
        document.getElementById("radioAddEmail").value = "";
        document.getElementById("radioAddShow").value = "";
        document.getElementById("radioAddTrusted").checked = false;
    } catch (err) {
        alert(err.message);
    }
    loadRadioOverview();
}

async function previewRadioEpisode(button, episodeId) {
    try {
        if (radioAdminAudio && radioAdminAudio.dataset.episodeId === String(episodeId) && !radioAdminAudio.paused) {
            radioAdminAudio.pause();
            return;
        }
        const response = await fetch("/api/admin-status?action=radio-episode-audio&id=" + episodeId, { credentials: "same-origin" });
        const data = await response.json();
        if (!response.ok || !data.audioUrl) throw new Error(data.error || "Audio unavailable");
        if (!radioAdminAudio) radioAdminAudio = new Audio();
        radioAdminAudio.pause();
        radioAdminAudio.dataset.episodeId = String(episodeId);
        radioAdminAudio.src = data.audioUrl;
        await radioAdminAudio.play();
    } catch (err) {
        alert(err.message);
    }
}

// ===== ✉ CRYPT LETTER (newsletter) =====
let newsletterCounts = { fan: 0, band: 0 };

function nlDate(v) {
    if (!v) return "—";
    const d = new Date(v);
    return isNaN(d) ? "—" : d.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function updateNewsletterCount() {
    const aud = document.getElementById("nlAudience")?.value || "all";
    const n = aud === "all" ? newsletterCounts.fan + newsletterCounts.band : (newsletterCounts[aud] || 0);
    const el = document.getElementById("nlSendCount");
    if (el) el.textContent = n;
    return n;
}

async function loadNewsletterOverview() {
    const statsBox = document.getElementById("nlStats");
    const campBox = document.getElementById("nlCampaigns");
    const subBox = document.getElementById("nlSubscribers");
    try {
        const response = await fetch("/api/admin-status?action=newsletter-overview", { credentials: "same-origin" });
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.error || "Failed to load newsletter");

        const c = { fan: { active: 0, pending: 0, unsubscribed: 0 }, band: { active: 0, pending: 0, unsubscribed: 0 } };
        (data.counts || []).forEach(r => {
            const role = r.role === "band" ? "band" : "fan";
            if (c[role][r.status] !== undefined) c[role][r.status] += r.n;
        });
        newsletterCounts = { fan: c.fan.active, band: c.band.active };
        updateNewsletterCount();

        const card = (label, value, color) => `
            <div style="border:1px solid #592020; border-radius:6px; padding:12px; background:#120808; text-align:center;">
                <div style="font-size:10px; letter-spacing:1px; color:#a58a7f;">${label}</div>
                <div style="font-family:'Cinzel',serif; font-size:22px; color:${color}; margin-top:6px;">${value}</div>
            </div>`;
        statsBox.innerHTML =
            card("🤘 FANS (CONFIRMED)", c.fan.active, "#d4af37") +
            card("☠ BANDS (CONFIRMED)", c.band.active, "#d4af37") +
            card("⏳ WAITING CONFIRM", c.fan.pending + c.band.pending, "#efb58c") +
            card("✖ UNSUBSCRIBED", c.fan.unsubscribed + c.band.unsubscribed, "#888");

        const camps = data.campaigns || [];
        campBox.innerHTML = !camps.length
            ? '<p style="text-align:center; color:#888; padding:20px;">No letters sent yet.</p>'
            : `<table style="width:100%; border-collapse:collapse; font-size:12px; color:#e5d5d5; text-align:left;">
                <thead><tr style="color:#a58a7f;"><th style="padding:6px;">DATE</th><th style="padding:6px;">SUBJECT</th><th style="padding:6px;">TO</th><th style="padding:6px;">SENT</th><th style="padding:6px;">FAILED</th></tr></thead>
                <tbody>${camps.map(k => `<tr style="border-top:1px solid #2a1212;">
                    <td style="padding:6px; white-space:nowrap;">${escapeHtml(nlDate(k.created_at))}</td>
                    <td style="padding:6px;">${escapeHtml(k.subject)}${k.error ? `<div style="color:#ef9a9a; font-size:11px;">${escapeHtml(k.error)}</div>` : ""}</td>
                    <td style="padding:6px;">${escapeHtml(k.audience === "all" ? "Everyone" : k.audience === "band" ? "Bands" : "Fans")}</td>
                    <td style="padding:6px; color:#8bc34a;">${Number(k.sent) || 0} / ${Number(k.recipients) || 0}</td>
                    <td style="padding:6px; color:${Number(k.failed) ? "#ef9a9a" : "#888"};">${Number(k.failed) || 0}</td>
                </tr>`).join("")}</tbody></table>`;

        const subs = data.subscribers || [];
        const statusColor = { active: "#8bc34a", pending: "#efb58c", unsubscribed: "#888" };
        subBox.innerHTML = !subs.length
            ? '<p style="text-align:center; color:#888; padding:20px;">No subscribers yet.</p>'
            : `<table style="width:100%; border-collapse:collapse; font-size:12px; color:#e5d5d5; text-align:left;">
                <thead><tr style="color:#a58a7f;"><th style="padding:6px;">EMAIL</th><th style="padding:6px;">TYPE</th><th style="padding:6px;">STATUS</th><th style="padding:6px;">FROM</th><th style="padding:6px;">JOINED</th><th style="padding:6px;"></th></tr></thead>
                <tbody>${subs.map(u => `<tr style="border-top:1px solid #2a1212;">
                    <td style="padding:6px; word-break:break-all;">${escapeHtml(u.email)}</td>
                    <td style="padding:6px;">${u.role === "band" ? "☠ BAND" : "🤘 FAN"}</td>
                    <td style="padding:6px; color:${statusColor[u.status] || "#ccc"};">${escapeHtml(String(u.status).toUpperCase())}</td>
                    <td style="padding:6px;">${escapeHtml(u.source || "—")}</td>
                    <td style="padding:6px; white-space:nowrap;">${escapeHtml(nlDate(u.created_at))}</td>
                    <td style="padding:6px;"><button type="button" onclick="removeNewsletterSubscriber(${Number(u.id)})" style="background:#200b0b; border:1px solid #592020; color:#ef9a9a; font-size:10px; padding:4px 8px; border-radius:4px; cursor:pointer;">DELETE</button></td>
                </tr>`).join("")}</tbody></table>`;
    } catch (error) {
        console.error(error);
        if (statsBox) statsBox.innerHTML = "";
        if (campBox) campBox.innerHTML = `<p style="text-align:center; color:#ef9a9a; padding:20px;">${escapeHtml(error.message)}</p>`;
        if (subBox) subBox.innerHTML = "";
    }
}

async function sendNewsletter(isTest) {
    const status = document.getElementById("nlStatus");
    const subject = document.getElementById("nlSubject").value.trim();
    const body = document.getElementById("nlBody").value.trim();
    const audience = document.getElementById("nlAudience").value;
    const testEmail = document.getElementById("nlTestEmail").value.trim();
    const setStatus = (t, ok) => { status.textContent = t; status.style.color = ok ? "#8bc34a" : "#ef9a9a"; };

    if (!subject || !body) return setStatus("Write a subject and a message first.", false);
    if (isTest && !testEmail) return setStatus("Enter your email for the test.", false);

    if (!isTest) {
        const n = updateNewsletterCount();
        if (!n) return setStatus("No confirmed subscribers in this audience yet.", false);
        const label = audience === "all" ? "everyone" : audience === "band" ? "bands" : "fans";
        if (!confirm(`Send "${subject}" to ${n} ${label}? This cannot be undone.`)) return;
    }

    const btn = document.getElementById(isTest ? "nlTestBtn" : "nlSendBtn");
    btn.disabled = true;
    setStatus(isTest ? "Sending test..." : "Sending... keep this page open.", true);
    try {
        const response = await fetch("/api/admin-status?action=newsletter-send", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ subject, body, audience, test: isTest, test_email: testEmail })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Send failed");
        if (isTest) {
            setStatus(`Test sent to ${testEmail}. Check your inbox.`, true);
        } else if (data.failed) {
            setStatus(`Sent ${data.sent}, failed ${data.failed}: ${data.error || ""}`, false);
            loadNewsletterOverview();
        } else {
            setStatus(`☠ Sent to ${data.sent} subscribers.`, true);
            loadNewsletterOverview();
        }
    } catch (error) {
        setStatus(error.message, false);
    } finally {
        btn.disabled = false;
    }
}

async function removeNewsletterSubscriber(id) {
    if (!confirm("Delete this subscriber permanently?")) return;
    try {
        const response = await fetch("/api/admin-status?action=newsletter-remove", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Delete failed");
        loadNewsletterOverview();
    } catch (error) {
        alert(error.message);
    }
}