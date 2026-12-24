import { DwgReader, type CadDocument } from '@node-projects/acad-ts';
import { flatten, type FlatDrawing } from './flatten';

/** Plain data only, so the worker can post it to the page. */
export interface Drawing extends FlatDrawing {
  entityCount: number;
  /** DWG $INSUNITS code. 0 means the file does not say which unit it uses. */
  unitsCode: number;
}

/** Every DWG starts with a 6-character version tag such as "AC1032". */
export function hasDwgSignature(buffer: ArrayBuffer): boolean {
  const tag = new TextDecoder('latin1').decode(buffer.slice(0, 6));
  return /^AC\d{4}$/.test(tag);
}

export function readDwg(buffer: ArrayBuffer): Drawing {
  if (!hasDwgSignature(buffer)) {
    throw new Error('This is not a DWG file.');
  }

  let doc: CadDocument;
  try {
    doc = DwgReader.readFromStream(buffer, () => { });
  } catch (cause) {
    throw new Error('The DWG looks damaged, or uses a version we cannot read.', { cause });
  }

  // Model space is the block that holds the drawing itself. Other blocks are
  // reusable symbols (a door, a sink) that model space places with INSERTs.
  const modelSpace = [...(doc.blockRecords ?? [])].find(
    (block) => block.name.toLowerCase() === '*model_space',
  );
  if (!modelSpace) throw new Error('The drawing has no model space.');

  return {
    ...flatten(modelSpace),
    entityCount: [...modelSpace.entities].length,
    unitsCode: Number(doc.header?.insUnits ?? 0),
  };
}