// CONECTA: modo oscuro opcional.
// Aplica el tema guardado antes de que pinte la página y coloca el botón 🌙/☀️
// en la barra superior de todas las páginas que incluyan este script.
(function () {
  const STORAGE_KEY = "conecta-tema";
  const saved = localStorage.getItem(STORAGE_KEY);

  // Aplica el tema de inmediato para evitar el destello blanco.
  if (saved === "oscuro") document.documentElement.classList.add("oscuro");

  function init() {
    const actions = document.querySelector(".top-actions");
    if (!actions) return;

    const button = document.createElement("button");
    button.className = "theme-btn";
    button.type = "button";
    button.title = "Cambiar a modo oscuro";
    renderIcon();

    function renderIcon() {
      const dark = document.documentElement.classList.contains("oscuro");
      button.textContent = dark ? "☀" : "🌙";
      button.title = dark ? "Cambiar a modo claro" : "Cambiar a modo oscuro";
    }

    button.addEventListener("click", () => {
      const dark = document.documentElement.classList.toggle("oscuro");
      localStorage.setItem(STORAGE_KEY, dark ? "oscuro" : "claro");
      renderIcon();
    });

    actions.insertBefore(button, actions.firstChild);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
