const axios = require("axios");

const crypto = require("crypto");

const {
    neon
} = require(
    "@neondatabase/serverless"
);

const {
    S3Client,
    GetObjectCommand
} = require(
    "@aws-sdk/client-s3"
);

const {
    getSignedUrl
} = require(
    "@aws-sdk/s3-request-presigner"
);

function createDownloadTicket(payload) {

    const data =
        Buffer.from(
            JSON.stringify(payload)
        ).toString("base64url");

    const signature =
        crypto
            .createHmac(
                "sha256",
                process.env.ADMIN_SESSION_SECRET
            )
            .update(data)
            .digest("base64url");

    return `${data}.${signature}`;
}

function verifyDownloadTicket(ticket) {

    if (!ticket) {
        return null;
    }

    const parts =
        ticket.split(".");

    if (parts.length !== 2) {
        return null;
    }

    const [data, signature] =
        parts;

    const expectedSignature =
        crypto
            .createHmac(
                "sha256",
                process.env.ADMIN_SESSION_SECRET
            )
            .update(data)
            .digest("base64url");

    const signatureBuffer =
        Buffer.from(signature);

    const expectedBuffer =
        Buffer.from(expectedSignature);

    if (
        signatureBuffer.length !==
        expectedBuffer.length
    ) {
        return null;
    }

    if (
        !crypto.timingSafeEqual(
            signatureBuffer,
            expectedBuffer
        )
    ) {
        return null;
    }

    try {

        const payload =
            JSON.parse(
                Buffer.from(
                    data,
                    "base64url"
                ).toString("utf8")
            );

        if (
            !payload.exp ||
            Date.now() > payload.exp
        ) {
            return null;
        }

        return payload;

    } catch {
        return null;
    }
}

module.exports = async function handler(req, res) {

    if (req.method !== "GET") {
        return res.status(405).json({
            error: "Method not allowed"
        });
    }

    // ---------------------------------
    // REDEEM SECURE DOWNLOAD TICKET
    // ---------------------------------

    if (req.query.ticket) {

        const ticketData =
            verifyDownloadTicket(
                req.query.ticket
            );

        if (!ticketData) {
            return res.status(401).json({
                error: "Invalid or expired download ticket"
            });
        }

        const {
            purchaseId,
            relicId,
            trackTitle,
            audioKey,
            allowDownload
        } = ticketData;

        if (
            !purchaseId ||
            !relicId ||
            !trackTitle ||
            !audioKey ||
            allowDownload !== true ||
            !audioKey.startsWith("uploads/")
        ) {
            return res.status(403).json({
                error: "Invalid download ticket"
            });
        }

        try {

            const sql =
                neon(process.env.POSTGRES_URL);

            // Record download activity without blocking future downloads
            await sql`
                UPDATE purchases
                SET downloaded_at = NOW()
                WHERE id = ${purchaseId}
                  AND relic_id = ${relicId}
                  AND (track_title = ${trackTitle} OR track_title = '__FULL_RELEASE__');
            `;

            const s3 =
                new S3Client({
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

            const downloadFileName =
                `${trackTitle.replace(/[^a-zA-Z0-9._-]/g, "_")}.mp3`;

            const command =
                new GetObjectCommand({
                    Bucket:
                        "ossvarium-private-audio",
                    Key:
                        audioKey,
                    ResponseContentDisposition:
                        `attachment; filename="${downloadFileName}"`,
                    ResponseContentType:
                        "audio/mpeg"
                });

            const presignedDownloadUrl =
                await getSignedUrl(s3, command, {
                    expiresIn: 300
                });

            return res.redirect(302, presignedDownloadUrl);

        } catch (error) {

            console.error(
                "OSSVARIUM ticket download error:",
                error
            );

            return res.status(500).json({
                error: "Failed to download relic"
            });
        }
    }

    const sql =
        neon(process.env.POSTGRES_URL);

    const relicId =
        req.query.relicId;

    const trackTitle =
        req.query.trackTitle;

    const mode =
        req.query.mode || "stream";

    const isPublicMediaRequest =
        mode === "stream";

    const authHeader =
        req.headers.authorization;

    const accessToken =
        authHeader?.startsWith("Bearer ")
            ? authHeader.substring(7)
            : null;

    try {

        // ---------------------------------
        // VERIFY PI USER
        // ---------------------------------

        let userUid = null;

        if (!isPublicMediaRequest) {

            if (!accessToken) {
                return res.status(401).json({
                    error: "Missing Pi access token"
                });
            }

            const meResponse =
                await axios.get(
                    "https://api.minepi.com/v2/me",
                    {
                        headers: {
                            Authorization:
                                `Bearer ${accessToken}`
                        }
                    }
                );

            userUid =
                meResponse.data?.uid;

            if (!userUid) {
                return res.status(401).json({
                    error: "Invalid Pi user"
                });
            }
        }

                    // Record pioneer login / last seen activity
            try {
                const username = meResponse.data?.username;
                await sql`
                    CREATE TABLE IF NOT EXISTS pioneer_logins (
                        id SERIAL PRIMARY KEY,
                        pi_uid TEXT UNIQUE NOT NULL,
                        username TEXT,
                        last_seen_at TIMESTAMPTZ DEFAULT NOW(),
                        login_count INTEGER DEFAULT 1
                    );
                `;
                await sql`
                    INSERT INTO pioneer_logins (pi_uid, username, last_seen_at, login_count)
                    VALUES (${userUid}, ${username || 'Pioneer'}, NOW(), 1)
                    ON CONFLICT (pi_uid)
                    DO UPDATE SET
                        username = COALESCE(EXCLUDED.username, pioneer_logins.username),
                        last_seen_at = NOW(),
                        login_count = pioneer_logins.login_count + 1;
                `;
            } catch (pioneerLogErr) {
                console.warn("Pioneer login log ignored:", pioneerLogErr.message);
            }


        // ---------------------------------
        // NORMAL MODE:
        // RETURN USER PURCHASES
        // ---------------------------------

        if (!relicId || !trackTitle) {

            const purchases = await sql`
                SELECT
                    relic_id,
                    track_title,
                    amount_pi,
                    created_at,
                    downloaded_at
                FROM purchases
                WHERE user_uid = ${userUid}
                ORDER BY created_at DESC;
            `;

            return res.status(200).json({
                success: true,
                purchases: purchases
            });
        }

        // ---------------------------------
        // PROTECTED AUDIO MODE
        // ---------------------------------

        // ---------------------------------
        // LOAD RELIC
        // ---------------------------------

        const relicRows = await sql`
            SELECT relic_id, tracks
            FROM relics
            WHERE (relic_id = ${relicId} OR id::text = ${relicId})
              AND status = 'approved'
            LIMIT 1;
        `;

        if (relicRows.length === 0) {
            return res.status(404).json({
                error: "Relic not found"
            });
        }

        const canonicalRelicId = relicRows[0].relic_id || relicId;

        const tracks =
            relicRows[0].tracks;

        const track =
            Array.isArray(tracks)
                ? tracks.find(
                    item =>
                        item.title === trackTitle
                )
                : null;

        if (
            !track ||
            !track.audio
        ) {
            return res.status(404).json({
                error: "Private audio not found"
            });
        }

        let downloadPurchaseId = null;

        if (mode === "download") {

            if (!userUid) {
                return res.status(401).json({
                    error: "Pi authentication required"
                });
            }

            const purchaseRows = await sql`
                SELECT
                    id,
                    downloaded_at
                FROM purchases
                WHERE user_uid = ${userUid}
                  AND (relic_id = ${canonicalRelicId} OR relic_id = ${relicId})
                  AND (track_title = ${trackTitle} OR track_title = '__FULL_RELEASE__')
                ORDER BY created_at DESC
                LIMIT 1;
            `;

            if (purchaseRows.length === 0) {
                return res.status(403).json({
                    error: "Track purchase required"
                });
            }

            downloadPurchaseId = purchaseRows[0].id;
        }

        // ------------------------------
        // PAID TRACK OWNERSHIP CHECK
        // Free tracks do not require purchase
        // ------------------------------

        if (
            mode === "download" &&
            track.allowDownload !== true
        ) {
            return res.status(403).json({
                error: "Download not allowed"
            });
        }

        // ---------------------------------
        // SAFETY:
        // ONLY PRIVATE UPLOAD PATHS
        // ---------------------------------

        if (
            !track.audio.startsWith(
                "uploads/"
            )
        ) {
            return res.status(400).json({
                error: "Invalid private audio path"
            });
        }

        // ---------------------------------
        // CREATE TEMPORARY AUDIO URL
        // ---------------------------------

        const s3 =
            new S3Client({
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

        // ---------------------------------
        // CREATE SECURE DOWNLOAD TICKET
        // ---------------------------------

        if (mode === "download") {

            const downloadTicket =
                createDownloadTicket({
                    purchaseId: downloadPurchaseId,
                    relicId,
                    trackTitle,
                    audioKey: track.audio,
                    allowDownload: true,
                    exp:
                        Date.now() +
                        (2 * 60 * 1000)
                });

            const downloadUrl =
                `/api/my-purchases?ticket=${encodeURIComponent(
                    downloadTicket
                )}`;

            return res.status(200).json({
                success: true,
                downloadUrl
            });
        }

        // ---------------------------------
        // NORMAL PROTECTED STREAM MODE
        // ---------------------------------

        const command =
            new GetObjectCommand({
                Bucket:
                    "ossvarium-private-audio",
                Key:
                    track.audio
            });

        const audioUrl =
            await getSignedUrl(
                s3,
                command,
                {
                    expiresIn: 300
                }
            );

        return res.status(200).json({
            success: true,
            owned: true,
            audioUrl: audioUrl,
            expiresIn: 300
        });

    } catch (error) {

        console.error(
            "OSSVARIUM my purchases error:",
            error
        );

        if (
            error.response?.status === 401
        ) {
            return res.status(401).json({
                error: "Invalid Pi authentication"
            });
        }

        return res.status(500).json({
            error: "Failed to load protected content"
        });
    }
};
