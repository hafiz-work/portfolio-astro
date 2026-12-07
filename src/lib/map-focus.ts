/**
 * MapLibre makes its <canvas> the keyboard focus target (tabindex 0, role region, aria-label). A
 * focusable canvas is not an interactive element to a11y audits (Astro's "Invalid tabindex"). Its
 * keyboard handler listens on the canvas's parent div, so that div takes the focus, role and label
 * instead: arrow keys, +/- and Shift+arrows still pan, zoom and turn the map.
 */
export function focusOnContainer(map: { getCanvas(): HTMLCanvasElement; getCanvasContainer(): HTMLElement }) {
  const canvas = map.getCanvas();
  const box = map.getCanvasContainer();
  for (const name of ["tabindex", "role", "aria-label"]) {
    const value = canvas.getAttribute(name);
    if (value != null) box.setAttribute(name, value);
    canvas.removeAttribute(name);
  }
}
