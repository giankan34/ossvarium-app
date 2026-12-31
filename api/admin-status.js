const { neon } = require("@neondatabase/serverless");
const crypto = require("crypto");
const {
    S3Client,
    GetObjectCommand,
    HeadObjectCommand
} = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");

// ---------------------------------
// RADIO HOSTS & EPISODES (shared table setup)
// ---------------------------------
async function ensureRadioTables(sql) {
    await sql`
        CREATE TABLE IF NOT EXISTS radio_hosts (
            id SERIAL PRIMARY KEY,
            email TEXT UNIQUE NOT NULL,
            host_name TEXT NOT NULL,
            show_title TEXT,
            genre TEXT,
            demo_url TEXT,
            pi_wallet TEXT,
            status TEXT NOT NULL DEFAULT 'pending',
            trusted BOOLEAN NOT NULL DEFAULT FALSE,
            consent_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW()
        );
    `;
    await sql`
        CREATE TABLE IF NOT EXISTS radio_episodes (
            id SERIAL PRIMARY KEY,
            host_id INTEGER NOT NULL,
            title TEXT NOT NULL,
            description TEXT,
            media_type TEXT NOT NULL,
            youtube_id TEXT,
            audio_key TEXT,
            audio_size BIGINT,
            bands JSONB DEFAULT '[]'::jsonb,
            status TEXT NOT NULL DEFAULT 'pending',
            consent_at TIMESTAMPTZ NOT NULL,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            published_at TIMESTAMPTZ
        );
    `;
    await sql`
        CREATE TABLE IF NOT EXISTS podcast_uploads (
            id SERIAL PRIMARY KEY,
            object_key TEXT UNIQUE NOT NULL,
            host_email TEXT NOT NULL,
            file_size BIGINT,
            created_at TIMESTAMPTZ DEFAULT NOW()
        );
    `;
}

module.exports = async function handler(req, res) {
    if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({
        error: "Method not allowed"
    });
}

    try {
        const cookieHeader = req.headers.cookie || "";

        const cookies = Object.fromEntries(
            cookieHeader
                .split(";")
                .map(cookie => cookie.trim())
                .filter(Boolean)
                .map(cookie => {
                    const index = cookie.indexOf("=");
                    return [
                        cookie.slice(0, index),
                        cookie.slice(index + 1)
                    ];
                })
        );

        const adminToken = cookies.ossvarium_admin;

        const expectedToken = crypto
            .createHmac(
                "sha256",
                process.env.ADMIN_SESSION_SECRET
            )
            .update("ossvarium-admin")
            .digest("hex");

        const provided = Buffer.from(adminToken || "", "utf8");
        const expected = Buffer.from(expectedToken, "utf8");

        const isAdmin =
            provided.length === expected.length &&
            crypto.timingSafeEqual(provided, expected);

        // Admin-only audio preview
        const requestUrl = new URL(
    req.url,
    "https://www.ossvarium.com"
);

const action =
    req.query?.action ||
    requestUrl.searchParams.get("action");

        // ===== CRYPT LETTER (newsletter, admin only) =====
        if (
            action === "newsletter-overview" ||
            action === "newsletter-send" ||
            action === "newsletter-remove"
        ) {
            if (!isAdmin) {
                return res.status(403).json({ error: "Admin access required" });
            }

            const sql = neon(process.env.POSTGRES_URL);
            await sql`
                CREATE TABLE IF NOT EXISTS newsletter_subscribers (
                    id SERIAL PRIMARY KEY,
                    email TEXT NOT NULL UNIQUE,
                    role TEXT NOT NULL DEFAULT 'fan',
                    status TEXT NOT NULL DEFAULT 'pending',
                    token TEXT NOT NULL UNIQUE,
                    source TEXT,
                    ip_hash TEXT,
                    created_at TIMESTAMPTZ DEFAULT NOW(),
                    confirm_sent_at TIMESTAMPTZ,
                    confirmed_at TIMESTAMPTZ,
                    unsubscribed_at TIMESTAMPTZ
                );
            `;
            await sql`
                CREATE TABLE IF NOT EXISTS newsletter_campaigns (
                    id SERIAL PRIMARY KEY,
                    subject TEXT NOT NULL,
                    body TEXT NOT NULL,
                    audience TEXT NOT NULL,
                    recipients INT DEFAULT 0,
                    sent INT DEFAULT 0,
                    failed INT DEFAULT 0,
                    error TEXT,
                    created_at TIMESTAMPTZ DEFAULT NOW()
                );
            `;

            let body = req.body;
            if (typeof body === "string") {
                try { body = JSON.parse(body); } catch (_) { body = {}; }
            }
            body = body || {};

            if (req.method === "GET" && action === "newsletter-overview") {
                const counts = await sql`
                    SELECT role, status, COUNT(*)::int AS n
                    FROM newsletter_subscribers
                    GROUP BY role, status;
                `;
                const subscribers = await sql`
                    SELECT id, email, role, status, source, created_at, confirmed_at, unsubscribed_at
                    FROM newsletter_subscribers
                    ORDER BY created_at DESC
                    LIMIT 500;
                `;
                const campaigns = await sql`
                    SELECT id, subject, audience, recipients, sent, failed, error, created_at
                    FROM newsletter_campaigns
                    ORDER BY created_at DESC
                    LIMIT 50;
                `;
                return res.status(200).json({ success: true, counts, subscribers, campaigns });
            }

            if (req.method === "POST" && action === "newsletter-remove") {
                const id = Number(body.id);
                if (!Number.isSafeInteger(id) || id <= 0) {
                    return res.status(400).json({ error: "Invalid subscriber" });
                }
                await sql`DELETE FROM newsletter_subscribers WHERE id = ${id};`;
                return res.status(200).json({ success: true });
            }

            if (req.method === "POST" && action === "newsletter-send") {
                const { Resend } = require("resend");
                if (!process.env.RESEND_API_KEY) {
                    return res.status(500).json({ error: "RESEND_API_KEY is not configured" });
                }

                const subject = String(body.subject || "").replace(/[\r\n]+/g, " ").trim().slice(0, 150);
                const text = String(body.body || "").replace(/\r\n/g, "\n").trim().slice(0, 20000);
                const audience = ["all", "fan", "band"].includes(body.audience) ? body.audience : "all";
                const testEmail = String(body.test_email || "").trim().toLowerCase();
                const isTest = Boolean(body.test);

                if (!subject || !text) {
                    return res.status(400).json({ error: "Subject and message are required" });
                }

                const esc = (v) => String(v)
                    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
                    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
                const bodyHtml = text.split(/\n{2,}/).map(par =>
                    `<p style="line-height:1.65;margin:0 0 16px">` +
                    esc(par)
                        .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#efb58c">$1</a>')
                        .replace(/\n/g, "<br>") +
                    `</p>`
                ).join("");

                const build = (to, token, role) => {
                    const unsub = token
                        ? `https://ossvarium.com/api/approved-relics?action=newsletter&op=unsubscribe&token=${token}`
                        : "https://ossvarium.com/";
                    const who = role === "band" ? "a band" : "a fan";
                    const msg = {
                        from: "OSSVARIUM Crypt Letter <news@ossvarium.com>",
                        to,
                        replyTo: "contact@ossvarium.com",
                        subject: (isTest ? "[TEST] " : "") + subject,
                        text: `${text}\n\n—\nYou get the OSSVARIUM Crypt Letter because you joined it as ${who} at ossvarium.com.\nUnsubscribe: ${unsub}`,
                        html:
                            `<div style="background:#070404;padding:30px 14px;font-family:Georgia,serif;color:#e5d5d5">` +
                            `<div style="max-width:600px;margin:0 auto;border:1px solid #5e2a24;border-radius:8px;background:#120808;padding:28px 24px">` +
                            `<div style="text-align:center;color:#c62828;font-size:13px;letter-spacing:3px;margin-bottom:6px">☠ THE CRYPT LETTER ☠</div>` +
                            `<h1 style="text-align:center;color:#efb58c;font-size:21px;letter-spacing:1px;margin:0 0 22px">${esc(subject)}</h1>` +
                            bodyHtml +
                            `<p style="text-align:center;margin:26px 0 8px"><a href="https://ossvarium.com/" style="background:#792020;color:#fff;text-decoration:none;padding:11px 20px;border-radius:6px;font-weight:bold;letter-spacing:1px">ENTER OSSVARIUM</a></p>` +
                            `</div>` +
                            `<p style="max-width:600px;margin:14px auto 0;font-size:11px;color:#8a7570;text-align:center;line-height:1.5">` +
                            `You get this because you joined the OSSVARIUM Crypt Letter as ${who}.<br>` +
                            `<a href="${unsub}" style="color:#a58a7f">Unsubscribe</a></p></div>`
                    };
                    if (token) {
                        msg.headers = {
                            "List-Unsubscribe": `<${unsub}>`,
                            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"
                        };
                    }
                    return msg;
                };

                const resend = new Resend(process.env.RESEND_API_KEY);

                if (isTest) {
                    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testEmail)) {
                        return res.status(400).json({ error: "Enter a valid test email" });
                    }
                    const sent = await resend.emails.send(build(testEmail, null, audience === "band" ? "band" : "fan"));
                    if (sent?.error) {
                        return res.status(502).json({ error: sent.error.message || "Test email failed" });
                    }
                    return res.status(200).json({ success: true, test: true });
                }

                const dup = await sql`
                    SELECT id FROM newsletter_campaigns
                    WHERE subject = ${subject} AND audience = ${audience}
                      AND created_at > NOW() - INTERVAL '10 minutes'
                    LIMIT 1;
                `;
                if (dup.length) {
                    return res.status(409).json({ error: "This letter was just sent. Wait 10 minutes before sending the same subject again." });
                }

                const recipients = audience === "all"
                    ? await sql`SELECT email, token, role FROM newsletter_subscribers WHERE status = 'active' ORDER BY id;`
                    : await sql`SELECT email, token, role FROM newsletter_subscribers WHERE status = 'active' AND role = ${audience} ORDER BY id;`;

                if (!recipients.length) {
                    return res.status(400).json({ error: "No confirmed subscribers in this audience yet" });
                }

                const created = await sql`
                    INSERT INTO newsletter_campaigns (subject, body, audience, recipients)
                    VALUES (${subject}, ${text}, ${audience}, ${recipients.length})
                    RETURNING id;
                `;
                const campaignId = created[0].id;

                let sentCount = 0;
                let failedCount = 0;
                let lastError = null;

                for (let i = 0; i < recipients.length; i += 100) {
                    const chunk = recipients.slice(i, i + 100).map(r => build(r.email, r.token, r.role));
                    try {
                        const result = await resend.batch.send(chunk);
                        if (result?.error) {
                            failedCount += chunk.length;
                            lastError = result.error.message || String(result.error);
                        } else {
                            sentCount += chunk.length;
                        }
                    } catch (e) {
                        failedCount += chunk.length;
                        lastError = e?.message || "Send failed";
                    }
                }

                await sql`
                    UPDATE newsletter_campaigns
                    SET sent = ${sentCount}, failed = ${failedCount}, error = ${lastError}
                    WHERE id = ${campaignId};
                `;

                return res.status(200).json({
                    success: failedCount === 0,
                    sent: sentCount,
                    failed: failedCount,
                    error: lastError
                });
            }

            return res.status(405).json({ error: "Method not allowed" });
        }

        // ===== RELIC TRANSFER TO ARTIST (admin only) =====
        // Changes ONLY the owner fields of an approved relic
        // (contact_email, creator_email, creator_pi_uid, creator_pi_username).
        // Audio, cover, URLs, prices, status and public_email are never touched.
        if (
            action === "transfer-candidates" ||
            action === "transfer-lookup" ||
            action === "transfer-relic"
        ) {
            if (!isAdmin) {
                return res.status(403).json({ error: "Admin access required" });
            }

            const sql = neon(process.env.POSTGRES_URL);
            const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

            await sql`
                CREATE TABLE IF NOT EXISTS relic_transfers (
                    id SERIAL PRIMARY KEY,
                    relic_id TEXT NOT NULL,
                    artist TEXT,
                    release_title TEXT,
                    from_email TEXT,
                    from_pi_uid TEXT,
                    to_email TEXT NOT NULL,
                    to_pi_uid TEXT,
                    profile_moved BOOLEAN DEFAULT FALSE,
                    transferred_by TEXT DEFAULT 'admin',
                    created_at TIMESTAMPTZ DEFAULT NOW()
                );
            `;

            if (req.method === "GET" && action === "transfer-candidates") {
                const relics = await sql`
                    SELECT relic_id, artist, release_title, contact_email,
                           (creator_pi_uid IS NOT NULL AND creator_pi_uid <> '') AS has_pi_owner,
                           approved_at
                    FROM relics
                    WHERE status = 'approved'
                    ORDER BY approved_at DESC NULLS LAST, id DESC;
                `;
                const transfers = await sql`
                    SELECT id, relic_id, artist, release_title, from_email,
                           to_email, profile_moved, created_at
                    FROM relic_transfers
                    ORDER BY created_at DESC
                    LIMIT 20;
                `;
                return res.status(200).json({ success: true, relics, transfers });
            }

            const input = req.method === "POST"
                ? (typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {}))
                : {
                    relicId: requestUrl.searchParams.get("relicId"),
                    email: requestUrl.searchParams.get("email")
                };

            const relicId = String(input.relicId || "").trim();
            const toEmail = String(input.email || "").trim().toLowerCase();

            if (!/^OSV-\d+$/i.test(relicId)) {
                return res.status(400).json({ error: "Invalid relic ID" });
            }
            if (!EMAIL_RE.test(toEmail)) {
                return res.status(400).json({ error: "Invalid artist email" });
            }

            const relicRows = await sql`
                SELECT id, relic_id, artist, release_title, contact_email,
                       creator_email, creator_pi_uid
                FROM relics
                WHERE relic_id = ${relicId} AND status = 'approved'
                LIMIT 1;
            `;
            if (relicRows.length === 0) {
                return res.status(404).json({ error: "Approved relic not found" });
            }
            const relic = relicRows[0];
            const fromEmail = String(relic.contact_email || relic.creator_email || "").trim().toLowerCase();

            if (fromEmail && fromEmail === toEmail) {
                return res.status(400).json({ error: "This relic already belongs to that email" });
            }

            // The artist must have verified this email via email login
            const verified = await sql`
                SELECT 1 FROM creator_email_verifications
                WHERE LOWER(email) = ${toEmail} AND verified_at IS NOT NULL
                LIMIT 1;
            `;
            if (verified.length === 0) {
                return res.status(404).json({
                    error: "No verified OSSVARIUM account with this email. Ask the artist to log in once with email on my-relics.html first."
                });
            }

            const targetProfile = await sql`
                SELECT id, artist_name, creator_pi_uid, creator_pi_username
                FROM artist_profiles
                WHERE LOWER(creator_email) = ${toEmail}
                LIMIT 1;
            `;
            const toPiUid = targetProfile[0]?.creator_pi_uid || null;
            const toPiUsername = targetProfile[0]?.creator_pi_username || null;

            // Source profile moves only if: it is email-only, the target has no
            // profile yet, and the source keeps no other relics after transfer.
            let sourceProfile = [];
            let otherSourceRelics = 0;
            if (fromEmail) {
                sourceProfile = await sql`
                    SELECT id, artist_name
                    FROM artist_profiles
                    WHERE LOWER(creator_email) = ${fromEmail}
                      AND (creator_pi_uid IS NULL OR creator_pi_uid = '')
                    LIMIT 1;
                `;
                const others = await sql`
                    SELECT COUNT(*)::int AS n FROM relics
                    WHERE LOWER(contact_email) = ${fromEmail}
                      AND relic_id <> ${relicId}
                      AND status <> 'rejected';
                `;
                otherSourceRelics = others[0].n;
            }
            const willMoveProfile =
                sourceProfile.length > 0 &&
                targetProfile.length === 0 &&
                otherSourceRelics === 0;

            const sales = await sql`
                SELECT COUNT(*)::int AS n FROM purchases WHERE relic_id = ${relicId};
            `;

            const summary = {
                relicId: relic.relic_id,
                artist: relic.artist,
                releaseTitle: relic.release_title,
                fromEmail: fromEmail || null,
                fromHasPi: Boolean(relic.creator_pi_uid),
                toEmail,
                toArtistName: targetProfile[0]?.artist_name || null,
                toHasPi: Boolean(toPiUid),
                existingSales: sales[0].n,
                willMoveProfile,
                profileNote: willMoveProfile
                    ? "Artist profile (bio, photo, links) will move to the new owner."
                    : sourceProfile.length === 0
                        ? "No source profile to move."
                        : targetProfile.length > 0
                            ? "New owner already has a profile; it will be kept. Source profile stays."
                            : "Source email still owns other relics; profile stays."
            };

            if (req.method === "GET" && action === "transfer-lookup") {
                return res.status(200).json({ success: true, summary });
            }

            if (req.method !== "POST" || input.confirm !== true) {
                return res.status(400).json({ error: "Confirmation required" });
            }

            const queries = [
                sql`
                    UPDATE relics
                    SET contact_email = ${toEmail},
                        creator_email = ${toEmail},
                        creator_pi_uid = ${toPiUid},
                        creator_pi_username = ${toPiUsername}
                    WHERE id = ${relic.id} AND status = 'approved';
                `,
                sql`
                    INSERT INTO relic_transfers (
                        relic_id, artist, release_title, from_email, from_pi_uid,
                        to_email, to_pi_uid, profile_moved
                    ) VALUES (
                        ${relic.relic_id}, ${relic.artist}, ${relic.release_title},
                        ${fromEmail || null}, ${relic.creator_pi_uid || null},
                        ${toEmail}, ${toPiUid}, ${willMoveProfile}
                    );
                `
            ];
            if (willMoveProfile) {
                queries.push(sql`
                    UPDATE artist_profiles
                    SET creator_email = ${toEmail}, updated_at = NOW()
                    WHERE id = ${sourceProfile[0].id};
                `);
            }

            await sql.transaction(queries);

            return res.status(200).json({ success: true, summary });
        }
        // ===== END RELIC TRANSFER =====

    if (req.method === "GET" && action === "merch-preview") {
    if (!isAdmin) {
        return res.status(403).json({
            error: "Admin access required"
        });
    }

    const objectKey = String(
        requestUrl.searchParams.get("objectKey") || ""
    ).trim();

    if (!/^merch-images\/[a-zA-Z0-9._-]+$/.test(objectKey)) {
        return res.status(400).json({
            error: "Invalid merch image key"
        });
    }

    const sql = neon(process.env.POSTGRES_URL);

    const matching = await sql`
        SELECT id
        FROM merch_products
        WHERE status = 'pending'
          AND photos @> ${JSON.stringify([objectKey])}::jsonb
        LIMIT 1
    `;

    if (matching.length === 0) {
        return res.status(404).json({
            error: "Pending merch image not found"
        });
    }

    const s3 = new S3Client({
        endpoint: process.env.AWS_ENDPOINT_URL_S3,
        region: process.env.AWS_REGION,
        credentials: {
            accessKeyId: process.env.AWS_ACCESS_KEY_ID,
            secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
        },
        forcePathStyle: true
    });

    const imageUrl = await getSignedUrl(
        s3,
        new GetObjectCommand({
            Bucket: "ossvarium-private-audio",
            Key: objectKey
        }),
        { expiresIn: 300 }
    );

    return res.status(200).json({
        success: true,
        imageUrl
    });
}

if (action === "audio-preview") {
            if (!isAdmin) {
                return res.status(403).json({
                    error: "Admin access required"
                });
            }

            const objectKey = String(
    requestUrl.searchParams.get("objectKey") || ""
).trim();

            if (
                !objectKey.startsWith("uploads/") ||
                objectKey.includes("..") ||
                !objectKey.toLowerCase().endsWith(".mp3")
            ) {
                return res.status(400).json({
                    error: "Invalid audio object key"
                });
            }

            const s3 = new S3Client({
                endpoint: process.env.AWS_ENDPOINT_URL_S3,
                region: process.env.AWS_REGION,
                credentials: {
                    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
                    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
                },
                forcePathStyle: true
            });

            const command = new GetObjectCommand({
                Bucket: "ossvarium-private-audio",
                Key: objectKey
            });

            const audioUrl = await getSignedUrl(s3, command, {
                expiresIn: 300
            });

            return res.status(200).json({
                success: true,
                audioUrl
            });
        }

                if (req.method === "GET" && action === "sales-overview") {
            if (!isAdmin) {
                return res.status(403).json({ error: "Admin access required" });
            }

            const sql = neon(process.env.POSTGRES_URL);

            try {
                await sql`
                    CREATE TABLE IF NOT EXISTS pioneer_logins (
                        id SERIAL PRIMARY KEY,
                        pi_uid TEXT UNIQUE NOT NULL,
                        username TEXT,
                        last_seen_at TIMESTAMPTZ DEFAULT NOW(),
                        login_count INTEGER DEFAULT 1
                    );
                `;
            } catch (tableErr) {
                console.warn("Table pioneer_logins check:", tableErr.message);
            }

                        try {
                await sql`
                    CREATE TABLE IF NOT EXISTS artist_payouts (
                        id SERIAL PRIMARY KEY,
                        artist TEXT NOT NULL,
                        relic_id TEXT,
                        creator_pi_uid TEXT,
                        amount_pi NUMERIC(14, 4) NOT NULL DEFAULT 0,
                        amount_eur NUMERIC(14, 2) DEFAULT 0,
                        payout_method TEXT DEFAULT 'pi',
                        txid TEXT,
                        notes TEXT,
                        admin_recorded_by TEXT DEFAULT 'admin',
                        created_at TIMESTAMPTZ DEFAULT NOW()
                    );
                `;
            } catch (payoutTableErr) {
                console.warn("Table artist_payouts check:", payoutTableErr.message);
            }


            const purchasesTotals = await sql`
                SELECT
                    COALESCE(SUM(amount_pi), 0)::float AS total_sales_pi,
                    COALESCE(SUM(artist_share_pi), 0)::float AS total_artist_share_pi,
                    COALESCE(SUM(ossvarium_fee_pi), 0)::float AS total_fee_pi,
                    COUNT(*)::int AS count_purchases,
                    COUNT(*) FILTER (WHERE track_title = '__FULL_RELEASE__')::int AS count_full_releases,
                    COUNT(*) FILTER (WHERE track_title != '__FULL_RELEASE__')::int AS count_tracks
                FROM purchases;
            `;

            const supportTotals = await sql`
                SELECT
                    COALESCE(SUM(amount_pi), 0)::float AS total_support_pi,
                    COALESCE(SUM(artist_share_pi), 0)::float AS total_artist_share_pi,
                    COALESCE(SUM(ossvarium_fee_pi), 0)::float AS total_fee_pi,
                    COUNT(*)::int AS count_supports
                FROM artist_supports
                WHERE status = 'completed';
            `;

            let merchTotals = [{ total_merch_pi: 0, count_merch_orders: 0 }];
            try {
                merchTotals = await sql`
                    SELECT
                        COALESCE(SUM(total_price_pi), 0)::float AS total_merch_pi,
                        COUNT(*)::int AS count_merch_orders
                    FROM merch_orders
                    WHERE status = 'paid';
                `;
            } catch (merchErr) {
                console.warn("Merch totals query:", merchErr.message);
            }

            const relicPurchases = await sql`
                SELECT
                    r.relic_id,
                    r.artist,
                    r.release_title,
                    r.creator_pi_uid,
                    r.contact_email,
                    COALESCE(SUM(p.amount_pi), 0)::float AS purchases_gross_pi,
                    COALESCE(SUM(p.artist_share_pi), 0)::float AS purchases_artist_pi,
                    COALESCE(SUM(p.ossvarium_fee_pi), 0)::float AS purchases_fee_pi,
                    COUNT(p.id)::int AS purchases_count
                FROM relics r
                LEFT JOIN purchases p ON p.relic_id = r.relic_id
                GROUP BY r.relic_id, r.artist, r.release_title, r.creator_pi_uid, r.contact_email
                ORDER BY purchases_gross_pi DESC, r.artist ASC;
            `;

            let relicSupports = [];
            try {
                relicSupports = await sql`
                    SELECT
                        relic_id,
                        COALESCE(SUM(amount_pi), 0)::float AS support_gross_pi,
                        COALESCE(SUM(artist_share_pi), 0)::float AS support_artist_pi,
                        COALESCE(SUM(ossvarium_fee_pi), 0)::float AS support_fee_pi,
                        COUNT(id)::int AS support_count
                    FROM artist_supports
                    WHERE status = 'completed'
                    GROUP BY relic_id;
                `;
            } catch (supErr) {
                console.warn("Relic supports query error:", supErr.message);
            }

            const supportMap = new Map();
            relicSupports.forEach(s => supportMap.set(s.relic_id, s));

            const artistBreakdown = relicPurchases.map(r => {
                const s = supportMap.get(r.relic_id) || {
                    support_gross_pi: 0, support_artist_pi: 0, support_fee_pi: 0, support_count: 0
                };
                return {
                    relicId: r.relic_id,
                    artist: r.artist,
                    releaseTitle: r.release_title,
                    creatorPiUid: r.creator_pi_uid || null,
                    contactEmail: r.contact_email || null,
                    grossPi: Number(((r.purchases_gross_pi || 0) + (s.support_gross_pi || 0)).toFixed(4)),
                    artistSharePi: Number(((r.purchases_artist_pi || 0) + (s.support_artist_pi || 0)).toFixed(4)),
                    ossvariumFeePi: Number(((r.purchases_fee_pi || 0) + (s.support_fee_pi || 0)).toFixed(4)),
                    purchasesCount: r.purchases_count || 0,
                    supportsCount: s.support_count || 0
                };
            });

            let recentTransactions = [];
            try {
                recentTransactions = await sql`
                    (
                        SELECT
                            'purchase' AS type,
                            p.id::text AS id,
                            p.relic_id,
                            r.artist,
                            r.release_title,
                            p.track_title,
                            p.user_uid AS buyer_uid,
                            p.amount_pi::float AS amount_pi,
                            p.artist_share_pi::float AS artist_share_pi,
                            p.ossvarium_fee_pi::float AS ossvarium_fee_pi,
                            p.txid,
                            p.created_at
                        FROM purchases p
                        LEFT JOIN relics r ON r.relic_id = p.relic_id
                    )
                    UNION ALL
                    (
                        SELECT
                            'support' AS type,
                            s.id::text AS id,
                            s.relic_id,
                            r.artist,
                            r.release_title,
                            COALESCE(NULLIF(s.track_title, ''), 'DIRECT SUPPORT') AS track_title,
                            s.supporter_pi_uid AS buyer_uid,
                            s.amount_pi::float AS amount_pi,
                            s.artist_share_pi::float AS artist_share_pi,
                            s.ossvarium_fee_pi::float AS ossvarium_fee_pi,
                            s.txid,
                            s.created_at
                        FROM artist_supports s
                        LEFT JOIN relics r ON r.relic_id = s.relic_id
                        WHERE s.status = 'completed'
                    )
                    ORDER BY created_at DESC
                    LIMIT 50;
                `;
            } catch (txErr) {
                console.warn("Recent transactions query error:", txErr.message);
            }

            let pioneerLogins = [];
            try {
                pioneerLogins = await sql`
                    SELECT pi_uid, username, last_seen_at, login_count
                    FROM pioneer_logins
                    ORDER BY last_seen_at DESC
                    LIMIT 50;
                `;
            } catch (loginQueryErr) {
                console.warn("Pioneers query error:", loginQueryErr.message);
            }

            let knownBuyers = [];
            try {
                knownBuyers = await sql`
                    SELECT
                        user_uid,
                        COUNT(*)::int AS orders_count,
                        COALESCE(SUM(amount_pi), 0)::float AS total_spent_pi,
                        MAX(created_at) AS last_order_at
                    FROM purchases
                    GROUP BY user_uid
                    ORDER BY last_order_at DESC
                    LIMIT 50;
                `;
            } catch (buyerQueryErr) {
                console.warn("Buyers query error:", buyerQueryErr.message);
            }

                        let recordedPayouts = [];
            try {
                recordedPayouts = await sql`
                    SELECT
                        id,
                        artist,
                        relic_id,
                        creator_pi_uid,
                        amount_pi::float AS amount_pi,
                        amount_eur::float AS amount_eur,
                        payout_method,
                        txid,
                        notes,
                        created_at
                    FROM artist_payouts
                    ORDER BY created_at DESC;
                `;
            } catch (payoutQueryErr) {
                console.warn("Recorded payouts query error:", payoutQueryErr.message);
            }

            const totalPaidOutPi = recordedPayouts.reduce((sum, p) => sum + (Number(p.amount_pi) || 0), 0);

            const payoutsByArtist = new Map();
            recordedPayouts.forEach(p => {
                const key = (p.artist || "").trim().toLowerCase();
                if (!key) return;
                const current = payoutsByArtist.get(key) || 0;
                payoutsByArtist.set(key, current + (Number(p.amount_pi) || 0));
            });

            // Group aggregated finances per Band / Artist
            const bandMap = new Map();

            relicPurchases.forEach(r => {
                const rawArtist = (r.artist || "Unknown Artist").trim();
                const artistKey = rawArtist.toLowerCase();
                const s = supportMap.get(r.relic_id) || {
                    support_gross_pi: 0, support_artist_pi: 0, support_fee_pi: 0, support_count: 0
                };

                const relicGross = Number(((r.purchases_gross_pi || 0) + (s.support_gross_pi || 0)).toFixed(4));
                const relicArtistShare = Number(((r.purchases_artist_pi || 0) + (s.support_artist_pi || 0)).toFixed(4));
                const relicFee = Number(((r.purchases_fee_pi || 0) + (s.support_fee_pi || 0)).toFixed(4));

                if (!bandMap.has(artistKey)) {
                    bandMap.set(artistKey, {
                        artist: rawArtist,
                        creatorPiUid: r.creator_pi_uid || null,
                        contactEmail: r.contact_email || null,
                        releases: [],
                        grossPi: 0,
                        lifetimeEarnedPi: 0,
                        ossvariumFeePi: 0,
                        purchasesCount: 0,
                        supportsCount: 0
                    });
                }

                const band = bandMap.get(artistKey);
                if (!band.creatorPiUid && r.creator_pi_uid) band.creatorPiUid = r.creator_pi_uid;
                if (!band.contactEmail && r.contact_email) band.contactEmail = r.contact_email;

                band.grossPi = Number((band.grossPi + relicGross).toFixed(4));
                band.lifetimeEarnedPi = Number((band.lifetimeEarnedPi + relicArtistShare).toFixed(4));
                band.ossvariumFeePi = Number((band.ossvariumFeePi + relicFee).toFixed(4));
                band.purchasesCount += (r.purchases_count || 0);
                band.supportsCount += (s.support_count || 0);

                band.releases.push({
                    relicId: r.relic_id,
                    releaseTitle: r.release_title,
                    grossPi: relicGross,
                    artistSharePi: relicArtistShare,
                    purchasesCount: r.purchases_count || 0,
                    supportsCount: s.support_count || 0
                });
            });

            recordedPayouts.forEach(p => {
                const rawArtist = (p.artist || "").trim();
                const artistKey = rawArtist.toLowerCase();
                if (artistKey && !bandMap.has(artistKey)) {
                    bandMap.set(artistKey, {
                        artist: rawArtist,
                        creatorPiUid: p.creator_pi_uid || null,
                        contactEmail: null,
                        releases: [],
                        grossPi: 0,
                        lifetimeEarnedPi: 0,
                        ossvariumFeePi: 0,
                        purchasesCount: 0,
                        supportsCount: 0
                    });
                }
            });

            const bandBreakdown = Array.from(bandMap.values()).map(b => {
                const key = b.artist.trim().toLowerCase();
                const paidOutPi = Number((payoutsByArtist.get(key) || 0).toFixed(4));
                const owedBalancePi = Math.max(0, Number((b.lifetimeEarnedPi - paidOutPi).toFixed(4)));

                return {
                    ...b,
                    paidOutPi,
                    owedBalancePi
                };
            }).sort((a, b) => b.owedBalancePi - a.owedBalancePi || b.lifetimeEarnedPi - a.lifetimeEarnedPi);

            const pTotals = purchasesTotals[0] || {};
            const sTotals = supportTotals[0] || {};
            const mTotals = merchTotals[0] || {};
            const totalLifetimeArtistPi = Number(((pTotals.total_artist_share_pi || 0) + (sTotals.total_artist_share_pi || 0)).toFixed(4));
            const totalOwedBalancePi = Math.max(0, Number((totalLifetimeArtistPi - totalPaidOutPi).toFixed(4)));

            return res.status(200).json({
                success: true,
                overview: {
                    grossPi: Number(((pTotals.total_sales_pi || 0) + (sTotals.total_support_pi || 0) + (mTotals.total_merch_pi || 0)).toFixed(4)),
                    artistSharePi: totalLifetimeArtistPi,
                    totalPaidOutPi: Number(totalPaidOutPi.toFixed(4)),
                    totalOwedBalancePi: totalOwedBalancePi,
                    ossvariumFeePi: Number(((pTotals.total_fee_pi || 0) + (sTotals.total_fee_pi || 0)).toFixed(4)),
                    countPurchases: pTotals.count_purchases || 0,
                    countFullReleases: pTotals.count_full_releases || 0,
                    countTracks: pTotals.count_tracks || 0,
                    countSupports: sTotals.count_supports || 0,
                    countMerchOrders: mTotals.count_merch_orders || 0
                },
                bandBreakdown,
                artistBreakdown,
                payoutHistory: recordedPayouts,
                recentTransactions,
                pioneerLogins,
                knownBuyers
            });

        }


        if (req.method === "GET" && action === "pending-merch") {
    if (!isAdmin) {
        return res.status(403).json({
            error: "Admin access required"
        });
    }

        let body = req.body;
    if (typeof body === "string") {
        try {
            body = JSON.parse(body);
        } catch (_) {}
    }

    const actionPost = body?.action || req.query?.action;

    const sql = neon(process.env.POSTGRES_URL);

    const products = await sql`
        SELECT *
        FROM merch_products
        WHERE status = 'pending'
        ORDER BY created_at DESC;
    `;

    return res.status(200).json({
        success: true,
        products
    });
}


if (req.method === "POST" && (action === "record-payout" || action === "delete-payout")) {
    if (!isAdmin) {
        return res.status(403).json({
            error: "Admin access required"
        });
    }

    let body = req.body;
    if (typeof body === "string") {
        try {
            body = JSON.parse(body);
        } catch (_) {}
    }

    const actionPost = action;

    if (actionPost === "record-payout") {
        const artist = String(body?.artist || "").trim();
        const amountPi = Number(body?.amount_pi);
        const payoutMethod = String(body?.payout_method || "pi").trim();
        const txid = body?.txid ? String(body.txid).trim() : null;
        const notes = body?.notes ? String(body.notes).trim() : null;
        const relicId = body?.relic_id ? String(body.relic_id).trim() : null;
        const creatorPiUid = body?.creator_pi_uid ? String(body.creator_pi_uid).trim() : null;

        if (!artist) {
            return res.status(400).json({ error: "Artist name is required" });
        }
        if (!Number.isFinite(amountPi) || amountPi <= 0) {
            return res.status(400).json({ error: "Amount must be a positive number" });
        }

        const sql = neon(process.env.POSTGRES_URL);

        await sql`
            CREATE TABLE IF NOT EXISTS artist_payouts (
                id SERIAL PRIMARY KEY,
                artist TEXT NOT NULL,
                relic_id TEXT,
                creator_pi_uid TEXT,
                amount_pi NUMERIC(14, 4) NOT NULL DEFAULT 0,
                amount_eur NUMERIC(14, 2) DEFAULT 0,
                payout_method TEXT DEFAULT 'pi',
                txid TEXT,
                notes TEXT,
                admin_recorded_by TEXT DEFAULT 'admin',
                created_at TIMESTAMPTZ DEFAULT NOW()
            );
        `;

        const inserted = await sql`
            INSERT INTO artist_payouts (
                artist,
                relic_id,
                creator_pi_uid,
                amount_pi,
                payout_method,
                txid,
                notes
            )
            VALUES (
                ${artist},
                ${relicId},
                ${creatorPiUid},
                ${amountPi},
                ${payoutMethod},
                ${txid},
                ${notes}
            )
            RETURNING *;
        `;

        return res.status(200).json({
            success: true,
            payout: inserted[0]
        });
    }

    if (actionPost === "delete-payout") {
        const payoutId = Number(body?.payoutId || body?.id);
        if (!Number.isSafeInteger(payoutId) || payoutId <= 0) {
            return res.status(400).json({ error: "Invalid payout ID" });
        }

        const sql = neon(process.env.POSTGRES_URL);
        const deleted = await sql`
            DELETE FROM artist_payouts
            WHERE id = ${payoutId}
            RETURNING id, artist, amount_pi;
        `;

        if (deleted.length === 0) {
            return res.status(404).json({ error: "Payout record not found" });
        }

        return res.status(200).json({
            success: true,
            deleted: deleted[0]
        });
    }
}


        // ===== RADIO SHOWS (hosts & episodes) =====
        if (
            action === "radio-overview" ||
            action === "radio-host-add" ||
            action === "radio-host-update" ||
            action === "radio-episode-update" ||
            action === "radio-episode-audio"
        ) {
            if (!isAdmin) {
                return res.status(403).json({ error: "Admin access required" });
            }

            const sql = neon(process.env.POSTGRES_URL);
            await ensureRadioTables(sql);

            let body = req.body;
            if (typeof body === "string") {
                try { body = JSON.parse(body); } catch (_) { body = {}; }
            }
            body = body || {};

            const clean = (v, n) => String(v || "").replace(/<[^>]*>/g, "").trim().slice(0, n);

            if (req.method === "GET" && action === "radio-overview") {
                const hosts = await sql`
                    SELECT h.id, h.email, h.host_name, h.show_title, h.genre, h.demo_url, h.pi_wallet,
                           h.status, h.trusted, h.consent_at, h.created_at,
                           COUNT(e.id) FILTER (WHERE e.status = 'published')::int AS published_count,
                           COUNT(e.id) FILTER (WHERE e.status = 'pending')::int AS pending_count
                    FROM radio_hosts h
                    LEFT JOIN radio_episodes e ON e.host_id = h.id
                    GROUP BY h.id
                    ORDER BY (h.status = 'pending') DESC, h.created_at DESC;
                `;
                const episodes = await sql`
                    SELECT e.id, e.title, e.description, e.media_type, e.youtube_id, e.audio_key, e.audio_size,
                           e.bands, e.status, e.created_at, e.published_at,
                           h.host_name, h.email AS host_email
                    FROM radio_episodes e
                    JOIN radio_hosts h ON h.id = e.host_id
                    WHERE e.status <> 'removed'
                    ORDER BY (e.status = 'pending') DESC, e.created_at DESC
                    LIMIT 200;
                `;
                return res.status(200).json({ success: true, hosts, episodes });
            }

            if (req.method === "POST" && action === "radio-host-add") {
                const email = clean(body.email, 200).toLowerCase();
                const hostName = clean(body.hostName, 120);
                const showTitle = clean(body.showTitle, 150);
                if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !hostName) {
                    return res.status(400).json({ error: "Host name and a valid email are required" });
                }
                const trusted = body.trusted === true;
                const rows = await sql`
                    INSERT INTO radio_hosts (email, host_name, show_title, status, trusted)
                    VALUES (${email}, ${hostName}, ${showTitle || null}, 'approved', ${trusted})
                    ON CONFLICT (email) DO UPDATE SET
                        host_name = EXCLUDED.host_name,
                        show_title = COALESCE(EXCLUDED.show_title, radio_hosts.show_title),
                        status = 'approved',
                        trusted = EXCLUDED.trusted,
                        updated_at = NOW()
                    RETURNING id, email, host_name, status, trusted;
                `;
                return res.status(200).json({ success: true, host: rows[0] });
            }

            if (req.method === "POST" && action === "radio-host-update") {
                const hostId = Number(body.hostId);
                if (!Number.isSafeInteger(hostId) || hostId <= 0) {
                    return res.status(400).json({ error: "Invalid host" });
                }
                const status = body.status;
                if (status !== undefined && !["approved", "rejected", "suspended", "pending"].includes(status)) {
                    return res.status(400).json({ error: "Invalid host status" });
                }
                const trusted = typeof body.trusted === "boolean" ? body.trusted : null;
                const rows = await sql`
                    UPDATE radio_hosts
                    SET status = COALESCE(${status || null}::text, status),
                        trusted = COALESCE(${trusted}::boolean, trusted),
                        updated_at = NOW()
                    WHERE id = ${hostId}
                    RETURNING id, status, trusted;
                `;
                if (rows.length === 0) {
                    return res.status(404).json({ error: "Host not found" });
                }
                return res.status(200).json({ success: true, host: rows[0] });
            }

            if (req.method === "POST" && action === "radio-episode-update") {
                const episodeId = Number(body.episodeId);
                const op = String(body.op || "");
                const statusByOp = { publish: "published", hide: "hidden", reject: "rejected" };
                if (!Number.isSafeInteger(episodeId) || episodeId <= 0 || !statusByOp[op]) {
                    return res.status(400).json({ error: "Invalid episode action" });
                }
                const newStatus = statusByOp[op];
                const rows = await sql`
                    UPDATE radio_episodes
                    SET status = ${newStatus},
                        published_at = CASE
                            WHEN ${newStatus}::text = 'published' THEN COALESCE(published_at, NOW())
                            ELSE published_at
                        END
                    WHERE id = ${episodeId}
                      AND status <> 'removed'
                    RETURNING id, status;
                `;
                if (rows.length === 0) {
                    return res.status(404).json({ error: "Episode not found" });
                }
                return res.status(200).json({ success: true, episode: rows[0] });
            }

            if (req.method === "GET" && action === "radio-episode-audio") {
                const episodeId = Number(req.query?.id || requestUrl.searchParams.get("id"));
                const rows = await sql`
                    SELECT audio_key FROM radio_episodes
                    WHERE id = ${Number.isSafeInteger(episodeId) ? episodeId : 0}
                      AND audio_key IS NOT NULL
                    LIMIT 1;
                `;
                if (rows.length === 0 || !rows[0].audio_key) {
                    return res.status(404).json({ error: "Episode audio not found" });
                }
                const s3 = new S3Client({
                    endpoint: process.env.AWS_ENDPOINT_URL_S3,
                    region: process.env.AWS_REGION,
                    credentials: {
                        accessKeyId: process.env.AWS_ACCESS_KEY_ID,
                        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
                    },
                    forcePathStyle: true
                });
                const audioUrl = await getSignedUrl(
                    s3,
                    new GetObjectCommand({ Bucket: "ossvarium-private-audio", Key: rows[0].audio_key }),
                    { expiresIn: 3600 }
                );
                return res.status(200).json({ success: true, audioUrl });
            }

            return res.status(405).json({ error: "Method not allowed" });
        }

if (req.method === "POST") {
    if (!isAdmin) {
        return res.status(403).json({
            error: "Admin access required"
        });
    }

    const { id, action: reviewAction } = req.body || {};
    const productId = Number(id);

    if (!Number.isSafeInteger(productId) || productId <= 0) {
        return res.status(400).json({
            error: "Invalid merch ID"
        });
    }

    if (reviewAction !== "approve" && reviewAction !== "reject") {
        return res.status(400).json({
            error: "Invalid review action"
        });
    }

    const sql = neon(process.env.POSTGRES_URL);

    if (reviewAction === "approve") {
    const products = await sql`
        SELECT photos
        FROM merch_products
        WHERE id = ${productId}
          AND status = 'pending'
    `;

    if (products.length === 0) {
        return res.status(404).json({
            error: "Pending merch not found"
        });
    }

    const photos = products[0].photos;

    if (!Array.isArray(photos) || photos.length === 0) {
        return res.status(400).json({
            error: "Merch product has no photos"
        });
    }

    const s3 = new S3Client({
        endpoint: process.env.AWS_ENDPOINT_URL_S3,
        region: process.env.AWS_REGION,
        credentials: {
            accessKeyId: process.env.AWS_ACCESS_KEY_ID,
            secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
        },
        forcePathStyle: true
    });

    for (const photoKey of photos) {
        if (
            typeof photoKey !== "string" ||
            !/^merch-images\/[a-zA-Z0-9._-]+$/.test(photoKey)
        ) {
            return res.status(400).json({
                error: "Invalid merch photo reference"
            });
        }

        try {
            const photoInfo = await s3.send(
                new HeadObjectCommand({
                    Bucket: "ossvarium-private-audio",
                    Key: photoKey
                })
            );

            if (
                !["image/jpeg", "image/png", "image/webp"].includes(photoInfo.ContentType) ||
                !Number.isSafeInteger(photoInfo.ContentLength) ||
                photoInfo.ContentLength <= 0 ||
                photoInfo.ContentLength > 10 * 1024 * 1024
            ) {
                return res.status(400).json({
                    error: "Invalid merch photo type or size"
                });
            }
        } catch (error) {
            console.error("Merch approval photo check:", error);

            return res.status(400).json({
                error: "Merch photo unavailable"
            });
        }
    }
}

    const updated = await sql`
        UPDATE merch_products
        SET
            status = ${reviewAction === "approve" ? "approved" : "rejected"},
            updated_at = NOW()
        WHERE id = ${productId}
          AND status = 'pending'
        RETURNING id, product_name, status;
    `;

    if (updated.length === 0) {
        return res.status(404).json({
            error: "Pending merch not found"
        });
    }

    return res.status(200).json({
        success: true,
        product: updated[0]
    });
}


        // Original admin status functionality
        if (!isAdmin) {
            return res.status(200).json({
                admin: false,
                pending: 0
            });
        }

        const sql = neon(process.env.POSTGRES_URL);

        const result = await sql`
            SELECT COUNT(*)::int AS count
            FROM relics
            WHERE status = 'pending';
        `;

        const merchResult = await sql`
    SELECT COUNT(*)::int AS count
    FROM merch_products
    WHERE status = 'pending';
`;

        let pendingRadio = 0;
        try {
            const radioResult = await sql`
                SELECT COUNT(*)::int AS count
                FROM radio_episodes
                WHERE status = 'pending';
            `;
            pendingRadio = radioResult[0].count;
        } catch (_) {
            // radio_episodes is created on first use of RADIO SHOWS
        }

        return res.status(200).json({
    admin: true,
    pending: result[0].count,
    pendingMerch: merchResult[0].count,
    pendingRadio
});

    } catch (error) {
        console.error("OSSVARIUM admin status error:", error);

        return res.status(500).json({
            error: "Failed to process admin request"
        });
    }
};