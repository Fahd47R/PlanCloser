/* global window, document */
(function () {
  var theme = null;
  try {
    var saved = window.localStorage.getItem("plancloser-theme");
    if (saved === "light" || saved === "dark") theme = saved;
  } catch {
    // Device preference still provides a usable default without storage.
  }
  if (!theme) {
    try {
      theme = window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
    } catch {
      theme = "light";
    }
  }
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
})();
