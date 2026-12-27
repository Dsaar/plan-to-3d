import { useMemo } from 'react';
import type { ReadReport } from '../dwg/worker';
import type { Stroke } from '../dwg/flatten';
import type { Choices, Plan } from '../plan/recognise';
import { UNITS } from '../plan/units';

/** The drawing as it was read. Not kept after a refresh, because the DWG itself is never saved. */
export interface ReadDrawing {
	file: File;
	choices: Choices;
	plan: Plan;
	report: ReadReport;
	ms: number;
}

/** What the 2D plan shows besides the plan itself. */
export interface Shown {
	lines: boolean;
	dimensions: boolean;
	/** The layer that is highlighted. */
	layer: string | null;
}

interface Props {
	drawing: ReadDrawing | null;
	shown: Shown;
	onShown: (shown: Shown) => void;
	/** Reads the same file again with another unit or another drawing. */
	onChoices: (change: Choices) => void;
}

/** The settings of the drawing: how it was read, and what the plan shows of it. */
export function Drawing({ drawing, shown, onShown, onChoices }: Props) {
	return (
		<>
			{drawing ? <Corrections plan={drawing.plan} onChange={onChoices} /> : (
				<p>This is the plan from your last visit. The DWG itself is not kept, so open it again to see the original lines.</p>
			)}
			<label className="check">
				<input type="checkbox" checked={shown.dimensions} onChange={(event) => onShown({ ...shown, dimensions: event.target.checked })} />
				Show dimensions, in cm
			</label>
			{drawing && (
				<>
					<label className="check">
						<input type="checkbox" checked={shown.lines} onChange={(event) => onShown({ ...shown, lines: event.target.checked })} />
						Show the original drawing
					</label>
					<Layers strokes={drawing.plan.strokes} selected={shown.layer} onSelect={(layer) => onShown({ ...shown, layer })} />
					<p className="hint">
						{drawing.report.entityCount.toLocaleString()} entities, {drawing.plan.strokes.length.toLocaleString()} lines
						and curves, read in {drawing.ms} ms.
					</p>
				</>
			)}
		</>
	);
}

/** The two decisions that everything else depends on, so the user can overrule them. The warnings link to them by id. */
function Corrections({ plan, onChange }: { plan: Plan; onChange: (change: Choices) => void }) {
	return (
		<>
			<label className="choice">
				Drawing unit
				<select id="unit" value={plan.unit.code} onChange={(event) => onChange({ unitCode: Number(event.target.value), sheet: undefined })}>
					{UNITS.map(({ code, name }) => <option key={code} value={code}>{name}</option>)}
				</select>
			</label>
			{plan.sheets.length > 1 && (
				<label className="choice">
					Drawing to use
					<select id="sheet" value={plan.sheet} onChange={(event) => onChange({ sheet: Number(event.target.value) })}>
						{plan.sheets.map(({ bounds, doors, crossedOut }, i) => (
							<option key={i} value={i}>
								{i + 1}: {metres(bounds.maxX - bounds.minX)} × {metres(bounds.maxY - bounds.minY)} m, {doors} doors
								{crossedOut ? ', crossed out' : ''}
							</option>
						))}
					</select>
				</label>
			)}
		</>
	);
}

function metres(cm: number): string {
	return (cm / 100).toFixed(0);
}

interface LayersProps {
	strokes: Stroke[];
	selected: string | null;
	onSelect: (layer: string | null) => void;
}

function Layers({ strokes, selected, onSelect }: LayersProps) {
	const layers = useMemo(() => {
		const counts = new Map<string, number>();
		for (const { layer } of strokes) counts.set(layer, (counts.get(layer) ?? 0) + 1);
		return [...counts].sort((a, b) => b[1] - a[1]);
	}, [strokes]);

	return (
		<details>
			<summary>Layers in the file ({layers.length})</summary>
			<p>Click a layer to highlight it.</p>
			<ul className="list">
				{layers.map(([name, count]) => (
					<li key={name}>
						<button type="button" aria-pressed={name === selected} onClick={() => onSelect(name === selected ? null : name)}>
							<bdi>{name}</bdi> <span>{count}</span>
						</button>
					</li>
				))}
			</ul>
		</details>
	);
}