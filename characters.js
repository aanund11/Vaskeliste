/* Figurer for scoreboardet
 * Seks geometriske figurer, hver i fire tilstander:
 *   shiny – blank og blid (best)    clean – fin
 *   meh   – matt og sliten          dirty – skitten, sur og med fluer (dårligst)
 */
(function () {
  const INK = '#14161B';

  const CHARACTERS = [
    { id: 'kula',   name: 'Kula',       c: '#8FA4FF', d: '#59607A', face: [60, 64] },
    { id: 'klossen', name: 'Klossen',   c: '#F3B969', d: '#7C6A50', face: [60, 64] },
    { id: 'toppen', name: 'Toppen',     c: '#6FD6B5', d: '#557069', face: [60, 74] },
    { id: 'sekser', name: 'Sekseren',   c: '#E995BC', d: '#7A6370', face: [60, 64] },
    { id: 'kapsel', name: 'Kapselen',   c: '#B9A2FF', d: '#68607E', face: [60, 62] },
    { id: 'draapen', name: 'Dråpen',    c: '#FF9A7A', d: '#7E6058', face: [60, 76] },
  ];

  const LEVELS = {
    shiny: 'Skinnende ren',
    clean: 'Ren',
    meh: 'Litt sliten',
    dirty: 'Skitten og sur',
  };

  function mix(hex, toHex, t) {
    const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const a = p(hex), b = p(toHex);
    return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join('');
  }

  function shape(id, fill) {
    switch (id) {
      case 'kula': return `<circle cx="60" cy="64" r="38" fill="${fill}"/>`;
      case 'klossen': return `<rect x="24" y="28" width="72" height="72" rx="16" fill="${fill}"/>`;
      case 'toppen': return `<path d="M60 20 Q65 20 68 26 L100 90 Q104 100 93 100 H27 Q16 100 20 90 L52 26 Q55 20 60 20 Z" fill="${fill}"/>`;
      case 'sekser': return `<path d="M60 24 L95 44 L95 84 L60 104 L25 84 L25 44 Z" fill="${fill}" stroke="${fill}" stroke-width="10" stroke-linejoin="round"/>`;
      case 'kapsel': return `<rect x="31" y="20" width="58" height="84" rx="29" fill="${fill}"/>`;
      case 'draapen': return `<path d="M60 16 C66 26 96 56 96 76 A36 36 0 0 1 24 76 C24 56 54 26 60 16 Z" fill="${fill}"/>`;
    }
    return '';
  }

  function face(state, cx, cy) {
    const eL = cx - 12, eR = cx + 12, ey = cy - 5;
    const s = `stroke="${INK}" stroke-width="3" stroke-linecap="round" fill="none"`;
    if (state === 'shiny') {
      return `<path d="M${eL - 5} ${ey + 2} Q${eL} ${ey - 5} ${eL + 5} ${ey + 2}" ${s}/>
              <path d="M${eR - 5} ${ey + 2} Q${eR} ${ey - 5} ${eR + 5} ${ey + 2}" ${s}/>
              <path d="M${cx - 11} ${cy + 7} Q${cx} ${cy + 18} ${cx + 11} ${cy + 7}" ${s}/>`;
    }
    if (state === 'clean') {
      return `<circle cx="${eL}" cy="${ey}" r="3.5" fill="${INK}"/><circle cx="${eR}" cy="${ey}" r="3.5" fill="${INK}"/>
              <path d="M${cx - 7} ${cy + 9} Q${cx} ${cy + 14} ${cx + 7} ${cy + 9}" ${s}/>`;
    }
    if (state === 'meh') {
      return `<path d="M${eL - 5} ${ey} H${eL + 5}" ${s}/><path d="M${eR - 5} ${ey} H${eR + 5}" ${s}/>
              <path d="M${cx - 6} ${cy + 11} H${cx + 6}" ${s}/>`;
    }
    return `<path d="M${eL - 6} ${ey - 6} L${eL + 4} ${ey - 3}" ${s}/><path d="M${eR + 6} ${ey - 6} L${eR - 4} ${ey - 3}" ${s}/>
            <circle cx="${eL}" cy="${ey + 2}" r="2.6" fill="${INK}"/><circle cx="${eR}" cy="${ey + 2}" r="2.6" fill="${INK}"/>
            <path d="M${cx - 9} ${cy + 15} Q${cx - 4.5} ${cy + 9} ${cx} ${cy + 12} Q${cx + 4.5} ${cy + 9} ${cx + 9} ${cy + 15}" ${s}/>`;
  }

  function grime(state, cx, cy) {
    if (state === 'meh') return `<circle cx="${cx + 20}" cy="${cy + 18}" r="3" fill="#2A2116" fill-opacity=".35"/>`;
    if (state !== 'dirty') return '';
    return `<g fill="#2A2116" fill-opacity=".45">
      <ellipse cx="${cx - 22}" cy="${cy + 16}" rx="7" ry="5"/><ellipse cx="${cx + 21}" cy="${cy - 15}" rx="5" ry="4"/>
      <circle cx="${cx + 17}" cy="${cy + 22}" r="3.5"/><circle cx="${cx - 19}" cy="${cy - 18}" r="2.5"/>
      <circle cx="${cx + 4}" cy="${cy + 26}" r="2"/></g>`;
  }

  function effects(state, color) {
    if (state === 'shiny') {
      const plus = (x, y, r, d) => `<path class="ch-spark" style="animation-delay:${d}s" d="M${x - r} ${y} H${x + r} M${x} ${y - r} V${y + r}" stroke="#fff" stroke-width="2" stroke-linecap="round"/>`;
      return `<circle cx="60" cy="64" r="52" fill="none" stroke="${color}" stroke-opacity=".28" stroke-width="1.5"/>
              ${plus(16, 26, 5, 0)}${plus(104, 34, 4, 0.6)}${plus(100, 100, 3.5, 1.1)}`;
    }
    if (state === 'dirty') {
      const fly = (r, dur, rev) => `<g class="ch-fly" style="animation-duration:${dur}s;${rev ? 'animation-direction:reverse;' : ''}">
          <g transform="translate(${60 + r} 18)">
            <ellipse cx="-2.2" cy="-2.6" rx="2.6" ry="1.7" fill="#fff" fill-opacity=".55"/>
            <ellipse cx="2.2" cy="-2.6" rx="2.6" ry="1.7" fill="#fff" fill-opacity=".55"/>
            <circle r="2.3" fill="#C9CDD4"/></g></g>`;
      return `<g class="ch-stink" fill="none" stroke="#8F9A6A" stroke-width="2" stroke-linecap="round">
          <path d="M42 24 q-3 -4 0 -8 q3 -4 0 -8"/><path d="M78 24 q-3 -4 0 -8 q3 -4 0 -8"/></g>
        ${fly(30, 2.6, false)}${fly(22, 3.4, true)}`;
    }
    return '';
  }

  function characterSVG(id, state = 'clean', opts = {}) {
    const ch = CHARACTERS.find((c) => c.id === id) || CHARACTERS[0];
    const fill = state === 'dirty' ? ch.d : state === 'meh' ? mix(ch.c, ch.d, 0.5) : ch.c;
    const [cx, cy] = ch.face;
    const label = opts.label ?? `${ch.name}, ${LEVELS[state].toLowerCase()}`;
    return `<svg class="char char--${state}" viewBox="0 0 120 120" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'}>
      <ellipse cx="60" cy="112" rx="30" ry="4" fill="#000" fill-opacity=".35"/>
      <g class="ch-body">${shape(ch.id, fill)}${grime(state, cx, cy)}${face(state, cx, cy)}</g>
      ${effects(state, ch.c)}
    </svg>`;
  }

  window.VaskChars = { CHARACTERS, LEVELS, characterSVG };
})();
