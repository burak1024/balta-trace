// Turn a Java command expression into a short PathPlanner event name.
const GENERIC = new Set(['run', 'runOnce', 'runEnd', 'start', 'startEnd', 'execute', 'command', 'cmd', 'get', 'getCommand', 'schedule']);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const stripSuffix = (s) => s.replace(/(Command|Cmd)$/, '');

export function commandToEventName(command) {
  const c = (command || '').trim();
  // lambda body: () -> foo.bar()
  const lam = c.match(/\(\)\s*->\s*\{?\s*([\w.]+\([^)]*\))/);
  if (lam) return commandToEventName(lam[1]);
  // new ShootCommand(...)
  const ctor = c.match(/^new\s+(\w+)/);
  if (ctor) return stripSuffix(ctor[1]) || ctor[1];
  // obj.method(...)
  const call = c.match(/^(\w+)\.(\w+)\(/);
  if (call) {
    const [, obj, method] = call;
    if (GENERIC.has(method)) return obj;
    const m = stripSuffix(method);
    return m ? obj + cap(m) : obj;
  }
  const word = c.match(/[A-Za-z_]\w*/);
  return word ? word[0] : 'event';
}
