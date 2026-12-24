import { DwgReader, type CadDocument } from '@node-projects/acad-ts';

/** What stage 1 reports about a drawing. Plain data, so a worker can post it. */
export interface DrawingSummary {
  entityCount: number;
  /** DWG $INSUNITS code. 0 means the file does not say which unit it uses. */
  unitsCode: number;
  layers: { name: string; count: number }[];
  types: { name: string; count: number }[];
  readerNotes: number;
}

/** Every DWG starts with a 6-character version tag such as "AC1032". */
export function hasDwgSignature(buffer: ArrayBuffer): boolean {
  const tag = new TextDecoder('latin1').decode(buffer.slice(0, 6));
  return /^AC\d{4}$/.test(tag);
}

export function summariseDwg(buffer: ArrayBuffer): DrawingSummary {
  if (!hasDwgSignature(buffer)) {
    throw new Error('This is not a DWG file.');
  }

  // The reader reports what it skipped through this callback. We count the
  // notes now and will show the important ones in the warnings panel later.
  let readerNotes = 0;
  let doc: CadDocument;
  try {
    doc = DwgReader.readFromStream(buffer, () => {
      readerNotes++;
    });
  } catch (cause) {
    throw new Error('The DWG looks damaged, or uses a version we cannot read.', { cause });
  }

  // Model space is the block that holds the drawing itself. Other blocks are
  // reusable symbols (a door, a sink) that model space places with INSERTs.
  const modelSpace = [...(doc.blockRecords ?? [])].find(
    (block) => block.name.toLowerCase() === '*model_space',
  );
  if (!modelSpace) throw new Error('The drawing has no model space.');

  const byLayer = new Map<string, number>();
  const byType = new Map<string, number>();
  let entityCount = 0;
  for (const entity of modelSpace.entities) {
    entityCount++;
    bump(byLayer, entity.layer?.name ?? '(none)');
    bump(byType, entity.objectName);
  }

  return {
    entityCount,
    unitsCode: Number(doc.header?.insUnits ?? 0),
    layers: ranked(byLayer),
    types: ranked(byType),
    readerNotes,
  };
}

function bump(counts: Map<string, number>, key: string) {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

function ranked(counts: Map<string, number>) {
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);
}
