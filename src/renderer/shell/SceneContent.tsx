import { useLayoutEffect, useRef } from 'react';
import { type SvgElement, svgElement } from '@core/scene/svg';
import type { Scene } from '@core/scene/types';

const NS = 'http://www.w3.org/2000/svg';
type Child = SvgElement | string;

function create(child: Child): Node {
  if (typeof child === 'string') return document.createTextNode(child);
  const node = document.createElementNS(NS, child.tag);
  for (const [name, value] of Object.entries(child.attrs)) node.setAttribute(name, String(value));
  node.append(...child.children.map(create));
  return node;
}

/** Changes only what differs, by position: typing in one row redraws that row. */
function patch(parent: Element, before: readonly Child[], after: readonly Child[]): void {
  const nodes = [...parent.childNodes];
  after.forEach((next, i) => {
    const old = before[i];
    const node = nodes[i];
    if (old === undefined || !node) {
      parent.appendChild(create(next));
    } else if (typeof next === 'string' || typeof old === 'string' || next.tag !== old.tag) {
      if (next !== old) parent.replaceChild(create(next), node);
    } else {
      const element = node as Element;
      for (const [name, value] of Object.entries(next.attrs)) if (old.attrs[name] !== value) element.setAttribute(name, String(value));
      for (const name of Object.keys(old.attrs)) if (!(name in next.attrs)) element.removeAttribute(name);
      patch(element, old.children, next.children);
    }
  });
  for (const node of nodes.slice(after.length)) node.remove();
}

/** The figure's shapes, kept up to date without rebuilding the drawing. */
export function SceneContent({ scene }: { scene: Scene }) {
  const root = useRef<SVGGElement>(null);
  const drawn = useRef<SvgElement[]>([]);
  useLayoutEffect(() => {
    const next = scene.nodes.map((node) => svgElement(node, scene.ink, { idPrefix: 'view-', interactive: true }));
    patch(root.current!, drawn.current, next);
    drawn.current = next;
  }, [scene]);
  return <g ref={root} />;
}
