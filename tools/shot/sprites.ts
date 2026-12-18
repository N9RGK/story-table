// A sheet of sprites for checking art by eye: baby dragons (all frames), and heroes riding brooms and carpets.
import * as hd from '../../src/gfx/hd';
const cv = document.createElement('canvas'); cv.width = 1600; cv.height = 900; document.body.append(cv);
const g = cv.getContext('2d')!;
g.fillStyle = '#9fd6f7'; g.fillRect(0, 0, 1600, 900);
const put = (c: { cv: HTMLCanvasElement; ax: number; ay: number }, x: number, y: number) => g.drawImage(c.cv, x - c.ax, y - c.ay);
const S = 150;
(['red', 'green', 'yellow', 'purple'] as const).forEach((col, i) => put(hd.babyDragon(col, S, i), 160 + i * 300, 300));
put(hd.mount('broom', S, 1), 300, 720); put(hd.hero({ cls: 'wizard', color: 'purple', kind: 'elf', gear: {} }, S, 0), 300, 700);
put(hd.mount('carpet', S, 2), 800, 720); put(hd.hero({ cls: 'ranger', color: 'green', kind: 'halfling', gear: {} }, S, 0), 800, 700);
put(hd.mount('broom', S, 3), 1300, 720);
(window as any).ready = true;
