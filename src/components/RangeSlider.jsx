/* eslint-disable react/prop-types */
import React from 'react';

/**
 * Two thumbs over a sorted list of values. `value` is [min, max], or undefined when there is no limit.
 * onChange receives undefined once both thumbs are back at the ends.
 */
export default function RangeSlider({ label, stops, value, format, hiddenCount = 0, onChange }) {
    const last = stops.length - 1;
    const low = value ? Math.max(0, stops.findIndex(s => s >= value[0])) : 0;
    const high = value ? Math.max(low, stops.findLastIndex(s => s <= value[1])) : last;
    const move = (from, to) => onChange(from === 0 && to === last ? undefined : [stops[from], stops[to]]);
    const percent = (i) => `${(i / last) * 100}%`;
    const name = label.toLowerCase();

    return (
        <div role="group" aria-label={label} className="text-[10px] text-gray-400">
            <div className="flex justify-between gap-2">
                <span>{label}</span>
                <span className="font-mono text-gray-300">{format(stops[low])} – {format(stops[high])}</span>
            </div>
            <div className="relative h-5 mx-0.5">
                <div className="absolute inset-x-0 top-2 h-1 rounded-full bg-brand-border" />
                <div className="absolute top-2 h-1 rounded-full bg-brand-cyan" style={{ left: percent(low), right: `${100 - (high / last) * 100}%` }} />
                {/* Once both thumbs meet near the right end, only the lower one can still move, so it goes on top. */}
                <input type="range" min={0} max={last} value={low} aria-label={`Minimum ${name}`} aria-valuetext={format(stops[low])}
                    onChange={(e) => move(Math.min(Number(e.target.value), high), high)}
                    className="range-thumb" style={{ zIndex: low > last / 2 ? 2 : 1 }} />
                <input type="range" min={0} max={last} value={high} aria-label={`Maximum ${name}`} aria-valuetext={format(stops[high])}
                    onChange={(e) => move(low, Math.max(Number(e.target.value), low))}
                    className="range-thumb" style={{ zIndex: 1 }} />
            </div>
            {hiddenCount > 0 && <p className="text-gray-500">{hiddenCount} without this value hidden</p>}
        </div>
    );
}
