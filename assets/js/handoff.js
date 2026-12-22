// One piece of text on its way from one place to a tool. Kept in memory only, and dropped after it is delivered.
let pending = null;
export const set = (toolId, { text, field, run }) => { pending = { toolId, text, field, run }; };
/** The text waiting for `toolId`, if any. Anything waiting for another tool is discarded. */
export function take(toolId) {
  const item = pending;
  pending = null;
  return item?.toolId === toolId ? item : null;
}
export const clear = () => { pending = null; };
