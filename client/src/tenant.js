export const BASE_DOMAIN = (import.meta.env.VITE_BASE_DOMAIN || 'alimni.webix-tech.com').toLowerCase();

export function tenantFromLocation() {
  const host = window.location.hostname.toLowerCase();
  if (host.endsWith('.' + BASE_DOMAIN)) {
    const sub = host.slice(0, -(BASE_DOMAIN.length + 1));
    if (sub && !sub.includes('.')) return sub;
  }
  const m = window.location.pathname.match(/^\/p\/([a-z0-9-]+)/i);
  return m ? m[1].toLowerCase() : null;
}

export function tenantUrl(slug) {
  if (!slug) return '';
  const host = window.location.hostname.toLowerCase();
  // Until the wildcard domain is live, the same page is reachable at /p/<slug> on this host.
  if (host === BASE_DOMAIN || host.endsWith('.' + BASE_DOMAIN)) {
    return `${window.location.protocol}//${slug}.${BASE_DOMAIN}`;
  }
  return `${window.location.origin}/p/${slug}`;
}

// One colour in, a full brand ramp out. The teacher picks a single hex; every shade
// the UI needs (hover, pressed, soft backgrounds, focus ring) is derived, and the
// result feeds the same --a-brand-* tokens the design system already uses.
export function shadesFrom(hex) {
  const base = /^#[0-9a-f]{6}$/i.test(hex || '') ? hex.toLowerCase() : '#189161';
  return {
    50: shade(base, 92),
    100: shade(base, 84),
    200: shade(base, 68),
    300: shade(base, 46),
    400: shade(base, 22),
    500: base,
    600: shade(base, -12),
    700: shade(base, -24),
    800: shade(base, -34),
    900: shade(base, -44)
  };
}

function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

// WCAG contrast of white text on this colour — used for the readability warning.
export function contrastWithWhite(hex) {
  const l = luminance(/^#[0-9a-f]{6}$/i.test(hex || '') ? hex : '#189161');
  return Math.round(((1.05) / (l + 0.05)) * 100) / 100;
}

export function applyBrand(color) {
  if (!/^#[0-9a-f]{6}$/i.test(color || '')) return;
  const ramp = shadesFrom(color);
  const root = document.documentElement.style;
  Object.entries(ramp).forEach(([step, value]) => root.setProperty(`--a-brand-${step}`, value));
  root.setProperty('--brand', ramp[500]);
  root.setProperty('--brand-solid', ramp[700]);
  root.setProperty('--brand-dark', ramp[700]);
  root.setProperty('--brand-soft', ramp[50]);
}

function shade(hex, percent) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const mix = (c) => Math.max(0, Math.min(255, Math.round(c + (percent / 100) * (percent > 0 ? 255 - c : c))));
  return `#${[mix(r), mix(g), mix(b)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
