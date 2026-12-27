import type { FontFamily } from '../text/fonts';

// A figure is laid out into a Scene: a flat, plain list of shapes and text in
// points. The screen, SVG, PDF and bitmap exports all draw this same list, so
// they cannot disagree with each other.

interface NodeBase {
  /**
   * What the shape belongs to, e.g. "axis.x" or "row:r12". Clicking the shape
   * opens the settings registered for that name.
   */
  target?: string;
  opacity?: number;
}

export type Anchor = 'start' | 'middle' | 'end';

export interface TextNode extends NodeBase {
  kind: 'text';
  /** Anchor point; y is the baseline. */
  x: number;
  y: number;
  text: string;
  size: number;
  bold?: boolean;
  italic?: boolean;
  anchor?: Anchor;
  color?: string;
  /** Degrees clockwise around (x, y). */
  rotate?: number;
  /**
   * Path of the setting this text shows (e.g. "spec.xTitle"), when it can be
   * edited by double-clicking it in the figure.
   */
  edit?: string;
  /** Text allowed to touch other text, such as a watermark. Rare. */
  mayOverlap?: boolean;
}

export interface Stroke {
  stroke?: string;
  strokeWidth?: number;
  dash?: number[];
  cap?: 'butt' | 'round' | 'square';
  join?: 'miter' | 'round' | 'bevel';
}

export interface LineNode extends NodeBase, Stroke {
  kind: 'line';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface RectNode extends NodeBase, Stroke {
  kind: 'rect';
  x: number;
  y: number;
  width: number;
  height: number;
  radius?: number;
  fill?: string;
  fillOpacity?: number;
}

export interface CircleNode extends NodeBase, Stroke {
  kind: 'circle';
  cx: number;
  cy: number;
  r: number;
  fill?: string;
  fillOpacity?: number;
}

/** M and L take one point, C takes three, Z takes none. Always absolute. */
export type PathCommand = ['M', number, number] | ['L', number, number]
  | ['C', number, number, number, number, number, number] | ['Z'];

export interface PathNode extends NodeBase, Stroke {
  kind: 'path';
  d: PathCommand[];
  fill?: string;
  fillOpacity?: number;
}

export interface GroupNode extends NodeBase {
  kind: 'group';
  children: SceneNode[];
  /** Offset of the children. */
  dx?: number;
  dy?: number;
  /** Clip rectangle, in the children's coordinates. */
  clip?: Rect;
}

export type SceneNode = TextNode | LineNode | RectNode | CircleNode | PathNode | GroupNode;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Scene {
  /** Page size in points. */
  width: number;
  height: number;
  family: FontFamily;
  /** Default text and line colour. */
  ink: string;
  background: string | null;
  nodes: SceneNode[];
  /** Short text alternative, exported as the SVG title and PDF description. */
  title?: string;
  description?: string;
}

export const PT_PER_MM = 72 / 25.4;
export const mm = (value: number): number => value * PT_PER_MM;
export const toMm = (points: number): number => points / PT_PER_MM;
