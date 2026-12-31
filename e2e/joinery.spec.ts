import { expect, test, type Page } from '@playwright/test';

/** Screen position of a point given in inches on the front view (across, up). */
function onDrawing(page: Page, across: number, up: number) {
  return page.getByTestId('drawing').evaluate(
    (svg: SVGSVGElement, [x, y]) => {
      const p = new DOMPoint(x * 25.4, -y * 25.4).matrixTransform(svg.getScreenCTM()!);
      return { x: p.x, y: p.y };
    },
    [across, up],
  );
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, release = true) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  if (release) await page.mouse.up();
}

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  return errors;
}

test('joinery is set up, copied round a box and carried into the plans', async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1400, height: 850 });
  await page.goto('/');
  await drag(page, await onDrawing(page, 0, 0), await onDrawing(page, 24, 30));
  await page.getByLabel('Build as').selectOption('cabinet');
  await page.getByLabel('Shelves').fill('1');
  await page.getByLabel('Material').selectOption('lumber');

  await page.getByRole('tab', { name: 'Joinery' }).click();
  const joint = (name: RegExp) => page.locator('nav li button').filter({ hasText: name });
  await joint(/top.*→ .*left side/).click();
  const types = page.getByRole('group', { name: 'Joint' });
  await types.getByRole('button', { name: 'Rabbet' }).click();
  await page.getByRole('button', { name: 'Do the same at the other end of Piece 1 top' }).click();
  await expect(page.locator('nav li', { hasText: 'Rabbet' })).toHaveCount(2);

  await types.getByRole('button', { name: 'Box joint' }).click();
  await page.getByRole('button', { name: 'Copy to all 4 corners' }).click();
  await expect(page.locator('nav li', { hasText: 'Box joint' })).toHaveCount(4);
  await expect(page.locator('aside')).toContainText('box-joint fingers');

  await joint(/shelf.*→ .*left side/).click();
  await types.getByRole('button', { name: 'Mortise and tenon' }).click();
  await expect(page.locator('.joint-notes')).toContainText('tenon');
  await expect(page.locator('.joint-notes')).toContainText('Mortise');
  await page.getByRole('button', { name: /Do the same at the other end of .*shelf/ }).click();

  await page.getByLabel('Pull apart').check();
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('joinery.png') });
  await page.getByLabel('Only the selected joint').check();
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('joint.png') });

  await page.getByRole('tab', { name: 'Plans' }).click();
  await expect(page.getByTestId('cut-list')).toContainText('box-joint');
  await expect(page.getByTestId('cut-list')).toContainText('tenon');
  await page.screenshot({ path: info.outputPath('joinery-plans.png'), fullPage: true });

  // Joints follow the drawing when it is resized.
  await page.getByRole('tab', { name: 'Design' }).click();
  await page.getByRole('button', { name: /Piece 1/ }).click();
  await page.getByLabel('Width', { exact: true }).fill('36');
  await page.getByLabel('Width', { exact: true }).press('Enter');
  await page.getByRole('tab', { name: 'Joinery' }).click();
  await expect(page.locator('nav li', { hasText: 'Mortise and tenon' })).toHaveCount(2);
  await expect(page.locator('.warning')).toHaveCount(0);

  await page.reload();
  await page.getByRole('tab', { name: 'Joinery' }).click();
  await expect(page.locator('nav li', { hasText: 'Mortise and tenon' })).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('the drawing zooms, keeps guides and shows parts made elsewhere', async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1400, height: 850 });
  await page.goto('/');
  const level = page.getByLabel('Zoom level');
  await expect(level).toHaveText('100%');
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect(level).toHaveText('125%');
  const middle = await onDrawing(page, 24, 20);
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.wheel(0, 200);
  await expect(level).not.toHaveText('125%');
  await page.getByRole('button', { name: 'Fit' }).click();
  await expect(level).toHaveText('100%');

  // A guide pulled out of the left ruler.
  const area = (await page.getByTestId('drawing').boundingBox())!;
  const at12 = await onDrawing(page, 12, 20);
  await drag(page, { x: area.x + 8, y: at12.y }, at12);
  await expect(page.locator('[data-guide=\'12"\']')).toHaveCount(1);

  // Drawing near it snaps to it.
  await drag(page, await onDrawing(page, 30, 0), await onDrawing(page, 12.3, 20));
  const left = page.getByLabel('From left');
  await page.locator('summary', { hasText: 'Position' }).click();
  await expect(left).toHaveValue('12"');

  // A second shape lines up with the first while it is drawn.
  await drag(page, await onDrawing(page, 36, 30), await onDrawing(page, 44, 19.8), false);
  await expect(page.locator('.smart')).not.toHaveCount(0);
  await page.screenshot({ path: info.outputPath('guides.png') });
  await page.mouse.up();
  await expect(page.getByLabel('Height', { exact: true })).toHaveValue('10"');

  // Dragging the guide back to the ruler removes it, and undo restores it.
  await drag(page, await onDrawing(page, 12, 30), { x: area.x + 8, y: at12.y });
  await expect(page.locator('[data-guide]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('[data-guide]')).toHaveCount(1);

  await page.getByRole('tab', { name: 'Parts' }).click();
  await page.getByRole('button', { name: 'Add part' }).click();
  await page.getByRole('tab', { name: 'Design' }).click();
  await expect(page.locator('.loose')).toHaveCount(1);
  await page.waitForTimeout(1000);
  await page.screenshot({ path: info.outputPath('loose.png') });
  expect(errors).toEqual([]);
});
