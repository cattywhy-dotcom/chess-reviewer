/*! Chess Game Reviewer: piece set (original drawings, 100x100 units, base line at y=86). */
(function (root) {
  'use strict';
  var SHAPES = {
    p: [
      '<rect x="25" y="76" width="50" height="10" rx="3"/>',
      '<path d="M41 49C41 60 36 68 30 76H70C64 68 59 60 59 49Z"/>',
      '<rect x="36" y="43" width="28" height="7" rx="3.5"/>',
      '<circle cx="50" cy="30" r="11.5"/>'
    ],
    r: [
      '<rect x="22" y="76" width="56" height="10" rx="3"/>',
      '<rect x="28" y="68" width="44" height="8" rx="2"/>',
      '<path d="M34 68L36.5 39H63.5L66 68Z"/>',
      '<rect x="30" y="32" width="40" height="8" rx="2"/>',
      '<path d="M30 32V16H39V22H45.5V16H54.5V22H61V16H70V32Z"/>',
      '<path class="d" d="M37 58H63" fill="none"/>'
    ],
    n: [
      '<rect x="22" y="77" width="56" height="9" rx="3"/>',
      '<path d="M33 77C33 69 37 61 44 55C38 57 31 59 25 58C19 57 15 52 18 46L36 25C38 22 42 19 46 18L51 8L56 18C69 21 77 33 77 49C77 62 73 71 72 77Z"/>',
      '<path class="d" d="M57 23C65 29 70 39 70 51" fill="none"/>',
      '<circle class="e" cx="40" cy="31" r="2.8"/>',
      '<circle class="e" cx="22.5" cy="50" r="1.7"/>'
    ],
    b: [
      '<rect x="24" y="78" width="52" height="8" rx="3"/>',
      '<rect x="32" y="70" width="36" height="8" rx="3"/>',
      '<path d="M50 22C62 32 68 44 66 56C65 63 61 68 60 70H40C39 68 35 63 34 56C32 44 38 32 50 22Z"/>',
      '<circle cx="50" cy="16.5" r="5"/>',
      '<path class="d" d="M56.5 37L47.5 49M38 62H62" fill="none"/>'
    ],
    q: [
      '<rect x="20" y="78" width="60" height="8" rx="3"/>',
      '<rect x="27" y="70" width="46" height="8" rx="3"/>',
      '<path d="M30 70L20 34L35 52L38 27L47 50L50 23L53 50L62 27L65 52L80 34L70 70Z"/>',
      '<circle cx="20" cy="31" r="4.5"/><circle cx="38" cy="24" r="4.5"/><circle cx="50" cy="19" r="4.5"/><circle cx="62" cy="24" r="4.5"/><circle cx="80" cy="31" r="4.5"/>',
      '<path class="d" d="M31 62H69" fill="none"/>'
    ],
    k: [
      '<rect x="20" y="78" width="60" height="8" rx="3"/>',
      '<rect x="27" y="70" width="46" height="8" rx="3"/>',
      '<path d="M45 34H55V52H45Z"/>',
      '<path d="M30 70C22 60 18 47 28 41C36 36 45 41 50 50C55 41 64 36 72 41C82 47 78 60 70 70Z"/>',
      '<path d="M46 10H54V18H62V26H54V35H46V26H38V18H46Z"/>',
      '<path class="d" d="M31 62H69" fill="none"/>'
    ]
  };
  // Fill, outline, detail line and eye colour for each side.
  var STYLE = {
    w: { fill: '#fbf8f1', stroke: '#1d1b19', detail: '#1d1b19' },
    b: { fill: '#2b2723', stroke: '#0f0d0c', detail: '#d9cfbf' }
  };
  function symbol(color, type) {
    var s = STYLE[color];
    var body = SHAPES[type].join('')
      .replace(/class="d"/g, 'stroke="' + s.detail + '" stroke-width="2.6"')
      .replace(/class="e"/g, 'fill="' + s.detail + '" stroke="none"');
    return '<symbol id="pc-' + color + type + '" viewBox="0 0 100 100">' +
      '<g fill="' + s.fill + '" stroke="' + s.stroke + '" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round">' +
      body + '</g></symbol>';
  }
  function defs() {
    var out = '';
    ['w', 'b'].forEach(function (c) { 'kqrbnp'.split('').forEach(function (t) { out += symbol(c, t); }); });
    return out;
  }
  var api = { defs: defs, symbol: symbol };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Pieces = api;
})(typeof self !== 'undefined' ? self : this);
