const { neon } = require("@neondatabase/serverless");
const { Resend } = require("resend");
const crypto = require("crypto");

const resend = new Resend(
    process.env.RESEND_API_KEY
);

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

const RADIO_MP3_MAX_BYTES = 100 * 1024 * 1024;

function radioText(value, maxLength) {
    return String(value || "")
        .replace(/<[^>]*>/g, "")
        .trim()
        .slice(0, maxLength);
}

function parseYoutubeId(value) {
    const raw = String(value || "").trim();
    if (/^[A-Za-z0-9_-]{11}$/.test(raw)) return raw;
    try {
        const url = new URL(raw);
        const host = url.hostname.replace(/^www\.|^m\./, "");
        let id = "";
        if (host === "youtu.be") {
            id = url.pathname.slice(1).split("/")[0];
        } else if (host === "youtube.com" || host === "youtube-nocookie.com" || host === "music.youtube.com") {
            if (url.pathname === "/watch") {
                id = url.searchParams.get("v") || "";
            } else {
                const parts = url.pathname.split("/").filter(Boolean);
                if (["shorts", "live", "embed", "v"].includes(parts[0])) id = parts[1] || "";
            }
        }
        return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
    } catch (_) {
        return null;
    }
}

module.exports = async function handler(req, res) {

    if (
    req.method !== "POST" &&
    req.method !== "GET"
) {
    return res.status(405).json({
        error: "Method not allowed"
    });
}
    try {

        const sql = neon(process.env.POSTGRES_URL);

        // ---------------------------------
        // RADIO HOST APPLICATION (DISPATCH TO ARCHON)
        // ---------------------------------
        if (
            req.method === "POST" &&
            req.body?.action === "apply_radio_host"
        ) {
            const hostName = String(req.body?.hostName || "").trim();
            const showTitle = String(req.body?.showTitle || "").trim();
            const email = String(req.body?.email || "").trim().toLowerCase();
            const demoUrl = String(req.body?.demoUrl || "").trim();
            const description = String(req.body?.description || "").trim();

            if (!hostName || !email || !showTitle) {
                return res.status(400).json({
                    error: "Host name, show title, and contact email are required."
                });
            }

            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                return res.status(400).json({
                    error: "Please enter a valid contact email."
                });
            }

            if (req.body?.consent !== true) {
                return res.status(400).json({
                    error: "Please confirm that you own or have permission to share your show."
                });
            }

            // Save the application for the Admin Chamber (RADIO SHOWS).
            // An existing approved host is never downgraded by a new pitch.
            try {
                await ensureRadioTables(sql);
                await sql`
                    INSERT INTO radio_hosts (
                        email, host_name, show_title, genre, demo_url, pi_wallet, status, consent_at
                    )
                    VALUES (
                        ${email},
                        ${radioText(hostName, 120)},
                        ${radioText(showTitle, 150)},
                        ${radioText(req.body?.genre, 150) || null},
                        ${radioText(demoUrl, 500) || null},
                        ${radioText(req.body?.piWallet, 120) || null},
                        'pending',
                        NOW()
                    )
                    ON CONFLICT (email) DO UPDATE SET
                        host_name = CASE WHEN radio_hosts.status = 'pending' THEN EXCLUDED.host_name ELSE radio_hosts.host_name END,
                        show_title = CASE WHEN radio_hosts.status = 'pending' THEN EXCLUDED.show_title ELSE radio_hosts.show_title END,
                        genre = COALESCE(EXCLUDED.genre, radio_hosts.genre),
                        demo_url = COALESCE(EXCLUDED.demo_url, radio_hosts.demo_url),
                        pi_wallet = COALESCE(EXCLUDED.pi_wallet, radio_hosts.pi_wallet),
                        consent_at = NOW(),
                        updated_at = NOW();
                `;
            } catch (saveErr) {
                console.error("Radio host application save error:", saveErr);
                return res.status(500).json({
                    error: "Failed to save application"
                });
            }

            try {
                if (process.env.RESEND_API_KEY) {
                    await resend.emails.send({
                        from: "OSSVARIUM <verification@ossvarium.com>",
                        to: "contact@ossvarium.com",
                        reply_to: email,
                        subject: `📻 Radio Host Pitch: ${hostName} - \"${showTitle}\"`,
                        text: `NEW OSSVARIUM RADIO HOST APPLICATION\n\n` +
                              `Host/DJ: ${hostName}\n` +
                              `Show Title: ${showTitle}\n` +
                              `Contact Email: ${email}\n` +
                              `Demo / Stream URL: ${demoUrl || "None provided"}\n\n` +
                              `Details:\n${description || "None provided"}\n\n` +
                              `Transmitted via Ossvarium Catacomb Radio.`
                    });
                }

                return res.status(200).json({
                    success: true,
                    message: "Application transmitted to the Archon."
                });
            } catch (err) {
                console.error("Radio host application email error:", err);
                return res.status(500).json({
                    error: "Failed to send email"
                });
            }
        }

        if (
    req.method === "POST" &&
    req.body?.action === "send_email_verification"
) {
    const email =
        String(req.body?.email || "")
            .trim()
            .toLowerCase();

    if (!email) {
        return res.status(400).json({
            error: "Email is required"
        });
    }

    const verificationCode =
        String(
            Math.floor(
                100000 + Math.random() * 900000
            )
        );

        const expiresAt =
    new Date(
        Date.now() + 10 * 60 * 1000
    );

await sql`
    DELETE FROM creator_email_verifications
    WHERE
        email = ${email}
        AND verified_at IS NULL;
`;

await sql`
    INSERT INTO creator_email_verifications (
        email,
        verification_code,
        expires_at
    )
    VALUES (
        ${email},
        ${verificationCode},
        ${expiresAt.toISOString()}
    );
`;

    const { error } =
        await resend.emails.send({
            from:
                "OSSVARIUM <verification@ossvarium.com>",

            to: email,

            subject:
                req.body?.purpose === "radio_host"
                    ? "OSSVARIUM Radio Host Verification"
                    : "OSSVARIUM Creator Verification",

            text:
                `Your OSSVARIUM verification code is: ${verificationCode}`
        });

    if (error) {
        console.error(
            "OSSVARIUM Resend error:",
            error
        );

        return res.status(500).json({
            error:
                "Verification email could not be sent"
        });
    }

    return res.status(200).json({
        success: true,
        message:
            "Verification email sent"
    });
}

if (
    req.method === "POST" &&
    req.body?.action === "verify_email_code"
) {
    const email =
        String(req.body?.email || "")
            .trim()
            .toLowerCase();

    const verificationCode =
        String(req.body?.code || "")
            .trim();

    if (!email || !verificationCode) {
        return res.status(400).json({
            error:
                "Email and verification code are required"
        });
    }

    const verification = await sql`
        SELECT
            id,
            email,
            expires_at
        FROM creator_email_verifications
        WHERE
            email = ${email}
            AND verification_code = ${verificationCode}
            AND verified_at IS NULL
            AND expires_at > NOW()
        ORDER BY created_at DESC
        LIMIT 1;
    `;

    if (verification.length === 0) {
        return res.status(401).json({
            error:
                "Invalid or expired verification code"
        });
    }

    await sql`
        UPDATE creator_email_verifications
        SET verified_at = NOW()
        WHERE id = ${verification[0].id};
    `;

        let linkedPiUid = null;
    const verifyAuthHeader = req.headers.authorization || "";
    if (verifyAuthHeader.startsWith("Bearer ")) {
        const verifyAccessToken = verifyAuthHeader.substring(7);
        try {
            const piResponse = await fetch("https://api.minepi.com/v2/me", {
                headers: { Authorization: `Bearer ${verifyAccessToken}` }
            });
            if (piResponse.ok) {
                const piUser = await piResponse.json();
                if (piUser?.uid) {
                    linkedPiUid = String(piUser.uid);
                    await sql`
                        UPDATE relics
                        SET creator_pi_uid = ${linkedPiUid}
                        WHERE LOWER(contact_email) = ${email}
                        AND (creator_pi_uid IS NULL OR creator_pi_uid = ${""});
                    `;
                    await sql`
                        UPDATE artist_profiles
                        SET creator_pi_uid = ${linkedPiUid}
                        WHERE LOWER(creator_email) = ${email}
                        AND (creator_pi_uid IS NULL OR creator_pi_uid = ${""});
                    `;
                }
            }
        } catch (piErr) {
            console.warn("OSSVARIUM Pi linking notice:", piErr.message);
        }
    }


    const sessionExpiresAt =
    Date.now() + 24 * 60 * 60 * 1000;

const sessionPayload =
    Buffer.from(
        JSON.stringify({
            email,
            expiresAt: sessionExpiresAt
        })
    ).toString("base64url");

const sessionSignature =
    crypto
        .createHmac(
            "sha256",
            process.env.CREATOR_SESSION_SECRET
        )
        .update(sessionPayload)
        .digest("base64url");

const creatorSession =
    `${sessionPayload}.${sessionSignature}`;

return res.status(200).json({
    success: true,
    message:
        "Email verified successfully",
    creatorSession,
    expiresAt:
        new Date(sessionExpiresAt)
            .toISOString()
});
}

        let verifiedCreatorPiUid = null;
let verifiedCreatorPiUsername = null;

let verifiedCreatorEmail = null;

const creatorSessionHeader =
    req.headers["x-creator-session"] || "";

const hasPiAuthorization =
    String(
        req.headers.authorization || ""
    ).startsWith("Bearer ");

if (creatorSessionHeader) {


    try {

        const [
            sessionPayload,
            sessionSignature
        ] = creatorSessionHeader.split(".");

        if (
            !sessionPayload ||
            !sessionSignature
        ) {
            throw new Error(
                "Invalid creator session format"
            );
        }

        const expectedSignature =
            crypto
                .createHmac(
                    "sha256",
                    process.env.CREATOR_SESSION_SECRET
                )
                .update(sessionPayload)
                .digest("base64url");

        const suppliedBuffer =
            Buffer.from(sessionSignature);

        const expectedBuffer =
            Buffer.from(expectedSignature);

        if (
            suppliedBuffer.length !==
                expectedBuffer.length ||
            !crypto.timingSafeEqual(
                suppliedBuffer,
                expectedBuffer
            )
        ) {
            throw new Error(
                "Invalid creator session signature"
            );
        }

        const sessionData =
            JSON.parse(
                Buffer.from(
                    sessionPayload,
                    "base64url"
                ).toString("utf8")
            );

        if (
            !sessionData.email ||
            !sessionData.expiresAt ||
            Date.now() >=
                Number(sessionData.expiresAt)
        ) {
            throw new Error(
                "Creator session expired"
            );
        }

        verifiedCreatorEmail =
            String(sessionData.email)
                .trim()
                .toLowerCase();


    } catch (error) {

        console.error(
            "OSSVARIUM creator session error:",
            error
        );

                if (!hasPiAuthorization) {
            return res.status(401).json({
                error:
                    "Invalid or expired creator session"
            });
        }

    }
}

const authHeader =
    req.headers.authorization || "";

if (authHeader.startsWith("Bearer ")) {

    const accessToken =
        authHeader.substring(7);

    try {

        const piResponse = await fetch(
            "https://api.minepi.com/v2/me",
            {
                headers: {
                    Authorization:
                        `Bearer ${accessToken}`
                }
            }
        );

        if (!piResponse.ok) {
            throw new Error(
                "Pi authentication verification failed"
            );
        }

        const piUser =
            await piResponse.json();

        verifiedCreatorPiUid =
            piUser.uid || null;

        verifiedCreatorPiUsername =
            piUser.username || null;

    } catch (error) {

        console.error(
            "OSSVARIUM creator Pi verification error:",
            error
        );

        return res.status(401).json({
            error: "Invalid Pi authentication"
        });
    }
}

if (verifiedCreatorPiUid && verifiedCreatorEmail) {
    try {
        await sql`
            UPDATE relics
            SET creator_pi_uid = ${verifiedCreatorPiUid}
            WHERE LOWER(contact_email) = ${verifiedCreatorEmail}
            AND (creator_pi_uid IS NULL OR creator_pi_uid = ${""});
        `;
        await sql`
            UPDATE artist_profiles
            SET creator_pi_uid = ${verifiedCreatorPiUid}
            WHERE LOWER(creator_email) = ${verifiedCreatorEmail}
            AND (creator_pi_uid IS NULL OR creator_pi_uid = ${""});
        `;
    } catch (autoLinkErr) {
        console.warn("OSSVARIUM auto-link notice:", autoLinkErr.message);
    }
}


// ---------------------------------
// RADIO HOST PANEL (email session, no Pi needed)
// ---------------------------------
const radioHostAction = String(req.body?.action || "");

if (
    req.method === "POST" &&
    ["host_panel", "host_submit_episode", "host_remove_episode"].includes(radioHostAction)
) {
    if (!verifiedCreatorEmail) {
        return res.status(401).json({
            error: "Host login required"
        });
    }

    await ensureRadioTables(sql);

    const hostRows = await sql`
        SELECT id, email, host_name, show_title, status, trusted
        FROM radio_hosts
        WHERE email = ${verifiedCreatorEmail}
        LIMIT 1;
    `;
    const host = hostRows[0] || null;

    const loadHostEpisodes = async () => sql`
        SELECT id, title, description, media_type, youtube_id, (audio_key IS NOT NULL) AS has_audio,
               bands, status, created_at, published_at
        FROM radio_episodes
        WHERE host_id = ${host.id}
          AND status <> 'removed'
        ORDER BY created_at DESC
        LIMIT 100;
    `;

    if (radioHostAction === "host_panel") {
        return res.status(200).json({
            success: true,
            email: verifiedCreatorEmail,
            host: host
                ? {
                    host_name: host.host_name,
                    show_title: host.show_title,
                    status: host.status,
                    trusted: host.trusted
                }
                : null,
            episodes: host && host.status === "approved" ? await loadHostEpisodes() : [],
            mp3MaxBytes: RADIO_MP3_MAX_BYTES
        });
    }

    if (!host || host.status !== "approved") {
        return res.status(403).json({
            error: "Your host account is not approved yet"
        });
    }

    if (radioHostAction === "host_remove_episode") {
        const episodeId = Number(req.body?.episodeId);
        if (!Number.isSafeInteger(episodeId) || episodeId <= 0) {
            return res.status(400).json({ error: "Invalid episode" });
        }
        const removed = await sql`
            UPDATE radio_episodes
            SET status = 'removed'
            WHERE id = ${episodeId}
              AND host_id = ${host.id}
            RETURNING id;
        `;
        if (removed.length === 0) {
            return res.status(404).json({ error: "Episode not found" });
        }
        return res.status(200).json({
            success: true,
            episodes: await loadHostEpisodes()
        });
    }

    // host_submit_episode
    if (req.body?.consent !== true) {
        return res.status(400).json({
            error: "Please confirm that you own or have permission to share this episode and its music."
        });
    }

    const title = radioText(req.body?.title, 150);
    const description = radioText(req.body?.description, 1500);
    const mediaType = String(req.body?.mediaType || "");
    const bands = (Array.isArray(req.body?.bands) ? req.body.bands : [])
        .map(b => radioText(b, 100))
        .filter(Boolean)
        .slice(0, 6);

    if (!title) {
        return res.status(400).json({ error: "Episode title is required" });
    }

    if (!["youtube", "mp3"].includes(mediaType)) {
        return res.status(400).json({ error: "Choose YouTube link or MP3" });
    }

    const pendingCount = await sql`
        SELECT COUNT(*)::int AS count
        FROM radio_episodes
        WHERE host_id = ${host.id} AND status = 'pending';
    `;
    if (pendingCount[0].count >= 20) {
        return res.status(429).json({
            error: "Too many episodes are waiting for review. Please wait for approval."
        });
    }

    let youtubeId = null;
    let audioKey = null;
    let audioSize = null;

    // MP3 check: used for MP3 episodes and for the optional
    // audio version of a YouTube episode (plays with the screen locked)
    const checkPodcastMp3 = async (rawKey) => {
        const key = String(rawKey || "").trim();
        if (!/^podcast-audio\/[a-zA-Z0-9._-]+$/.test(key)) {
            return { error: "Invalid MP3 upload", code: 400 };
        }

        const owned = await sql`
            SELECT id FROM podcast_uploads
            WHERE object_key = ${key}
              AND host_email = ${verifiedCreatorEmail}
            LIMIT 1;
        `;
        if (owned.length === 0) {
            return { error: "MP3 upload not found", code: 403 };
        }

        const used = await sql`
            SELECT id FROM radio_episodes WHERE audio_key = ${key} LIMIT 1;
        `;
        if (used.length > 0) {
            return { error: "This MP3 is already used by another episode", code: 400 };
        }

        try {
            const { S3Client, HeadObjectCommand } = require("@aws-sdk/client-s3");
            const s3 = new S3Client({
                endpoint: process.env.AWS_ENDPOINT_URL_S3,
                region: process.env.AWS_REGION,
                credentials: {
                    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
                    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY
                },
                forcePathStyle: true
            });
            const info = await s3.send(new HeadObjectCommand({
                Bucket: "ossvarium-private-audio",
                Key: key
            }));
            const size = Number(info.ContentLength);
            if (
                info.ContentType !== "audio/mpeg" ||
                !Number.isSafeInteger(size) ||
                size <= 0 ||
                size > RADIO_MP3_MAX_BYTES
            ) {
                return { error: "MP3 must be 100 MB or smaller", code: 400 };
            }
            return { key, size };
        } catch (headErr) {
            console.error("Podcast MP3 check error:", headErr);
            return { error: "MP3 upload was not completed. Please upload it again.", code: 400 };
        }
    };

    if (mediaType === "youtube") {
        youtubeId = parseYoutubeId(req.body?.youtubeUrl);
        if (!youtubeId) {
            return res.status(400).json({ error: "Please paste a valid YouTube link" });
        }
        // Optional audio version of the same episode
        if (req.body?.audioKey) {
            const mp3 = await checkPodcastMp3(req.body.audioKey);
            if (mp3.error) return res.status(mp3.code).json({ error: mp3.error });
            audioKey = mp3.key;
            audioSize = mp3.size;
        }
    } else {
        const mp3 = await checkPodcastMp3(req.body?.audioKey);
        if (mp3.error) return res.status(mp3.code).json({ error: mp3.error });
        audioKey = mp3.key;
        audioSize = mp3.size;
    }

    const newStatus = host.trusted ? "published" : "pending";

    const inserted = await sql`
        INSERT INTO radio_episodes (
            host_id, title, description, media_type, youtube_id, audio_key, audio_size,
            bands, status, consent_at, published_at
        )
        VALUES (
            ${host.id}, ${title}, ${description || null}, ${mediaType}, ${youtubeId}, ${audioKey}, ${audioSize},
            ${JSON.stringify(bands)}::jsonb, ${newStatus}, NOW(),
            ${newStatus === "published" ? new Date().toISOString() : null}
        )
        RETURNING id, status;
    `;

    if (newStatus === "pending" && process.env.RESEND_API_KEY) {
        try {
            await resend.emails.send({
                from: "OSSVARIUM <verification@ossvarium.com>",
                to: "contact@ossvarium.com",
                subject: `📻 New radio episode awaiting approval: ${host.host_name} - "${title}"`,
                text: `Host: ${host.host_name} (${host.email})\nEpisode: ${title}\nType: ${mediaType === "youtube" ? (audioKey ? "YouTube + MP3" : "YouTube") : "MP3"}\n\nReview it in the Admin Chamber → RADIO SHOWS.`
            });
        } catch (mailErr) {
            console.warn("Radio episode notice email:", mailErr.message);
        }
    }

    return res.status(200).json({
        success: true,
        episode: inserted[0],
        episodes: await loadHostEpisodes()
    });
}

// ---------------------------------
// MY RELICS (GET)
// ---------------------------------

if (req.method === "GET") {

    if (
    !verifiedCreatorPiUid &&
    !verifiedCreatorEmail
) {
    return res.status(401).json({
        error:
            "Creator authentication required"
    });
}

    const relics = await sql`
    SELECT
        r.id,
        r.relic_id,
        r.artist,
        r.release_title,
        r.status,
        r.created_at,
        r.cover,
        r.genre,
        r.country,
        r.tracks,
        r.release_year,
        r.description,
        r.bio,

        COUNT(p.id)::int AS track_sales,

        COALESCE(
    SUM(p.amount_pi)
        FILTER (
            WHERE p.payment_method = 'pi'
        ),
    0
)
+
COALESCE(
    (
        SELECT SUM(s.amount_pi)
        FROM artist_supports s
        WHERE
            s.creator_pi_uid = ${verifiedCreatorPiUid}
            AND s.relic_id = r.relic_id
            AND s.status = 'completed'
    ),
    0
) AS gross_pi,

COALESCE(
    SUM(p.artist_share_pi)
        FILTER (
            WHERE p.payment_method = 'pi'
        ),
    0
)
+
COALESCE(
    (
        SELECT SUM(s.artist_share_pi)
        FROM artist_supports s
            WHERE
    s.creator_pi_uid = ${verifiedCreatorPiUid}
    AND s.relic_id = r.relic_id
    AND s.status = 'completed'
    ),
    0
) AS pi_earned,

COALESCE(
    SUM(p.ossvarium_fee_pi)
        FILTER (
            WHERE p.payment_method = 'pi'
        ),
    0
)
+
COALESCE(
    (
        SELECT SUM(s.ossvarium_fee_pi)
        FROM artist_supports s
        WHERE
            s.creator_pi_uid = ${verifiedCreatorPiUid}
            AND s.relic_id = r.relic_id
            AND s.status = 'completed'
    ),
    0
) AS ossvarium_fee_pi

    FROM relics r

    LEFT JOIN purchases p
        ON p.relic_id = r.relic_id

    WHERE
(

(
    CAST(${verifiedCreatorPiUid} AS TEXT) IS NOT NULL
    AND
    r.creator_pi_uid = ${verifiedCreatorPiUid}
)
OR
(
    CAST(${verifiedCreatorEmail} AS TEXT) IS NOT NULL
    AND
    LOWER(r.contact_email) = ${verifiedCreatorEmail}
)

)

AND r.status <> 'rejected'

    GROUP BY
        r.id,
        r.relic_id,
        r.artist,
        r.release_title,
        r.status,
        r.created_at,
        r.cover,
        r.genre,
        r.country,
        r.tracks,
        r.release_year,
        r.description,
        r.bio

    ORDER BY
        r.created_at DESC;
`;

const salesHistory = await sql`
    SELECT
        p.id,
        p.relic_id,
        p.track_title,
        p.amount_pi,
        p.artist_share_pi,
        p.ossvarium_fee_pi,
        p.amount_eur,
        p.artist_share_eur,
        p.ossvarium_fee_eur,
        p.payment_method,
        p.created_at,
        r.artist,
        r.release_title
    FROM purchases p

    INNER JOIN relics r
        ON r.relic_id = p.relic_id

    WHERE
(
    ${verifiedCreatorPiUid}::text IS NOT NULL
    AND
    r.creator_pi_uid = ${verifiedCreatorPiUid}::text
)
OR
(
    ${verifiedCreatorPiUid}::text IS NULL
    AND
    ${verifiedCreatorEmail}::text IS NOT NULL
    AND
    LOWER(r.contact_email) = ${verifiedCreatorEmail}::text
)

    ORDER BY
        p.created_at DESC;
`;

let supportHistory = [];

if (verifiedCreatorPiUid) {
    supportHistory = await sql`
        SELECT
            s.relic_id,
            s.track_title,
            s.amount_pi,
            s.artist_share_pi,
            s.ossvarium_fee_pi,
            s.created_at,
            r.artist,
            r.release_title

        FROM artist_supports s

        INNER JOIN relics r
            ON r.relic_id = s.relic_id

        WHERE
            s.creator_pi_uid = ${verifiedCreatorPiUid}
            AND s.status = 'completed'

        ORDER BY
            s.created_at DESC;
    `;
}

let payoutSummary = [{
    paid_out_pi: 0,
    pending_payout_pi: 0
}];

if (verifiedCreatorPiUid) {
    payoutSummary = await sql`
        SELECT
            COALESCE(
                SUM(amount_pi)
                    FILTER (WHERE status = 'completed'),
                0
            ) AS paid_out_pi,

            COALESCE(
                SUM(amount_pi)
                    FILTER (WHERE status = 'pending'),
                0
            ) AS pending_payout_pi

        FROM creator_payouts

        WHERE
            creator_pi_uid =
                ${verifiedCreatorPiUid};
    `;
}

let payoutHistory = [];

if (verifiedCreatorPiUid) {
    payoutHistory = await sql`
        SELECT
            id,
            amount_pi,
            status,
            pi_payment_id,
            txid,
            created_at,
            completed_at
        FROM creator_payouts
        WHERE
            creator_pi_uid =
                ${verifiedCreatorPiUid}
        ORDER BY
            created_at DESC;
    `;
}

const totalEarnedPi =
    relics.reduce(
        (sum, relic) =>
            sum + Number(relic.pi_earned || 0),
        0
    );

const paidOutPi =
    Number(
        payoutSummary[0]?.paid_out_pi || 0
    );

const pendingPayoutPi =
    Number(
        payoutSummary[0]?.pending_payout_pi || 0
    );

const availableBalancePi =
    Math.max(
        0,
        totalEarnedPi -
        paidOutPi -
        pendingPayoutPi
    );

    const artistProfile = await sql`
    SELECT
        id,
        creator_pi_uid,
        creator_pi_username,
        creator_email,
        artist_name,
        bio,
        artist_image,
        banner,
        links,
        created_at,
        updated_at
    FROM artist_profiles
    WHERE
        (
            ${verifiedCreatorPiUid}::text IS NOT NULL
            AND creator_pi_uid = ${verifiedCreatorPiUid}::text
        )
        OR
        (
            ${verifiedCreatorPiUid}::text IS NULL
            AND ${verifiedCreatorEmail}::text IS NOT NULL
            AND LOWER(creator_email) = ${verifiedCreatorEmail}::text
        )
    LIMIT 1;
`;

    return res.status(200).json({
    success: true,
    username: verifiedCreatorPiUsername,
    relics,
    earnings: {
        total_earned_pi:
            Number(totalEarnedPi.toFixed(4)),

        pending_payout_pi:
            Number(pendingPayoutPi.toFixed(4)),

        paid_out_pi:
            Number(paidOutPi.toFixed(4)),

        available_balance_pi:
    Number(availableBalancePi.toFixed(4))
},
payout_history: payoutHistory,
sales_history: salesHistory,
support_history: supportHistory,
artist_profile: artistProfile[0] || null
});

}

if (
    req.method === "POST" &&
    req.body?.action === "update_relic"
) {
    if (!verifiedCreatorPiUid) {
        return res.status(401).json({
            error: "Pi login required"
        });
    }

    const relicId =
        String(req.body?.relicId || "").trim();

    if (!relicId) {
        return res.status(400).json({
            error: "Relic ID is required"
        });
    }

    const ownedRelics = await sql`
        SELECT
            relic_id,
            artist,
            release_title,
            genre,
            country,
            release_year
        FROM relics
        WHERE
            relic_id = ${relicId}
            AND creator_pi_uid = ${verifiedCreatorPiUid}
        LIMIT 1;
    `;

    if (ownedRelics.length === 0) {
        return res.status(403).json({
            error: "Relic not found or not owned by creator"
        });
    }

    return res.status(200).json({
        success: true,
        relic: ownedRelics[0]
    });
}

if (
    req.method === "POST" &&
    req.body?.action === "request_payout"
) {
    if (!verifiedCreatorPiUid) {
        return res.status(401).json({
            error: "Pi login required"
        });
    }

    const payoutMethod =
    String(
        req.body?.payoutMethod || "pi"
    )
        .trim()
        .toLowerCase();

    if (
    payoutMethod !== "pi" &&
    payoutMethod !== "eur"
) {
    return res.status(400).json({
        error: "Invalid payout method"
    });
}

    // -------------------------------------------------
    // 1. RESUME AN EXISTING PENDING PAYOUT FIRST
    // -------------------------------------------------

    if (payoutMethod === "pi") {

    const existingPendingPayouts = await sql`
    SELECT
        id,
        amount_pi,
        payout_method,
        status,
        pi_payment_id,
        txid,
        created_at
    FROM creator_payouts
    WHERE
        creator_pi_uid = ${verifiedCreatorPiUid}
        AND status = 'pending'
        AND payout_method = 'pi'
    ORDER BY created_at ASC
    LIMIT 1;
`;

    if (existingPendingPayouts.length > 0) {
        const existingPayout = existingPendingPayouts[0];

        // ---------------------------------------------
        // 2. RECOVER OR CREATE PI PAYMENT ID
        // ---------------------------------------------

        if (!existingPayout.pi_payment_id) {
            const incompletePaymentsResponse =
    await pi.getIncompleteServerPayments();

const incompletePayments =
    Array.isArray(incompletePaymentsResponse)
        ? incompletePaymentsResponse
        : incompletePaymentsResponse
            ?.incomplete_server_payments || [];

            const matchingIncompletePayment =
                incompletePayments.find(
                    payment =>
                        Number(payment.metadata?.payoutId) ===
                        Number(existingPayout.id)
                );

            if (matchingIncompletePayment) {
                existingPayout.pi_payment_id =
                    matchingIncompletePayment.identifier;

                await sql`
                    UPDATE creator_payouts
                    SET pi_payment_id =
                        ${existingPayout.pi_payment_id}
                    WHERE
                        id = ${existingPayout.id}
                        AND creator_pi_uid =
                            ${verifiedCreatorPiUid}
                        AND status = 'pending'
                        AND pi_payment_id IS NULL;
                `;

                if (matchingIncompletePayment.transaction?.txid) {
                    existingPayout.txid =
                        matchingIncompletePayment.transaction.txid;

                    await sql`
                        UPDATE creator_payouts
                        SET txid = ${existingPayout.txid}
                        WHERE
                            id = ${existingPayout.id}
                            AND creator_pi_uid =
                                ${verifiedCreatorPiUid}
                            AND status = 'pending'
                            AND txid IS NULL;
                    `;
                }
            } else {
                if (incompletePayments.length > 0) {
                    return res.status(409).json({
                        error:
                            "Another incomplete Pi payment already exists"
                    });
                }

                const paymentData = {
                    amount: Number(existingPayout.amount_pi),
                    memo:
                        `OSSVARIUM creator payout #${existingPayout.id}`,
                    metadata: {
                        payoutId: existingPayout.id,
                        type: "creator_payout"
                    },
                    uid: verifiedCreatorPiUid
                };

                existingPayout.pi_payment_id =
                    await pi.createPayment(paymentData);

                await sql`
                    UPDATE creator_payouts
                    SET pi_payment_id =
                        ${existingPayout.pi_payment_id}
                    WHERE
                        id = ${existingPayout.id}
                        AND creator_pi_uid =
                            ${verifiedCreatorPiUid}
                        AND status = 'pending'
                        AND pi_payment_id IS NULL;
                `;
            }
        }

        // ---------------------------------------------
        // 3. RECOVER TXID FROM PI IF IT ALREADY EXISTS
        // ---------------------------------------------

        if (
            existingPayout.pi_payment_id &&
            !existingPayout.txid
        ) {
            const piPayment =
                await pi.getPayment(
                    existingPayout.pi_payment_id
                );

            if (piPayment.transaction?.txid) {
                existingPayout.txid =
                    piPayment.transaction.txid;

                await sql`
                    UPDATE creator_payouts
                    SET txid = ${existingPayout.txid}
                    WHERE
                        id = ${existingPayout.id}
                        AND creator_pi_uid =
                            ${verifiedCreatorPiUid}
                        AND status = 'pending'
                        AND txid IS NULL;
                `;
            }
        }

        // ---------------------------------------------
        // 4. SUBMIT ONLY IF NO TXID EXISTS
        // ---------------------------------------------

        if (
            existingPayout.pi_payment_id &&
            !existingPayout.txid
        ) {
            existingPayout.txid =
                await pi.submitPayment(
                    existingPayout.pi_payment_id
                );

            await sql`
                UPDATE creator_payouts
                SET txid = ${existingPayout.txid}
                WHERE
                    id = ${existingPayout.id}
                    AND creator_pi_uid =
                        ${verifiedCreatorPiUid}
                    AND status = 'pending'
                    AND pi_payment_id =
                        ${existingPayout.pi_payment_id}
                    AND txid IS NULL;
            `;
        }

        // ---------------------------------------------
        // 5. COMPLETE AND ONLY THEN MARK PAID
        // ---------------------------------------------

        if (
            existingPayout.pi_payment_id &&
            existingPayout.txid
        ) {
            const completedPayment =
                await pi.completePayment(
                    existingPayout.pi_payment_id,
                    existingPayout.txid
                );

            if (
                completedPayment.status
                    ?.developer_completed !== true
            ) {
                return res.status(502).json({
                    error:
                        "Pi payment was not confirmed as completed"
                });
            }

            await sql`
                UPDATE creator_payouts
                SET
                    status = 'completed',
                    completed_at = NOW()
                WHERE
                    id = ${existingPayout.id}
                    AND creator_pi_uid =
                        ${verifiedCreatorPiUid}
                    AND status = 'pending'
                    AND pi_payment_id =
                        ${existingPayout.pi_payment_id}
                    AND txid =
                        ${existingPayout.txid};
            `;

            existingPayout.status = "completed";
        }

        return res.status(200).json({
            success: true,
            payout: existingPayout,
            resumed: true
        });
    }

    }
    // -------------------------------------------------
    // 6. NO PENDING PAYOUT:
    //    CALCULATE AVAILABLE CREATOR BALANCE
    // -------------------------------------------------

    const earnings = await sql`
    SELECT
        COALESCE(
            (
                SELECT SUM(p.artist_share_pi)
                FROM purchases p
                INNER JOIN relics r
                    ON r.relic_id = p.relic_id
                WHERE
                    r.creator_pi_uid = ${verifiedCreatorPiUid}
                    AND p.creator_payout_id IS NULL
                    AND p.payment_method = 'pi'
            ),
            0
        )
        +
        COALESCE(
            (
                SELECT SUM(s.artist_share_pi)
                FROM artist_supports s
                WHERE
                    s.creator_pi_uid = ${verifiedCreatorPiUid}
                    AND s.creator_payout_id IS NULL
                    AND s.status = 'completed'
            ),
            0
        ) AS total_earned_pi,

        COALESCE(
            (
                SELECT SUM(p.artist_share_eur)
                FROM purchases p
                INNER JOIN relics r
                    ON r.relic_id = p.relic_id
                WHERE
                    r.creator_pi_uid = ${verifiedCreatorPiUid}
                    AND p.creator_payout_id IS NULL
                    AND p.payment_method = 'eur'
            ),
            0
        ) AS total_earned_eur;
`;

    const payouts = await sql`
    SELECT
        COALESCE(
            SUM(amount_pi)
                FILTER (
                    WHERE status = 'pending'
                    AND payout_method = 'pi'
                ),
            0
        ) AS reserved_pi,

        COALESCE(
            SUM(amount_eur)
                FILTER (
                    WHERE status = 'pending'
                    AND payout_method = 'eur'
                ),
            0
        ) AS reserved_eur

    FROM creator_payouts

    WHERE
        creator_pi_uid =
            ${verifiedCreatorPiUid};
`;

    const totalEarnedPi =
        Number(
            earnings[0]?.total_earned_pi || 0
        );

    const reservedPi =
        Number(
            payouts[0]?.reserved_pi || 0
        );

        const totalEarnedEur =
    Number(
        earnings[0]?.total_earned_eur || 0
    );

const reservedEur =
    Number(
        payouts[0]?.reserved_eur || 0
    );

const availableEur =
    Number(
        Math.max(
            0,
            totalEarnedEur - reservedEur
        ).toFixed(2)
    );

    const availablePi =
        Number(
            Math.max(
                0,
                totalEarnedPi - reservedPi
            ).toFixed(4)
        );

    if (
    payoutMethod === "pi" &&
    availablePi <= 0
) {
    return res.status(400).json({
        error: "No Pi balance available for payout"
    });
}
if (
    payoutMethod === "eur" &&
    availableEur <= 0
) {
    return res.status(400).json({
        error: "No EUR balance available for payout"
    });
}
    // -------------------------------------------------
    // 7. CREATE NEW LOCAL PAYOUT REQUEST ONLY
    // -------------------------------------------------

   const payout = await sql`
    INSERT INTO creator_payouts (
        creator_pi_uid,
        creator_pi_username,
        amount_pi,
        amount_eur,
        payout_method,
        status
    )
    VALUES (
        ${verifiedCreatorPiUid},
        ${verifiedCreatorPiUsername},
        ${payoutMethod === "pi" ? availablePi : null},
        ${payoutMethod === "eur" ? availableEur : null},
        ${payoutMethod},
        'pending'
    )
    RETURNING
        id,
        amount_pi,
        amount_eur,
        payout_method,
        status,
        created_at;
`;

await sql`
    UPDATE purchases p
    SET creator_payout_id = ${payout[0].id}
    FROM relics r
    WHERE
        r.relic_id = p.relic_id
        AND r.creator_pi_uid = ${verifiedCreatorPiUid}
        AND p.creator_payout_id IS NULL
        AND (
    (
        ${payoutMethod} = 'pi'
        AND p.payment_method = 'pi'
        AND p.artist_share_pi IS NOT NULL
        AND p.artist_share_pi > 0
    )
    OR
    (
        ${payoutMethod} = 'eur'
        AND p.payment_method = 'eur'
        AND p.artist_share_eur IS NOT NULL
        AND p.artist_share_eur > 0
    )
);
`;

await sql`
    UPDATE artist_supports
    SET creator_payout_id = ${payout[0].id}
    WHERE
        creator_pi_uid = ${verifiedCreatorPiUid}
        AND creator_payout_id IS NULL
        AND status = 'completed'
        AND ${payoutMethod} = 'pi';
`;

    return res.status(201).json({
        success: true,
        payout: payout[0]
    });
}

if (
    req.method === "POST" &&
    req.body?.action === "edit_relic"
) {
    if (!verifiedCreatorPiUid && !verifiedCreatorEmail) {
    return res.status(401).json({
        error: "Creator authentication required"
    });
}

    const relicId =
        String(req.body?.relicId || "").trim();

        const internalId = Number(req.body?.internalId);

if (
    !Number.isSafeInteger(internalId) ||
    internalId <= 0
) {
    return res.status(400).json({
        error: "Valid internal relic ID is required"
    });
}

    const artist =
        String(req.body?.artist || "").trim();

    const releaseTitle =
        String(req.body?.releaseTitle || "").trim();

    const country =
        String(req.body?.country || "").trim();

    const genre =
        String(req.body?.genre || "").trim();

    const releaseYear =
        req.body?.releaseYear
            ? Number(req.body.releaseYear)
            : null;

    const description =
        String(req.body?.description || "").trim();

    const bio =
        String(req.body?.bio || "").trim();

    if (!Number.isSafeInteger(internalId) || internalId <= 0) {
        return res.status(400).json({
            error: "Valid internal relic ID is required"
        });
    }

    if (!artist || !releaseTitle) {
        return res.status(400).json({
            error: "Artist and release title are required"
        });
    }

    const incomingTracks =
    Array.isArray(req.body?.tracks)
        ? req.body.tracks
        : null;

const ownedRelic = await sql`
    SELECT tracks
    FROM relics
    WHERE
        id = ${internalId}
        AND (
            (
                ${verifiedCreatorPiUid}::text IS NOT NULL
                AND creator_pi_uid = ${verifiedCreatorPiUid}
            )
            OR
            (
                ${verifiedCreatorEmail}::text IS NOT NULL
                AND LOWER(contact_email) = ${verifiedCreatorEmail}
            )
        )
    LIMIT 1;
`;

if (ownedRelic.length === 0) {
    return res.status(403).json({
        error: "Relic not found or you do not own this relic"
    });
}

const existingTracks =
    Array.isArray(ownedRelic[0].tracks)
        ? ownedRelic[0].tracks
        : [];

        const incomingExistingTrackCount =
    Math.min(
        incomingTracks.length,
        existingTracks.length
    );

const updatedTracks = existingTracks
    .slice(0, incomingExistingTrackCount)
    .map(function (track, index) {
        
    const incoming =
        incomingTracks[index] || {};

    const price =
        Number(incoming.priceEur);

    return {
        ...track,

        title:
            String(
                incoming.title ??
                track.title ??
                ""
            ).trim(),

        priceEur:
            Number.isFinite(price) &&
            price >= 0
                ? price
                : Number(track.priceEur || 0),

        supportPi:
    Number.isFinite(Number(incoming.supportPi)) &&
    Number(incoming.supportPi) >= 0
        ? Number(incoming.supportPi)
        : Number(track.supportPi || 0),        

        forSale:
            typeof incoming.forSale === "boolean"
                ? incoming.forSale
                : Boolean(track.forSale),

        allowDownload:
            typeof incoming.allowDownload === "boolean"
                ? incoming.allowDownload
                : Boolean(track.allowDownload)
    };
});

if (incomingTracks.length > existingTracks.length) {
    const newTracks =
        incomingTracks.slice(existingTracks.length);

    for (const incoming of newTracks) {
        const title =
            String(incoming?.title || "").trim();

        const audio =
            String(incoming?.audio || "").trim();

        const price =
            Number(incoming?.priceEur);

        if (!title) {
            return res.status(400).json({
                error: "New track title is required"
            });
        }

        if (
            !audio ||
            !audio.startsWith("uploads/") ||
            !audio.toLowerCase().endsWith(".mp3")
        ) {
            return res.status(400).json({
                error: "Invalid new track audio"
            });
        }

        if (
            !Number.isFinite(price) ||
            price < 0
        ) {
            return res.status(400).json({
                error: "Invalid new track price"
            });
        }

        updatedTracks.push({
            title: title,
            audio: audio,
            forSale:
                Boolean(incoming.forSale),
            priceEur: price,
            supportPi: Number(incoming.supportPi || 0),
            allowDownload:
                Boolean(incoming.allowDownload)
        });
    }
}

    const updatedRelics = await sql`
        UPDATE relics

        SET
            artist = ${artist},
            release_title = ${releaseTitle},
            country = ${country},
            genre = ${genre},
            release_year = ${releaseYear},
            description = ${description},
            bio = ${bio},
            tracks = ${JSON.stringify(updatedTracks)}::jsonb,
            updated_at = NOW()

        WHERE
    id = ${internalId}
    AND (
        (
            ${verifiedCreatorPiUid}::text IS NOT NULL
            AND creator_pi_uid = ${verifiedCreatorPiUid}
        )
        OR
        (
            ${verifiedCreatorEmail}::text IS NOT NULL
            AND LOWER(contact_email) = LOWER(${verifiedCreatorEmail})
        )
    )

        RETURNING
            relic_id,
            artist,
            release_title,
            country,
            genre,
            release_year,
            description,
            bio,
            tracks,
            status,
            updated_at;
    `;

    if (updatedRelics.length === 0) {
        return res.status(403).json({
            error:
                "Relic not found or you do not own this relic"
        });
    }

    return res.status(200).json({
        success: true,
        message: "Relic updated successfully",
        relic: updatedRelics[0]
    });
}

if (
    req.method === "POST" &&
    req.body?.action === "save_artist_profile"
) {
    if (
    !verifiedCreatorPiUid &&
    !verifiedCreatorEmail
) {
    return res.status(401).json({
        error: "Creator authentication required"
    });
}

    const publicEmail =
  String(req.body?.publicEmail || "").trim();

  if (publicEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(publicEmail)) {
  return res.status(400).json({
    error: "Invalid public email address"
  });
}

    const artistName =
        String(req.body?.artistName || "").trim();

    const bio =
        String(req.body?.bio || "").trim();

    const artistImage =
        String(req.body?.artistImage || "").trim();

    const banner =
        String(req.body?.banner || "").trim();

    const links =
        req.body?.links &&
        typeof req.body.links === "object"
            ? req.body.links
            : {};

    if (!artistName) {
        return res.status(400).json({
            error: "Artist name is required"
        });
    }

    let savedProfile;

if (verifiedCreatorPiUid) {

    savedProfile = await sql`
        INSERT INTO artist_profiles (
            creator_pi_uid,
            creator_pi_username,
            creator_email,
            artist_name,
            public_email,
            bio,
            artist_image,
            banner,
            links,
            updated_at
        )
        VALUES (
            ${verifiedCreatorPiUid},
            ${verifiedCreatorPiUsername || ""},
            ${null},
            ${artistName},
            ${publicEmail || null},
            ${bio},
            ${artistImage},
            ${banner},
            ${JSON.stringify(links)}::jsonb,
            NOW()
        )

        ON CONFLICT (creator_pi_uid)
        WHERE creator_pi_uid IS NOT NULL

        DO UPDATE SET
            creator_pi_username =
                EXCLUDED.creator_pi_username,
            
            artist_name =
                EXCLUDED.artist_name,
            public_email =
                EXCLUDED.public_email,
            bio =
                EXCLUDED.bio,
            artist_image =
                EXCLUDED.artist_image,
            banner =
                EXCLUDED.banner,
            links =
                EXCLUDED.links,
            updated_at =
                NOW()

        RETURNING
            id,
            creator_pi_uid,
            creator_pi_username,
            creator_email,
            artist_name,
            bio,
            artist_image,
            banner,
            links,
            created_at,
            updated_at;
    `;

} else {

    savedProfile = await sql`
        INSERT INTO artist_profiles (
            creator_email,
            artist_name,
            public_email,
            bio,
            artist_image,
            banner,
            links,
            updated_at
        )
        VALUES (
            ${verifiedCreatorEmail},
            ${artistName},
            ${publicEmail || null},
            ${bio},
            ${artistImage},
            ${banner},
            ${JSON.stringify(links)}::jsonb,
            NOW()
        )

        ON CONFLICT (LOWER(creator_email))
        WHERE creator_email IS NOT NULL

        DO UPDATE SET
            artist_name =
                EXCLUDED.artist_name,
            public_email =
                EXCLUDED.public_email,
            bio =
                EXCLUDED.bio,
            artist_image =
                EXCLUDED.artist_image,
            banner =
                EXCLUDED.banner,
            links =
                EXCLUDED.links,
            updated_at =
                NOW()

        RETURNING
            id,
            creator_pi_uid,
            creator_pi_username,
            creator_email,
            artist_name,
            bio,
            artist_image,
            banner,
            links,
            created_at,
            updated_at;
    `;
}

    return res.status(200).json({
        success: true,
        message: "Artist profile saved successfully",
        profile: savedProfile[0]
    });
}

        const {
            artist,
            release,
            country,
            genre,
            year,
            description,
            bio,
            artistImage,
            banner,
            cover,
            bandcamp,
            spotify,
            youtube,
            instagram,
            facebook,
            website,
            merch,
            liveShows,
            contactEmail,
            publicEmail,
            supportPi,
            tracks
        } = req.body;

        if (!artist || !release) {
            return res.status(400).json({
                error: "Artist and release title are required"
            });
        }

                let submittedPhotos = [];
        if (Array.isArray(req.body.photos)) {
            submittedPhotos = req.body.photos;
        } else if (Array.isArray(req.body.vaultPhotos)) {
            submittedPhotos = req.body.vaultPhotos;
        } else if (req.body.links?.photos && Array.isArray(req.body.links.photos)) {
            submittedPhotos = req.body.links.photos;
        }

                let submittedLineup = [];
        const rawLineup = req.body.lineup || req.body.links?.lineup || req.body.members;
        if (Array.isArray(rawLineup)) {
            submittedLineup = rawLineup.map(item => {
                if (typeof item === "object" && item !== null) {
                    const name = String(item.name || item.member || "").trim();
                    const role = String(item.role || item.instrument || "").trim();
                    return name ? { name, role } : null;
                }
                if (typeof item === "string" && item.trim()) {
                    const parts = item.split(/[-–—:]/);
                    const name = parts[0]?.trim() || "";
                    const role = parts.slice(1).join("-")?.trim() || "";
                    return name ? { name, role } : null;
                }
                return null;
            }).filter(Boolean);
        } else if (typeof rawLineup === "string" && rawLineup.trim()) {
            submittedLineup = rawLineup.split(/[\r\n]+/).map(line => {
                const clean = line.trim();
                if (!clean) return null;
                const parts = clean.split(/[-–—:]/);
                const name = parts[0]?.trim() || "";
                const role = parts.slice(1).join("-")?.trim() || "";
                return name ? { name, role } : null;
            }).filter(Boolean);
        }


        const links = {
            lineup: submittedLineup,
            bandcamp: bandcamp || "",
            spotify: spotify || "",
            youtube: youtube || "",
            instagram: instagram || "",
            facebook: facebook || "",
            website: website || "",
            merch: merch || "",
            liveShows: liveShows || "",
            photos: submittedPhotos
        };


        const inserted = await sql`
            INSERT INTO relics (
                artist,
                release_title,
                country,
                genre,
                release_year,
                description,
                bio,
                artist_image,
                banner,
                cover,
                price_pi,
                contact_email,
                public_email,
                creator_email,
                creator_pi_uid,
                creator_pi_username,
                status,
                source,
                links,
                tracks
            )
            VALUES (
                ${artist},
                ${release},
                ${country || ""},
                ${genre || ""},
                ${year ? Number(year) : null},
                ${description || ""},
                ${bio || ""},
                ${artistImage || ""},
                ${banner || ""},
                ${cover || ""},
                ${supportPi ? Number(supportPi) : 0},
                ${contactEmail || ""},
                ${publicEmail || ""},
                ${verifiedCreatorEmail || null},
                ${verifiedCreatorPiUid},
                ${verifiedCreatorPiUsername},
                'pending',
                'submission',
                ${JSON.stringify(links)}::jsonb,
                ${JSON.stringify(tracks || [])}::jsonb
            )
            RETURNING id;
        `;

        const id = inserted[0].id;

        
        // Submission emails (never block the submission)
        try {
            if (process.env.RESEND_API_KEY) {
                const artistEmail = String(contactEmail || verifiedCreatorEmail || "").trim();

                if (artistEmail) {
                    await resend.emails.send({
                        from: "OSSVARIUM <verification@ossvarium.com>",
                        to: artistEmail,
                        reply_to: "contact@ossvarium.com",
                        subject: `OSSVARIUM: We received "${release}"`,
                        text:
                            `Hail ${artist},\n\n` +
                            `Your release "${release}" has been received by OSSVARIUM and is now awaiting review.\n\n` +
                            `You will receive another email as soon as it is approved and live in the Hall of Relics.\n` +
                            `You can add or edit tracks later from My Relics.\n\n` +
                            `Join the OSSVARIUM community on Discord:\nhttps://discord.gg/mXkXRcpaz\n\n` +
                            `Questions? Just reply to this email.\n\n` +
                            `- OSSVARIUM\nhttps://ossvarium.com`
                    });
                }

                await resend.emails.send({
                    from: "OSSVARIUM <verification@ossvarium.com>",
                    to: "contact@ossvarium.com",
                    reply_to: artistEmail || undefined,
                    subject: `New submission: ${artist} - "${release}"`,
                    text:
                        `NEW OSSVARIUM SUBMISSION\n\n` +
                        `Artist: ${artist}\n` +
                        `Release: ${release}\n` +
                        `Country: ${country || "-"}\n` +
                        `Genre: ${genre || "-"}\n` +
                        `Contact: ${artistEmail || "-"}\n\n` +
                        `Review it in the Admin Chamber:\nhttps://ossvarium.com/admin-reviews.html`
                });
            }
        } catch (mailError) {
            console.error("OSSVARIUM submission email error:", mailError);
        }



const updated = await sql`
    SELECT *
    FROM relics
    WHERE id = ${id}
    LIMIT 1;
`;

        return res.status(201).json({
            success: true,
            relic: updated[0]
        });

    } catch (error) {

        console.error(
            "OSSVARIUM submit relic error:",
            error
        );

        return res.status(500).json({
            error: "Failed to submit relic"
        });
    }
};