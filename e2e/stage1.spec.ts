import { expect, test } from '@playwright/test';

test('a mitered 2x4 and a plywood panel survive reload and file reopen', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('dialog', (d) => d.accept());
  await page.goto('/');

  const openParts = () => page.getByRole('tab', { name: 'Parts' }).click();
  await openParts();

  await page.getByRole('button', { name: 'Add part' }).click();
  const length = page.getByLabel('Length (long point)');
  await length.fill(`2' 6"`);
  await length.press('Enter');
  const miter = page.getByRole('group', { name: 'End A' }).getByLabel('Miter °');
  await miter.fill('45');
  await miter.press('Enter');

  await page.getByLabel('Stock', { exact: true }).selectOption('3/4 plywood');
  await page.getByRole('button', { name: 'Add part' }).click();
  await expect(page.locator('canvas')).toBeVisible();

  const summary = page.getByTestId('summary');
  const verify = async () => {
    await expect(page.locator('nav li')).toHaveCount(2);
    await page.getByRole('button', { name: /Part 1/ }).click();
    await expect(length).toHaveValue('30"');
    await expect(miter).toHaveValue('45');
    await expect(summary).toContainText('26-1/2"');
    await page.getByRole('button', { name: /Part 2/ }).click();
    await expect(summary).toContainText('23/32" × 12"');
  };

  await verify();
  await page.reload();
  await openParts();
  await verify();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save file' }).click();
  const path = await (await download).path();
  await page.getByRole('button', { name: 'New' }).click();
  await expect(page.locator('nav li')).toHaveCount(0);
  await page.getByTestId('open-file').setInputFiles(path);
  await verify();

  expect(errors).toEqual([]);
});
