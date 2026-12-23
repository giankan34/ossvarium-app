/* OSSVARIUM — Pi guide for visitors outside the Pi Browser.
   Inside the Pi Browser this file does nothing.
   Outside it, any Pi action the visitor taps (login, pay, follow, review,
   merch, My Purchases) opens a simple guide instead of failing silently. */
(function () {
  "use strict";
  var ua = navigator.userAgent || "";
  if (/PiBrowser/i.test(ua)) return;

  var INVITE_CODE = "Soulfly";
  var INVITE_URL = "https://minepi.com/Soulfly";
  var isIOS = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && "ontouchend" in document);
  var isAndroid = /Android/i.test(ua);
  var isMobile = isIOS || isAndroid || /Mobi/i.test(ua);
  var PLAY = "https://play.google.com/store/apps/details?id=pi.browser";
  var APPSTORE = "https://apps.apple.com/app/pi-browser/id1560911608";
  var lastGesture = 0;
  var overlay = null;

  function css() {
    if (document.getElementById("oss-pi-guide-css")) return;
    if (!document.getElementById("oss-pi-guide-fonts")) {
      var l = document.createElement("link");
      l.id = "oss-pi-guide-fonts"; l.rel = "stylesheet";
      l.href = "https://fonts.googleapis.com/css2?family=Cinzel:wght@400;700&family=Cormorant+Garamond:wght@400;600&display=swap";
      document.head.appendChild(l);
    }
    var s = document.createElement("style");
    s.id = "oss-pi-guide-css";
    s.textContent =
      ".opg-ov{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.84);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);padding:14px;box-sizing:border-box}" +
      ".opg-p{width:min(440px,100%);max-height:calc(100vh - 28px);overflow:auto;-webkit-overflow-scrolling:touch;padding:26px 22px 20px;box-sizing:border-box;background:linear-gradient(180deg,#160808,#090404);border:1px solid rgba(145,40,40,.45);box-shadow:0 0 35px rgba(120,15,15,.28),inset 0 0 22px rgba(0,0,0,.75);text-align:center;font-family:'Cormorant Garamond',Georgia,serif;color:#c5aaa2}" +
      ".opg-desk .opg-p{width:min(560px,100%)}" +
      ".opg-sym{font-size:24px;color:#8f2f2f}" +
      ".opg-p h2{font-family:'Cinzel',serif;font-size:19px;letter-spacing:2px;color:#c8433d;margin:6px 0;font-weight:700}" +
      ".opg-lead{font-size:17px;line-height:1.35;margin:0 0 14px;color:#b99c94}" +
      ".opg-free{display:inline-block;font-family:'Cinzel',serif;font-size:10.5px;letter-spacing:1.5px;color:#d9b36a;border:1px solid rgba(201,164,92,.4);padding:4px 9px;margin-bottom:14px}" +
      ".opg-qr{display:flex;gap:14px;align-items:center;text-align:left;border:1px solid rgba(145,40,40,.3);padding:12px;margin-bottom:12px;font-size:16px}" +
      ".opg-qr img{width:104px;height:104px;flex:0 0 auto}" +
      ".opg-p ol{list-style:none;padding:0;margin:0 0 14px;text-align:left}" +
      ".opg-p li{display:flex;gap:11px;padding:10px 0;border-top:1px solid rgba(145,40,40,.22)}" +
      ".opg-n{flex:0 0 24px;height:24px;border:1px solid #8f2f2f;color:#df8178;font-family:'Cinzel',serif;font-size:12px;display:flex;align-items:center;justify-content:center;margin-top:2px}" +
      ".opg-p li b{display:block;font-family:'Cinzel',serif;font-size:13px;letter-spacing:1px;color:#e0c6bd;margin-bottom:2px}" +
      ".opg-p li span{font-size:15.5px;line-height:1.3}" +
      ".opg-code{display:flex;align-items:center;gap:8px;margin-top:7px;flex-wrap:wrap}" +
      ".opg-code em{font-style:normal;font-size:13px;color:#8a7570}" +
      ".opg-code strong{font-family:'Cormorant Garamond',Georgia,serif;font-weight:600;color:#d24c45;letter-spacing:1px;font-size:19px;border:1px dashed rgba(210,76,69,.5);padding:2px 9px}" +
      ".opg-mini{font-family:'Cinzel',serif;font-size:10.5px;letter-spacing:1px;background:#2a0b0b;border:1px solid #8f2f2f;color:#df8178;padding:6px 10px;text-decoration:none;display:inline-block;cursor:pointer}" +
      ".opg-row{display:flex;gap:6px;margin-top:7px;flex-wrap:wrap}" +
      ".opg-warn{color:#d9b36a}" +
      ".opg-btn{display:block;width:100%;padding:12px 14px;font-family:'Cinzel',serif;letter-spacing:1px;font-size:14px;box-sizing:border-box;text-decoration:none;margin-bottom:9px;cursor:pointer;text-align:center}" +
      ".opg-pri{background:#4f1111;border:1px solid #8f2f2f;color:#df8178}" +
      ".opg-sec{background:transparent;border:1px solid rgba(110,70,65,.35);color:#75615c}" +
      ".opg-foot{font-size:13px;color:#6f5c57;margin-top:4px}";
    document.head.appendChild(s);
  }

  function esc(t) { return String(t).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  function piDeepLink() {
    return "pi://" + location.host + location.pathname + location.search;
  }

  function stores() {
    if (isIOS) return '<a class="opg-mini" href="' + APPSTORE + '" target="_blank" rel="noopener">APP STORE</a>';
    if (isAndroid) return '<a class="opg-mini" href="' + PLAY + '" target="_blank" rel="noopener">GOOGLE PLAY</a>';
    return '<a class="opg-mini" href="' + PLAY + '" target="_blank" rel="noopener">GOOGLE PLAY</a>' +
           '<a class="opg-mini" href="' + APPSTORE + '" target="_blank" rel="noopener">APP STORE</a>';
  }

  function close() {
    if (overlay) { overlay.remove(); overlay = null; }
    document.removeEventListener("keydown", onKey, true);
  }
  function onKey(e) { if (e.key === "Escape") close(); }

  function copyCode(btn) {
    function done() { btn.textContent = "COPIED"; setTimeout(function () { btn.textContent = "COPY"; }, 1800); }
    try {
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(INVITE_CODE).then(done, fallback);
      } else { fallback(); }
    } catch (e) { fallback(); }
    function fallback() {
      var t = document.createElement("textarea");
      t.value = INVITE_CODE; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0";
      document.body.appendChild(t); t.select();
      try { document.execCommand("copy"); done(); } catch (e) {}
      t.remove();
    }
  }

  function openInPi() {
    var left = false;
    function gone() { if (document.hidden) left = true; }
    document.addEventListener("visibilitychange", gone);
    location.href = piDeepLink();
    setTimeout(function () {
      document.removeEventListener("visibilitychange", gone);
      if (!left && !document.hidden) location.href = isIOS ? APPSTORE : PLAY;
    }, 1800);
  }

  function show() {
    if (overlay) return;
    css();
    var qr = "/images/pi-guide-qr.svg";
    overlay = document.createElement("div");
    overlay.className = "opg-ov" + (isMobile ? "" : " opg-desk");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "opg-title");
    overlay.innerHTML =
      '<div class="opg-p">' +
      '<div class="opg-sym" aria-hidden="true">☩</div>' +
      '<h2 id="opg-title">YOU NEED PI TO CONTINUE</h2>' +
      '<p class="opg-lead">Ossvarium relics are bought with Pi, inside the Pi Browser. Listening stays free for everyone.</p>' +
      '<div class="opg-free">FREE · NO SUBSCRIPTION · NO COMMITMENT</div>' +
      (isMobile ? "" :
        '<div class="opg-qr"><img src="' + esc(qr) + '" alt="QR code to open Ossvarium on your phone"><span>On a computer? Scan with your phone to open ossvarium.com there.</span></div>') +
      '<ol>' +
      '<li><div class="opg-n">1</div><div><b>JOIN PI — FREE</b><span>Get the Pi Network app and sign up in a few minutes.</span>' +
        '<div class="opg-code"><em>Invitation code (optional):</em><strong>' + esc(INVITE_CODE) + '</strong><button type="button" class="opg-mini" data-opg="copy">COPY</button></div>' +
        '<div class="opg-row"><a class="opg-mini" href="' + INVITE_URL + '" target="_blank" rel="noopener">JOIN WITH INVITE</a></div></div></li>' +
      '<li><div class="opg-n">2</div><div><b>GET THE PI BROWSER</b><span>Free app — this is where Ossvarium works.</span>' +
        '<div class="opg-row">' + stores() + '</div></div></li>' +
      '<li><div class="opg-n">3</div><div><b>CREATE YOUR WALLET</b><span>In the Pi Browser, open <i>Wallet</i>. Write your 24-word passphrase on paper. <span class="opg-warn">Never share it — Ossvarium will never ask for it.</span></span></div></li>' +
      '<li><div class="opg-n">4</div><div><b>GET PI SAFELY</b><span>Buy Pi inside the official Pi Wallet, where available in your country. An ID check may be required.</span></div></li>' +
      '</ol>' +
      (isMobile ? '<button type="button" class="opg-btn opg-pri" data-opg="open">OPEN IN PI BROWSER</button>' : "") +
      '<button type="button" class="opg-btn ' + (isMobile ? "opg-sec" : "opg-pri") + '" data-opg="close">KEEP LISTENING</button>' +
      '<div class="opg-foot">Already a Pioneer? Just open ossvarium.com in the Pi Browser.</div>' +
      '</div>';
    overlay.addEventListener("click", function (e) {
      var t = e.target.closest ? e.target.closest("[data-opg]") : null;
      if (e.target === overlay) { close(); return; }
      if (!t) return;
      var a = t.getAttribute("data-opg");
      if (a === "copy") copyCode(t);
      else if (a === "open") openInPi();
      else if (a === "close") close();
    });
    document.body.appendChild(overlay);
    document.addEventListener("keydown", onKey, true);
    var first = overlay.querySelector("[data-opg='close']");
    if (first) try { first.focus({ preventScroll: true }); } catch (e) {}
  }

  /* Pi SDK calls outside the Pi Browser never succeed. Replace them so that
     a visitor's tap opens the guide, and background calls (page load) stay silent. */
  function guard() {
    var Pi = window.Pi;
    if (!Pi || Pi.__ossGuide) return;
    var fail = function () {
      if (Date.now() - lastGesture < 5000) show();
      var err = new Error("Open Ossvarium in the Pi Browser to use Pi.");
      err.ossPiGuide = true;
      return Promise.reject(err);
    };
    try {
      Pi.authenticate = fail;
      Pi.createPayment = function () { fail(); };
      Pi.__ossGuide = true;
    } catch (e) {}
  }

  /* While the guide is open, swallow the old "Pi authentication required" pop-ups. */
  var nativeAlert = window.alert;
  window.alert = function (msg) {
    if (overlay) { try { console.info("[Pi guide] " + msg); } catch (e) {} return; }
    return nativeAlert.apply(window, arguments);
  };

  function gesture() { lastGesture = Date.now(); guard(); }
  window.addEventListener("pointerdown", gesture, true);
  window.addEventListener("click", gesture, true);
  window.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") gesture(); }, true);
  guard();
  document.addEventListener("DOMContentLoaded", guard);
  window.addEventListener("load", guard);

  window.OssPiGuide = { show: show, close: close, isPiBrowser: false };
})();