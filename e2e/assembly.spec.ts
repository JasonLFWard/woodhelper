import { expect, test, type Page } from '@playwright/test';
import { allJoints, boardRow, drag, drawBox, field, jointRows, lookFrom, onDrawing, pickTool, pieceRow, type, watchErrors } from './drawing';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 850 });
  await page.goto('/');
});

const chosen = (page: Page) => page.locator('nav button[aria-current="true"]');
const rest = (page: Page, name: string) => page.getByRole('group', { name: 'Show' }).getByRole('button', { name }).click();

/** Two cabinets 24 wide and 30 high, at 0 and at 30 inches. */
async function cabinets(page: Page) {
  await drawBox(page, [0, 0], [24, 30], '12');
  await page.getByRole('button', { name: 'Duplicate' }).click();
}

test('one board of a piece is reached by double-clicking', async ({ page }, info) => {
  const errors = watchErrors(page);
  await cabinets(page);
  // The middle of a cabinet's front edge is its shelf.
  const shelf = await onDrawing(page, 12, 15);
  await page.mouse.dblclick(shelf.x, shelf.y);
  await expect(boardRow(page, 'Piece 1 shelf 1')).toHaveAttribute('aria-current', 'true');
  await expect(chosen(page)).toHaveCount(1);
  await expect(page.locator('aside')).toContainText('worked out from Piece 1');
  await expect(page.locator('.tag')).toHaveText(['A', 'B']);
  await lookFrom(page, '3D');
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('faded.png') });
  await rest(page, 'One at a time');
  await page.waitForTimeout(400);
  await expect(page.locator('.tag')).toHaveText(['A', 'B', 'near edge']);
  await page.screenshot({ path: info.outputPath('hidden.png') });
  await rest(page, 'Others faded');

  // Inside the piece a single click picks another board, and Escape steps back out.
  await lookFrom(page, 'Front (XZ)');
  const side = await onDrawing(page, 0.35, 10);
  await page.mouse.click(side.x, side.y);
  await expect(boardRow(page, 'Piece 1 left side')).toHaveAttribute('aria-current', 'true');
  await page.keyboard.press('Delete');
  await expect(page.getByRole('alert')).toContainText('cannot be deleted');
  await expect(page.locator('[data-piece]')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(pieceRow(page, 'Piece 1')).toHaveAttribute('aria-current', 'true');
  await expect(field(page, 'Width')).toHaveValue('24"');
  await page.keyboard.press('Escape');
  await expect(chosen(page)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('boards are grouped and named, and their joints shown alone', async ({ page }, info) => {
  const errors = watchErrors(page);
  await cabinets(page);
  await pieceRow(page, 'Piece 1').click({ modifiers: ['Shift'] });
  await expect(page.getByTestId('selection')).toContainText('2 pieces selected');
  await pieceRow(page, 'Piece 2').click();
  await boardRow(page, 'Piece 2 top').click();
  await pieceRow(page, 'Piece 1').click({ modifiers: ['Shift'] });
  // Piece 2 is not selected as a whole, so there is nothing to give Piece 1's sizes to.
  await expect(field(page, 'Width')).toHaveValue('24"');
  await expect(page.getByRole('button', { name: /^Apply/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Group into an assembly' }).click();
  await expect(page.getByLabel('Assembly name')).toBeFocused();
  await page.keyboard.type('Left case');
  const group = page.locator('[data-assembly="Left case"]');
  await expect(group.locator('.group')).toContainText('7 boards');
  await expect(group.locator('[data-board="Piece 2 top"]')).toHaveCount(1);
  await page.screenshot({ path: info.outputPath('grouped.png') });

  await page.getByRole('button', { name: 'Show its joints' }).click();
  await expect(jointRows(page, 'Piece 1')).toHaveCount(6);
  await expect(jointRows(page, 'Piece 2')).toHaveCount(0);
  await expect(page.locator('.dot')).toHaveCount(6);
  await lookFrom(page, '3D');
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('joints.png') });

  // A dot opens its joint; nothing selected shows every joint.
  await page.locator('[data-joint="Piece 1 top → Piece 1 left side"]').click();
  await page.getByRole('group', { name: 'Joint', exact: true }).getByRole('button', { name: 'Dovetail' }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('joint.png') });
  await allJoints(page);
  await expect(page.locator('.dot.joined')).toHaveCount(1);
  await page.getByRole('button', { name: 'Exploded view' }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('apart.png') });
  await page.getByRole('button', { name: 'Exploded view' }).click();
  const area = (await page.getByTestId('drawing').boundingBox())!;
  await page.mouse.click(area.x + area.width / 2, area.y + area.height - 10);
  await expect(page.locator('.dot')).toHaveCount(12);

  await page.reload();
  await page.locator('.group', { hasText: 'Left case' }).click();
  await page.getByRole('button', { name: 'Ungroup' }).click();
  await expect(group).toHaveCount(0);
  await expect(page.locator('[data-piece]')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('the middle button turns the view, also while joining', async ({ page }) => {
  await cabinets(page);
  for (const tool of ['Select', 'Joints'] as const) {
    await pickTool(page, tool);
    await lookFrom(page, 'Front (XZ)');
    const area = (await page.getByTestId('drawing').boundingBox())!;
    const [x, y] = [area.x + area.width / 2, area.y + area.height * 0.6];
    const before = await onDrawing(page, 0, 0);
    await page.mouse.move(x, y);
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(x + 150, y + 60, { steps: 5 });
    await page.mouse.up({ button: 'middle' });
    await expect(page.getByRole('button', { name: '3D' })).toHaveAttribute('aria-pressed', 'true');
    expect(await onDrawing(page, 0, 0)).not.toEqual(before);
  }
});

test('a back can slide in from below, past a notched bottom', async ({ page }, info) => {
  const errors = watchErrors(page);
  await drawBox(page, [0, 0], [24, 30], '12');
  await boardRow(page, 'Piece 1 back').click();
  await page.getByRole('button', { name: 'Slide in from below' }).click();
  await expect(page.getByLabel('How it goes in')).toHaveValue('below');
  await type(page, 'Groove depth', '3/8');
  await expect(page.getByLabel('How it goes in')).toHaveValue('below');
  await boardRow(page, 'Piece 1 left side').click();
  await expect(page.locator('aside')).toContainText(/open at end [AB]/);
  await page.getByRole('tab', { name: 'Plans' }).click();
  await expect(page.getByTestId('step').last()).toContainText('Slide in Piece 1 back');
  await expect(page.locator('.warning', { hasText: 'same place' })).toHaveCount(0);
  await expect(page.getByTestId('step').last().locator('img')).toHaveCount(1);
  await page.getByTestId('step').last().screenshot({ path: info.outputPath('slide.png') });

  await page.getByRole('tab', { name: 'Design' }).click();
  await boardRow(page, 'Piece 1 back').click();
  await page.getByLabel('How it goes in').selectOption('all');
  await expect(page.getByTestId('inset')).toContainText('all 4 boards');

  // A piece can still be dragged by any of its boards.
  await boardRow(page, 'Piece 1 top').click();
  await drag(page, [12, 20], [18, 20]);
  await expect(boardRow(page, 'Piece 1 top')).toHaveAttribute('aria-current', 'true');
  await page.getByRole('button', { name: 'Edit Piece 1' }).click();
  await page.locator('summary', { hasText: 'Position' }).click();
  await expect(field(page, 'From left')).toHaveValue('6"');
  expect(errors).toEqual([]);
});

test('a back is added to an assembly of separate pieces', async ({ page }, info) => {
  const errors = watchErrors(page);
  await drawBox(page, [0, 0], [0.75, 30], '12');
  await drawBox(page, [23.25, 0], [24, 30], '12');
  await drawBox(page, [0.75, 0], [23.25, 0.75], '12');
  await drawBox(page, [0.75, 29.25], [23.25, 30], '12');
  const add = page.getByRole('button', { name: 'Add back' });
  await expect(add).toHaveCount(0);
  for (const n of [1, 2, 3]) await pieceRow(page, `Piece ${n}`).click({ modifiers: ['Shift'] });
  await page.getByRole('button', { name: 'Group into an assembly' }).click();
  await page.keyboard.type('Case');
  await page.screenshot({ path: info.outputPath('open.png') });
  await add.click();
  await expect(page.locator('[data-assembly="Case"] .group')).toContainText('5 boards');
  await expect(add).toHaveCount(0);
  await expect(page.locator('aside h3').first()).toHaveText('Case back');
  await lookFrom(page, '3D');
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('back.png') });
  await page.getByRole('button', { name: 'Inset in a groove' }).click();
  await expect(page.getByTestId('inset')).toContainText('all 4 boards');
  await page.locator('.group', { hasText: 'Case' }).click();
  await expect(add).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the model is exploded, and its boards viewed one at a time', async ({ page }, info) => {
  const errors = watchErrors(page);
  await cabinets(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await lookFrom(page, '3D');
  const exploded = page.getByRole('button', { name: 'Exploded view' });
  await exploded.click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('exploded.png') });

  // A click finds the board where it is drawn, and dragging moves nothing.
  await lookFrom(page, 'Front (XZ)');
  // The left side of Piece 1 is 26.6 inches left of the middle, and so drawn 13.3 further out.
  await expect(page.locator('[data-shape]')).toHaveCount(0);
  const side = await onDrawing(page, 0.36 - 13.3, 15);
  await page.mouse.click(side.x, side.y);
  await expect(boardRow(page, 'Piece 1 left side')).toHaveAttribute('aria-current', 'true');
  await drag(page, [0.36 - 13.3, 15], [5, 20]);
  await exploded.click();
  await pieceRow(page, 'Piece 1').click();
  await page.locator('summary', { hasText: 'Position' }).click();
  await expect(field(page, 'From left')).toHaveValue('0"');

  // With nothing selected it starts at the first board.
  await page.keyboard.press('Escape');
  await expect(chosen(page)).toHaveCount(0);
  await rest(page, 'One at a time');
  const stepper = page.getByRole('group', { name: 'One at a time', exact: true });
  await expect(stepper).toContainText('Piece 1 left side (1 of 12)');
  await stepper.getByRole('button', { name: 'Next board' }).click();
  await expect(stepper).toContainText('Piece 1 right side (2 of 12)');
  await lookFrom(page, '3D');
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('alone.png') });
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(stepper).toContainText('Piece 2 back (12 of 12)');
  await pieceRow(page, 'Piece 2').click();
  await expect(stepper).toContainText('Piece 2: 6 boards');
  await exploded.click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: info.outputPath('piece.png') });
  await page.keyboard.press('ArrowRight');
  await expect(stepper).toContainText('Piece 2 left side (7 of 12)');
  // Drawing something new brings the real positions back.
  await page.getByRole('button', { name: 'Draw box' }).click();
  await expect(exploded).toHaveAttribute('aria-pressed', 'false');
  expect(errors).toEqual([]);
});
