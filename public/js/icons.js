// Vector art for resources, pieces and interface glyphs. Inline SVG so it is crisp at any
// size and works offline; the same strings are rasterised for textures on the 3D board.

const svg = (body, vb = '0 0 48 48') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" aria-hidden="true">${body}</svg>`;

export const RES_COLOR = {
  wood: '#3f8f4f', brick: '#c8643c', sheep: '#93c94b', wheat: '#e8b83a', ore: '#8796ad', any: '#3aa6d0',
};
export const RES_NAME = { wood: 'Wood', brick: 'Brick', sheep: 'Sheep', wheat: 'Wheat', ore: 'Ore' };

export const RES_ICON = {
  wood: svg(`<g stroke="#3a1f0e" stroke-width="1.6" stroke-linejoin="round">
    <path d="M8 17h24a7 7 0 0 1 0 14H8z" fill="#9a5b2c"/><ellipse cx="9" cy="24" rx="5" ry="7" fill="#e3b176"/>
    <path d="M14 6h22a6.5 6.5 0 0 1 0 13H14z" fill="#b06c34"/><ellipse cx="15" cy="12.5" rx="4.6" ry="6.5" fill="#efc48b"/>
    <path d="M16 29h22a6.5 6.5 0 0 1 0 13H16z" fill="#86491f"/><ellipse cx="17" cy="35.500" rx="4.6" ry="6.500" fill="#dca668"/></g>
    <g fill="none" stroke="#8a5426" stroke-width="1.1"><ellipse cx="9" cy="24" rx="2" ry="3.2"/><ellipse cx="15" cy="12.5" rx="1.8" ry="2.9"/><ellipse cx="17" cy="35.5" rx="1.8" ry="2.9"/></g>`),
  brick: svg(`<g stroke="#4a1d0e" stroke-width="1.6" stroke-linejoin="round">
    <path d="M4 30l6-5h18l-6 5z" fill="#ee9468"/><path d="M4 30h18v11H4z" fill="#c8552e"/><path d="M22 30l6-5v11l-6 5z" fill="#9a3b1c"/>
    <path d="M23 30l6-5h15l-6 5z" fill="#ee9468"/><path d="M23 30h15v11H23z" fill="#c8552e"/><path d="M38 30l6-5v11l-6 5z" fill="#9a3b1c"/>
    <path d="M12 17l6-6h19l-6 6z" fill="#f4a578"/><path d="M12 17h19v11H12z" fill="#d66238"/><path d="M31 17l6-6v11l-6 6z" fill="#a64322"/></g>`),
  sheep: svg(`<g stroke="#27301f" stroke-width="1.6" stroke-linejoin="round">
    <path d="M15 33v9M21 35v8M30 35v8M35 33v9" stroke-width="3.4" stroke-linecap="round"/>
    <path d="M13 14c3-5 9-5 11-2 3-4 10-3 11 2 6 0 8 7 4 10 3 5-1 11-7 10-2 4-9 5-12 1-4 3-11 1-11-4-6-1-7-9-2-11-1-4 2-7 6-6z" fill="#fbf7ea"/>
    <ellipse cx="12" cy="22" rx="7" ry="8.5" fill="#4a4038"/><path d="M6 17l-4-2M18 17l4-3" stroke-width="3" stroke-linecap="round"/></g>
    <g fill="#fff"><circle cx="9.5" cy="20" r="1.7"/><circle cx="14.5" cy="20" r="1.7"/></g>`),
  wheat: svg(`<g stroke="#8a5a0a" stroke-width="2" fill="none" stroke-linecap="round"><path d="M24 45V16M24 45C20 34 14 28 12 18M24 45c4-11 10-17 12-27"/></g>
    <g fill="#ffd45a" stroke="#8a5a0a" stroke-width="1.2">
    <path d="M24 3c4 3 4 8 0 11-4-3-4-8 0-11z"/><path d="M17 11c5 0 7 4 6 8-4 0-7-3-6-8zM31 11c-5 0-7 4-6 8 4 0 7-3 6-8zM17 20c5 0 7 4 6 8-4 0-7-3-6-8zM31 20c-5 0-7 4-6 8 4 0 7-3 6-8z"/>
    <path d="M9 9c4 2 5 6 3 10-4-1-5-6-3-10zM39 9c-4 2-5 6-3 10 4-1 5-6 3-10zM6 20c5-1 8 2 8 6-4 1-8-2-8-6zM42 20c-5-1-8 2-8 6 4 1 8-2 8-6z"/></g>`),
  ore: svg(`<g stroke="#232c3d" stroke-width="1.6" stroke-linejoin="round">
    <path d="M4 38l7-17 11-6 9 8-2 18z" fill="#7d8aa3"/><path d="M11 21l11-6-3 13-15 10z" fill="#a9b6cc"/>
    <path d="M24 41l5-19 8-9 8 14-3 14z" fill="#66728a"/><path d="M29 22l8-9 1 13-14 15z" fill="#8f9bb4"/></g>
    <g fill="#ffe9a8"><path d="M17 25l2.5 3-2.500 3-2.500-3zM36 27l2 2.500-2 2.500-2-2.500z"/></g>`),
  any: svg(`<circle cx="24" cy="24" r="17" fill="#2b7fa6" stroke="#0d3449" stroke-width="2"/><text x="24" y="31" font-size="20" font-weight="800" text-anchor="middle" fill="#fff" font-family="system-ui,sans-serif">?</text>`),
};

const line = (d, w = 2.2) => svg(`<path d="${d}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`, '0 0 24 24');

export const UI = {
  road: line('M5 19 19 5', 4.5),
  settlement: svg('<path d="M4 11 12 4l8 7v9H4z" fill="currentColor"/>', '0 0 24 24'),
  city: svg('<path d="M3 21V9l5-5 5 5v3h8v9z" fill="currentColor"/>', '0 0 24 24'),
  dev: line('M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM12 8l1.4 2.8 3 .4-2.200 2.100.5 3-2.700-1.400-2.700 1.400.5-3-2.200-2.100 3-.4z', 1.7),
  trade: line('M4 8h14l-4-4M20 16H6l4 4'),
  dice: svg('<rect x="3" y="3" width="18" height="18" rx="4.5" fill="none" stroke="currentColor" stroke-width="2"/><g fill="currentColor"><circle cx="8" cy="8" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="16" cy="16" r="1.8"/></g>', '0 0 24 24'),
  menu: line('M4 7h16M4 12h16M4 17h16'),
  back: line('M15 5 8 12l7 7'),
  close: line('M6 6l12 12M18 6 6 18'),
  check: line('M4 12.5 9.5 18 20 6', 3),
  log: line('M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01'),
  help: line('M9.400 9a2.700 2.700 0 0 1 5.200.9c0 1.800-2.600 2.100-2.600 3.900M12 18h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18'),
  target: line('M12 3v3m0 12v3M3 12h3m12 0h3M12 7.500a4.500 4.500 0 1 0 0 9 4.500 4.500 0 0 0 0-9'),
  sound: line('M4 9v6h4l5 4V5L8 9zM16.500 8.500a5 5 0 0 1 0 7M19 6a8.500 8.500 0 0 1 0 12', 1.9),
  crown: svg('<path d="M3 8l5 4 4-7 4 7 5-4-2 11H5z" fill="currentColor"/>', '0 0 24 24'),
  army: line('M14.500 3H21v6.500L9.500 21 3 14.500zM5 12l7 7', 1.9),
  cards: line('M4 7h11v14H4zM8 3h12v14h-2', 1.9),
  robot: line('M6 9h12v10H6zM12 5v4M9.500 13h.01M14.500 13h.01M9.500 16h5', 1.9),
  friends: line('M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM2.500 20c.6-4 3.2-6 6.500-6s5.900 2 6.500 6M16 4.500a3.500 3.500 0 0 1 0 6.500M17.500 14c2.3.6 3.700 2.600 4 6', 1.9),
  learn: line('M2 9l10-5 10 5-10 5zM6 11.500V17c3.500 3 8.500 3 12 0v-5.500', 1.9),
};
