// ---------------------------------
// PI PAYMENT RECOVERY
// Called by Pi.authenticate when a previous payment was left unfinished
// (app closed, connection lost). Paid ones are completed and recorded,
// unsigned ones are cancelled so new purchases are not blocked.
// ---------------------------------
const ossvariumRecoveredPayments = new Set();

async function ossvariumRecoverIncompletePayment(payment) {
    try {
        const paymentId = payment && payment.identifier;
        if (!paymentId || ossvariumRecoveredPayments.has(paymentId)) return;
        ossvariumRecoveredPayments.add(paymentId);

        const txid = payment.transaction && payment.transaction.txid;

        const response = await fetch("/api/complete-payment", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(
                txid
                    ? { paymentId: paymentId, txid: txid }
                    : { paymentId: paymentId, action: "cancel" }
            )
        });

        if (!response.ok) {
            ossvariumRecoveredPayments.delete(paymentId);
            console.warn("OSSVARIUM payment recovery failed:", paymentId);
            return;
        }

        if (txid) {
            const purpose = payment.metadata && payment.metadata.purpose;
            const label =
                purpose === "artist_support"
                    ? "Your tribute to the artist"
                    : "Your purchase";

            alert(
                "☠ PAYMENT RECOVERED ☠\n\n" +
                label + " (" + payment.amount + " π) was unfinished and has now been completed." +
                (purpose === "artist_support" ? "" : "\n\nFind it any time in MY PURCHASES.")
            );

            window.dispatchEvent(
                new CustomEvent("ossvarium:payment-recovered", { detail: payment })
            );
        }
    } catch (error) {
        console.warn("OSSVARIUM payment recovery error:", error);
    }
}

async function loginWithPi() {

    try {

        const scopes = ["username", "payments"];

        const auth = await Pi.authenticate(
            scopes,
            ossvariumRecoverIncompletePayment
        );

        localStorage.setItem(
            "ossvariumPiUser",
            JSON.stringify({
                uid: auth.user.uid,
                username: auth.user.username
            })
        );

        localStorage.setItem(
            "ossvariumPiAccessToken",
            auth.accessToken
        );

        alert(
            "☠ PI IDENTITY VERIFIED ☠\n\n" +
            "Welcome, " + auth.user.username +
            "\nto the OSSVARIUM archives."
        );

                await syncPurchasesWithCollection(auth.accessToken);


    } catch (error) {

        

        console.error("Pi authentication failed:", error);

        alert(
            "Pi authentication failed.\n\n" +
            (error.message || error)
        );
    }
}

function testPiPayment(
    pricePi,
    trackTitle,
    relicId
) {

    const amount = Number(pricePi);

    if (!amount || amount <= 0) {
        alert("Invalid Pi price.");
        return;
    }

    Pi.createPayment(
        {
            amount: amount,
            memo: `OSSVARIUM Track Purchase: ${trackTitle}`,
            metadata: {
    purpose: "track_purchase",
    relicId: relicId,
    trackTitle: trackTitle
}
        },
        {
            onReadyForServerApproval: async function (paymentId) {

                const response = await fetch(
                    "/api/approve-payment",
                    {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json"
                        },
                        body: JSON.stringify({
                            paymentId: paymentId
                        })
                    }
                );

                if (!response.ok) {
                    throw new Error("Payment approval failed");
                }
            },

            onReadyForServerCompletion: async function (paymentId, txid) {

                const response = await fetch(
                    "/api/complete-payment",
                    {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json"
                        },
                        body: JSON.stringify({
                            paymentId: paymentId,
                            txid: txid
                        })
                    }
                );

                if (!response.ok) {
                    throw new Error("Payment completion failed");
                }

                alert(
                    `☠ RELIC ACQUIRED ☠\n\n${trackTitle}\n${amount} π`
                );

                if (
    typeof updateOwnedTracks === "function"
) {
    await updateOwnedTracks();
}
            },

            onCancel: function (paymentId) {
                
            },

            onError: function (error, payment) {
                console.error(
                    "Pi payment error:",
                    error,
                    payment
                );

                alert(
                    "Pi payment failed.\n\n" +
                    (error.message || error)
                );
            }
        }
    );
}

const searchInput =
document.getElementById(
    "searchInput"
);

function supportArtistWithPi(
    amountPi,
    artistName,
    relicId
) {
    const amount = Number(amountPi);

    if (!amount || amount <= 0) {
        alert("Invalid Pi support amount.");
        return;
    }

    Pi.createPayment(
    {
        amount: amount,
        memo: `OSSVARIUM Artist Support: ${artistName}`,
        metadata: {
            purpose: "artist_support",
            relicId: relicId,
            artistName: artistName
        }
    },
    {
        onReadyForServerApproval: async function (paymentId) {
            const response = await fetch(
                "/api/approve-payment",
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        paymentId: paymentId
                    })
                }
            );

            if (!response.ok) {
                throw new Error(
                    "Artist support approval failed"
                );
            }
        },

        onReadyForServerCompletion: async function (
            paymentId,
            txid
        ) {
            
        },

        onCancel: function (paymentId) {
            
        },

        onError: function (error, payment) {
            console.error(
                "Artist support payment error:",
                error,
                payment
            );

            alert(
                "Artist support payment failed.\n\n" +
                (error.message || error)
            );
        }
    }
);

}

if(searchInput){

searchInput.addEventListener(
"input",
async function(){

const query =
this.value.toLowerCase();

const resultsBox =
document.getElementById(
"searchResults"
);

if(query.length < 2){

resultsBox.innerHTML = "";

return;

}

const releases =
    await loadOssvariumCatalog();

const matches =
releases.filter(item =>

item.artist
.toLowerCase()
.includes(query)

||

item.release
.toLowerCase()
.includes(query)

||

item.genre
.toLowerCase()
.includes(query)

||

item.country
.toLowerCase()
.includes(query)

);
if(matches.length === 0){

resultsBox.innerHTML = `

<div class="no-results">

    NO RELEASES FOUND IN THE CATACOMBS

</div>

`;

return;

}

resultsBox.innerHTML =

matches.map((item,index)=>`

<a
href="release.html?id=${index}"
class="search-card">

        <img
    src="${item.cover}"
    class="search-cover"
    loading="lazy"
    decoding="async">


    <div>

        <div class="search-title">

            ${item.artist}

        </div>

        <div class="search-meta">

           ${item.release}
           •
           ${item.genre}
           •
           ${item.country} 

        </div>

    </div>

</a>

`).join("");

});

}
async function discoverRelease(){

    const overlay =
    document.getElementById(
        "catacombOverlay"
    );

    const text =
    document.getElementById(
        "catacombText"
    );

    overlay.style.display =
    "flex";

    text.innerText =
    "THE UNDERGROUND CHOOSES...";

    const releases =
    await loadOssvariumCatalog();

    const randomId =
    Math.floor(
        Math.random() *
        releases.length
    );

    setTimeout(()=>{

        window.location.href =
        `release.html?id=${randomId}`;

    }, 3000);

}
 async function discoverArtist(){

    const overlay =
    document.getElementById(
        "catacombOverlay"
    );

    const text =
    document.getElementById(
        "catacombText"
    );

    overlay.style.display =
    "flex";

    text.innerText =
    "THE CATACOMBS SEEK AN ARTIST...";

    const releases =
    await loadOssvariumCatalog();

    const artists =
    [...new Set(
        releases.map(
            item => item.artist
        )
    )];

    const randomArtist =

    artists[
        Math.floor(
            Math.random() *
            artists.length
        )
    ];

    setTimeout(()=>{

        window.location.href =

        `artist.html?artist=${encodeURIComponent(randomArtist)}`;

    }, 3000);

 }

async function loadCollection(){

    const container =
    document.getElementById(
        "collectionContainer"
    );

    const title =
    document.getElementById(
        "collectionTitle"
    );
    
    if(!container) return;

    let collection =
    JSON.parse(
        localStorage.getItem(
            "ossvariumCollection"
        ) || "[]"
    );

    // Remove legacy numeric collection IDs.
// OSSVARIUM collections now use permanent public relic IDs (OSV-xxxxx).
collection = collection.filter(
    item =>
        typeof item === "string" &&
        item.startsWith("OSV-")
);

localStorage.setItem(
    "ossvariumCollection",
    JSON.stringify(collection)
);

    const xp =

    collection.length * 10;
    
    const releases =
    await loadOssvariumCatalog();
    
    const achievementBox =
    document.getElementById(
    "achievementBox"
    );
   
    const secretBox =
    document.getElementById(
    "secretAchievements"
    );

    const relicBox =
document.getElementById(
    "relicBox"
);
    
if(achievementBox){

    let title =

    "UNINITIATED";

    if(collection.length >= 1)
    title =
    "INITIATE OF THE CATACOMBS";

    if(collection.length >= 5)
    title =
    "UNDERGROUND SEEKER";

    if(collection.length >= 10)
    title =
    "KEEPER OF THE OSSVARIUM";

    if(collection.length >= 20)
    title =
    "CATACOMB CURATOR";

    if(collection.length >= 50)
    title =
    "LORD OF THE OSSVARIUM";

    let nextRank = "";
let progress = "";

if(collection.length < 5){

    nextRank =
    "UNDERGROUND SEEKER";

    progress =
    `${collection.length}/5`;

}
else if(collection.length < 10){

    nextRank =
    "KEEPER OF THE OSSVARIUM";

    progress =
    `${collection.length}/10`;

}
else if(collection.length < 20){

    nextRank =
    "CATACOMB CURATOR";

    progress =
    `${collection.length}/20`;

}
else if(collection.length < 50){

    nextRank =
    "LORD OF THE OSSVARIUM";

    progress =
    `${collection.length}/50`;

}
else{

    nextRank =
    "MAX RANK ACHIEVED";

    progress =
    "∞";

}

const currentXP = collection.length * 10;

const maxXP = 50;

const xpPercent =
Math.min(
(currentXP / maxXP) * 100,
100
);
    
achievementBox.innerHTML = `

🏆 ${title}

<br><br>

⭐ XP:
${currentXP}

<br><br>

<div style="
width:100%;
height:10px;
background:#2b2b2b;
border-radius:10px;
overflow:hidden;
">

<div style="
width:${xpPercent}%;
height:100%;
background:linear-gradient(to right,#b8860b,#ffd700);
">
</div>

</div>

<br><br>

<span style="font-size:12px;">

NEXT RANK:
${nextRank}
(${progress})

</span>

`;
    if(secretBox){

    const secrets = [];

    const countriesCollected =
    new Set();

    collection.forEach(id => {

        const release =
    releases.find(item => item.relicId === id);

        if(release){

            countriesCollected.add(
                release.country
           );

        }

});
        
    if(collection.length >= 3){

        secrets.push(
            "📀 COLLECTOR"
        );

    }

    if(collection.length >= 10){

        secrets.push(
            "⚔ OSSVARIUM DEVOTEE"
        );

    }

    if(collection.length >= 20){

        secrets.push(
            "🏛 KEEPER OF THE TOMBS"
        );

    }

   if(countriesCollected.size >= 3){

    secrets.push(
        "🌍 WORLD EXPLORER"
    );

}

if(countriesCollected.size >= 10){

    secrets.push(
        "🌎 GLOBAL NECROMANCER"
    );

}
    secretBox.innerHTML =

    secrets.length > 0

    ?

    `

    <b>☠ SECRET ACHIEVEMENTS ☠</b>

    <br><br>

    ${secrets.join("<br><br>")}

    `

    :

    "";

    }

}

 if(relicBox){

    const relics = [];

    const denmarkCount =
    collection.filter(id => {

        const release =
    releases.find(item => item.relicId === id);

        return release &&
        release.country ===
        "Denmark";

    }).length;

    if(denmarkCount >= 1){

        relics.push(
            "🌍 RELIC OF DENMARK"
        );

    }
     if(denmarkCount >= 3){

    relics.push(
        "💀 DANISH DEATH CULT"
    );

     }

     const swedenCount =
     collection.filter(id => {

    const release =
    releases.find(item => item.relicId === id);

    return release &&
    release.country ===
    "Sweden";

}).length;

if(swedenCount >= 1){

    relics.push(
        "🇸🇪 RELIC OF SWEDEN"
    );

}
     const finlandCount =
collection.filter(id => {

    const release =
    releases.find(item => item.relicId === id);

    return release &&
    release.country ===
    "Finland";

}).length;

if(finlandCount >= 1){

    relics.push(
        "🇫🇮 RELIC OF FINLAND"
    );

}
     const norwayCount =
collection.filter(id => {

    const release =
    releases.find(item => item.relicId === id);

    return release &&
    release.country ===
    "Norway";

}).length;

if(norwayCount >= 1){

    relics.push(
        "🇳🇴 RELIC OF NORWAY"
    );

}
    relicBox.innerHTML =

    relics.length > 0

    ?

    `

    <b>🔥 RELICS OF THE OSSVARIUM 🔥</b>

    <br><br>

    ${relics.join("<br><br>")}

    `

    :

    "";

        }
    
    if(collection.length === 0){

    title.innerHTML =
    "⚔ MY COLLECTION ⚔";

    container.innerHTML =
    "NO RELEASES COLLECTED";

    return;

    }

    title.innerHTML =

    `⚔ MY COLLECTION ⚔
    (${collection.length})`;
    
    container.innerHTML =
    collection.map(id => {

        const release =
    releases.find(item => item.relicId === id);

        if(!release) return "";

        return `

<a
href="release.html?id=${id}"
style="text-decoration:none;">

    <div class="release-card">

        ${release.cover
? `
        <img
    src="${release.cover}"
    class="release-cover collection-cover"
    alt="${release.release}"
    loading="lazy"
    decoding="async">

`
: `
    <div class="release-cover no-cover">
        ☠ NO COVER ART ☠
    </div>
`
}

        <div class="release-title">

            ${release.release}

        </div>

        <div class="release-artist">

            ${release.artist}

        </div>

    </div>

</a>

<button
    class="submit-btn"
    type="button"
    onclick="removeFromCollection('${release.relicId}')">
    ✕ REMOVE FROM COLLECTION
</button>

`;

    }).join("");

}

function removeFromCollection(id) {

    let collection =
        JSON.parse(
            localStorage.getItem(
                "ossvariumCollection"
            ) || "[]"
        );

    collection =
    collection.filter(
        item => String(item) !== String(id)
    );

    localStorage.setItem(
        "ossvariumCollection",
        JSON.stringify(collection)
    );

    loadCollection();
    loadCatacombMap();
    loadCatacombLevel();
}

loadCollection();

async function loadCountries(){

    const vault =
    document.getElementById(
        "countryVault"
    );

    if(!vault) return;

    const releases =
    await loadOssvariumCatalog();

    const countries =
    [...new Set(
        releases.map(
            item => item.country
        )
    )];

    vault.innerHTML =

    countries.map(country => {

        const count =
        releases.filter(
            item =>
            item.country === country
        ).length;

        return `

        <a
        class="submit-btn"
        href="country.html?country=${encodeURIComponent(country)}">

            🌍 ${country} (${count})

        </a>

        <br><br>

        `;

    }).join("");

}

async function loadGenres(){

    const vault =
    document.getElementById(
        "genreVault"
    );

    if(!vault) return;

    const releases =
    await loadOssvariumCatalog();

    function formatGenre(raw) {
        if (!raw) return "Unknown";
        return String(raw).trim()
            .toLowerCase()
            .split(/\s+/)
            .map(w => w.charAt(0).toUpperCase() + w.slice(1))
            .join(" ");
    }

    const genreCounts = {};
    releases.forEach(item => {
        const name = formatGenre(item.genre);
        if (!genreCounts[name]) genreCounts[name] = 0;
        genreCounts[name]++;
    });

    vault.innerHTML = Object.keys(genreCounts)
        .sort()
        .map(genre => `

        <a
        class="submit-btn"
        href="genre.html?genre=${encodeURIComponent(genre)}">

            ☠ ${genre} (${genreCounts[genre]})

        </a>

        <br><br>

        `).join("");

}


async function loadArtists(){

    const vault =
    document.getElementById(
        "artistVault"
    );

    if(!vault) return;

    const releases =
    await loadOssvariumCatalog();

    const artists =
    [...new Set(
        releases.map(
            item => item.artist
        )
    )];

    vault.innerHTML =

    artists.map(artist => {

        const count =
        releases.filter(
            item =>
            item.artist === artist
        ).length;

        return `

        <a
        class="submit-btn"
        href="artist.html?artist=${encodeURIComponent(artist)}">

            👤 ${artist} (${count})

        </a>

        <br><br>

        `;

    }).join("");

}
async function loadCatacombMap(){

    const map =
    document.getElementById(
        "catacombMap"
    );

    if(!map) return;

    const releases =
    await loadOssvariumCatalog();

    const artists =
    new Set(
        releases.map(
            item => item.artist
        )
    ).size;

        const genres =
    new Set(
        releases.map(
            item => String(item.genre || "").trim().toLowerCase()
        ).filter(Boolean)
    ).size;


    const countries =
    new Set(
        releases.map(
            item => item.country
        )
    ).size;

    const collection =
    JSON.parse(
        localStorage.getItem(
            "ossvariumCollection"
        ) || "[]"
    );

    map.innerHTML = `

    📀 RELEASES:
    ${releases.length}

    <br><br>

    👤 ARTISTS:
    ${artists}

    <br><br>

    ☠ GENRES:
    ${genres}

    <br><br>

    🌍 COUNTRIES:
    ${countries}

    <br><br>

    ⚔ COLLECTED:
    ${collection.length}

    `;

}

async function loadNewRelics(){
    const box = document.getElementById("newRelicsBox");
    const track = document.getElementById("newRelicsTrack");
    if(!box || !track) return;

    try {
        const releases = await loadOssvariumCatalog();
        const fresh = (releases || [])
            .filter(item => item.status === "approved" && item.relicId)
            .slice(0, 6);

        if(!fresh.length) return;

        const esc = value => String(value ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");

        track.innerHTML = fresh.map((item, index) => `
            <a class="new-relic-card" href="release.html?id=${encodeURIComponent(item.relicId)}">
                ${index === 0 ? `<span class="nr-badge">NEW</span>` : ""}
                ${item.cover
                    ? `<img src="${esc(item.cover)}" alt="${esc(item.artist)} - ${esc(item.release)}" loading="lazy" decoding="async">`
                    : `<div class="nr-nocover">☠</div>`
                }
                <div class="nr-artist">${esc(item.artist)}</div>
                <div class="nr-release">«${esc(item.release)}»</div>
            </a>
        `).join("");

        box.style.display = "block";
    } catch (error) {
        console.error("OSSVARIUM new relics error:", error);
    }
}



const OSSVARIUM_ERAS = [
    ["80s", 1980, 1989, true],
    ["90s", 1990, 1999, true],
    ["2000s", 2000, 2009, true],
    ["2010s", 2010, 2019, false],
    ["2020s", 2020, 2029, false]
];

async function loadEraVault(){
    const box = document.getElementById("eraVaultBox");
    const track = document.getElementById("eraVaultTrack");
    if(!box || !track) return;

    try {
        const releases = await loadOssvariumCatalog();
        const relics = (releases || []).filter(item => item.status === "approved" && item.relicId);
        if(!relics.length) return;

        const esc = value => String(value ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");

        // Newest first: swiping right digs deeper into the past.
        track.innerHTML = OSSVARIUM_ERAS.slice().reverse().map(([label, from, to, old], index) => {
            const inEra = relics.filter(item => {
                const year = parseInt(item.year, 10);
                return year >= from && year <= to;
            });
            const count = inEra.length;
            const covers = inEra.filter(item => item.cover).slice(0, 4)
                .map(item => `<img src="${esc(item.cover)}" alt="" loading="lazy" decoding="async">`)
                .join("");
            const inner = `
                <div class="ev-mosaic">${covers}</div>
                ${old && count ? `<span class="ev-old">OLD RELICS</span>` : ""}
                <div class="ev-txt"><b>${label}</b><span>${count ? count + (count > 1 ? " RELICS" : " RELIC") : "AWAITING RELICS"}</span></div>`;
            return count
                ? `<a class="ev-card" style="--d:${index * 0.8}s" href="catalog.html?era=${encodeURIComponent(label)}" aria-label="${label} relics">${inner}</a>`
                : `<div class="ev-card empty" aria-label="${label}: awaiting relics">${inner}</div>`;
        }).join("");

        box.style.display = "block";
    } catch (error) {
        console.error("OSSVARIUM era vault error:", error);
    }
}

async function loadReleaseOfTheDay(){
    const box = document.getElementById("releaseOfTheDay");
    if(!box) return;

    const releases = await loadOssvariumCatalog();
    if(!releases || !releases.length) return;

    const today = new Date().getDate();
    const release = releases[today % releases.length];
    const targetId = release.relicId || release.id || releases.indexOf(release);
    const genre = (release.genre || "UNDERGROUND METAL").toUpperCase();
    const country = (release.country || "ARCHIVE").toUpperCase();
    const price = Number(release.pricePi ?? release.price_pi ?? 0);
    const priceBadge = price > 0 
        ? `<div style="display:inline-block; margin-bottom:14px; padding:4px 12px; border-radius:12px; background:rgba(179,57,57,0.25); border:1px solid #b33939; color:#ff9e9e; font-size:12px; font-weight:700; letter-spacing:1px;">⚡ FULL RELEASE · ${price} Pi</div>` 
        : "";

    box.innerHTML = `
        ${release.cover
            ? `<img src="${release.cover}" class="release-day-cover" alt="${release.artist} - ${release.release}" loading="lazy" decoding="async">`
            : `<div class="release-cover no-cover">☠ NO COVER ART ☠</div>`
        }
        <div style="font-size:11px; letter-spacing:2px; color:#aaa; margin-bottom:6px;">
            [ ${genre} // ${country} ]
        </div>
        <div style="font-size: clamp(20px, 4.5vw, 26px); font-family:'Cinzel', serif; color:#ffffff; font-weight:700; margin-bottom:4px; text-shadow:0 0 10px rgba(255,255,255,0.2);">
            ${release.artist}
        </div>
        <div style="font-size: clamp(14px, 3vw, 17px); color:#c7a3a3; font-style:italic; margin-bottom:12px;">
            «${release.release}»
        </div>
        ${priceBadge}
        <div>
            <a class="submit-btn" href="release.html?id=${encodeURIComponent(targetId)}" style="margin:0; padding:12px 24px; font-size:14px; letter-spacing:1.5px; box-shadow:0 0 16px rgba(168,50,50,0.3);">
                ⚔ ENTER TOMB &amp; LISTEN ⚔
            </a>
        </div>
    `;
}
async function loadArtistOfTheDay(){

    const box =
    document.getElementById(
        "artistOfTheDay"
    );

    if(!box) return;

    const releases =
    await loadOssvariumCatalog();

    const artists =
    [...new Set(
        releases.map(
            item => item.artist
        )
    )];

    const today =
    new Date().getDate();

    const artist =
    artists[
        today % artists.length
    ];

    box.innerHTML = `

    <b>${artist}</b>

    <br><br>

    <a
    class="submit-btn"
    href="artist.html?artist=${encodeURIComponent(artist)}">

        👤 ENTER CRYPT 👤

    </a>

    `;

}

async function loadCatacombChallenge(){

    const box =
    document.getElementById(
        "catacombChallenge"
    );

    if(!box) return;

    const challenges = [

    {
        text:
        "🌍 Collect a release from a new country",

        reward:50,

        target:1,

        type:"country"
   },

   {
        text:
        "☠ Discover a new genre",

        reward:40,

        target:1,

        type:"genre"
   },

   {
        text:
        "👤 Visit an artist page",

        reward:30,

        target:1,

        type:"artist"
   },

   {
        text:
        "📀 Add a release to your collection",

        reward:50,

        target:1,

        type:"collection"
   },

   {
        text:
        "🏛 Explore the Hall of Fame",

        reward:25,

        target:1,

        type:"hall"
   },

   {
        text:
        "⚔ Reach your next rank",

        reward:100,

        target:1,

        type:"rank"
   },

   {
        text:
        "💀 Enter a random tomb",

        reward:20,

        target:1,

        type:"tomb"
   },

   {
        text:
        "🎸 Discover an underground band",

        reward:40,

        target:1,

        type:"band"
   },

   {
        text:
        "🌎 Explore the Country Vault",

        reward:30,

        target:1,

        type:"vault"
   },

   {
        text:
        "☠ Search for something unknown",

        reward:25,

        target:1,

        type:"search"
   }

   ];

    const today =
    new Date().getDate();

    const challenge =
    challenges[
        today % challenges.length
    ];

    box.innerHTML = `

    <b>TODAY'S MISSION</b>

    <br><br>

    ${challenge.text}

    <br><br>

    ⭐ Reward: +${challenge.reward} XP

`;

}

function loadCatacombStreak(){

    const box =
    document.getElementById(
        "catacombStreak"
    );

    if(!box) return;

    const today =
    new Date()
    .toDateString();

    const lastVisit =
    localStorage.getItem(
        "ossvariumLastVisit"
    );

    let streak =
    parseInt(
        localStorage.getItem(
            "ossvariumStreak"
        ) || "0"
    );

    const achievements =
    JSON.parse(
        localStorage.getItem("ossvariumAchievements") || "[]"
    );

function unlockAchievement(name) {
    if (!achievements.includes(name)) {
        achievements.push(name);

        localStorage.setItem(
            "ossvariumAchievements",
            JSON.stringify(achievements)
        );

    }
}

unlockAchievement("INITIATE OF THE CATACOMBS");

const visitedReleases =
    JSON.parse(
        localStorage.getItem("ossvariumVisitedReleases") || "[]"
    );

if (visitedReleases.length >= 1) {
    unlockAchievement("UNDERGROUND SEEKER");
}

if (visitedReleases.length >= 10) {
    unlockAchievement("OSSVARIUM DEVOTEE");
}

const currentCollection =
    JSON.parse(
        localStorage.getItem("ossvariumCollection") || "[]"
    );

if (currentCollection.length >= 5) {
    unlockAchievement("KEEPER OF THE OSSVARIUM");
}

if (currentCollection.length >= 10) {
    unlockAchievement("CATACOMB CURATOR");
}

if (currentCollection.length >= 20) {
    unlockAchievement("LORD OF THE OSSVARIUM");
}

async function checkCollectorAchievement() {

    const allReleases =
    await loadOssvariumCatalog();

    const collectedGenres =
        new Set();

    const collectedCountries =
        new Set(); 

    currentCollection.forEach(id => {

      const collectedRelease =
         allReleases[id];

        if (
            collectedRelease &&
            collectedRelease.genre
        ) {
            collectedGenres.add(
                collectedRelease.genre
            );
        }

       if (
           collectedRelease &&
           collectedRelease.country
    ) {
           collectedCountries.add(
           collectedRelease.country
    );
}

    });

    if (collectedGenres.size >= 3) {
    unlockAchievement("COLLECTOR");
}

    if (collectedCountries.size >= 3) {
    unlockAchievement("KEEPER OF THE TOMBS");
}

}

checkCollectorAchievement();

    if(lastVisit !== today){

        streak++;

        localStorage.setItem(
            "ossvariumStreak",
            streak
        );

        localStorage.setItem(
            "ossvariumLastVisit",
            today
        );

    }

    let title =
    "CATACOMB WANDERER";

    if(streak >= 7)
    title =
    "CATACOMB ADDICT";

    if(streak >= 30)
    title =
    "LORD OF THE DEPTHS";

    box.innerHTML = `

    DAYS VISITED:

    <br><br>

    <b>${streak}</b>

    <br><br>

    TITLE:

    <br><br>

    ${title}

    `;

}

function loadCatacombLevel(){

    const box =
    document.getElementById(
        "catacombLevel"
    );

    if(!box) return;

    const collection =
    JSON.parse(
        localStorage.getItem(
            "ossvariumCollection"
        ) || "[]"
    );

    const xp =
    collection.length;

    let level =
    1;

    let title =
    "NECROPHYTE";

    let nextXp =
    10;

    if(xp >= 10){

        level = 2;
        title = "GRAVE DIGGER";
        nextXp = 25;

    }

    if(xp >= 25){

        level = 3;
        title = "TOMB KEEPER";
        nextXp = 50;

    }

    if(xp >= 50){

        level = 4;
        title = "CATACOMB LORD";
        nextXp = 100;

    }

    if(xp >= 100){

        level = 5;
        title = "OSSVARIUM IMMORTAL";
        nextXp = "∞";

    }

    const percent =

nextXp === "∞"

? 100

: Math.floor(
    (xp / nextXp) * 100
);

box.innerHTML = `

LEVEL ${level}

<br><br>

🏛 ${title}

<br><br>

XP:
${xp} / ${nextXp}

<br><br>

<div style="
width:100%;
height:20px;
border:1px solid #8a2b2b;
background:#111;
">

<div style="
width:${percent}%;
height:100%;
background:#8a2b2b;
">

</div>

</div>

<br>

${percent}%

`;

}

loadCountries();
loadCollection();
loadGenres();
loadArtists();
loadCatacombMap();
loadReleaseOfTheDay();
loadNewRelics();
loadEraVault();
loadArtistOfTheDay();
loadCatacombChallenge();
loadCatacombStreak();
loadCatacombLevel();
loadQuote();
autoSyncPiCollection();


async function syncPurchasesWithCollection(explicitToken) {
    const token = explicitToken || localStorage.getItem("ossvariumPiAccessToken");
    if (!token) return;

    try {
        const response = await fetch("/api/my-purchases?mode=purchases", {
            headers: {
                Authorization: `Bearer ${token}`
            }
        });

        if (!response.ok) return;

        const data = await response.json();
        if (data && data.success && Array.isArray(data.purchases)) {
            let collection = JSON.parse(
                localStorage.getItem("ossvariumCollection") || "[]"
            );

            let added = 0;
            data.purchases.forEach(p => {
                const rid = p.relic_id;
                if (rid && typeof rid === "string" && rid.startsWith("OSV-") && !collection.includes(rid)) {
                    collection.push(rid);
                    added++;
                }
            });

            if (added > 0) {
                localStorage.setItem("ossvariumCollection", JSON.stringify(collection));
                await loadCollection();
                loadCatacombLevel();
                loadCatacombMap();
            }
        }
    } catch (err) {
        console.warn("OSSVARIUM collection sync error:", err);
    }
}

async function autoSyncPiCollection() {
    const savedToken = localStorage.getItem("ossvariumPiAccessToken");
    if (savedToken) {
        await syncPurchasesWithCollection(savedToken);
        return;
    }

    if (typeof Pi !== "undefined" && Pi.authenticate) {
        try {
            const auth = await Pi.authenticate(
                ["username", "payments"],
                ossvariumRecoverIncompletePayment
            );
            if (auth && auth.accessToken) {
                localStorage.setItem("ossvariumPiAccessToken", auth.accessToken);
                if (auth.user) {
                    localStorage.setItem("ossvariumPiUser", JSON.stringify({
                        uid: auth.user.uid,
                        username: auth.user.username
                    }));
                }
                await syncPurchasesWithCollection(auth.accessToken);
            }
        } catch (e) {
            console.log("Pi auto-auth skipped:", e);
        }
    }
}

function loadQuote(){

    const quoteBox =
    document.getElementById(
        "catacombQuote"
    );

    if(!quoteBox) return;

    const quotes = [

        "THE UNDERGROUND REMEMBERS.",

        "ONLY THE DEVOTED SHALL DESCEND.",

        "THE CATACOMBS NEVER SLEEP.",

        "BURIED SOUNDS NEVER DIE.",

        "SUPPORT THE UNDERGROUND OR BECOME THE MAINSTREAM.",

        "IN DARKNESS WE DISCOVER.",

        "THE UNDERGROUND CHOOSES.",

        "EVERY RELEASE HAS A TOMB.",

        "FROM THE DEPTHS OF THE CATACOMBS.",

        "NO TRENDS. NO HYPE. ONLY MUSIC."

    ];

    const randomQuote =

    quotes[
        Math.floor(
            Math.random() *
            quotes.length
        )
    ];

    quoteBox.innerText =
    randomQuote;

}

loadQuote();

function showAchievementPopup(text){

    const popup =
    document.getElementById(
        "achievementPopup"
    );

    if(!popup) return;

    popup.innerHTML = `

    🏆 ACHIEVEMENT UNLOCKED

    <br><br>

    ${text}

    `;

    popup.style.display =
    "block";

    setTimeout(() => {

        popup.style.display =
        "none";

    },3000);

}

function getRelicRarity(supporters){

    supporters = Number(supporters);

    if(supporters >= 31){

        return{

            name:"🟡 LEGENDARY RELIC",

            color:"#ffd700"

        };

    }

    if(supporters >= 21){

        return{

            name:"🟣 EPIC RELIC",

            color:"#b84cff"

        };

    }

    if(supporters >= 11){

        return{

            name:"🔵 RARE RELIC",

            color:"#3aa8ff"

        };

    }

    if(supporters >= 6){

        return{

            name:"🟢 UNCOMMON RELIC",

            color:"#39d353"

        };

    }

    return{

        name:"⚪ COMMON RELIC",

        color:"#cccccc"

    };

}

// =========================
// CODEX ENTRANCE TRANSITION
// =========================

const codexLink = document.querySelector(".codex-link");
const codexSpecter = document.getElementById("codexSpecter");

if (codexLink) {

    codexLink.addEventListener("click", function(event) {

        event.preventDefault();

        const destination = this.href;

        document.body.classList.add("codex-entering");

        if (codexSpecter) {
            codexSpecter.classList.add("awaken");
        }

        setTimeout(() => {

            if (codexSpecter) {
                codexSpecter.classList.remove("awaken");
            }

        }, 600);

        setTimeout(() => {
            window.location.href = destination;
        }, 1000);

    });

} 