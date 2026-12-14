/* Header and theme for the secondary pages: light/dark toggle (shared with the home page's choice)
   and the small-screen menu. */
(function () {
  "use strict";
  var root = document.documentElement;
  var toggle = document.getElementById("theme-toggle");
  if (toggle) toggle.addEventListener("click", function () {
    var light = !root.classList.contains("light");
    try { localStorage.setItem("orbital.site.theme", light ? "light" : "dark"); } catch (e) {}
    root.classList.toggle("light", light);
  });
  var top = document.querySelector("header.top"), btn = document.getElementById("menu-btn"), nav = document.getElementById("site-nav");
  if (!top || !btn || !nav) return;
  var set = function (open) { top.classList.toggle("open", open); btn.setAttribute("aria-expanded", String(open)); };
  btn.addEventListener("click", function () { set(!top.classList.contains("open")); });
  nav.addEventListener("click", function (e) { if (e.target.closest("a")) set(false); });
  addEventListener("keydown", function (e) { if (e.key === "Escape" && top.classList.contains("open")) { set(false); btn.focus(); } });
})();
