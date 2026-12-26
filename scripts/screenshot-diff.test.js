import { describe, expect, it } from 'vitest';
import { changedPixels } from './screenshot-diff.mjs';

const WIDTH = 4;
const image = (edits = {}) => {
    const data = new Uint8ClampedArray(WIDTH * 3 * 4).fill(100);
    for (const [pixel, value] of Object.entries(edits)) data[pixel * 4 + 1] = value;
    return data;
};
const all = [{ x: 0, y: 0, width: 4, height: 3 }];

describe('changedPixels', () => {
    it('finds no change between identical images', () => {
        expect(changedPixels(image(), image(), WIDTH, all)).toBe(0);
    });

    it('counts each changed pixel once and ignores small rendering differences', () => {
        expect(changedPixels(image(), image({ 0: 200, 5: 0, 6: 110 }), WIDTH, all)).toBe(2);
    });

    it('ignores changes outside the compared areas', () => {
        const areas = [{ x: 0, y: 1, width: 2, height: 2 }];
        // Pixel 1 is in the first row, pixel 7 in the last column, pixel 5 inside the area.
        expect(changedPixels(image(), image({ 1: 200, 7: 200 }), WIDTH, areas)).toBe(0);
        expect(changedPixels(image(), image({ 5: 200 }), WIDTH, areas)).toBe(1);
    });
});
