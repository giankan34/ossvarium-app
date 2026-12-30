const releaseContainer =
document.getElementById(
    "releaseContainer"
);

async function loadReleases(){

    try{

       const releases =
    await loadOssvariumCatalog();

        const params =
        new URLSearchParams(
            window.location.search
        );

        const selectedGenre =
        params.get("genre");

                const filteredReleases =
        selectedGenre
            ? releases.filter(
                release =>
                String(release.genre || "").trim().toLowerCase() === String(selectedGenre).trim().toLowerCase()
           )
           : releases;


           const homeReleases =
    selectedGenre
    ? filteredReleases
    : filteredReleases
        .slice(-12)
        .reverse();
        
        const totalReleases =
        releases.length;

                function formatGenreTitle(raw) {
            if (!raw) return "Unknown";
            return String(raw).trim()
                .toLowerCase()
                .split(/\s+/)
                .map(w => w.charAt(0).toUpperCase() + w.slice(1))
                .join(" ");
        }

        const totalGenres =
        new Set(
            releases.map(
                release =>
                String(release.genre || "").trim().toLowerCase()
            ).filter(Boolean)
        ).size;

        const totalSupporters =
        releases.reduce(
            (sum,release)=>
            sum +
            Number(
                release.supporters || 0
            ),
            0
         );
        const genreCounts = {};

releases.forEach((release)=>{

    const gName = formatGenreTitle(release.genre);

    if(!genreCounts[gName]){

        genreCounts[gName] = 0;

    }

    genreCounts[gName]++;

});

        releaseContainer.innerHTML = "";
        releaseContainer.innerHTML += `

<div class="submission-box">

    <h2>

        📊 OSSVARIUM STATS

    </h2>

    <div class="submission-text">

        📀 RELEASES:
        ${totalReleases}

        <br><br>

        🎵 GENRES:
        ${totalGenres}

        <br><br>

        🔥 PIONEERS:
        ${totalSupporters}

    </div>

</div>

`;
  releaseContainer.innerHTML += `

<div class="submission-box">

    <h2>

        🎵 BROWSE GENRES

    </h2>

    <div class="submission-text">

        <a
        class="submit-btn"
        href="index.html">

            ALL

        </a>

        <br><br>

        ${Object.keys(genreCounts)
        .map(genre => `

            <a
            class="submit-btn"
            href="?genre=${encodeURIComponent(genre)}#genreResults">

                ${genre}
                (${genreCounts[genre]})

            </a>

            <br><br>

        `).join("")}

    </div>

</div>

`;
        const latestReleases =
[...releases]
.map((release, order) => ({ release, order }))
.sort((a, b) => {
    const timeA = Date.parse(a.release.approvedAt) || 0;
    const timeB = Date.parse(b.release.approvedAt) || 0;
    return (timeB - timeA) || (b.order - a.order);
})
.slice(0, 3)
.map(entry => entry.release);

releaseContainer.innerHTML += `

<div class="submission-box">

    <h2>

        ⚡ LATEST ADDITIONS

    </h2>

    <div class="submission-text">

        ${latestReleases.map(
            release => `
            <a
            class="submit-btn"
            href="release.html?id=${releases.indexOf(release)}">

                ${release.artist}
                -
                ${release.release}

            </a>

            <br><br>
            `
        ).join("")}

    </div>

</div>

`;
        releaseContainer.innerHTML += `

        <div class="submission-box">

            <h2>RELEASES</h2>

            <div class="submission-text">

                ${releases.length} RELEASES AVAILABLE

            </div>

        </div>

        `;

const topRelease =
    releases.length > 0
        ? releases.reduce(
            (top, current) =>
                Number(current.supporters || 0) >
                Number(top.supporters || 0)
                    ? current
                    : top
        )
        : null;
        
        if (!topRelease) {
    return;
}

releaseContainer.innerHTML += `

<a
href="release.html?id=${releases.indexOf(topRelease)}"
style="text-decoration:none;">

<div class="featured-release top-supported-release">

    <div class="featured-label">

        🔥 TOP SUPPORTED RELEASE

    </div>

    ${topRelease.cover
? `
    <img
    class="featured-cover"
    src="${topRelease.cover}"
    alt="${topRelease.release}"
        loading="lazy"
    decoding="async">

`
: `
    <div class="featured-cover featured-cover-fallback">
        ☠ NO COVER ART ☠
    </div>
`
}

    <div class="featured-title">

        ${topRelease.release}

    </div>

    <div class="featured-artist">

        ${topRelease.artist}

    </div>

    <div class="submission-text">

        🔥 ${topRelease.supporters} PIONEERS

    </div>

</div>

</a>

`;
        // Featured Release

        if(releases.length > 0){

            releaseContainer.innerHTML += `

            <a
            href="release.html?id=0"
            style="text-decoration:none;">

            <div class="featured-release">

                <div class="featured-label">

                    FEATURED RELEASE

               </div>

         
               ${releases[0].cover
? `
    <img
    class="featured-cover"
    src="${releases[0].cover}"
    alt="${releases[0].release}"
        loading="lazy"
    decoding="async">

`
: `
    <div class="featured-cover featured-cover-fallback">
        ☠ NO COVER ART ☠
    </div>
`
}

               <div class="featured-title">${releases[0].release}

               </div>

               <div class="featured-artist">${releases[0].artist}

               </div>

            </div>

            </a>

            `;
const topThree =
[...releases]
.sort(
    (a,b)=>
    Number(b.supporters) -
    Number(a.supporters)
)
.slice(0,3);

releaseContainer.innerHTML += `

<div class="submission-box">

    <h2>

        🏆 HALL OF FAME

    </h2>

    <div class="submission-text">

        <a
        class="hall-card hall-legend"
        href="release.html?id=${releases.indexOf(topThree[0])}">

        <div class="legend-crown">

        👑 LEGEND OF THE CATACOMBS

        </div>

        ${topThree[0]?.cover
? `
    <img
    class="hall-cover"
    src="${topThree[0].cover}"
    alt="${topThree[0].release}"
        loading="lazy"
    decoding="async">

`
: `
    <div class="hall-cover no-cover">
        ☠ NO COVER ART ☠
    </div>
`
}

      🥇 ${topThree[0]?.release}

      <br>

      <span class="hall-artist">

      ${topThree[0]?.artist}

      </span>

      <br>

      ❤️ ${topThree[0]?.supporters} PIONEERS 

        </a>

        <br><br>

        ${topThree[1] ? `

        <a
        class="hall-card"
        href="release.html?id=${releases.indexOf(topThree[1])}">

        ${topThree[1]?.cover
? `
    <img
    class="hall-cover"
    src="${topThree[1].cover}"
    alt="${topThree[1].release}"
        loading="lazy"
    decoding="async">

`
: `
    <div class="hall-cover no-cover">
        ☠ NO COVER ART ☠
    </div>
`
}

      🥈 ${topThree[1]?.release}

      <br>

      <span class="hall-artist">

      ${topThree[1]?.artist}

      </span>

      <br>

      ❤️ ${topThree[1]?.supporters} PIONEERS

        </a>

        ` : ""}

        <br><br>

        ${topThree[2] ? `

        <a
        class="hall-card"
        href="release.html?id=${releases.indexOf(topThree[2])}">

        ${topThree[2]?.cover
? `
    <img
    class="hall-cover"
    src="${topThree[2].cover}"
    alt="${topThree[2].release}"
        loading="lazy"
    decoding="async">

`
: `
    <div class="hall-cover no-cover">
        ☠ NO COVER ART ☠
    </div>
`
}

        🥉 ${topThree[2]?.release}

        <br>

        <span class="hall-artist">

        ${topThree[2]?.artist}

        </span>

        <br>

        ❤️ ${topThree[2]?.supporters} PIONEERS 

        </a>

        ` : ""}

    </div>

</div>

`;

releaseContainer.innerHTML += `

<div class="submission-box">

<h2>

⚔ CATACOMB NEWS

</h2>

<div class="submission-text">

👑 Hall Leader

<br>

<b>

 ${topThree[0].release}
 
 </b>

<br><br>

🔥 Newest Relic

<br>

<b>

 ${releases[releases.length-1].release}
 
 </b>

<br><br>

🎵 Genres

<br>

<b>

 ${totalGenres}
 
</b>

<br><br>

❤️

<b>

${totalSupporters}

</b>

Pioneers support the Underground

</div>

</div>

`;
            
     const featuredArtist =
releases[
    Math.floor(
        Math.random() *
        releases.length
    )
];
     releaseContainer.innerHTML += `

     <div class="featured-release">

         <div class="featured-label">

             🎭 FEATURED ARTIST

         </div>

         ${featuredArtist.cover
? `
    <img
    class="featured-cover"
    src="${featuredArtist.cover}"
    alt="${featuredArtist.artist}"
        loading="lazy"
    decoding="async">

`
: `
    <div class="featured-cover no-cover">
        ☠ NO COVER ART ☠
    </div>
`
}

         <div class="featured-title">${featuredArtist.artist}

         </div>

        <div class="featured-artist">${featuredArtist.country}

            •

            ${featuredArtist.genre}

         </div>

         <div class="submission-text">

            ${featuredArtist.bio}

         </div>

          <br>

          <a
          class="submit-btn"
          href="release.html?id=${releases.indexOf(featuredArtist)}">

              VIEW RELEASE

          </a>

           </div>

`;
        }

        if (selectedGenre) {

    releaseContainer.innerHTML += `

    <div id="genreResults"></div>

    <div class="submission-box">

        <h2>
            ⚰ ${selectedGenre.toUpperCase()}
        </h2>

        <div class="submission-text">

            ${filteredReleases.length}
            ${filteredReleases.length === 1 ? "RELIC" : "RELICS"}
            FOUND IN THE ARCHIVE

            <br><br>

            <a
            class="submit-btn"
            href="index.html">

                ← RETURN TO ALL GENRES

            </a>

        </div>

    </div>

    `;

}
        
                const genres = {};

        homeReleases.forEach((release)=>{

            const gName = formatGenreTitle(release.genre);

            if(!genres[gName]){

                genres[gName] = [];

            }

            genres[gName].push(
                release
            );

        });


        Object.keys(genres)
        .sort()
        .forEach((genre)=>{

            releaseContainer.innerHTML += `

            <div class="genre-title">

                ${genre}

            </div>

            `;

            genres[genre]
            .forEach((release,index)=>{

                const card =
                document.createElement(
                    "div"
                );

                card.className =
                "release-card";

                card.innerHTML = `

                <a
                href="release.html?id=${releases.indexOf(release)}">

                ${release.cover
                ? `
                <img
                class="release-cover"
                src="${release.cover}"
                alt="${release.release}"
                    loading="lazy"
    decoding="async">

                `
                : `
                <div class="release-cover no-cover">
                     ☠ NO COVER ART ☠
                </div>
                `}

                </a>

                <div class="release-title">

                    ${release.release}

                </div>

                <div class="release-artist">

                    ${release.artist}

                </div>

                <div class="release-meta">

                    ${release.genre}
                    •
                    ${release.year}

                </div>

                <div class="release-desc">

                    ${release.description}

                </div>

                <a
                class="submit-btn"
                href="release.html?id=${releases.indexOf(release)}">

                VIEW RELEASE

                 </a>

                `;

                releaseContainer
                .appendChild(card);

            });

        });

        if (!selectedGenre) {

    releaseContainer.innerHTML += `
        <div class="submission-box">

            <h2>
                ☠ THE FULL ARCHIVE ☠
            </h2>

            <div class="submission-text">
                Descend deeper into the OSSVARIUM.
            </div>

            <br>

            <a
                class="submit-btn"
                href="archive.html">
                ☠ ENTER THE FULL ARCHIVE ☠
            </a>

        </div>
    `;
}

        if (selectedGenre) {

    const genreResults =
        document.getElementById("genreResults");

    if (genreResults) {

        genreResults.scrollIntoView({
            behavior:"smooth",
            block:"start"
        });

    }

}

    }catch(error){

        console.error(
            "Release loading error:",
            error
        );

    }

}
document.addEventListener(
    "input",
    (e)=>{

        if(
            e.target.id !==
            "searchInput"
        ) return;

        const search =
        e.target.value
        .toLowerCase();

        document
        .querySelectorAll(
            ".release-card"
        )
        .forEach((card)=>{

            const text =
            card.innerText
            .toLowerCase();

            card.style.display =
            text.includes(search)
            ? "block"
            : "none";

        });

    }
);
loadReleases();