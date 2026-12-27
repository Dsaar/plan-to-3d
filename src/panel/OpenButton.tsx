import { TOUCH, useMedia } from './useMedia';

interface Props {
	children: string;
	onFile: (file: File) => void;
}

/** A button that opens a DWG. The browser's own file field is still inside it, so the keyboard works too. */
export function OpenButton({ children, onFile }: Props) {
	const isTouch = useMedia(TOUCH);
	return (
		<label className="button primary">
			{children}
			<input
				type="file"
				// A phone may not know this type, and would then not let you choose the file. We check the content anyway.
				accept={isTouch ? undefined : '.dwg'}
				className="unseen"
				// Forget the last choice first, or choosing the same file again would not be noticed.
				onClick={(event) => { event.currentTarget.value = ''; }}
				onChange={(event) => {
					const file = event.target.files?.[0];
					if (file) onFile(file);
				}}
			/>
		</label>
	);
}
