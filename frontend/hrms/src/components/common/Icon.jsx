import { createElement } from 'react';
import { icons } from 'lucide';

const pascal = n => n.replace(/(^|-)([a-z0-9])/g, (_, __, c) => c.toUpperCase());
const reactAttrs = a => Object.fromEntries(Object.entries(a).map(([k, v]) => [k.replace(/-([a-z])/g, (_, c) => c.toUpperCase()), v]));

// Lucide icon as inline SVG, same markup the original produced with lucide.createIcons().
export default function Icon({ name, className = 'w-4 h-4' }) {
  const node = icons[pascal(name)];
  if (!node) return null;
  const [, attrs, children] = node;
  const cls = ['lucide', `lucide-${name}`, ...String(className).split(' ')].filter((c, i, a) => c && a.indexOf(c) === i).join(' ');
  return createElement('svg', { ...reactAttrs(attrs), 'data-lucide': name, className: cls },
    children.map(([tag, a], i) => createElement(tag, { key: i, ...reactAttrs(a) })));
}
