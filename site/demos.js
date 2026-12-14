// Four small, scripted demos of Orbital on a sample workspace: Ask, Connections, Research and Search.
// Nothing here talks to a server or an AI model; every answer is written out below.
(function () {
  "use strict";
  var root = document.getElementById("try");
  if (!root) return;
  var reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var esc = function (t) { return String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); };
  var $ = function (sel, el) { return (el || root).querySelector(sel); };
  var SVGNS = "http://www.w3.org/2000/svg";
  var svgEl = function (tag, attrs, parent) {
    var e = document.createElementNS(SVGNS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };

  // ---- The sample workspace ----------------------------------------------------------------
  var ITEMS = [
    { k: "Note", t: "Pricing call with Dana", d: "14 March", x: "Two plans: free for individuals, a team plan per seat. Per-seat price left open until the competitor review." },
    { k: "Project", t: "Q3 launch plan", d: "Due 30 September", x: "Milestones: pricing, onboarding checklist, launch email, referral programme." },
    { k: "Research", t: "Competitor pricing review", d: "3 sources", x: "Most similar tools charge per seat, with a discount for yearly billing." },
    { k: "Reminder", t: "Follow up on pricing", d: "Due Monday", x: "Send Dana the two-plan summary." },
    { k: "Chat", t: "Growth ideas", d: "2 February", x: "A referral programme came up as a cheap way to grow." },
    { k: "Note", t: "Referral programme sketch", d: "9 February", x: "Reward both people with a free month. Cap rewards per account." },
    { k: "Clip", t: "How referral programmes work", d: "Saved article", x: "Two-sided rewards tend to convert better than one-sided ones." },
    { k: "Meeting", t: "Weekly sync, 18 March", d: "Transcript", x: "Agreed to ship the onboarding checklist before the launch email." },
    { k: "Document", t: "Onboarding checklist.docx", d: "Word document", x: "Seven steps for a new team: invite, import notes, connect calendar." },
    { k: "Document", t: "Launch budget.xlsx", d: "Excel sheet", x: "Marketing 40%, events 25%, tools 20%, reserve 15%." },
    { k: "Meeting", t: "Customer call: design studio", d: "Transcript", x: "They want shared notes with private conversations." },
    { k: "Note", t: "Ideas for the launch email", d: "21 March", x: "Lead with time saved; show one real answer with sources." },
    { k: "Research", t: "Onboarding in team apps", d: "4 sources", x: "Short checklists with a visible progress bar finish more often." },
    { k: "Document", t: "Brand guidelines.pdf", d: "PDF", x: "Plain language, sentence case, one accent colour." },
    { k: "Note", t: "Retention questions", d: "4 April", x: "Why do teams stop after week two? Check onboarding drop-off." },
    { k: "Meeting", t: "Planning, 2 April", d: "Transcript", x: "Moved the referral programme to after launch." },
    { k: "Clip", t: "Yearly billing discounts", d: "Saved article", x: "Discounts of around two months free are common for yearly plans." },
    { k: "Project", t: "Website refresh", d: "In progress", x: "New hero, pricing page and FAQ." },
  ];

  // ---- Tabs ---------------------------------------------------------------------------------
  var tabs = [].slice.call(root.querySelectorAll('[role="tab"]'));
  var panels = tabs.map(function (t) { return document.getElementById(t.getAttribute("aria-controls")); });
  var started = {};
  var select = function (i, focus) {
    tabs.forEach(function (t, k) {
      var on = k === i;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      panels[k].hidden = !on;
    });
    if (focus) tabs[i].focus();
    var name = tabs[i].dataset.demo;
    if (!started[name] && starters[name]) { started[name] = true; starters[name](); }
  };
  tabs.forEach(function (t, i) {
    t.addEventListener("click", function () { select(i); });
    t.addEventListener("keydown", function (e) {
      var n = tabs.length, j = null;
      if (e.key === "ArrowRight") j = (i + 1) % n;
      else if (e.key === "ArrowLeft") j = (i - 1 + n) % n;
      else if (e.key === "Home") j = 0;
      else if (e.key === "End") j = n - 1;
      if (j !== null) { e.preventDefault(); select(j, true); }
    });
  });

  // ---- 1. Ask -------------------------------------------------------------------------------
  var ASK = [
    { q: "What did we decide about pricing?",
      a: "You settled on two plans: a free plan for individuals and a team plan billed per seat [1]. The per-seat price was left open until the competitor review was done [2], which found most similar tools charge per seat with a discount for yearly billing [3].",
      src: [0, 1, 2] },
    { q: "What's overdue this week?",
      a: "Two things. The pricing follow-up with Dana was due on Monday [1], and the onboarding checklist in the Q3 launch plan is two days late [2]. Nothing else in your projects is past its date.",
      src: [3, 1] },
    { q: "Where did the referral programme idea come from?",
      a: "It first came up in a chat about growth on 2 February [1]. You expanded it in a note a week later with a reward structure [2], it's backed by an article you saved [3], and in the 2 April planning meeting it moved to after launch [4].",
      src: [4, 5, 6, 15] },
    { q: "What do we know about onboarding?",
      a: "Your research found that short checklists with a visible progress bar finish more often [1]. Your own checklist has seven steps [2], and the 18 March sync agreed to ship it before the launch email [3]. An open question in your notes asks why teams stop after week two [4].",
      src: [12, 8, 7, 14] },
  ];
  var askRun = 0;
  var askHtml = function (t) { return esc(t).replace(/\[(\d)\]/g, "<sup>$1</sup>"); };
  var playAsk = function (i) {
    var id = ++askRun, d = ASK[i], qs = $("#ask-qs"), you = $("#ask-you"), look = $("#ask-look"), ans = $("#ask-ans"), src = $("#ask-src");
    [].forEach.call(qs.querySelectorAll("button"), function (b, k) { b.setAttribute("aria-pressed", String(k === i)); });
    you.textContent = d.q;
    src.classList.remove("on");
    src.innerHTML = d.src.map(function (s, n) { var it = ITEMS[s]; return '<li><span class="n">' + (n + 1) + "</span><span><b>" + esc(it.t) + "</b> · " + esc(it.k) + " · " + esc(it.d) + "</span></li>"; }).join("");
    // First the items it draws on light up in the workspace, then the answer is written with citations.
    look.innerHTML = '<span class="look-l">Looking in your workspace</span>' + d.src.map(function (s) { return '<span class="chip">' + esc(ITEMS[s].k) + " · " + esc(ITEMS[s].t) + "</span>"; }).join("");
    var chips = [].slice.call(look.querySelectorAll(".chip"));
    if (reduced) { chips.forEach(function (c) { c.classList.add("lit"); }); ans.innerHTML = askHtml(d.a); src.classList.add("on"); return; }
    ans.innerHTML = "";
    chips.forEach(function (c, n) { setTimeout(function () { if (id === askRun) c.classList.add("lit"); }, 250 + n * 260); });
    var n = 0;
    var tick = function () {
      if (id !== askRun) return;
      n = Math.min(d.a.length, n + 2 + Math.floor(Math.random() * 3));
      ans.innerHTML = askHtml(d.a.slice(0, n).replace(/\[\d?$/, "")) + (n < d.a.length ? '<span class="caret"></span>' : "");
      if (n < d.a.length) setTimeout(tick, 20); else src.classList.add("on");
    };
    setTimeout(tick, 350 + chips.length * 260);
  };
  ASK.forEach(function (d, i) {
    var b = document.createElement("button");
    b.type = "button"; b.className = "demo-q"; b.textContent = d.q; b.setAttribute("aria-pressed", "false");
    b.addEventListener("click", function () { playAsk(i); });
    $("#ask-qs").appendChild(b);
  });

  // ---- 2. Connections -----------------------------------------------------------------------
  // Notes start scattered, drift into place and link up. Each link says why the two are related.
  var G_NODES = [
    { i: 0, x: 100, y: 60, c: "#f97316" }, { i: 1, x: 310, y: 170, c: "#3b82f6" }, { i: 2, x: 520, y: 60, c: "#a855f7" },
    { i: 4, x: 80, y: 300, c: "#22c55e" }, { i: 5, x: 230, y: 330, c: "#22c55e" }, { i: 6, x: 400, y: 375, c: "#eab308" },
    { i: 8, x: 525, y: 215, c: "#06b6d4" }, { i: 12, x: 540, y: 340, c: "#eab308" },
  ];
  var G_LINKS = [
    [0, 2, "The pricing call left the per-seat price open until this review was done."],
    [0, 1, "Pricing is a milestone in the Q3 launch plan."],
    [3, 4, "The referral idea from this chat was written up in the sketch a week later."],
    [4, 5, "The sketch's two-sided reward is backed by this saved article."],
    [1, 4, "The referral programme is a milestone in the launch plan."],
    [6, 7, "Your onboarding research describes the same short-checklist pattern as this document."],
    [1, 6, "The onboarding checklist is a task in the launch plan."],
  ];
  var gTimers = [];
  var buildGraph = function () {
    var svg = $("#g-svg"), why = $("#g-why");
    svg.innerHTML = "";
    gTimers.forEach(clearTimeout); gTimers = [];
    var linkLayer = svgEl("g", {}, svg), nodeLayer = svgEl("g", {}, svg);
    var nodes = G_NODES.map(function (n, k) {
      var g = svgEl("g", { class: "g-node" }, nodeLayer);
      var sx = 40 + ((k * 137) % 540), sy = 40 + ((k * 89) % 340);
      g.style.transform = reduced ? "translate(" + n.x + "px," + n.y + "px)" : "translate(" + sx + "px," + sy + "px)";
      svgEl("circle", { r: 7, fill: n.c }, g);
      var it = ITEMS[n.i];
      var tx = svgEl("text", { y: 24, "text-anchor": "middle" }, g);
      tx.textContent = it.t.length > 26 ? it.t.slice(0, 25) + "…" : it.t;
      var kd = svgEl("text", { y: 38, "text-anchor": "middle", class: "g-kind" }, g);
      kd.textContent = it.k;
      return g;
    });
    var show = function (l, el) {
      [].forEach.call(svg.querySelectorAll(".g-link"), function (x) { x.classList.toggle("on", x === el); });
      why.innerHTML = "<b>" + esc(ITEMS[G_NODES[l[0]].i].t) + "</b> ↔ <b>" + esc(ITEMS[G_NODES[l[1]].i].t) + "</b><span>" + esc(l[2]) + "</span>";
    };
    var links = G_LINKS.map(function (l) {
      var a = G_NODES[l[0]], b = G_NODES[l[1]];
      var g = svgEl("g", { class: "g-link", tabindex: "0", role: "button", "aria-label": "Why " + ITEMS[a.i].t + " and " + ITEMS[b.i].t + " are linked" }, linkLayer);
      svgEl("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: "hit" }, g);
      var ln = svgEl("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: "vis" }, g);
      var len = Math.hypot(b.x - a.x, b.y - a.y);
      ln.style.strokeDasharray = len; ln.style.strokeDashoffset = reduced ? 0 : len;
      g.addEventListener("mouseenter", function () { show(l, g); });
      g.addEventListener("focus", function () { show(l, g); });
      g.addEventListener("click", function () { show(l, g); });
      return ln;
    });
    why.innerHTML = '<span>Hover over or tab to a link to see why two items are connected.</span>';
    if (reduced) return;
    gTimers.push(setTimeout(function () { nodes.forEach(function (g, k) { g.style.transform = "translate(" + G_NODES[k].x + "px," + G_NODES[k].y + "px)"; }); }, 80));
    links.forEach(function (ln, k) { gTimers.push(setTimeout(function () { ln.style.strokeDashoffset = 0; }, 1300 + k * 380)); });
  };
  $("#g-replay").addEventListener("click", buildGraph);

  // ---- 3. Research --------------------------------------------------------------------------
  var R_SOURCES = [
    { t: "Saved article: How referral programmes work", q: "Programmes that reward both the person who refers and the person who joins tend to convert better than ones that reward only the referrer." },
    { t: "Sample source: Growth handbook, chapter 4", q: "Caps on rewards per account limit abuse without discouraging genuine referrals." },
    { t: "Sample source: Product community thread", q: "Several teams reported that a free month was easier to explain than account credit." },
    { t: "Your note: Referral programme sketch", q: "Reward both people with a free month. Cap rewards per account." },
  ];
  var R_FIND = [
    { t: "Two-sided rewards convert better than one-sided ones.", s: [0, 3], conf: "Agreed by 2 sources" },
    { t: "A per-account cap limits abuse.", s: [1, 3], conf: "Agreed by 2 sources" },
    { t: "A free month is simpler to explain than credit.", s: [2], conf: "1 source, worth checking" },
  ];
  var rRun = 0;
  var runResearch = function () {
    var id = ++rRun, steps = $("#r-steps"), out = $("#r-out"), quote = $("#r-quote");
    out.innerHTML = ""; quote.hidden = true;
    var labels = ["Searching saved sources and your notes", "Reading 4 sources", "Checking where they agree"];
    steps.innerHTML = labels.map(function (l) { return "<li>" + esc(l) + "</li>"; }).join("");
    var lis = [].slice.call(steps.children);
    var finish = function () {
      if (id !== rRun) return;
      out.innerHTML = R_FIND.map(function (f) {
        return '<li><p>' + esc(f.t) + '</p><div class="r-chips">' + f.s.map(function (s) {
          return '<button type="button" class="r-chip" data-s="' + s + '">[' + (s + 1) + "] " + esc(R_SOURCES[s].t.split(":")[0]) + "</button>";
        }).join("") + '<span class="r-conf">' + esc(f.conf) + "</span></div></li>";
      }).join("");
      [].forEach.call(out.querySelectorAll("li"), function (li, k) { if (!reduced) { li.style.animationDelay = k * 160 + "ms"; li.classList.add("rise"); } });
    };
    if (reduced) { lis.forEach(function (li) { li.classList.add("done"); }); finish(); return; }
    lis.forEach(function (li, k) {
      setTimeout(function () { if (id === rRun) li.classList.add("doing"); }, k * 700);
      setTimeout(function () { if (id === rRun) { li.classList.remove("doing"); li.classList.add("done"); } }, k * 700 + 650);
    });
    setTimeout(finish, lis.length * 700 + 100);
  };
  $("#r-out").addEventListener("click", function (e) {
    var b = e.target.closest(".r-chip");
    if (!b) return;
    var s = R_SOURCES[+b.dataset.s], quote = $("#r-quote");
    [].forEach.call(root.querySelectorAll(".r-chip"), function (x) { x.setAttribute("aria-pressed", String(x === b)); });
    quote.innerHTML = "<blockquote>" + esc(s.q) + "</blockquote><cite>" + esc(s.t) + "</cite>";
    quote.hidden = false;
  });
  $("#r-run").addEventListener("click", runResearch);

  // ---- 4. Search ----------------------------------------------------------------------------
  var sInput = $("#s-input"), sList = $("#s-list"), sCount = $("#s-count"), sKind = "All";
  var KINDS = { All: null, Notes: ["Note", "Chat"], Documents: ["Document", "Clip"], Meetings: ["Meeting"], Research: ["Research"], Projects: ["Project", "Reminder"] };
  // Highlights matches in one pass over the raw text, escaping each piece, so markup is never matched.
  var mark = function (text, terms) {
    if (!terms.length) return esc(text);
    var re = new RegExp("(" + terms.map(function (w) { return w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }).join("|") + ")", "ig");
    return text.split(re).map(function (part, k) { return k % 2 ? "<mark>" + esc(part) + "</mark>" : esc(part); }).join("");
  };
  var search = function () {
    var terms = sInput.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    var kinds = KINDS[sKind];
    var hits = ITEMS.filter(function (it) {
      if (kinds && kinds.indexOf(it.k) < 0) return false;
      var hay = (it.t + " " + it.x + " " + it.k).toLowerCase();
      return terms.every(function (w) { return hay.indexOf(w) >= 0; });
    });
    sCount.textContent = hits.length + (hits.length === 1 ? " result" : " results");
    sList.innerHTML = hits.length ? hits.map(function (it) {
      return '<li><span class="s-kind">' + esc(it.k) + "</span><div><b>" + mark(it.t, terms) + "</b><p>" + mark(it.x, terms) + '</p></div><span class="s-date">' + esc(it.d) + "</span></li>";
    }).join("") : '<li class="s-none">Nothing in the sample workspace matches. Try “pricing”, “onboarding” or “referral”.</li>';
  };
  sInput.addEventListener("input", search);
  var kindBar = $("#s-kinds");
  Object.keys(KINDS).forEach(function (k) {
    var b = document.createElement("button");
    b.type = "button"; b.textContent = k; b.setAttribute("aria-pressed", String(k === sKind));
    b.addEventListener("click", function () { sKind = k; [].forEach.call(kindBar.children, function (x) { x.setAttribute("aria-pressed", String(x === b)); }); search(); });
    kindBar.appendChild(b);
  });
  [].forEach.call(root.querySelectorAll("[data-try]"), function (b) {
    b.addEventListener("click", function () { sInput.value = b.dataset.try; search(); sInput.focus(); });
  });

  var starters = {
    ask: function () { playAsk(0); },
    graph: buildGraph,
    research: runResearch,
    search: search,
  };
  // The first demo starts when the section scrolls into view.
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (es) { if (es[0].isIntersecting) { io.disconnect(); select(0); } }, { threshold: 0.3 });
    io.observe(root);
  } else select(0);
  panels.forEach(function (p, k) { p.hidden = k !== 0; });
})();
