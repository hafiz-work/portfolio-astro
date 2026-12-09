(function () {
  var theme = document.currentScript.dataset.theme;
  if (theme === "dark") document.documentElement.classList.add("dark");
  if (theme === "light") document.documentElement.classList.remove("dark");
})();
