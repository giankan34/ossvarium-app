const { neon } = require("@neondatabase/serverless");
const axios = require("axios");
const crypto = require("crypto");
const { Resend } = require("resend");

const {
    S3Client,
    GetObjectCommand
} = require("@aws-sdk/client-s3");

const {
    getSignedUrl
} = require("@aws-sdk/s3-request-presigner");

function sanitizeText(str, maxLength = 500) {
    if (typeof str !== "string") return "";
    return str
        .replace(/<[^>]*>/g, "")
        .trim()
        .slice(0, maxLength);
}

module.exports = async function handler(req, res) {

    if (req.method !== "GET" && req.method !== "POST") {
        return res.status(405).json({
            error: "Method not allowed"
        });
    }

    // ==========================================
    // ✉ CRYPT LETTER (newsletter, double opt-in)
    // POST { action:"newsletter", op:"subscribe", email, role, source }
    // GET  ?action=newsletter&op=confirm&token=T      -> confirms, HTML page
    // GET  ?action=newsletter&op=unsubscribe&token=T  -> HTML page with button
    // POST ?action=newsletter&op=unsubscribe&token=T  -> unsubscribes (also one-click)
    // ==========================================
    const isNewsletterAction =
        req.query?.action === "newsletter" ||
        req.body?.action === "newsletter";

    if (isNewsletterAction) {
        res.setHeader("Cache-Control", "no-store");

        const page = (title, message, extra = "") => {
            res.setHeader("Content-Type", "text/html; charset=utf-8");
            res.setHeader("X-Robots-Tag", "noindex");
            return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>${title} · OSSVARIUM</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#070404;color:#e5d5d5;font-family:Georgia,serif;padding:20px;box-sizing:border-box}
.b{max-width:520px;width:100%;border:1px solid #5e2a24;border-radius:8px;background:rgba(18,8,8,.92);padding:34px 26px;text-align:center}
h1{font-family:'Cinzel',Georgia,serif;color:#c62828;letter-spacing:2px;font-size:22px;margin:0 0 16px}
p{line-height:1.6;margin:0 0 18px}a,button{display:inline-block;background:#200b0b;color:#efb58c;border:1px solid #792020;border-radius:6px;padding:11px 20px;font:600 13px Georgia,serif;letter-spacing:1px;text-decoration:none;cursor:pointer}
button{background:#792020;color:#fff}</style></head><body><div class="b"><h1>${title}</h1><p>${message}</p>${extra}
<a href="https://ossvarium.com/">← RETURN TO OSSVARIUM</a></div></body></html>`;
        };

        try {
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

            const op = String(req.query?.op || req.body?.op || "");
            const token = String(req.query?.token || req.body?.token || "").replace(/[^a-f0-9]/gi, "").slice(0, 64);

            // ----- CONFIRM -----
            if (op === "confirm") {
                const rows = token ? await sql`
                    UPDATE newsletter_subscribers
                    SET status = 'active',
                        confirmed_at = COALESCE(confirmed_at, NOW()),
                        unsubscribed_at = NULL
                    WHERE token = ${token}
                    RETURNING role;
                ` : [];
                if (!rows.length) {
                    return res.status(404).send(page("LINK EXPIRED", "This confirmation link is not valid any more. You can join again from the OSSVARIUM home page."));
                }
                return res.status(200).send(page(
                    "☠ WELCOME TO THE CRYPT LETTER ☠",
                    "Your email is confirmed. You will hear from us when new relics, bands and features rise from the catacombs. Every letter has an unsubscribe link."
                ));
            }

            // ----- UNSUBSCRIBE -----
            if (op === "unsubscribe") {
                if (!token) {
                    return res.status(400).send(page("LINK NOT VALID", "This unsubscribe link is incomplete."));
                }
                if (req.method === "GET") {
                    const found = await sql`SELECT status FROM newsletter_subscribers WHERE token = ${token} LIMIT 1;`;
                    if (!found.length) {
                        return res.status(404).send(page("LINK NOT VALID", "We could not find this subscription."));
                    }
                    if (found[0].status === "unsubscribed") {
                        return res.status(200).send(page("ALREADY UNSUBSCRIBED", "You will not receive the Crypt Letter any more."));
                    }
                    return res.status(200).send(page(
                        "LEAVE THE CRYPT LETTER?",
                        "Press the button and we will stop sending you OSSVARIUM news.",
                        `<form method="POST" action="/api/approved-relics?action=newsletter&op=unsubscribe&token=${token}" style="margin:0 0 18px"><button type="submit">UNSUBSCRIBE</button></form>`
                    ));
                }
                await sql`
                    UPDATE newsletter_subscribers
                    SET status = 'unsubscribed', unsubscribed_at = NOW()
                    WHERE token = ${token};
                `;
                return res.status(200).send(page("YOU ARE UNSUBSCRIBED", "You will not receive the Crypt Letter any more. You can join again any time from the OSSVARIUM home page."));
            }

            // ----- SUBSCRIBE -----
            if (op === "subscribe" && req.method === "POST") {
                const body = req.body || {};
                // Honeypot: bots fill hidden fields. Pretend success.
                if (String(body.website || "").trim()) {
                    return res.status(200).json({ success: true });
                }
                const email = String(body.email || "").trim().toLowerCase().slice(0, 254);
                if (!/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/.test(email)) {
                    return res.status(400).json({ error: "Please enter a valid email address" });
                }
                const role = body.role === "band" ? "band" : "fan";
                const source = sanitizeText(String(body.source || ""), 40) || null;
                const ip = String(req.headers?.["x-forwarded-for"] || "").split(",")[0].trim();
                const ipHash = ip ? crypto.createHash("sha256").update("oss-nl:" + ip).digest("hex").slice(0, 32) : null;

                if (ipHash) {
                    const recent = await sql`
                        SELECT COUNT(*)::int AS n FROM newsletter_subscribers
                        WHERE ip_hash = ${ipHash} AND confirm_sent_at > NOW() - INTERVAL '1 hour';
                    `;
                    if ((recent[0]?.n || 0) >= 5) {
                        return res.status(429).json({ error: "Too many sign-ups from this connection. Please try again later." });
                    }
                }

                const existing = await sql`
                    SELECT id, status, token, confirm_sent_at
                    FROM newsletter_subscribers WHERE email = ${email} LIMIT 1;
                `;
                const row = existing[0];

                if (row && row.status === "active") {
                    if (role === "band") {
                        await sql`UPDATE newsletter_subscribers SET role = 'band' WHERE id = ${row.id};`;
                    }
                    return res.status(200).json({ success: true, status: "pending" });
                }

                if (row && row.status === "pending" && row.confirm_sent_at &&
                    Date.now() - new Date(row.confirm_sent_at).getTime() < 10 * 60 * 1000) {
                    return res.status(200).json({ success: true, status: "pending" });
                }

                const newToken = crypto.randomBytes(24).toString("hex");
                if (row) {
                    await sql`
                        UPDATE newsletter_subscribers
                        SET status = 'pending', role = ${role}, token = ${newToken},
                            source = COALESCE(${source}, source), ip_hash = ${ipHash},
                            confirm_sent_at = NOW()
                        WHERE id = ${row.id};
                    `;
                } else {
                    await sql`
                        INSERT INTO newsletter_subscribers (email, role, status, token, source, ip_hash, confirm_sent_at)
                        VALUES (${email}, ${role}, 'pending', ${newToken}, ${source}, ${ipHash}, NOW())
                        ON CONFLICT (email) DO NOTHING;
                    `;
                }

                if (!process.env.RESEND_API_KEY) {
                    return res.status(500).json({ error: "Email service is not configured" });
                }
                const confirmUrl = `https://ossvarium.com/api/approved-relics?action=newsletter&op=confirm&token=${newToken}`;
                const resend = new Resend(process.env.RESEND_API_KEY);
                const sent = await resend.emails.send({
                    from: "OSSVARIUM <verification@ossvarium.com>",
                    to: email,
                    replyTo: "contact@ossvarium.com",
                    subject: "Confirm your OSSVARIUM Crypt Letter subscription",
                    text:
                        `Hail,\n\nSomeone (hopefully you) asked to join the OSSVARIUM Crypt Letter as a ${role}.\n\n` +
                        `Confirm here:\n${confirmUrl}\n\n` +
                        `If this was not you, ignore this email and nothing will happen.\n\n- OSSVARIUM\nhttps://ossvarium.com`,
                    html:
                        `<div style="background:#070404;padding:30px 16px;font-family:Georgia,serif;color:#e5d5d5">` +
                        `<div style="max-width:520px;margin:0 auto;border:1px solid #5e2a24;border-radius:8px;background:#120808;padding:28px 22px;text-align:center">` +
                        `<h1 style="color:#c62828;font-size:20px;letter-spacing:2px;margin:0 0 14px">☠ THE CRYPT LETTER ☠</h1>` +
                        `<p style="line-height:1.6">Someone (hopefully you) asked to join the OSSVARIUM Crypt Letter as a <strong>${role}</strong>.</p>` +
                        `<p style="margin:24px 0"><a href="${confirmUrl}" style="background:#792020;color:#fff;text-decoration:none;padding:12px 22px;border-radius:6px;font-weight:bold;letter-spacing:1px">CONFIRM MY EMAIL</a></p>` +
                        `<p style="font-size:12px;color:#a58a7f;line-height:1.5">If this was not you, ignore this email and nothing will happen.</p>` +
                        `</div></div>`
                });
                if (sent?.error) {
                    console.error("Crypt Letter confirm email error:", sent.error);
                    return res.status(502).json({ error: "We could not send the confirmation email. Please try again later." });
                }
                return res.status(200).json({ success: true, status: "pending" });
            }

            return res.status(400).json({ error: "Unknown newsletter operation" });
        } catch (error) {
            console.error("Crypt Letter error:", error);
            if (req.method === "GET" || (req.query?.op === "unsubscribe")) {
                return res.status(500).send(page("SOMETHING WENT WRONG", "Please try again in a minute."));
            }
            return res.status(500).json({ error: "Failed to process the newsletter request" });
        }
    }

    // ==========================================
    // 📻 RADIO EPISODES (public, published only)
    // GET ?action=radio-episodes
    // GET ?action=radio-episode-audio&id=N  -> short-lived MP3 link
    // ==========================================
    if (
        req.method === "GET" &&
        (req.query?.action === "radio-episodes" || req.query?.action === "radio-episode-audio")
    ) {
        try {
            const sql = neon(process.env.POSTGRES_URL);

            const tableCheck = await sql`
                SELECT to_regclass('public.radio_episodes') AS episodes,
                       to_regclass('public.radio_hosts') AS hosts;
            `;
            if (!tableCheck[0].episodes || !tableCheck[0].hosts) {
                if (req.query.action === "radio-episodes") {
                    return res.status(200).json({ success: true, episodes: [] });
                }
                return res.status(404).json({ error: "Episode not found" });
            }

            if (req.query.action === "radio-episodes") {
                const rows = await sql`
                    SELECT e.id, e.title, e.description, e.media_type, e.youtube_id,
                           (e.audio_key IS NOT NULL) AS has_audio, e.bands,
                           e.published_at, h.host_name, h.show_title
                    FROM radio_episodes e
                    JOIN radio_hosts h ON h.id = e.host_id
                    WHERE e.status = 'published'
                      AND h.status = 'approved'
                    ORDER BY e.published_at DESC NULLS LAST, e.id DESC
                    LIMIT 60;
                `;

                // Link only bands that have an approved page on Ossvarium
                const allBands = [...new Set(
                    rows.flatMap(r => Array.isArray(r.bands) ? r.bands : [])
                        .map(b => String(b).trim().toLowerCase())
                        .filter(Boolean)
                )];
                let known = new Map();
                if (allBands.length > 0) {
                    const artists = await sql`
                        SELECT DISTINCT artist
                        FROM relics
                        WHERE status = 'approved'
                          AND LOWER(TRIM(artist)) = ANY(${allBands});
                    `;
                    known = new Map(artists.map(a => [String(a.artist).trim().toLowerCase(), String(a.artist).trim()]));
                }

                const episodes = rows.map(r => ({
                    id: r.id,
                    title: r.title,
                    description: r.description || "",
                    mediaType: r.media_type,
                    youtubeId: r.media_type === "youtube" ? r.youtube_id : null,
                    hasAudio: r.has_audio === true,
                    hostName: r.host_name,
                    showTitle: r.show_title || "",
                    publishedAt: r.published_at,
                    bands: (Array.isArray(r.bands) ? r.bands : []).map(b => {
                        const name = String(b).trim();
                        const match = known.get(name.toLowerCase());
                        return { name, artist: match || null };
                    })
                }));

                res.setHeader("Cache-Control", "public, max-age=60, s-maxage=120");
                return res.status(200).json({ success: true, episodes });
            }

            const episodeId = Number(req.query?.id);
            if (!Number.isSafeInteger(episodeId) || episodeId <= 0) {
                return res.status(400).json({ error: "Invalid episode" });
            }

            const rows = await sql`
                SELECT e.audio_key
                FROM radio_episodes e
                JOIN radio_hosts h ON h.id = e.host_id
                WHERE e.id = ${episodeId}
                  AND e.status = 'published'
                  AND e.audio_key IS NOT NULL
                  AND h.status = 'approved'
                LIMIT 1;
            `;
            if (rows.length === 0 || !rows[0].audio_key) {
                return res.status(404).json({ error: "Episode not found" });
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

            // Valid long enough to finish (and seek in) a long episode
            const audioUrl = await getSignedUrl(
                s3,
                new GetObjectCommand({ Bucket: "ossvarium-private-audio", Key: rows[0].audio_key }),
                { expiresIn: 6 * 60 * 60 }
            );

            res.setHeader("Cache-Control", "no-store");
            return res.status(200).json({ success: true, audioUrl });
        } catch (error) {
            console.error("OSSVARIUM radio episodes error:", error);
            return res.status(500).json({ error: "Failed to load radio episodes" });
        }
    }

        // ==========================================
    // ☠ DYNAMIC SITEMAP (/sitemap-relics.xml)
    // ==========================================
    if (req.method === "GET" && req.query?.sitemap === "relics") {
        try {
            const sql = neon(process.env.POSTGRES_URL);
            const rows = await sql`
                SELECT relic_id, artist, approved_at
                FROM relics
                WHERE status = 'approved'
                  AND relic_id IS NOT NULL
                ORDER BY approved_at DESC;
            `;

            const xmlEsc = (s) => String(s)
                .replace(/&/g, "&amp;")
                .replace(/</g, "&lt;")
                .replace(/>/g, "&gt;")
                .replace(/"/g, "&quot;")
                .replace(/'/g, "&apos;");

            const day = (d) => {
                const t = d ? new Date(d) : null;
                return t && !isNaN(t) ? t.toISOString().slice(0, 10) : "";
            };

            const urls = [];
            const artists = new Map();

            for (const r of rows) {
                const id = String(r.relic_id || "").trim().toUpperCase();
                if (!/^OSV-\d{1,8}$/.test(id)) continue;

                const lastmod = day(r.approved_at);
                urls.push({
                    loc: `https://ossvarium.com/release.html?id=${encodeURIComponent(id)}`,
                    lastmod,
                    priority: "0.8"
                });

                const name = String(r.artist || "").trim();
                if (name && !artists.has(name)) {
                    artists.set(name, lastmod);
                }
            }

            for (const [name, lastmod] of artists) {
                urls.push({
                    loc: `https://ossvarium.com/artist.html?artist=${encodeURIComponent(name)}`,
                    lastmod,
                    priority: "0.7"
                });
            }

            const body = urls.map(u =>
                `  <url>\n    <loc>${xmlEsc(u.loc)}</loc>\n` +
                (u.lastmod ? `    <lastmod>${u.lastmod}</lastmod>\n` : "") +
                `    <changefreq>weekly</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
            ).join("\n");

            const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;

            res.setHeader("Content-Type", "application/xml; charset=utf-8");
            res.setHeader("Cache-Control", "public, s-maxage=3600, stale-while-revalidate=86400");
            return res.status(200).send(xml);

        } catch (error) {
            console.error("OSSVARIUM sitemap error:", error);
            return res.status(500).send("Sitemap unavailable");
        }
    }



        // ==========================================
    // ☠ SHARE PREVIEW PAGE & COVER (/r/OSV-00005)
    // ==========================================
    const shareId = String(req.query?.share || "").trim().toUpperCase();
    const coverId = String(req.query?.cover || "").trim().toUpperCase();

    if (req.method === "GET" && (shareId || coverId)) {
        const relicId = shareId || coverId;
        const releaseUrl = `https://ossvarium.com/release.html?id=${encodeURIComponent(relicId)}`;

        if (!/^OSV-\d{1,8}$/.test(relicId)) {
            res.setHeader("Location", "https://ossvarium.com/catalog.html");
            return res.status(302).end();
        }

        try {
            const sql = neon(process.env.POSTGRES_URL);
            const rows = await sql`
                SELECT relic_id, artist, release_title, genre, country, release_year, description, cover
                FROM relics
                WHERE relic_id = ${relicId}
                  AND status = 'approved'
                LIMIT 1;
            `;
            const relic = rows[0];

            if (!relic) {
                res.setHeader("Location", "https://ossvarium.com/catalog.html");
                return res.status(302).end();
            }

            const isAbominy = String(relic.artist || "").trim().toLowerCase() === "abominy";

            // Σταθερό link εξωφύλλου: κάθε φορά υπογράφεται νέο URL
            if (coverId) {
                let coverUrl = "https://ossvarium.com/images/ui/ossvarium-crest.png";

                if (isAbominy) {
                    coverUrl = "https://ossvarium.com/images/abominy-cover.jpg";
                } else if (relic.cover && relic.cover.startsWith("artist-images/")) {
                    const s3 = new S3Client({
                        endpoint: process.env.AWS_ENDPOINT_URL_S3,
                        region: process.env.AWS_REGION,
                        credentials: {
                            accessKeyId: process.env.AWS_ACCESS_KEY_ID,
                            secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
                        },
                        forcePathStyle: true
                    });
                    coverUrl = await getSignedUrl(
                        s3,
                        new GetObjectCommand({ Bucket: "ossvarium-private-audio", Key: relic.cover }),
                        { expiresIn: 3600 }
                    );
                } else if (relic.cover && /^https?:\/\//.test(relic.cover)) {
                    coverUrl = relic.cover;
                }

                res.setHeader("Cache-Control", "public, s-maxage=1800, stale-while-revalidate=1800");
                res.setHeader("Location", coverUrl);
                return res.status(302).end();
            }

            const esc = (value) => String(value ?? "")
                .replace(/&/g, "&amp;")
                .replace(/</g, "&lt;")
                .replace(/>/g, "&gt;")
                .replace(/"/g, "&quot;");

            const artist = sanitizeText(relic.artist || "Unknown Artist", 150);
            const title = sanitizeText(relic.release_title || "Relic", 150);
            const meta = [relic.genre, relic.country, relic.release_year].filter(Boolean).join(" · ");
            const desc = sanitizeText(relic.description || "", 180) ||
                `${meta ? meta + " — " : ""}Listen and support the artist with Pi on OSSVARIUM.`;
            const pageTitle = `${artist} – ${title} | OSSVARIUM`;
            const shareUrl = `https://ossvarium.com/r/${relicId}`;
            const imageUrl = `https://ossvarium.com/r/${relicId}/cover`;

            const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(pageTitle)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(releaseUrl)}">
<meta property="og:type" content="music.album">
<meta property="og:site_name" content="OSSVARIUM">
<meta property="og:title" content="${esc(pageTitle)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(shareUrl)}">
<meta property="og:image" content="${esc(imageUrl)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(pageTitle)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(imageUrl)}">
</head>
<body style="background:#0a0505;color:#ddd;font-family:Georgia,serif;text-align:center;padding:40px;">
<p>Entering the tomb of <strong>${esc(artist)}</strong>…</p>
<p><a href="${esc(releaseUrl)}" style="color:#df8178;">Continue to ${esc(title)}</a></p>
<script>location.replace(${JSON.stringify(releaseUrl)});</script>
</body>
</html>`;

            res.setHeader("Content-Type", "text/html; charset=utf-8");
            res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600");
            return res.status(200).send(html);

        } catch (error) {
            console.error("OSSVARIUM share preview error:", error);
            res.setHeader("Location", coverId
                ? "https://ossvarium.com/images/ui/ossvarium-crest.png"
                : releaseUrl);
            return res.status(302).end();
        }
    }



    // ==========================================
    // ☠ FOLLOW BANDS (artist_follows)
    // GET  ?action=follow&artist=NAME          -> public follower count
    // POST { action:"follow", op, artist }     -> status | follow | unfollow | list
    //      (Pi access token verified server-side)
    // ==========================================
    const isFollowAction =
        req.query?.action === "follow" ||
        req.body?.action === "follow";

    if (isFollowAction) {
        const normArtist = (s) =>
            sanitizeText(String(s || ""), 150)
                .toLowerCase()
                .replace(/\s+/g, " ")
                .trim();

        const ensureFollowTable = async (sql) => {
            await sql`
                CREATE TABLE IF NOT EXISTS artist_follows (
                    id SERIAL PRIMARY KEY,
                    pi_uid TEXT NOT NULL,
                    username TEXT,
                    artist_key TEXT NOT NULL,
                    artist_name TEXT NOT NULL,
                    created_at TIMESTAMPTZ DEFAULT NOW(),
                    UNIQUE (pi_uid, artist_key)
                );
            `;
        };

        const countFor = async (sql, key) => {
            const rows = await sql`
                SELECT COUNT(*)::int AS n
                FROM artist_follows
                WHERE artist_key = ${key};
            `;
            return rows[0]?.n || 0;
        };

        try {
            const sql = neon(process.env.POSTGRES_URL);

            if (req.method === "GET") {
                const key = normArtist(req.query?.artist);
                if (!key) {
                    return res.status(400).json({ error: "artist parameter required" });
                }
                await ensureFollowTable(sql);
                res.setHeader("Cache-Control", "public, s-maxage=15, stale-while-revalidate=60");
                return res.status(200).json({
                    success: true,
                    count: await countFor(sql, key)
                });
            }

            res.setHeader("Cache-Control", "no-store");

            const body = req.body || {};
            const authHeader = req.headers?.authorization || "";
            const accessToken = authHeader.startsWith("Bearer ")
                ? authHeader.substring(7).trim()
                : "";

            if (!accessToken) {
                return res.status(401).json({ error: "Pi authentication is required to follow bands" });
            }

            let piUser = null;
            try {
                const meResponse = await axios.get("https://api.minepi.com/v2/me", {
                    headers: { Authorization: `Bearer ${accessToken}` },
                    timeout: 8000
                });
                piUser = meResponse.data;
            } catch (piErr) {
                return res.status(401).json({ error: "Invalid or expired Pi authentication session" });
            }

            const piUid = piUser?.uid;
            if (!piUid) {
                return res.status(401).json({ error: "Could not verify Pi user" });
            }
            const username = sanitizeText(String(piUser?.username || ""), 100) || null;

            await ensureFollowTable(sql);

            const op = String(body.op || "status");

            if (op === "list") {
                const rows = await sql`
                    SELECT artist_key, artist_name, created_at
                    FROM artist_follows
                    WHERE pi_uid = ${piUid}
                    ORDER BY created_at DESC
                    LIMIT 500;
                `;
                return res.status(200).json({ success: true, follows: rows });
            }

            const artistName = sanitizeText(String(body.artist || ""), 150).replace(/\s+/g, " ").trim();
            const key = normArtist(artistName);
            if (!key) {
                return res.status(400).json({ error: "Artist name is required" });
            }

            if (op === "follow") {
                const total = await sql`
                    SELECT COUNT(*)::int AS n FROM artist_follows WHERE pi_uid = ${piUid};
                `;
                if ((total[0]?.n || 0) >= 500) {
                    return res.status(429).json({ error: "Follow limit reached" });
                }
                await sql`
                    INSERT INTO artist_follows (pi_uid, username, artist_key, artist_name)
                    VALUES (${piUid}, ${username}, ${key}, ${artistName})
                    ON CONFLICT (pi_uid, artist_key) DO NOTHING;
                `;
            } else if (op === "unfollow") {
                await sql`
                    DELETE FROM artist_follows
                    WHERE pi_uid = ${piUid} AND artist_key = ${key};
                `;
            } else if (op !== "status") {
                return res.status(400).json({ error: "Unknown follow operation" });
            }

            const mine = await sql`
                SELECT created_at FROM artist_follows
                WHERE pi_uid = ${piUid} AND artist_key = ${key}
                LIMIT 1;
            `;

            return res.status(200).json({
                success: true,
                following: mine.length > 0,
                followed_at: mine[0]?.created_at || null,
                count: await countFor(sql, key)
            });
        } catch (error) {
            console.error("Follow action error:", error);
            return res.status(500).json({ error: "Failed to process follow request" });
        }
    }

    // ==========================================
    // ☠ RITUAL REVIEWS & ARTIST GUESTBOOK ACTION
    // ==========================================
    const isReviewAction =
        req.query?.action === "reviews" ||
        req.body?.action === "inscribe_review";

    if (isReviewAction) {
        if (req.method === "GET") {
            res.setHeader("Cache-Control", "public, s-maxage=10, stale-while-revalidate=30");

            try {
                const sql = neon(process.env.POSTGRES_URL);
                const { relic_id, artist, type } = req.query;

                let reviews = [];

                if (relic_id) {
                    reviews = await sql`
                        SELECT
                            id,
                            target_type,
                            relic_id,
                            artist_name,
                            pi_username,
                            rating,
                            comment,
                            is_verified_keeper,
                            created_at
                        FROM ritual_reviews
                        WHERE relic_id = ${String(relic_id).trim()}
                          AND target_type = 'relic'
                        ORDER BY created_at DESC
                        LIMIT 50;
                    `;
                } else if (artist) {
                    const cleanArtist = String(artist).trim().toLowerCase();
                    if (type === "artist") {
                        reviews = await sql`
                            SELECT
                                id,
                                target_type,
                                relic_id,
                                artist_name,
                                pi_username,
                                rating,
                                comment,
                                is_verified_keeper,
                                created_at
                            FROM ritual_reviews
                            WHERE LOWER(TRIM(artist_name)) = ${cleanArtist}
                              AND target_type = 'artist'
                            ORDER BY created_at DESC
                            LIMIT 50;
                        `;
                    } else {
                        reviews = await sql`
                            SELECT
                                id,
                                target_type,
                                relic_id,
                                artist_name,
                                pi_username,
                                rating,
                                comment,
                                is_verified_keeper,
                                created_at
                            FROM ritual_reviews
                            WHERE LOWER(TRIM(artist_name)) = ${cleanArtist}
                            ORDER BY created_at DESC
                            LIMIT 50;
                        `;
                    }
                } else {
                    return res.status(400).json({ error: "relic_id or artist parameter required" });
                }

                return res.status(200).json({
                    success: true,
                    reviews: reviews || []
                });
            } catch (error) {
                console.error("GET /api/approved-relics?action=reviews error:", error);
                return res.status(500).json({ error: "Failed to load ritual chronicles" });
            }
        }

        if (req.method === "POST") {
            res.setHeader("Cache-Control", "no-store");

            try {
                const body = req.body || {};

                // ----------------------------------------------------
                // 1. EXTRACT & VERIFY PI ACCESS TOKEN SERVER-SIDE
                // ----------------------------------------------------
                const authHeader = req.headers?.authorization || "";
                let accessToken = null;

                if (authHeader.startsWith("Bearer ")) {
                    accessToken = authHeader.substring(7).trim();
                } else if (body.accessToken && typeof body.accessToken === "string") {
                    accessToken = body.accessToken.trim();
                }

                if (!accessToken) {
                    return res.status(401).json({
                        error: "Pi authentication is required to inscribe a review"
                    });
                }

                let verifiedPiUser = null;
                try {
                    const meResponse = await axios.get("https://api.minepi.com/v2/me", {
                        headers: {
                            Authorization: `Bearer ${accessToken}`
                        },
                        timeout: 8000
                    });
                    verifiedPiUser = meResponse.data;
                } catch (piErr) {
                    console.error("Pi user verification failed:", piErr.response?.data || piErr.message);
                    return res.status(401).json({
                        error: "Invalid or expired Pi authentication session"
                    });
                }

                const verifiedPiUid = verifiedPiUser?.uid;
                const verifiedPiUsername = sanitizeText(
                    String(verifiedPiUser?.username || "").replace(/^@/, ""),
                    100
                );

                if (!verifiedPiUid || !verifiedPiUsername) {
                    return res.status(401).json({
                        error: "Could not verify authentic Pi user identity"
                    });
                }

                // ----------------------------------------------------
                // 2. VALIDATE REVIEW PAYLOAD
                // ----------------------------------------------------
                const target_type = body.target_type === "artist" ? "artist" : "relic";
                const relic_id = body.relic_id ? sanitizeText(String(body.relic_id), 100) : null;
                const artist_name = sanitizeText(String(body.artist_name || ""), 150);
                const comment = sanitizeText(String(body.comment || ""), 500);

                let rating = null;
                if (body.rating !== undefined && body.rating !== null && body.rating !== "") {
                    const parsed = parseInt(body.rating, 10);
                    if (!isNaN(parsed) && parsed >= 1 && parsed <= 5) {
                        rating = parsed;
                    }
                }

                if (!artist_name) {
                    return res.status(400).json({ error: "Artist name is required" });
                }

                if (comment.length < 3) {
                    return res.status(400).json({ error: "Testimony must be at least 3 characters long" });
                }

                if (target_type === "relic" && !relic_id) {
                    return res.status(400).json({ error: "Relic ID is required for release reviews" });
                }

                if (target_type === "relic" && !rating) {
                    rating = 5;
                }

                const sql = neon(process.env.POSTGRES_URL);

                // ----------------------------------------------------
                // 3. RATE LIMITING (BY VERIFIED PI UID)
                // ----------------------------------------------------
                const recent = await sql`
                    SELECT id FROM ritual_reviews
                    WHERE pi_uid = ${verifiedPiUid}
                      AND created_at > NOW() - INTERVAL '10 seconds'
                    LIMIT 1;
                `;

                if (recent.length > 0) {
                    return res.status(429).json({
                        error: "Please wait a few seconds before inscribing another testimony."
                    });
                }

                // ----------------------------------------------------
                // 4. VERIFY "VERIFIED RELIC KEEPER" BADGE VIA PURCHASES
                // ----------------------------------------------------
                let isVerifiedKeeper = false;

                if (target_type === "relic" && relic_id) {
                    try {
                        const purchases = await sql`
                            SELECT 1 FROM purchases
                            WHERE user_uid = ${verifiedPiUid}
                              AND relic_id = ${relic_id}
                            LIMIT 1;
                        `;
                        if (purchases.length > 0) {
                            isVerifiedKeeper = true;
                        }
                    } catch (checkErr) {
                        console.warn("Verified keeper check warning (relic):", checkErr);
                    }
                } else if (target_type === "artist" && artist_name) {
                    try {
                        const cleanArtist = artist_name.trim().toLowerCase();
                        const purchases = await sql`
                            SELECT 1 FROM purchases p
                            INNER JOIN relics r ON r.relic_id = p.relic_id
                            WHERE p.user_uid = ${verifiedPiUid}
                              AND LOWER(TRIM(r.artist)) = ${cleanArtist}
                            LIMIT 1;
                        `;
                        if (purchases.length > 0) {
                            isVerifiedKeeper = true;
                        }
                    } catch (checkErr) {
                        console.warn("Verified keeper check warning (artist):", checkErr);
                    }
                }

                // ----------------------------------------------------
                // 5. INSCRIBE REVIEW INTO NEON
                // ----------------------------------------------------
                const inserted = await sql`
                    INSERT INTO ritual_reviews (
                        target_type,
                        relic_id,
                        artist_name,
                        pi_uid,
                        pi_username,
                        rating,
                        comment,
                        is_verified_keeper
                    ) VALUES (
                        ${target_type},
                        ${relic_id},
                        ${artist_name},
                        ${verifiedPiUid},
                        ${verifiedPiUsername},
                        ${rating},
                        ${comment},
                        ${isVerifiedKeeper}
                    )
                    RETURNING
                        id,
                        target_type,
                        relic_id,
                        artist_name,
                        pi_username,
                        rating,
                        comment,
                        is_verified_keeper,
                        created_at;
                `;

                return res.status(200).json({
                    success: true,
                    review: inserted[0]
                });
            } catch (error) {
                console.error("POST inscribe_review error:", error);
                return res.status(500).json({ error: "Failed to inscribe testimony" });
            }
        }
    }

    // ==========================================
    // ☠ PUBLIC APPROVED RELICS CATALOG
    // ==========================================
    if (req.method !== "GET") {
        return res.status(405).json({
            error: "Method not allowed"
        });
    }

    try {

        const sql =
            neon(process.env.POSTGRES_URL);

        const s3 = new S3Client({
            endpoint:
                process.env.AWS_ENDPOINT_URL_S3,

            region:
                process.env.AWS_REGION,

            credentials: {
                accessKeyId:
                    process.env.AWS_ACCESS_KEY_ID,

                secretAccessKey:
                    process.env.AWS_SECRET_ACCESS_KEY
            },

            forcePathStyle: true
        });

        const relics = await sql`
    SELECT
        r.id,
        r.relic_id,
        r.artist,
        r.release_title,
        r.country,
        r.genre,
        r.release_year,
        r.description,

        COALESCE(
    NULLIF(ap.bio, ''),
    r.bio
) AS bio,

COALESCE(
  NULLIF(ap.public_email, ''),
  NULLIF(r.public_email, '')
) AS "publicEmail",

        r.cover,

        COALESCE(
    NULLIF(r.artist_image, ''),
    ap.artist_image
) AS artist_image,

COALESCE(
    NULLIF(r.banner, ''),
    ap.banner
) AS banner,

        r.price_pi,
        r.price_eur,
        r.supporters,

(
  COALESCE(ap.links, '{}'::jsonb) ||
  COALESCE(r.links, '{}'::jsonb)
) AS links,

        r.tracks,
        r.similar_artists,
        r.approved_at,
        r.status

    FROM relics r

    LEFT JOIN artist_profiles ap
  ON (
    (
      r.creator_pi_uid IS NOT NULL
      AND ap.creator_pi_uid = r.creator_pi_uid
    )
    OR (
      r.creator_pi_uid IS NULL
      AND r.contact_email IS NOT NULL
      AND LOWER(ap.creator_email) = LOWER(r.contact_email)
    )
  )

    WHERE r.status = 'approved'

    ORDER BY r.approved_at DESC;
`;

const signPublicImage = async (objectKey) => {
    if (
        !objectKey ||
        !objectKey.startsWith("artist-images/")
    ) {
        return objectKey;
    }

    const command = new GetObjectCommand({
        Bucket: "ossvarium-private-audio",
        Key: objectKey
    });

    return await getSignedUrl(
        s3,
        command,
        {
            expiresIn: 3600
        }
    );
};

const signLinks = async (links) => {
    if (!links || typeof links !== "object") {
        return links;
    }

    const rawPhotos = links.photos || links.gallery || links.vault;
    if (!rawPhotos) {
        return links;
    }

    let photoList = [];
    if (Array.isArray(rawPhotos)) {
        photoList = rawPhotos;
    } else if (typeof rawPhotos === "string") {
        photoList = rawPhotos.split(/[\r\n,]+/).map(s => s.trim()).filter(Boolean);
    }

    const signedPhotos = await Promise.all(
        photoList.map(async (item) => {
            if (typeof item === "string") {
                if (item.startsWith("artist-images/")) {
                    return await signPublicImage(item);
                }
                return item;
            }
            if (item && typeof item === "object") {
                const url = String(item.url || item.src || item.image || "").trim();
                if (url.startsWith("artist-images/")) {
                    const signedUrl = await signPublicImage(url);
                    return {
                        ...item,
                        url: signedUrl
                    };
                }
            }
            return item;
        })
    );

    return {
        ...links,
        photos: signedPhotos
    };
};

const relicsWithSignedImages =
    await Promise.all(
        relics.map(async (relic) => ({
            ...relic,

            cover:
                await signPublicImage(
                    relic.cover
                ),

            artist_image:
                await signPublicImage(
                    relic.artist_image
                ),

            banner:
                await signPublicImage(
                    relic.banner
                ),

            links:
                await signLinks(
                    relic.links
                )

        }))
    );

    res.setHeader("Cache-Control", "public, s-maxage=120, stale-while-revalidate=600");
    return res.status(200).json({
        success: true,
        relics: relicsWithSignedImages
    });

    } catch (error) {

        console.error(
            "OSSVARIUM approved relics error:",
            error
        );

        return res.status(500).json({
            error: "Failed to load approved relics"
        });
    }
};