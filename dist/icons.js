const paths = {
  streak: '<path d="M13 2c1 5-3 6-3 10 0 2 1 3 2 3 2 0 3-2 3-4 2 2 4 4 4 7a7 7 0 0 1-14 0c0-5 4-7 5-10 1 1 1 2 1 3 2-3 3-5 2-9Z"/>',
  spark: '<path d="M12 2a9 9 0 0 0 10 10 9 9 0 0 0-10 10A9 9 0 0 0 2 12 9 9 0 0 0 12 2Z"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  minus: '<path d="M5 12h14"/>',
  overview: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  receipt: '<path d="M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21V3Zm4 5h6m-6 4h6m-6 4h3"/>',
  budget: '<path d="M4 7V5.5l13-2v3.2M5 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Zm16 5h-5a1.5 1.5 0 1 0 0 3h5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  calendar: '<rect x="4" y="6" width="16" height="15" rx="2"/><path d="M8 3v6m8-6v6M4 11h16m-12 4h2m4 0h2"/>',
  sound: '<path d="M3 9h4l5-4v14l-5-4H3V9Zm12 0a4 4 0 0 1 0 6m3-9a8 8 0 0 1 0 12"/>',
  mute: '<path d="M3 9h4l5-4v14l-5-4H3V9Zm13 0 5 6m0-6-5 6"/>',
  settings: '<path d="M4 6h16M4 12h16M4 18h16M9 3v6m6 0v6m-5 0v6"/>',
  trend: '<path d="m4 17 5-6 4 3 7-8m-6 0h6v6"/>',
  down: '<path d="M6 8l6 7 6-7"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2m0-14-2 2M7 17l-2 2"/>',
  food: '<path d="M4 11a8 8 0 0 1 16 0H4Zm0 4h16m-15 3h14a2 2 0 0 1-2 3H7a2 2 0 0 1-2-3Zm4-10h.1m5-.5h.1m2 1.5h.1"/><path d="m5 14 3-1 4 1 4-1 3 1"/>',
  shopping: '<path d="M6 7h12l2 14H4L6 7Z"/><path d="M9 10V6a3 3 0 1 1 6 0v4m-6 7 2 1 4-4"/>',
  transport: '<path d="m5 10 1.5-5h11l1.5 5m-15 0h16a1 1 0 0 1 1 1v6H3v-6a1 1 0 0 1 1-1Zm2 7v3m12-3v3M6 14h2m8 0h2"/>',
  bills: '<path d="M13.8 2 5 13.3h6.4L10.2 22 19 10.7h-6.4L13.8 2Z"/>',
  fun: '<path d="M7 8h10c2 0 3.2 1.4 3.7 3.4l1.1 4.5a2.2 2.2 0 0 1-3.7 2l-2.2-2.1H8.1L5.9 18a2.2 2.2 0 0 1-3.7-2l1.1-4.5C3.8 9.4 5 8 7 8Zm0 2.5v4m-2-2h4m6 0h.1m3-1h.1M12 3v5"/>',
  health: '<path d="M20.9 6.1a4.9 4.9 0 0 0-6.9 0L12 8l-2-1.9a4.9 4.9 0 0 0-6.9 6.9l8.9 8.5 8.9-8.5a4.9 4.9 0 0 0 0-6.9Z"/><path d="M8 13h2l1-2.5 2 4 1-1.5h2"/>',
  other: '<path d="m12 3 8 4.4v9.2L12 21l-8-4.4V7.4L12 3Z"/><path d="m4 7.5 8 4.6 8-4.6m-8 4.6V21M8 5.2l8 4.5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  backspace: '<path d="m9 5-7 7 7 7h12V5H9Zm3 4 6 6m0-6-6 6"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 5 5"/>',
  edit: '<path d="m13 6 5 5m-13 8 4.7-1 10-10a1.8 1.8 0 0 0 0-2.5l-1.2-1.2a1.8 1.8 0 0 0-2.5 0l-10 10L5 19Z"/>',
  trash: '<path d="M4 7h16m-10 4v6m4-6v6M9 7V4h6v3M6 7l1 13h10l1-13"/>',
};

export function icon(name, size = 20) {
  return `<svg class="icon" aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${paths[name] ?? ''}</svg>`;
}
