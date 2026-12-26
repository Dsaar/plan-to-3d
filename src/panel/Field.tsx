import { useEffect, useState } from 'react';

interface Props {
	label: string;
	value: string;
	unit?: string;
	/** Called on Enter, or when the user leaves the field. Not on every key, or typing "30" would first make a wall 3 cm thick. */
	onCommit: (value: string) => void;
}

export function Field({ label, value, unit, onCommit }: Props) {
	const [text, setText] = useState(value);
	// Follow the plan when it changes in another way, such as a drag or undo.
	useEffect(() => setText(value), [value]);

	function commit() {
		if (text.trim() !== value) onCommit(text.trim());
		// If the edit is refused the value stays the same, so show that again.
		setText(value);
	}

	return (
		<label className="field">
			{label}
			<span>
				<input
					value={text}
					inputMode={unit ? 'decimal' : 'text'}
					dir="auto"
					onChange={(event) => setText(event.target.value)}
					onBlur={commit}
					onKeyDown={(event) => {
						if (event.key === 'Enter') commit();
						if (event.key === 'Escape') setText(value);
					}}
				/>
				{unit && ` ${unit}`}
			</span>
		</label>
	);
}