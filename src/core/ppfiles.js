// PathPlanner file helpers: names, .auto JSON, NamedCommands snippet, save planning.
export function sanitizeName(s) {
  const out = String(s || '').replace(/[^A-Za-z0-9 _-]/g, '').replace(/\s+/g, ' ').trim();
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(out)) return `${out} path`; // reserved Windows names
  return out || 'Recorded Path';
}

export function makeAuto(pathName) {
  return { version: '2025.0', command: { type: 'sequential', data: { commands: [{ type: 'path', data: { pathName } }] } }, resetOdom: true, folder: null, choreoAuto: false };
}

export function namedCommandsSnippet(eventNames, bindings) {
  const seen = new Set(), lines = [];
  for (const name of eventNames) {
    if (seen.has(name)) continue;
    seen.add(name);
    const b = bindings.find((x) => x.event === name && x.command);
    lines.push(b
      ? `NamedCommands.registerCommand("${name}", ${b.command});`
      : `NamedCommands.registerCommand("${name}", Commands.none()); // TODO: put your command here`);
  }
  return lines.join('\n');
}

// fs: { exists(path) -> Promise<bool>, join(...parts) -> string }
export async function planSave(projectDir, name, { auto = true } = {}, fs) {
  const base = fs.join(projectDir, 'src', 'main', 'deploy', 'pathplanner');
  const pathFile = fs.join(base, 'paths', `${name}.path`);
  const autoFile = auto ? fs.join(base, 'autos', `${name}.auto`) : null;
  const conflicts = [];
  for (const f of [pathFile, autoFile]) if (f && await fs.exists(f)) conflicts.push(f);
  return { pathFile, autoFile, conflicts };
}
