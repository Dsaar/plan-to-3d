import { OpenButton } from './OpenButton';

interface Props {
	busy: boolean;
	onFile: (file: File) => void;
}

/** What fills the page until there is a plan to show. */
export function Start({ busy, onFile }: Props) {
	return (
		<main className="start">
			<div role="status">
				{busy ? <h2>Reading the drawing…</h2> : (
					<>
						<h2>Turn a floor plan into a 3D apartment</h2>
						<ol>
							<li>Open a DWG floor plan. It is read in this browser and never uploaded.</li>
							<li>Check the rooms, the sizes and the warnings, and change the plan in 2D.</li>
							<li>See the same plan in 3D: from outside, from above, or standing in a room.</li>
						</ol>
						<OpenButton onFile={onFile}>Open a DWG floor plan</OpenButton>
					</>
				)}
			</div>
		</main>
	);
}