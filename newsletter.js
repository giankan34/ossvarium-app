/* OSSVARIUM · Crypt Letter sign-up
   Renders into any element with data-crypt-letter.
   Options (data attributes): data-role="fan|band", data-source="home|artist|for-artists",
   data-title, data-text, data-compact */
(function () {
  if (window.OssCryptLetter) return;

  var API = "/api/approved-relics";

  function subscribe(email, role, source, website) {
    return fetch(API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "newsletter", op: "subscribe",
        email: email, role: role === "band" ? "band" : "fan",
        source: source || "", website: website || ""
      })
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok || !d.success) throw new Error(d.error || "Something went wrong. Please try again.");
        return d;
      });
    });
  }

  var css =
    ".ocl{max-width:560px;margin:34px auto 0;padding:22px 20px;border:1px solid #5e2a24;border-radius:8px;" +
    "background:radial-gradient(circle at top,rgba(105,28,24,.16),transparent 60%),rgba(18,8,8,.9);text-align:center;box-sizing:border-box}" +
    ".ocl h3{font-family:'Cinzel',serif;color:#c62828;letter-spacing:2px;font-size:17px;margin:0 0 8px}" +
    ".ocl p{color:#d9c6c0;font-size:13px;line-height:1.55;margin:0 0 14px}" +
    ".ocl-roles{display:flex;justify-content:center;gap:8px;margin:0 0 12px}" +
    ".ocl-roles label{cursor:pointer}.ocl-roles input{position:absolute;opacity:0;pointer-events:none}" +
    ".ocl-roles span{display:inline-block;padding:7px 14px;border:1px solid #592020;border-radius:20px;color:#e5b9b9;font:600 11px 'Cinzel',serif;letter-spacing:1px;background:#140707}" +
    ".ocl-roles input:checked+span{background:#792020;color:#fff;border-color:#c62828}" +
    ".ocl-roles input:focus-visible+span{outline:2px solid #efb58c;outline-offset:2px}" +
    ".ocl-row{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}" +
    ".ocl-row input[type=email]{flex:1 1 220px;min-width:0;background:#090909;border:1px solid #592020;color:#fff;font-size:15px;padding:11px 12px;border-radius:6px}" +
    ".ocl-row button{flex:0 0 auto;background:#792020;color:#fff;border:1px solid #c62828;border-radius:6px;padding:11px 18px;font:700 12px 'Cinzel',serif;letter-spacing:1px;cursor:pointer}" +
    ".ocl-row button[disabled]{opacity:.6;cursor:wait}" +
    ".ocl-hp{position:absolute!important;left:-9999px!important;width:1px;height:1px;overflow:hidden}" +
    ".ocl-note{font-size:11px!important;color:#a58a7f!important;margin:10px 0 0!important}.ocl-note a{color:#c9a08f}" +
    ".ocl-msg{margin:12px 0 0!important;font-size:13px!important}.ocl-msg.ok{color:#8bc34a!important}.ocl-msg.err{color:#ef9a9a!important}" +
    ".ocl.compact{margin:16px auto 6px;padding:14px 14px}.ocl.compact h3{font-size:14px}.ocl.compact p{font-size:12px;margin-bottom:10px}";

  function injectCss() {
    if (document.getElementById("oclCss")) return;
    var s = document.createElement("style");
    s.id = "oclCss"; s.textContent = css;
    document.head.appendChild(s);
  }

  var n = 0;
  function render(el) {
    if (el.getAttribute("data-ocl-ready")) return;
    el.setAttribute("data-ocl-ready", "1");
    n++;
    var role = el.getAttribute("data-role") === "band" ? "band" : "fan";
    var source = el.getAttribute("data-source") || "";
    var title = el.getAttribute("data-title") || "✉ JOIN THE CRYPT LETTER";
    var text = el.getAttribute("data-text") ||
      "New relics, new bands and news from the catacombs. Only Ossvarium news, no spam. Unsubscribe any time.";
    var box = document.createElement("form");
    box.className = "ocl" + (el.hasAttribute("data-compact") ? " compact" : "");
    box.noValidate = true;
    box.innerHTML =
      '<h3></h3><p class="ocl-text"></p>' +
      '<div class="ocl-roles" role="radiogroup" aria-label="I am a">' +
      '<label><input type="radio" name="oclRole' + n + '" value="fan"' + (role === "fan" ? " checked" : "") + '><span>🤘 I\'M A FAN</span></label>' +
      '<label><input type="radio" name="oclRole' + n + '" value="band"' + (role === "band" ? " checked" : "") + '><span>☠ I\'M IN A BAND</span></label>' +
      '</div>' +
      '<div class="ocl-row">' +
      '<label class="ocl-hp" aria-hidden="true">Website<input type="text" name="website" tabindex="-1" autocomplete="off"></label>' +
      '<input type="email" name="email" required autocomplete="email" inputmode="email" placeholder="your@email.com" aria-label="Your email">' +
      '<button type="submit">JOIN</button></div>' +
      '<p class="ocl-msg" role="status" aria-live="polite" hidden></p>' +
      '<p class="ocl-note">We send you one email to confirm first. <a href="privacy.html">Privacy</a></p>';
    box.querySelector("h3").textContent = title;
    box.querySelector(".ocl-text").textContent = text;
    el.appendChild(box);

    var msg = box.querySelector(".ocl-msg");
    var btn = box.querySelector("button");
    var input = box.querySelector("input[type=email]");
    function show(t, ok) { msg.hidden = false; msg.textContent = t; msg.className = "ocl-msg " + (ok ? "ok" : "err"); }

    box.addEventListener("submit", function (e) {
      e.preventDefault();
      var email = input.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { show("Please enter a valid email address.", false); input.focus(); return; }
      var picked = box.querySelector('input[type=radio]:checked');
      btn.disabled = true; btn.textContent = "...";
      subscribe(email, picked ? picked.value : role, source, box.querySelector("input[name=website]").value)
        .then(function () {
          show("☠ Almost there! Check your inbox (and spam folder) and press CONFIRM.", true);
          input.value = "";
          btn.textContent = "SENT";
        })
        .catch(function (err) {
          show(err.message, false);
          btn.disabled = false; btn.textContent = "JOIN";
        });
    });
  }

  function init() {
    var els = document.querySelectorAll("[data-crypt-letter]");
    if (!els.length) return;
    injectCss();
    for (var i = 0; i < els.length; i++) render(els[i]);
  }

  window.OssCryptLetter = { subscribe: subscribe, init: init };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();