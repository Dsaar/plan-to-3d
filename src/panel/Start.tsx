import { Icon } from './Icon';
import { OpenButton } from './OpenButton';

interface Props {
	/** The name of the file that is being read. Null = waiting for one. */
	reading: string | null;
	/** A file is being held over the page. */
	isOver: boolean;
	onFile: (file: File) => void;
}

/** What fills the page until there is a plan to show. */
export function Start({ reading, isOver, onFile }: Props) {
	return (
		<main className="start">
			<div>
				<h2>Turn a floor plan into a 3D apartment</h2>
				<p>Open a DWG, check the plan in 2D, and look around in 3D.</p>
				<div className={isOver ? 'drop over' : 'drop'} role="status">
					<Icon name="file" size={52} />
					{reading !== null ? (
						<>
							<h3>Reading <bdi>{reading}</bdi></h3>
							{/* Without a value it only says "busy". The reader does not tell how far it is, so neither do we. */}
							<progress aria-label="Reading the drawing" />
							<p>Looking for the walls, doors, windows and rooms. A large drawing takes a few seconds longer.</p>
						</>
					) : (
						<>
							<h3 className="for-mouse">{isOver ? 'Let go to read this file' : 'Drop a DWG floor plan here'}</h3>
							<OpenButton onFile={onFile}>Choose a file</OpenButton>
							<p>The file is read in this browser and never uploaded.</p>
						</>
					)}
				</div>
				<ol>
					<li><b>Check</b> See the rooms, the sizes and what we were unsure about.</li>
					<li><b>Change</b> Move walls, and add doors and windows. The 3D follows.</li>
					<li><b>Look around</b> From outside, from above, or standing in a room.</li>
				</ol>
			</div>
		</main>
	);
}
