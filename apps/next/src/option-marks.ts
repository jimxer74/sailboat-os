/** Where the letters of the options stand on the map: on their own way, where it is farthest from the others. */
type Place = readonly [number, number];

const along = (way: readonly Place[], parts: readonly number[]): Place[] => {
  const shrink = Math.cos((way[0]![1] * Math.PI) / 180);
  const lengths = way.slice(1).map(([x, y], index) => Math.hypot((x - way[index]![0]) * shrink, y - way[index]![1]));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  return parts.map((part) => {
    let left = part * total;
    let index = 0;
    while (index < lengths.length - 1 && left > lengths[index]!) left -= lengths[index++]!;
    const [[x, y], [toX, toY]] = [way[index]!, way[index + 1]!];
    const share = lengths[index] ? left / lengths[index]! : 0;
    return [x + (toX - x) * share, y + (toY - y) * share];
  });
};
const WHOLE = Array.from({ length: 41 }, (_, index) => index / 40);
/** From the middle outwards, and never near the ends, where the points of the route are. */
const MIDDLE = WHOLE.filter((part) => part >= 0.25 && part <= 0.75).sort((a, b) => Math.abs(a - 0.5) - Math.abs(b - 0.5));

export function placesOnWays(ways: readonly (readonly Place[])[]): Place[] {
  return ways.map((way, index) => {
    const others = ways.filter((_, other) => other !== index).flatMap((other) => along(other, WHOLE));
    const shrink = Math.cos((way[0]![1] * Math.PI) / 180);
    const away = ([x, y]: Place) => Math.min(...others.map((other) => Math.hypot((x - other[0]) * shrink, y - other[1])));
    const places = along(way, MIDDLE);
    return others.length ? places.reduce((best, place) => (away(place) > away(best) + 1e-9 ? place : best)) : places[0]!;
  });
}
