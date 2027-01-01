import { expect, test, type Page } from '@playwright/test';
import { drag, dragTo, drawBox, field, jointRows, lookFrom, onDrawing, pickTool, pieceRow, type, watchErrors } from './drawing';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 850 });
  await page.goto('/');
});

const picked = (page: Page) => page.locator('nav button[aria-current="true"]');

test('the view cube turns the view and looks from its faces and corners', async ({ page }, info) => {
  const errors = watchErrors(page);
  await drawBox(page, [0, 0], [24, 30], '12');
  const cube = page.getByRole('group', { name: 'View cube' });
  const face = (name: string) => cube.getByRole('button', { name });
  const pressed = page.getByRole('group', { name: 'View', exact: true }).locator('[aria-pressed="true"]');
  const shape = page.locator('[data-shape="Piece 1"]');

  // Square on, only the front shows; a corner leads back to 3D.
  await expect(face('Look straight down')).toHaveCount(0);
  await face('Look from the front right corner').click();
  await expect(pressed).toHaveText('3D');
  await expect(face('Look straight down')).toBeVisible();
  await page.screenshot({ path: info.outputPath('cube.png') });

  // Dragging turns, and is not also a click on the face.
  const before = await shape.getAttribute('d');
  const box = (await face('Look square on from the front').boundingBox())!;
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await dragTo(page, from, { x: from.x - 60, y: from.y + 20 });
  await expect(pressed).toHaveText('3D');
  expect(await shape.getAttribute('d')).not.toBe(before);

  await face('Look straight down').click();
  await expect(pressed).toHaveText('Top (XY)');
  await face('Look from the back left corner').click();
  await face('Look from the back').first().click();
  await expect(pressed).toHaveText('3D');
  await expect(face('Look square on from the front')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('back.png') });

  // A face works from the keyboard, and none of this changed the selection.
  await face('Look from the back right corner').press('Enter');
  await face('Look square on from the right').press('Enter');
  await expect(pressed).toHaveText('Side (YZ)');
  await expect(picked(page)).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('a drawn piece has no depth until it is typed', async ({ page }) => {
  const errors = watchErrors(page);
  await lookFrom(page, 'Front (XZ)');
  await page.getByRole('button', { name: 'Draw box' }).click();
  await drag(page, [0, 0], [24, 30]);
  await expect(field(page, 'Depth')).toHaveValue('');
  await expect(field(page, 'Depth')).toBeFocused();
  await expect(page.getByTestId('boards').locator('li')).toHaveCount(0);
  await expect(page.locator('aside')).toContainText('Type a depth');
  await page.keyboard.type('12');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('boards').locator('li')).not.toHaveCount(0);
  await page.reload();
  await pieceRow(page, 'Piece 1').click();
  await expect(field(page, 'Depth')).toHaveValue('12"');
  expect(errors).toEqual([]);
});

test('dragging selects several pieces, which share a size and move together', async ({ page }, info) => {
  const errors = watchErrors(page);
  await drawBox(page, [0, 0], [10, 20], '12');
  await drawBox(page, [20, 0], [30, 24], '10');
  await drawBox(page, [40, 0], [50, 30], '8');
  await expect(picked(page)).toHaveCount(1);

  // Dragging over empty space selects, and never draws.
  await drag(page, [-4, 34], [32, 10]);
  await expect(page.locator('[data-piece]')).toHaveCount(3);
  await expect(page.getByTestId('selection')).toContainText('2 pieces selected');
  const third = await onDrawing(page, 45, 15);
  await page.keyboard.down('Shift');
  await page.mouse.click(third.x, third.y);
  await page.keyboard.up('Shift');
  await expect(picked(page)).toHaveCount(3);

  await type(page, 'Height', '22');
  await page.getByRole('button', { name: 'Apply height to all 3' }).click();
  await page.getByRole('button', { name: 'Apply depth to all 3' }).click();
  await page.screenshot({ path: info.outputPath('selection.png') });
  for (const name of ['Piece 1', 'Piece 2', 'Piece 3']) {
    await page.getByLabel('Showing the sizes of').selectOption({ label: name });
    await expect(field(page, 'Height')).toHaveValue('22"');
    await expect(field(page, 'Depth')).toHaveValue('8"');
  }

  // Dragging one of them moves all three; a single undo puts them back.
  await drag(page, [45, 15], [51, 15]);
  await expect(picked(page)).toHaveCount(3);
  await page.locator('summary', { hasText: 'Position' }).click();
  const left = async (name: string) => {
    await page.getByLabel('Showing the sizes of').selectOption({ label: name });
    if (!(await field(page, 'From left').isVisible())) await page.locator('summary', { hasText: 'Position' }).click();
    return field(page, 'From left').inputValue();
  };
  expect([await left('Piece 1'), await left('Piece 2'), await left('Piece 3')]).toEqual(['6"', '26"', '46"']);
  await page.getByRole('button', { name: 'Undo' }).click();
  expect([await left('Piece 1'), await left('Piece 3')]).toEqual(['0"', '40"']);
  expect(errors).toEqual([]);
});

test('the 3D view turns, moves and resizes pieces, and draws on the floor', async ({ page }, info) => {
  const errors = watchErrors(page);
  await page.getByRole('button', { name: 'Add a box' }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('3d.png') });

  const pull = async (selector: string, dx: number, dy: number) => {
    const box = (await page.locator(selector).boundingBox())!;
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await dragTo(page, from, { x: from.x + dx, y: from.y + dy });
  };
  await page.locator('summary', { hasText: 'Position' }).click();
  await pull('[data-arrow="z"]', 0, -60);
  await expect(field(page, 'Above floor')).not.toHaveValue('0"');
  await expect(field(page, 'From left')).toHaveValue('0"');
  await pull('[data-face="z"]', 0, -60);
  await expect(field(page, 'Height')).not.toHaveValue('30"');
  await expect(field(page, 'Width')).toHaveValue('36"');

  // Turning by hand leaves a square-on view.
  await lookFrom(page, 'Front (XZ)');
  await expect(page.getByRole('button', { name: 'Front (XZ)' })).toHaveAttribute('aria-pressed', 'true');
  const area = (await page.getByTestId('drawing').boundingBox())!;
  await page.mouse.move(area.x + 300, area.y + 600);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(area.x + 400, area.y + 700, { steps: 5 });
  await page.mouse.up({ button: 'right' });
  await expect(page.getByRole('button', { name: '3D' })).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('turned.png') });

  await page.getByRole('button', { name: 'Draw cylinder' }).click();
  await dragTo(page, { x: area.x + 200, y: area.y + 640 }, { x: area.x + 300, y: area.y + 660 });
  await expect(field(page, 'Diameter')).not.toHaveValue('');
  await expect(field(page, 'Length')).toBeFocused();
  await type(page, 'Diameter', '2');
  await type(page, 'Length', '28');
  await expect(page.getByTestId('boards')).toContainText('1 × 4x4, 28" × 2"');
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('cylinder.png') });
  expect(errors).toEqual([]);
});

test('pieces drawn close together can be joined, and a back can be inset', async ({ page }, info) => {
  const errors = watchErrors(page);
  // Sides drawn 3/4" with a shelf that stops 1/8" short, as when drawing by hand.
  const piece = async (from: [number, number], to: [number, number], depth: string, changes: Record<string, string> = {}) => {
    await drawBox(page, from, to, depth);
    for (const [name, value] of Object.entries(changes)) await type(page, name, value);
  };
  await piece([0, 0], [1, 30], '10', { Width: '3/4' });
  await piece([1, 0], [25, 1], '10', { Height: '3/4', Width: '24-1/8' });
  await piece([25, 0], [26, 30], '10', { Width: '3/4' });
  await piece([1, 28], [25, 29], '10', { Height: '3/4', Width: '24' });
  // A back across the lot.
  await piece([0, 0], [25.75, 30], '1/4');
  await page.locator('summary', { hasText: 'Position' }).click();
  await type(page, 'From front', '10');

  await lookFrom(page, 'Front (XZ)');
  await page.keyboard.press('Escape');
  await pickTool(page, 'Joints');
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('close.png') });
  await expect(jointRows(page, /Piece [24] → Piece [13]/)).toHaveCount(4);

  // Clicking the back itself, from behind.
  await lookFrom(page, 'Front (XZ)');
  const spot = await onDrawing(page, 15, 12);
  await page.mouse.click(spot.x, spot.y);
  await expect(pieceRow(page, 'Piece 5')).toHaveAttribute('aria-current', 'true');
  await page.getByRole('button', { name: 'Inset in a groove' }).click();
  await expect(page.getByTestId('inset')).toContainText('all 4 boards');
  await lookFrom(page, 'Top (XY)');
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('inset.png') });
  await page.getByRole('tab', { name: 'Plans' }).click();
  await expect(page.getByTestId('cut-list').locator('tr', { hasText: 'Groove' })).not.toHaveCount(0);
  await expect(page.locator('.warning', { hasText: 'same place' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByTestId('cut-list')).not.toContainText('Groove');
  expect(errors).toEqual([]);
});

test('the wood stays inside its outline after a duplicate is moved', async ({ page }) => {
  await drawBox(page, [0, 0], [16, 20], '12');
  await page.getByRole('button', { name: 'Duplicate' }).click();
  await drag(page, [30, 6], [33, 14]);
  await page.locator('summary', { hasText: 'Position' }).click();
  await expect(field(page, 'From left')).toHaveValue('25"');
  // Opening the tab afresh draws everything from the saved positions.
  const picture = async () => {
    await page.waitForTimeout(500);
    return (await page.locator('.viewport').screenshot()).toString('base64');
  };
  const dropped = await picture();
  await page.getByRole('tab', { name: 'Plans' }).click();
  await page.getByRole('tab', { name: 'Design' }).click();
  const different = await page.evaluate(
    async (pictures: string[]) => {
      const [a, b] = await Promise.all(
        pictures.map(async (data) => {
          const image = new Image();
          image.src = `data:image/png;base64,${data}`;
          await image.decode();
          const context = new OffscreenCanvas(image.width, image.height).getContext('2d')!;
          context.drawImage(image, 0, 0);
          return context.getImageData(0, 0, image.width, image.height).data;
        }),
      );
      // Ignores rounding too small to see.
      return [...a].filter((value, i) => Math.abs(value - b[i]) > 16).length;
    },
    [dropped, await picture()],
  );
  expect(different).toBeLessThan(200);
});
