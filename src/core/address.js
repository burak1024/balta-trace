// FRC robot address: team TE.AM -> 10.TE.AM.2
export function teamToAddress(team) {
  const t = Math.floor(Number(team));
  return `10.${Math.floor(t / 100)}.${t % 100}.2`;
}
