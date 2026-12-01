// Svelte action: move a node to <body> for as long as it is mounted.
//
// A `position: fixed` node is positioned against the viewport only if no ancestor sets backdrop-filter, filter,
// transform, perspective, contain: paint or will-change on one of those: each of them makes that ancestor the containing block, so
// `inset: 0` resolves to the ancestor's box and the overlay is clipped to it (the pane header and the composer both blur their
// background). Overlays and click-out backdrops that live inside such a bar use this action.
export function portal(node) {
  document.body.appendChild(node);
  return { destroy() { node.remove(); } };
}
