let ossvariumCatalogCachePromise = null;

// Same country written with different capitals ("Chile" / "chile") is one country.
// Display form: the first spelling that starts with a capital, else first letter capitalised.
function ossvariumCountryKey(country) {
    return String(country || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function normalizeOssvariumCountries(releases) {
    const names = {};

    releases.forEach(item => {
        const clean = String(item.country || "").trim().replace(/\s+/g, " ");
        const key = clean.toLowerCase();
        if (!key) return;
        const startsUpper = clean.charAt(0) !== clean.charAt(0).toLowerCase();
        if (!names[key] || (startsUpper && !names[key].upper)) {
            names[key] = { name: clean, upper: startsUpper };
        }
    });

    return releases.map(item => {
        const key = ossvariumCountryKey(item.country);
        if (!key) return item;
        let name = names[key].name;
        if (!names[key].upper) name = name.charAt(0).toUpperCase() + name.slice(1);
        return name === item.country ? item : { ...item, country: name };
    });
}

async function loadOssvariumCatalog(forceRefresh = false) {
    if (!forceRefresh && ossvariumCatalogCachePromise) {
        return ossvariumCatalogCachePromise;
    }

    ossvariumCatalogCachePromise = (async () => {
        const staticResponse = await fetch("./data/releases.json");
        const staticReleases = await staticResponse.json();

        let approvedReleases = [];

        try {
            const approvedResponse = await fetch("/api/approved-relics");

            if (!approvedResponse.ok) {
                throw new Error("Approved relics API unavailable");
            }

            const approvedResult = await approvedResponse.json();

            if (!approvedResponse.ok) {
                throw new Error(
                    approvedResult.error || "Failed to load approved relics"
                );
            }

            approvedReleases = (approvedResult.relics || []).map(item => ({
                id: item.id,
                relicId: item.relic_id,
                creatorPiUid: item.creator_pi_uid ?? "",    
                artist: item.artist,
                release: item.release_title,
                country: item.country ?? "",
                genre: item.genre ?? "",
                year: item.release_year ?? "",
                description: item.description ?? "",
                bio: item.bio ?? "",
                cover: (item.artist && item.artist.toLowerCase() === "abominy") 
    ? "./images/abominy-cover.jpg" 
    : (item.cover ?? ""),

                            artistImage: (item.artist && item.artist.toLowerCase() === "sunken monolith")
                ? "./images/sunken-monolith-logo.png"
                : (item.artist_image ?? ""),
            banner: (item.artist && item.artist.toLowerCase() === "sunken monolith")
                ? "./images/sunken-monolith-banner.png"
                : (item.banner ?? ""),

                price: item.price_eur ?? 0,
                priceEur: item.price_eur ?? 0,
                pricePi: item.price_pi ?? 0,
                supporters: item.supporters ?? 0,
                links: item.links ?? {},
                publicEmail: item.publicEmail ?? "",
                tracks: item.tracks ?? [],
                similar: item.similar_artists ?? [],
                status: item.status,
                approvedAt: item.approved_at ?? ""
            }));

        } catch (error) {
            console.error("OSSVARIUM approved catalog error:", error);
        }

        return normalizeOssvariumCountries([
            ...staticReleases,
            ...approvedReleases
        ]);
    })();

    return ossvariumCatalogCachePromise;
}