import { SET_MEMBERS, type ColorSet } from '../data/game';

/** Who owns each property, by deed. */
type Owners = Map<number, number | null>;

const holder = (owners: Owners, color: ColorSet) => {
  const [first, ...rest] = SET_MEMBERS[color].map((d) => owners.get(d) ?? null);
  return rest.every((o) => o === first) ? first : null;
};

/** The color groups that have just come together in one player's hands, by buying or swapping. */
export function completed(before: Owners, after: Owners): ColorSet[] {
  return (Object.keys(SET_MEMBERS) as ColorSet[]).filter((color) => {
    const now = holder(after, color);
    return now !== null && now !== holder(before, color);
  });
}
