/** For a promise whose failure changes nothing (best-effort cleanup): `promise.catch(ignore)`. */
export function ignore(): void {
  // nothing to do: the work was optional
}

/** For a promise whose failure only means "no value": `promise.catch(toNull)`. */
export const toNull = (): null => null;
