const paths = {
  map: '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6zM9 3v15m6-12v15"/>',
  layers: '<path d="m12 2 10 5-10 5L2 7l10-5zM2 12l10 5 10-5M2 17l10 5 10-5"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  'circle-check': '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  'file-text': '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7zm0 0v5h5M8 13h8m-8 4h8"/>',
  'list-filter': '<path d="M4 7h16M7 12h10m-7 5h4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  pentagon: '<path d="M10.83 2.38a2 2 0 0 1 2.34 0l8 5.85a2 2 0 0 1 .72 2.23L18.84 20a2 2 0 0 1-1.9 1.38H7.06A2 2 0 0 1 5.16 20L2.1 10.46a2 2 0 0 1 .73-2.23z"/>',
  'square-dashed': '<path d="M6 3H5a2 2 0 0 0-2 2v1m7-3h4m4 0h1a2 2 0 0 1 2 2v1m0 4v4m0 4v1a2 2 0 0 1-2 2h-1m-4 0h-4m-4 0H5a2 2 0 0 1-2-2v-1m0-4v-4"/>',
  'map-pin': '<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0z"/><circle cx="12" cy="10" r="2.5"/>',
  maximize: '<path d="M8 4H4v4m12-4h4v4m0 8v4h-4m-8 0H4v-4"/><circle cx="12" cy="12" r="2.5"/>',
  undo: '<path d="M9 14 4 9l5-5M4 9h10a5 5 0 1 1 0 10h-2"/>',
  check: '<path d="m20 6-11 11-5-5"/>',
  'cloud-check': '<path d="M20 16a4 4 0 0 0-2-7.5h-1.2A6 6 0 1 0 6 16m3-1 2 2 4-4"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  pencil: '<path d="m14 6 4 4M4 16l-1 5 5-1L20 8a2.8 2.8 0 0 0-4-4z"/>',
  move: '<path d="m5 9-3 3 3 3m14-6 3 3-3 3M9 5l3-3 3 3m-6 14 3 3 3-3M2 12h20M12 2v20"/>',
  trash: '<path d="M3 6h18m-2 0v14c0 .6-.4 1-1 1H6c-.6 0-1-.4-1-1V6m4 0V3h6v3m-5 4v7m4-7v7"/>',
  'circle-alert': '<circle cx="12" cy="12" r="10"/><path d="M12 8v4m0 4h.01"/>',
  'corner-down-right': '<path d="M5 5v8a4 4 0 0 0 4 4h11m-5-5 5 5-5 5"/>',
  link: '<path d="M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2m2 6a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  share: '<path d="M12 15V3m-4 4 4-4 4 4M6 11H5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6a2 2 0 0 0-2-2h-1"/>',
  megaphone: '<path d="m3 11 18-5v12L3 13v-2zM11.6 16.2 13 21l3-1-1.7-3.9M5 13v4a2 2 0 0 0 2 2h2"/>',
  footprints: '<path d="M7.7 12.4c1.2-.7 1.5-2.8.8-4.8-.7-2.1-2.1-3.3-3.3-2.9-1.3.4-1.5 2.5-.8 4.6.7 2 2.1 3.8 3.3 3.1zM16.3 11.2c1.2.3 2.6-1.2 3.1-3.3.5-2.1 0-4.1-1.3-4.4-1.2-.3-2.5 1.1-3.1 3.2-.5 2.1.1 4.2 1.3 4.5zM5 15c-2 1.2-3 3.2-2.2 4.6.8 1.4 3 1.5 5 .3 1.9-1.1 2.8-3.1 2.1-4.5-.8-1.4-3-1.5-4.9-.4zM15.2 14c-1.7 1.4-2.3 3.5-1.3 4.7 1 1.2 3.2.9 4.9-.5s2.3-3.5 1.3-4.7c-1-1.2-3.2-.9-4.9.5z"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  upload: '<path d="M12 16V4m-4 4 4-4 4 4M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  grid: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 12h18M12 3v18"/>',
};

export function icon(name, parent) {
  if (!paths[name]) return;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.85');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = paths[name];
  parent.prepend(svg);
}
