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

async function drag(page: Page, from: [number, number], to: [number, number]) {
  const start = await onDrawing(page, ...from);
  const end = await onDrawing(page, ...to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await page.mouse.up();
}

test('a drawn table gives a cut list, a shopping list and an assembly', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', (d) => d.accept());
  await page.setViewportSize({ width: 1400, height: 850 });
  await page.goto('/');

  await drag(page, [0, 0], [48, 30]);
  const width = page.getByLabel('Width', { exact: true });
  await expect(width).toHaveValue('48"');
  await expect(page.getByLabel('Height', { exact: true })).toHaveValue('30"');
  await page.getByLabel('Build as').selectOption('table');
  await expect(page.getByTestId('boards')).toContainText('4 × 4x4');
  await page.getByLabel('Legs').selectOption('2x2');
  await expect(page.getByTestId('boards')).toContainText('4 × 2x2');
  await page.screenshot({ path: info.outputPath('design.png') });

  // Typing an exact size, then undoing it.
  await width.fill('60');
  await width.press('Enter');
  await expect(width).toHaveValue('60"');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(width).toHaveValue('48"');

  // Resizing with a corner handle.
  await drag(page, [48, 30], [54, 30]);
  await expect(width).toHaveValue('54"');
  await page.getByRole('button', { name: 'Undo' }).click();

  await page.getByRole('tab', { name: 'Assembly' }).click();
  await expect(page.locator('nav li')).toHaveCount(9);
  await page.getByRole('button', { name: /front left leg/ }).click();
  const fromLeft = page.getByLabel('From left');
  await expect(fromLeft).toHaveValue('0"');
  await fromLeft.fill('-12');
  await fromLeft.press('Enter');
  await expect(fromLeft).toHaveValue('-12"');
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('assembly.png') });

  await page.getByRole('tab', { name: 'Plans' }).click();
  await expect(page.getByTestId('cut-list').locator('tbody tr')).not.toHaveCount(0);
  await expect(page.getByTestId('buy-sheet')).toContainText('3/4 plywood');
  await expect(page.getByTestId('buy-sheet')).toContainText('2x2');
  await page.screenshot({ path: info.outputPath('plans.png'), fullPage: true });

  await page.getByRole('tab', { name: 'Parts' }).click();
  await page.getByRole('button', { name: /front apron/ }).click();
  await page.getByRole('button', { name: 'Unlock boards' }).click();
  await expect(page.getByLabel('Length (long point)')).toBeVisible();
  await page.reload();
  await page.getByRole('tab', { name: 'Assembly' }).click();
  await expect(page.locator('nav li')).toHaveCount(9);

  expect(errors).toEqual([]);
});

test('dragging a board in 3D moves it and can be undone', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1400, height: 850 });
  await page.goto('/');
  await page.getByRole('tab', { name: 'Parts' }).click();
  await page.getByRole('button', { name: 'Add part' }).click();
  await page.getByRole('tab', { name: 'Assembly' }).click();
  await page.getByRole('button', { name: /Part 1/ }).click();

  const fromLeft = page.getByLabel('From left');
  const fromFront = page.getByLabel('From front');
  const above = page.getByLabel('Above floor');
  const read = async () => [await fromLeft.inputValue(), await fromFront.inputValue(), await above.inputValue()];
  const before = await read();

  // The handle sits at the board's centre, which the camera looks at.
  const box = (await page.locator('.viewport canvas').boundingBox())!;
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('handle.png') });
  // Find the upward arrow above the centre.
  await page.mouse.move(centre.x, centre.y - 45);
  await page.waitForTimeout(100);
  await page.mouse.down();
  await page.mouse.move(centre.x, centre.y - 145, { steps: 10 });
  await page.mouse.up();

  await expect.poll(read).not.toEqual(before);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(read).toEqual(before);
  expect(errors).toEqual([]);
});
