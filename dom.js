export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key in el && key !== 'list') el[key] = value;
    else el.setAttribute(key, value);
  }
  el.append(...kids.flat().filter(k => k != null && k !== false));
  return el;
}

// Text from Claude mixes prose with $LaTeX$. Prose goes in as text nodes, never as HTML.
export function math(tag, text, props = {}) {
  const el = h(tag, props);
  String(text ?? '').split(/(\$[^$]+\$)/).forEach(part => {
    if (!/^\$[^$]+\$$/.test(part)) return el.append(part);
    const span = h('span', { className: 'tex' });
    const tex = part.slice(1, -1);
    if (window.katex) window.katex.render(tex, span, { throwOnError: false, trust: false });
    else span.textContent = tex;
    el.append(span);
  });
  return el;
}

const SVG = 'http://www.w3.org/2000/svg';
export function strokes(width, height, paths, className) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', width);
  svg.setAttribute('height', height);
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

export const button = (label, onclick, className = '') => h('button', { type: 'button', className, onclick }, label);

const notice = document.getElementById('notice');
export function announce(message) {
  notice.textContent = message;
  notice.hidden = !message;
}

// app.js owns routing; other modules ask for a fresh draw through this.
export const screen = { redraw() {} };
