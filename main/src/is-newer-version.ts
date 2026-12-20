// Compares X.Y.Z only; "1.0.104-gamingalife" counts as 1.0.104.
export function isNewer(candidate: string, current: string) {
  const parse = (v: string) => v.split("-")[0].split(".").map(Number);
  const [a, b] = [parse(candidate), parse(current)];
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  }
  return false;
}
