import { expect, test } from '@playwright/test';
import { boardRow, drag, dragTo, drawBox, openPosition } from './drawing';

test('a drawn table gives a cut list, a shopping list and an assembly', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', (d) => d.accept());
  await page.setViewportSize({ width: 1400, height: 850 });
  await page.goto('/');

  await drawBox(page, [0, 0], [48, 30]);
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

  // There are only two tabs; the boards are worked on right here.
  await expect(page.getByRole('tab')).toHaveText(['Design', 'Plans']);
  await expect(page.locator('[data-board]')).toHaveCount(9);
  await boardRow(page, 'Piece 1 front left leg').click();
  await openPosition(page);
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

  await page.getByRole('tab', { name: 'Design' }).click();
  await boardRow(page, 'Piece 1 front apron').click();
  await page.getByRole('button', { name: 'Unlock boards' }).click();
  await expect(page.getByLabel('Length (long point)')).toBeVisible();
  await page.reload();
  await expect(page.locator('[data-board]')).toHaveCount(9);

  expect(errors).toEqual([]);
});

test('dragging a board in 3D moves it and can be undone', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1400, height: 850 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Add part' }).click();
  await openPosition(page);

  const fromLeft = page.getByLabel('From left');
  const fromFront = page.getByLabel('From front');
  const above = page.getByLabel('Above floor');
  const read = async () => [await fromLeft.inputValue(), await fromFront.inputValue(), await above.inputValue()];
  const before = await read();

  const arrow = (await page.locator('[data-arrow="z"]').boundingBox())!;
  const from = { x: arrow.x + arrow.width / 2, y: arrow.y + arrow.height / 2 };
  await page.screenshot({ path: info.outputPath('handle.png') });
  await dragTo(page, from, { x: from.x, y: from.y - 80 });

  await expect.poll(read).not.toEqual(before);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(read).toEqual(before);
  expect(errors).toEqual([]);
});
