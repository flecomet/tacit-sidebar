/**
 * Counts the pixels of two RGBA images that differ inside the given rectangles.
 * It also runs in a browser page from its source text, so it uses nothing outside itself.
 */
export function changedPixels(before, after, width, areas) {
    // Rendering can move a channel slightly without any visible change.
    const tolerance = 16;
    let changed = 0;
    for (const area of areas) {
        for (let y = area.y; y < area.y + area.height; y++) {
            for (let x = area.x; x < area.x + area.width; x++) {
                const start = (y * width + x) * 4;
                if ([0, 1, 2].some(channel => Math.abs(before[start + channel] - after[start + channel]) > tolerance)) changed++;
            }
        }
    }
    return changed;
}
