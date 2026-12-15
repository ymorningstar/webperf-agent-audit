// Generates the intentionally oversized demo bundle used by examples/atlas-travel.
// The unused helpers are real pure functions; they exist so coverage and budget
// checks have a genuine large bundle to measure, not a placeholder score.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const runtime = `
(function () {
  "use strict";

  function init() {
  // A deliberate ~420 ms main-thread task on boot: the demo's TBT source.
  busyWait(420);

  var $ = function (selector, scope) { return (scope || document).querySelector(selector); };
  var $$ = function (selector, scope) {
    return Array.prototype.slice.call((scope || document).querySelectorAll(selector));
  };

  function busyWait(ms) {
    var end = performance.now() + ms;
    while (performance.now() < end) { /* deliberate main-thread work for the lab INP */ }
  }

  var toastTimer = null;
  function showToast(message) {
    var toast = $("#toast");
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("visible");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { toast.classList.remove("visible"); }, 3200);
  }

  var planButton = $("#plan-trip");
  if (planButton) {
    planButton.addEventListener("click", function () {
      busyWait(240);
      var planner = $("#planner");
      if (planner) planner.scrollIntoView({ behavior: "smooth", block: "start" });
      showToast("The planner is open - tell us what you want to remember.");
    });
  }

  var form = $("#trip-form");
  if (form) {
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      busyWait(180);
      var name = form.elements.namedItem("name");
      var status = $("#form-status");
      var who = name && name.value ? name.value.split(" ")[0] : "there";
      if (status) status.textContent = "Thank you, " + who + ". A human will reply within two working days.";
      showToast("Note received. No mailing list, no automation.");
      form.reset();
    });
  }

  $$(".card .text-link").forEach(function (link) {
    link.addEventListener("click", function (event) {
      event.preventDefault();
      busyWait(90);
      showToast("Scroll to the planner and mention this journey by name.");
      var planner = $("#planner");
      if (planner) planner.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });

  window.addEventListener("scroll", function () {
    var header = $(".site-header");
    if (!header) return;
    if (window.scrollY > 24) header.classList.add("scrolled");
    else header.classList.remove("scrolled");
  }, { passive: true });

  // Inserted after first paint: this is the demo's deliberate CLS source.
  window.addEventListener("load", function () {
    window.setTimeout(function () {
      if ($(".promo-strip")) return;
      var main = $("#main");
      if (!main) return;
      var promo = document.createElement("div");
      promo.className = "promo-strip";
      promo.innerHTML = '<strong>Autumn departures</strong><span>Two rooms left on the Siwa route - October 12 to 18.</span><a href="#planner">Hold a place</a>';
      main.insertBefore(promo, main.firstChild);
    }, 600);
  });

  } // init

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  // Unused pure helpers: real code, never called by the page.
`;

const lines = [runtime];
for (let index = 0; index < 1800; index += 1) {
  const operator = ["+", "-", "*", "^", "%"][index % 5];
  lines.push(
    `  function unusedHelper${index}(value) { var total = 0; for (var step = 0; step < 12; step += 1) { total = (total ${operator} value + step * ${index % 97}) % 100003; } return total; }`,
  );
}
lines.push("})();");
writeFileSync(join(root, "examples/atlas-travel/app.js"), lines.join("\n") + "\n", "utf8");
console.log(`wrote examples/atlas-travel/app.js (${Buffer.byteLength(lines.join("\n"))} bytes)`);
