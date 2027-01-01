import { expect, test } from '@playwright/test';
import { allJoints, boardRow, drag, dragTo, drawBox, jointRows, lookFrom, onDrawing, pickTool, pieceRow, watchErrors } from './drawing';

test('joinery is set up, copied round a box and carried into the plans', async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1400, height: 850 });
  await page.goto('/');
  await drawBox(page, [0, 0], [24, 30]);
  await page.getByLabel('Build as').selectOption('cabinet');
  await page.getByLabel('Shelves').fill('1');
  await page.getByLabel('Material').selectOption('lumber');

  await pickTool(page, 'Joints');
  const joint = (name: RegExp) => jointRows(page, name);
  await joint(/top.*→ .*left side/).click();
  const types = page.getByRole('group', { name: 'Joint' });
  await types.getByRole('button', { name: 'Rabbet' }).click();
  await page.getByRole('button', { name: 'Do the same at the other end of Piece 1 top' }).click();
  await allJoints(page);
  await expect(jointRows(page, 'Rabbet')).toHaveCount(2);
  await joint(/top.*→ .*left side/).click();

  await types.getByRole('button', { name: 'Box joint' }).click();
  await page.getByRole('button', { name: 'Copy to all 4 corners' }).click();
  await expect(page.locator('aside')).toContainText('box-joint fingers');
  await allJoints(page);
  await expect(jointRows(page, 'Box joint')).toHaveCount(4);

  await joint(/shelf.*→ .*left side/).click();
  await types.getByRole('button', { name: 'Mortise and tenon' }).click();
  await expect(page.locator('.joint-notes')).toContainText('tenon');
  await expect(page.locator('.joint-notes')).toContainText('Mortise');
  await page.getByRole('button', { name: /Do the same at the other end of .*shelf/ }).click();

  await page.getByRole('button', { name: 'Exploded view' }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('joinery.png') });
  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'One at a time' }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('joint.png') });

  await page.getByRole('tab', { name: 'Plans' }).click();
  await expect(page.getByTestId('cut-list')).toContainText('box-joint');
  await expect(page.getByTestId('cut-list')).toContainText('tenon');
  await page.screenshot({ path: info.outputPath('joinery-plans.png'), fullPage: true });

  // Joints follow the drawing when it is resized.
  await page.getByRole('tab', { name: 'Design' }).click();
  await pickTool(page, 'Select');
  await pieceRow(page, 'Piece 1').click();
  await page.getByLabel('Width', { exact: true }).fill('36');
  await page.getByLabel('Width', { exact: true }).press('Enter');
  await pickTool(page, 'Joints');
  await expect(jointRows(page, 'Mortise and tenon')).toHaveCount(2);
  await expect(page.locator('.warning')).toHaveCount(0);

  await page.reload();
  await pickTool(page, 'Joints');
  await expect(jointRows(page, 'Mortise and tenon')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('the drawing zooms, keeps guides and shows parts made elsewhere', async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1400, height: 850 });
  await page.goto('/');
  await lookFrom(page, 'Front (XZ)');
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
  await dragTo(page, { x: area.x + 8, y: at12.y }, at12);
  await expect(page.locator('[data-guide=\'12"\']')).toHaveCount(1);

  // Drawing near it snaps to it.
  await page.getByRole('button', { name: 'Draw box' }).click();
  await drag(page, [30, 0], [12.3, 20]);
  const left = page.getByLabel('From left');
  await page.locator('summary', { hasText: 'Position' }).click();
  await expect(left).toHaveValue('12"');

  // A second shape lines up with the first while it is drawn.
  await page.getByRole('button', { name: 'Draw box' }).click();
  await drag(page, [36, 30], [44, 19.8], false);
  await expect(page.locator('.smart')).not.toHaveCount(0);
  await page.screenshot({ path: info.outputPath('guides.png') });
  await page.mouse.up();
  await expect(page.getByLabel('Height', { exact: true })).toHaveValue('10"');

  // Dragging the guide back to the ruler removes it, and undo restores it.
  await dragTo(page, await onDrawing(page, 12, 30), { x: area.x + 8, y: at12.y });
  await expect(page.locator('[data-guide]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('[data-guide]')).toHaveCount(1);

  await page.getByRole('button', { name: 'Add part' }).click();
  await expect(page.locator('.loose')).toHaveCount(1);
  await page.waitForTimeout(1000);
  await page.screenshot({ path: info.outputPath('loose.png') });
  expect(errors).toEqual([]);
});

test('corner joints stay when the back slides in from below', async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await drawBox(page, [0, 0], [24, 30], '12');
  await pickTool(page, 'Joints');
  await jointRows(page, /top.*→ .*left side/).click();
  await page.getByRole('group', { name: 'Joint' }).getByRole('button', { name: 'Dovetail' }).click();
  await page.getByRole('button', { name: 'Copy to all 4 corners' }).click();
  await pickTool(page, 'Select');

  const warnings = page.locator('.warning', { hasText: 'no longer fits' });
  await boardRow(page, 'Piece 1 back').click();
  await page.getByRole('button', { name: 'Slide in from below' }).click();
  await expect(page.getByLabel('How it goes in')).toHaveValue('below');
  await expect(warnings).toHaveCount(0);
  await boardRow(page, 'Piece 1 left side').click();
  await expect(page.locator('aside')).toContainText(/tails, .* deep, stopping 1\/2" short of the (near|far) edge/);
  await page.screenshot({ path: info.outputPath('slid.png') });

  await pieceRow(page, 'Piece 1').click();
  await pickTool(page, 'Joints');
  await expect(jointRows(page, 'Dovetail')).toHaveCount(4);
  await pickTool(page, 'Select');
  await boardRow(page, 'Piece 1 back').click();
  await page.getByLabel('How it goes in').selectOption('all');
  await expect(warnings).toHaveCount(0);
  await page.getByRole('button', { name: 'Take out of the groove' }).click();
  await expect(warnings).toHaveCount(0);
  await pieceRow(page, 'Piece 1').click();
  await pickTool(page, 'Joints');
  await expect(jointRows(page, 'Dovetail')).toHaveCount(4);
  expect(errors).toEqual([]);
});

test('cutting diagrams show the pieces with their finished cuts', async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto('/');
  await drawBox(page, [0, 0], [24, 30], '12');
  const diagrams = page.locator('.diagrams', { hasText: '3/4 plywood' });
  for (const type of ['Dovetail', 'Box joint', 'Rabbet', 'Miter', 'Dowels']) {
    await pieceRow(page, 'Piece 1').click();
    await pickTool(page, 'Joints');
    await jointRows(page, /top.*→ .*left side/).click();
    await page.getByRole('group', { name: 'Joint' }).getByRole('button', { name: type }).click();
    await page.getByRole('button', { name: 'Copy to all 4 corners' }).click();
    await pickTool(page, 'Select');
    if (type === 'Dovetail') {
      await boardRow(page, 'Piece 1 back').click();
      await page.getByRole('button', { name: 'Slide in from below' }).click();
    }
    await page.getByRole('tab', { name: 'Plans' }).click();
    await expect(diagrams.locator('.finished')).toHaveCount(5);
    // The groove for the back is always there to see in the sides.
    await expect(diagrams.locator('.recessed:not([d=""])')).not.toHaveCount(0);
    await diagrams.screenshot({ path: info.outputPath(`${type}.png`) });
    await page.getByRole('tab', { name: 'Design' }).click();
  }
  expect(errors).toEqual([]);
});
