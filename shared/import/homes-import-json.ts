/** Check raw JSON after JSON.parse, which otherwise accepts duplicate object keys. */
export function inspectHomesImportJson(json: string, maxDepth: number) {
  type Frame = { keys: Set<string>; readKey: boolean } | null;
  const frames: Frame[] = [];
  for (const [token] of json.matchAll(/"[^"\\]*(?:\\[\s\S][^"\\]*)*"|[{}\[\],]/g)) {
    const frame = frames.at(-1);
    if (token === '{' || token === '[') {
      if (frames.length >= maxDepth) return 'IMPORT.NESTING_LIMIT';
      frames.push(token === '{' ? { keys: new Set(), readKey: true } : null);
    } else if (token === '}' || token === ']') {
      frames.pop();
    } else if (token === ',' && frame) {
      frame.readKey = true;
    } else if (token[0] === '"' && frame?.readKey) {
      const key: string = JSON.parse(token);
      if (frame.keys.has(key)) return 'IMPORT.DUPLICATE_KEY';
      frame.keys.add(key);
      frame.readKey = false;
    }
  }
  return undefined;
}
