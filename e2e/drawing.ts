import type { Page } from '@playwright/test';

export type Spot = [number, number];

/** Screen position of a point given in inches on a square-on view (across, up). */
export function onDrawing(page: Page, across: number, up: number) {
  return page.getByTestId('drawing').evaluate(
    (svg, [x, y]) => {
      const p = new DOMPoint(x * 25.4, -y * 25.4).matrixTransform((svg as unknown as SVGSVGElement).getScreenCTM()!);
      return { x: p.x, y: p.y };
    },
    [across, up],
  );
}

export async function dragTo(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, release = true) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  if (release) await page.mouse.up();
}

export async function drag(page: Page, from: Spot, to: Spot, release = true) {
  await dragTo(page, await onDrawing(page, ...from), await onDrawing(page, ...to), release);
}

export const lookFrom = (page: Page, view: '3D' | 'Front (XZ)' | 'Top (XY)' | 'Side (YZ)') =>
  page.getByRole('group', { name: 'View', exact: true }).getByRole('button', { name: view }).click();

export const field = (page: Page, name: string) => page.getByLabel(name, { exact: true });

export async function type(page: Page, name: string, value: string) {
  await field(page, name).fill(value);
  await field(page, name).press('Enter');
}

/** Rows of the list on the left. */
export const pieceRow = (page: Page, name: string) => page.locator(`[data-piece="${name}"] > .piece-row > button:not(.expand)`);
export const boardRow = (page: Page, label: string) => page.locator(`[data-board="${label}"] > button`);

/** Joints in the list on the right. */
export const jointRows = (page: Page, text: RegExp | string) => page.getByTestId('joints').locator('li button').filter({ hasText: text });
export const pickTool = (page: Page, name: 'Select' | 'Joints') => page.getByRole('group', { name: 'Tool' }).getByRole('button', { name }).click();
export const allJoints = (page: Page) => page.getByRole('button', { name: '← All joints' }).click();
export const openPosition = (page: Page) => page.locator('summary', { hasText: 'Position' }).click();

/** Draws a box in the front view and gives it a depth. */
export async function drawBox(page: Page, from: Spot, to: Spot, depth = '24') {
  await lookFrom(page, 'Front (XZ)');
  await page.getByRole('button', { name: 'Draw box' }).click();
  await drag(page, from, to);
  await type(page, 'Depth', depth);
}

export function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
}
