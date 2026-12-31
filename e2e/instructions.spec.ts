import { expect, test } from '@playwright/test';
import { allJoints, drag, drawBox, jointRows, pickTool } from './drawing';

test('a jointed table comes with illustrated assembly instructions', async ({ page }, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.setViewportSize({ width: 1400, height: 850 });
  await page.goto('/');
  await drawBox(page, [0, 0], [40, 28]);
  await page.getByLabel('Build as').selectOption('table');

  await pickTool(page, 'Joints');
  await jointRows(page, /front apron.*→ .*front left leg/).click();
  await page.getByRole('group', { name: 'Joint' }).getByRole('button', { name: 'Mortise and tenon' }).click();
  await page.getByRole('button', { name: 'Copy to all 8 matching joints' }).click();
  await allJoints(page);
  await expect(jointRows(page, 'Mortise and tenon')).toHaveCount(8);

  await page.getByRole('tab', { name: 'Plans' }).click();
  const steps = page.getByTestId('step');
  await expect(steps).toHaveCount(4);
  await expect(steps.locator('img')).toHaveCount(4);
  await expect(steps.last()).toContainText('top to');
  await page.setViewportSize({ width: 1400, height: 3200 });
  await page.getByTestId('instructions').screenshot({ path: info.outputPath('instructions.png') });
  await page.locator('.plans > table').first().screenshot({ path: info.outputPath('cutlist.png') });
  expect(errors).toEqual([]);
});

test('dragging a piece sideways leaves its typed height alone', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 850 });
  await page.goto('/');
  await drawBox(page, [0, 0], [20, 20]);
  await page.locator('summary', { hasText: 'Position' }).click();
  const above = page.getByLabel('Above floor');
  await above.fill('10-3/32');
  await above.press('Enter');
  const before = await page.getByLabel('From left').inputValue();
  await drag(page, [10, 15], [17, 15]);
  await expect(page.getByLabel('From left')).not.toHaveValue(before);
  await expect(above).toHaveValue('10-3/32"');
});
