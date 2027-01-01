"""Cuts the photographs out like stickers and lifts the glass off. Usage: python finish.py <renders> <assets>"""
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import binary_opening, distance_transform_edt

src, out = sys.argv[1:3]
SIZE = 432    # three pixels for every one on the page
RIM = 20


def load(name):
    return np.asarray(Image.open(f'{src}/{name}.png').convert('RGBA').resize((SIZE, SIZE), Image.LANCZOS)).astype(float) / 255


def save(pixels, name, quality=90):
    Image.fromarray((np.clip(pixels, 0, 1) * 255 + 0.5).astype('uint8')).save(f'{out}/{name}.webp', quality=quality, method=6)


def sticker(a):
    alpha = a[..., 3:]
    around = distance_transform_edt(alpha[..., 0] < 0.5)
    rim = np.clip(RIM + 0.5 - around, 0, 1)[..., None]
    return np.concatenate([a[..., :3] * alpha + (1 - alpha), np.maximum(alpha, rim)], axis=2)


def glass(name):
    with_it, without = load(f'{name}-glass'), load(f'{name}-base')
    shine = ((with_it - without)[..., :3] / np.maximum(1 - without[..., :3], 0.08)).mean(axis=2)
    shine = np.where(shine < 0.02, 0, shine) * (without[..., 3] > 0.99)
    return np.dstack([np.ones((SIZE, SIZE, 3)), np.clip(shine, 0, 0.85)])


save(sticker(load('meter-base')), 'meter')
save(glass('meter'), 'meter-glass')
for kind in ('tornado', 'tsunami'):
    for face in ('minutes', 'hours'):
        save(sticker(load(f'timer-{kind}-{face}-base')), f'timer-{kind}-{face}')
save(glass('timer-tornado-minutes'), 'timer-glass')

turns = [load(f'knob-{i:02}-base') for i in range(15)]
save(sticker(turns[0]), 'knob')
# only the grip moves, so only that part needs a picture for every turn
moved = binary_opening(np.stack(turns).std(axis=0).max(axis=2) > 0.03, iterations=2)
rows, cols = np.where(moved)
side = (max(np.ptp(rows), np.ptp(cols)) + 13) // 2 * 2
top, left = (rows.min() + rows.max() - side) // 2, (cols.min() + cols.max() - side) // 2
save(np.concatenate([t[top:top + side, left:left + side, :3] for t in turns]), 'knob-cap', 86)
print('CAP', {k: round(float(v) / SIZE * 2.9 - o, 4) for k, v, o in (('x', left, 1.45), ('y', top, 1.45), ('size', side, 0))})
