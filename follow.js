/* ☠ OSSVARIUM — FOLLOW BANDS
   Pi-only follow. Server: /api/approved-relics (action=follow), table artist_follows.
   Mounts automatically on artist.html, release.html, radio.html and the homepage. */
(function () {
  "use strict";
  var API = "/api/approved-relics";
  var TOKEN_KEY = "ossvariumPiAccessToken";
  var CACHE_KEY = "ossvariumFollows";
  var LAST_VISIT_KEY = "ossvariumFollowLastVisit";
  var isPiBrowser = /PiBrowser/i.test(navigator.userAgent || "");

  function norm(s) { return String(s || "").trim().toLowerCase().replace(/\s+/g, " "); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function readCache() { try { return JSON.parse(localStorage.getItem(CACHE_KEY)) || {}; } catch (e) { return {}; } }
  function writeCache(o) { try { localStorage.setItem(CACHE_KEY, JSON.stringify(o)); } catch (e) {} }
  function setCached(artist, on, at) {
    var c = readCache(), k = norm(artist);
    if (on) c[k] = { name: artist, at: at || new Date().toISOString() }; else delete c[k];
    writeCache(c);
  }

  /* ---------- styles ---------- */
  var css = document.createElement("style");
  css.textContent =
    ".oss-follow{display:inline-flex;align-items:center;justify-content:center;gap:7px;font-family:'Cinzel',serif;font-weight:700;font-size:12px;letter-spacing:2px;padding:9px 16px;border-radius:22px;border:1px solid #b33939;background:rgba(179,57,57,.18);color:#ffb3b3;cursor:pointer;transition:background .2s,box-shadow .2s,transform .1s;white-space:nowrap;-webkit-tap-highlight-color:transparent}" +
    ".oss-follow:active{transform:scale(.96)}" +
    ".oss-follow.on{background:#b33939;color:#fff;box-shadow:0 0 16px rgba(200,40,40,.45)}" +
    ".oss-follow.busy{opacity:.6;pointer-events:none}" +
    ".oss-follow .n{opacity:.85;font-weight:400;border-left:1px solid currentColor;padding-left:7px}" +
    ".oss-follow.sm{font-size:10px;padding:6px 11px;letter-spacing:1.5px}" +
    ".oss-follow-wrap{display:flex;justify-content:center;margin:14px 0 4px}" +
    ".oss-toast{position:fixed;left:50%;bottom:90px;transform:translateX(-50%);background:#1a0808;border:1px solid #b33939;color:#ffcccc;font-family:'Cinzel',serif;font-size:12px;letter-spacing:1px;padding:10px 16px;border-radius:10px;z-index:99999;box-shadow:0 0 20px rgba(0,0,0,.8);text-align:center;max-width:86%}" +
    ".yb-box{margin:0 0 22px;border:1px solid #6b2a2a;border-radius:12px;padding:12px 10px 4px;background:linear-gradient(180deg,rgba(60,10,10,.35),rgba(10,4,4,.2));box-shadow:0 0 24px rgba(160,30,30,.18) inset}" +
    ".yb-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px}" +
    ".yb-title{color:#ff8080;font-size:12px;font-family:'Cinzel',serif;letter-spacing:2px;font-weight:700}" +
    ".yb-sub{color:#a88;font-size:11px;letter-spacing:1px;text-align:right}" +
    ".yb-track{display:flex;gap:12px;overflow-x:auto;scroll-snap-type:x mandatory;padding:2px 2px 10px;-webkit-overflow-scrolling:touch}" +
    ".yb-card{flex:0 0 140px;width:140px;align-self:flex-start;scroll-snap-align:start;text-decoration:none;color:#fff;background:rgba(20,8,8,.9);border:1px solid #8a2c2c;border-radius:10px;padding:8px;box-sizing:border-box;position:relative}" +
    ".yb-card img,.yb-card .yb-nocover{width:100%;height:122px;object-fit:cover;border-radius:6px;display:block;background:#120707}" +
    ".yb-card .yb-nocover{display:flex;align-items:center;justify-content:center;color:#7d443b;font-size:28px}" +
    ".yb-new{position:absolute;top:14px;right:14px;background:#d62f2f;color:#fff;font-size:10px;font-weight:700;letter-spacing:1px;padding:2px 7px;border-radius:8px;box-shadow:0 0 10px rgba(255,40,40,.7);animation:ybPulse 1.6s ease-in-out infinite}" +
    "@keyframes ybPulse{50%{box-shadow:0 0 2px rgba(255,40,40,.2)}}" +
    ".yb-a{font-family:'Cinzel',serif;font-size:13px;font-weight:700;margin-top:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".yb-r{color:#c7a3a3;font-size:12px;font-style:italic;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    "@media (prefers-reduced-motion: reduce){.yb-new{animation:none}}";
  document.head.appendChild(css);

  function toast(t) {
    var old = document.querySelector(".oss-toast"); if (old) old.remove();
    var d = document.createElement("div"); d.className = "oss-toast"; d.textContent = t;
    document.body.appendChild(d); setTimeout(function () { d.remove(); }, 2600);
  }

  /* ---------- Pi auth ---------- */
  function loadPiSdk() {
    return new Promise(function (resolve) {
      if (typeof window.Pi !== "undefined") return resolve(true);
      var s = document.createElement("script");
      s.src = "https://sdk.minepi.com/pi-sdk.js";
      s.onload = function () { try { window.Pi.init({ version: "2.0" }); } catch (e) {} resolve(true); };
      s.onerror = function () { resolve(false); };
      document.head.appendChild(s);
    });
  }
  var authPromise = null;
  function authenticate() {
    if (authPromise) return authPromise;
    authPromise = (async function () {
      if (!isPiBrowser) return null;
      var ok = await loadPiSdk();
      if (!ok || !window.Pi || !window.Pi.authenticate) return null;
      try { window.Pi.init({ version: "2.0" }); } catch (e) {}
      var onIncomplete = typeof window.ossvariumRecoverIncompletePayment === "function"
        ? window.ossvariumRecoverIncompletePayment : function () {};
      var auth = await window.Pi.authenticate(["username", "payments"], onIncomplete);
      if (auth && auth.accessToken) {
        localStorage.setItem(TOKEN_KEY, auth.accessToken);
        if (auth.user) {
          localStorage.setItem("ossvariumPiUser", JSON.stringify({ uid: auth.user.uid, username: auth.user.username }));
        }
        return auth.accessToken;
      }
      return null;
    })().catch(function () { return null; }).finally(function () { setTimeout(function () { authPromise = null; }, 0); });
    return authPromise;
  }

  async function post(op, artist, allowAuth) {
    var token = localStorage.getItem(TOKEN_KEY);
    if (!token && allowAuth) token = await authenticate();
    if (!token) return { needAuth: true };
    var r = await fetch(API, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
      body: JSON.stringify({ action: "follow", op: op, artist: artist || "" })
    });
    if (r.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      if (allowAuth) {
        token = await authenticate();
        if (!token) return { needAuth: true };
        r = await fetch(API, {
          method: "POST",
          headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
          body: JSON.stringify({ action: "follow", op: op, artist: artist || "" })
        });
      } else return { needAuth: true };
    }
    if (!r.ok) throw new Error("follow " + r.status);
    return r.json();
  }

  var counts = {};
  function getCount(artist) {
    var k = norm(artist);
    if (!counts[k]) {
      counts[k] = fetch(API + "?action=follow&artist=" + encodeURIComponent(artist))
        .then(function (r) { return r.ok ? r.json() : { count: 0 }; })
        .then(function (d) { return d.count || 0; })
        .catch(function () { return 0; });
    }
    return counts[k];
  }
  function emit(artist, following, count) {
    if (typeof count === "number") counts[norm(artist)] = Promise.resolve(count);
    document.dispatchEvent(new CustomEvent("ossvarium-follow", { detail: { key: norm(artist), following: following, count: count } }));
  }

  /* ---------- button ---------- */
  function makeButton(artist, opts) {
    opts = opts || {};
    var key = norm(artist);
    var b = document.createElement("button");
    b.type = "button";
    b.className = "oss-follow" + (opts.small ? " sm" : "");
    b.setAttribute("aria-pressed", "false");
    var state = { on: !!readCache()[key], n: null };
    function paint() {
      b.classList.toggle("on", state.on);
      b.setAttribute("aria-pressed", state.on ? "true" : "false");
      b.innerHTML = (state.on ? "✓ FOLLOWING" : "☠ FOLLOW") +
        (opts.small || state.n === null ? "" : ' <span class="n">' + state.n + "</span>");
      b.title = state.on ? "Unfollow " + artist : "Follow " + artist + " for new relics";
    }
    paint();
    getCount(artist).then(function (n) { state.n = n; paint(); });
    if (localStorage.getItem(TOKEN_KEY)) {
      post("status", artist, false).then(function (d) {
        if (d && !d.needAuth) { state.on = !!d.following; state.n = d.count; setCached(artist, state.on, d.followed_at); paint(); }
      }).catch(function () {});
    }
    document.addEventListener("ossvarium-follow", function (e) {
      if (e.detail.key !== key) return;
      state.on = e.detail.following;
      if (typeof e.detail.count === "number") state.n = e.detail.count;
      paint();
    });
    b.addEventListener("click", async function (e) {
      e.preventDefault(); e.stopPropagation();
      if (!isPiBrowser && !localStorage.getItem(TOKEN_KEY)) {
        if (window.OssPiGuide) window.OssPiGuide.show();
        else toast("Open Ossvarium in Pi Browser to follow bands.");
        return;
      }
      var wasOn = state.on;
      b.classList.add("busy");
      try {
        var d = await post(wasOn ? "unfollow" : "follow", artist, true);
        if (d.needAuth) { toast("Connect your Pi account to follow bands."); return; }
        setCached(artist, !!d.following, d.followed_at);
        emit(artist, !!d.following, d.count);
        toast(d.following
          ? "☠ You now follow " + artist + ". New relics will rise on your homepage."
          : "You no longer follow " + artist + ".");
      } catch (err) {
        toast("The crypt did not answer. Try again.");
      } finally {
        b.classList.remove("busy");
      }
    });
    return b;
  }

  function whenFound(finder, cb, maxMs) {
    var el = finder(); if (el) return cb(el);
    var done = false;
    var mo = new MutationObserver(function () {
      if (done) return; var f = finder();
      if (f) { done = true; mo.disconnect(); cb(f); }
    });
    mo.observe(document.body, { childList: true, subtree: true });
    setTimeout(function () { if (!done) { done = true; mo.disconnect(); } }, maxMs || 20000);
  }

  var path = location.pathname;

  /* ---------- artist page ---------- */
  function mountArtist() {
    var artist = new URLSearchParams(location.search).get("artist");
    if (!artist) return;
    whenFound(function () {
      return Array.prototype.find.call(document.querySelectorAll(".stat-row"), function (r) {
        return /SUPPORTERS/.test(r.textContent);
      });
    }, function (sup) {
      if (document.querySelector(".oss-follow-wrap")) return;
      var row = sup.cloneNode(true);
      row.children[0].textContent = "FOLLOWERS";
      row.children[1].textContent = "…";
      sup.parentNode.insertBefore(row, sup);
      getCount(artist).then(function (n) { row.children[1].textContent = n; });
      document.addEventListener("ossvarium-follow", function (e) {
        if (e.detail.key === norm(artist) && typeof e.detail.count === "number") row.children[1].textContent = e.detail.count;
      });
      var wrap = document.createElement("div");
      wrap.className = "oss-follow-wrap";
      wrap.appendChild(makeButton(artist));
      sup.parentNode.parentNode.insertBefore(wrap, sup.parentNode);
    });
  }

  /* ---------- release page ---------- */
  function mountRelease() {
    whenFound(function () { return document.querySelector(".release-artist a[href*='artist=']"); }, function (link) {
      if (link.parentNode.querySelector(".oss-follow")) return;
      var artist = new URL(link.href, location.href).searchParams.get("artist");
      if (!artist) return;
      var w = document.createElement("div");
      w.style.cssText = "margin-top:10px;display:flex;justify-content:center";
      w.appendChild(makeButton(artist, { small: true }));
      link.parentNode.appendChild(w);
    });
  }

  /* ---------- radio ---------- */
  function mountRadio() {
    whenFound(function () { return document.getElementById("radioArtistLink"); }, function (al) {
      var cur = null;
      function sync() {
        var href = al.getAttribute("href") || "";
        var artist = href.indexOf("artist=") > -1 ? new URL(href, location.href).searchParams.get("artist") : null;
        var visible = al.style.display !== "none" && artist;
        var btn = document.getElementById("radioFollowBtn");
        if (!visible) { if (btn) btn.remove(); cur = null; return; }
        if (artist === cur && btn) return;
        if (btn) btn.remove();
        btn = makeButton(artist, { small: true });
        btn.id = "radioFollowBtn";
        al.after(btn);
        cur = artist;
      }
      new MutationObserver(sync).observe(al, { attributes: true, attributeFilter: ["href", "style"] });
      sync();
    });
  }

  /* ---------- homepage: NEW FROM YOUR BANDS ---------- */
  function mountHome() {
    var anchor = document.getElementById("newRelicsBox");
    if (!anchor) return;
    var lastVisit = Date.parse(localStorage.getItem(LAST_VISIT_KEY) || "") || 0;
    var saveVisit = function () { try { localStorage.setItem(LAST_VISIT_KEY, new Date().toISOString()); } catch (e) {} };
    window.addEventListener("pagehide", saveVisit);
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") saveVisit(); });

    var rendered = false;
    async function run() {
      if (rendered) return;
      var follows = null;
      if (localStorage.getItem(TOKEN_KEY)) {
        try {
          var d = await post("list", "", false);
          if (d && !d.needAuth && Array.isArray(d.follows)) {
            follows = {};
            d.follows.forEach(function (f) { follows[f.artist_key] = { name: f.artist_name, at: f.created_at }; });
            writeCache(follows);
          }
        } catch (e) {}
      }
      if (!follows) follows = readCache();
      var keys = Object.keys(follows);
      if (!keys.length) return;
      var relics;
      try {
        var r = await fetch(API);
        relics = ((await r.json()).relics) || [];
      } catch (e) { return; }
      var mine = relics.filter(function (x) { return follows[norm(x.artist)]; })
        .sort(function (a, b) { return new Date(b.approved_at) - new Date(a.approved_at); })
        .slice(0, 12);
      if (!mine.length || rendered) return;
      rendered = true;
      var isNew = function (x) {
        var t = Date.parse(x.approved_at) || 0;
        var followedAt = Date.parse((follows[norm(x.artist)] || {}).at) || 0;
        return t > lastVisit && t > followedAt;
      };
      var nNew = mine.filter(isNew).length;
      var box = document.createElement("section");
      box.className = "yb-box";
      box.id = "yourBandsBox";
      box.innerHTML =
        '<div class="yb-head"><span class="yb-title">☠ NEW FROM YOUR BANDS</span><span class="yb-sub">' +
        (nNew ? nNew + " NEW SINCE YOUR LAST VISIT" : "FOLLOWING " + keys.length) + "</span></div>" +
        '<div class="yb-track">' + mine.map(function (x) {
          return '<a class="yb-card" href="release.html?id=' + encodeURIComponent(x.relic_id) + '">' +
            (x.cover ? '<img src="' + esc(x.cover) + '" alt="' + esc(x.artist + " – " + x.release_title) + '" loading="lazy">' : '<div class="yb-nocover">☠</div>') +
            (isNew(x) ? '<span class="yb-new">NEW</span>' : "") +
            '<div class="yb-a">' + esc(x.artist) + '</div><div class="yb-r">' + esc(x.release_title) + "</div></a>";
        }).join("") + "</div>";
      anchor.parentNode.insertBefore(box, anchor);
    }
    run();
    // the homepage may finish Pi login a moment later
    setTimeout(run, 4000);
  }

  function start() {
    if (/artist(\.html)?$/.test(path)) mountArtist();
    else if (/release(\.html)?$/.test(path)) mountRelease();
    else if (/radio(\.html)?$/.test(path)) mountRadio();
    else if (path === "/" || /index(\.html)?$/.test(path)) mountHome();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();

  window.OssvariumFollow = { button: makeButton };
})();