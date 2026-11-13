// Applies the saved colour theme before first paint (no flash). Mirrors src/client/state/theme.ts.
// An external file so the Content-Security-Policy can forbid inline scripts.
(function () {
  try {
    var raw = localStorage.getItem("meknovia.theme");
    var mode = raw ? (JSON.parse(raw).state || {}).mode : "system";
    var dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    var t = mode === "light" || mode === "dark" ? mode : dark ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", t);
  } catch (e) {}
})();
