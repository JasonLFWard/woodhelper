import type { Stock } from '../lumber/catalog';
import {
  defaultSettings,
  JOINT_TYPES,
  MAX_ANGLE,
  PROJECT_VERSION,
  type Operation,
  type Part,
  type Project,
  type Shape,
} from './project';

export const serializeProject = (project: Project): string => JSON.stringify(project, null, 2);

type Json = Record<string, unknown>;

function check(condition: unknown, what: string): asserts condition {
  if (!condition) throw new Error(`Not a valid Woodhelper project: ${what}.`);
}

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string';
const isSize = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v > 0;
const isAngle = (v: unknown) => typeof v === 'number' && Math.abs(v) <= MAX_ANGLE;
const isOptional = (v: unknown, test: (v: unknown) => boolean) => v === undefined || test(v);
const isPrice = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0;

function isStock(v: unknown): v is Stock {
  if (!isObject(v) || !isText(v.id) || !isText(v.name) || !isSize(v.thickness)) return false;
  const isOffer = (o: unknown) => isObject(o) && isSize(o.length) && isOptional(o.price, isPrice);
  if (v.kind === 'board') return isSize(v.width) && Array.isArray(v.lengths) && v.lengths.every(isOffer);
  return (
    v.kind === 'sheet' &&
    Array.isArray(v.sizes) &&
    v.sizes.every((s) => isOffer(s) && isSize((s as Json).width))
  );
}

function isOperation(v: unknown): v is Operation {
  if (!isObject(v)) return false;
  if (v.type === 'rip') return isSize(v.width);
  return v.type === 'endCut' && (v.end === 'A' || v.end === 'B') && isAngle(v.miter) && isAngle(v.bevel);
}

function isPart(v: unknown, stock: Stock[]): v is Part {
  if (!isObject(v) || !isText(v.id) || !isText(v.label) || !isSize(v.length)) return false;
  const own = stock.find((s) => s.id === v.stockId);
  return (
    own !== undefined &&
    (own.kind === 'sheet' ? isSize(v.width) : v.width === undefined) &&
    isOptional(v.grainLocked, (g) => typeof g === 'boolean') &&
    isOptional(v.measuredThickness, isSize) &&
    isOptional(v.measuredWidth, isSize) &&
    isOptional(v.transform, (t) => isObject(t) && isVec(t.position) && isVec(t.rotation)) &&
    isOptional(v.panel, isText) &&
    Array.isArray(v.operations) &&
    v.operations.every(isOperation)
  );
}

const isNumber = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
const isVec = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every(isNumber);

function isShape(v: unknown): v is Shape {
  if (!isObject(v)) return false;
  return (
    [v.id, v.name, v.topStockId, v.legStockId, v.apronStockId].every(isText) &&
    isVec(v.position) &&
    isVec(v.size) &&
    (v.size as number[]).every(isSize) &&
    ['auto', 'single', 'panel', 'cabinet', 'table'].includes(v.build as string) &&
    ['auto', 'plywood', 'lumber'].includes(v.material as string) &&
    (v.grain === undefined || [0, 1, 2].includes(v.grain as number)) &&
    Number.isInteger(v.shelves) &&
    (v.shelves as number) >= 0 &&
    (v.shelves as number) <= 20 &&
    typeof v.back === 'boolean' &&
    isPrice(v.overhang)
  );
}

const isJoint = (v: unknown) =>
  isObject(v) &&
  isText(v.a) &&
  isText(v.b) &&
  (JOINT_TYPES as readonly unknown[]).includes(v.type) &&
  isObject(v.params) &&
  Object.values(v.params).every(isSize);

const isGuide = (v: unknown) => isObject(v) && isText(v.id) && [0, 1, 2].includes(v.axis as number) && isNumber(v.value);

/** Parses and validates a saved project. Throws with a readable message. */
export function parseProject(text: string): Project {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Not a valid Woodhelper project: the file is not JSON.');
  }
  check(isObject(data), 'unexpected contents');
  check(typeof data.version === 'number', 'missing version');
  check(data.version <= PROJECT_VERSION, 'it was saved by a newer version of the app');
  if (data.version === 1) {
    data = { ...data, version: 2, shapes: [], settings: defaultSettings() };
  }
  check(isObject(data), 'unexpected contents');
  if (data.version === 2) {
    data = { ...data, version: PROJECT_VERSION, joints: [], guides: [] };
  }
  check(isObject(data) && data.version === PROJECT_VERSION, 'unsupported version');
  check(isText(data.name), 'missing name');
  check(data.units === 'imperial' || data.units === 'metric', 'unknown units');
  const { stock, parts } = data;
  check(Array.isArray(stock) && stock.every(isStock), 'bad stock list');
  check(Array.isArray(parts) && parts.every((p) => isPart(p, stock)), 'bad part list');
  const { shapes, settings } = data;
  check(Array.isArray(shapes) && shapes.every(isShape), 'bad drawing');
  check(isObject(settings) && isPrice(settings.kerf) && isPrice(settings.endTrim), 'bad settings');
  const { joints, guides } = data;
  check(Array.isArray(joints) && joints.every(isJoint), 'bad joinery');
  check(Array.isArray(guides) && guides.every(isGuide), 'bad guides');
  return data as unknown as Project;
}
