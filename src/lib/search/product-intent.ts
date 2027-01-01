export interface ProductNameConstraint {
  allOf: string[];
  anyOf: string[];
  noneOf: string[];
}

export function explicitProductNameConstraint(query: string): ProductNameConstraint | null {
  const foodAccessory = /\b(?:bowls?|containers?|dispensers?|mats?|scoops?|storage)\b/i.test(query);
  if (!foodAccessory && /\b(?:dog|puppy)\s+foods?\b/i.test(query)) {
    return { allOf: ["food"], anyOf: ["dog", "puppy"], noneOf: ["food bowl", "food storage", "food container", "food dispenser", "food mat", "food scoop"] };
  }
  if (!foodAccessory && /\b(?:cat|kitten)\s+foods?\b/i.test(query)) {
    return { allOf: ["food"], anyOf: ["cat", "kitten"], noneOf: ["food bowl", "food storage", "food container", "food dispenser", "food mat", "food scoop"] };
  }
  if (/\b(?:headphones?|headsets?|earphones?|earbuds?|airpods?)\b/i.test(query) && !/\b(?:splitters?|adapters?|adaptors?|holders?|stands?|cases?|covers?|cables?|extensions?|replacement|pads?)\b/i.test(query)) {
    return {
      allOf: [], anyOf: ["headphone", "headset", "earphone", "earbud", "airpod"],
      noneOf: ["splitter", "headphone adapter", "headphone adaptor", "headphone stand", "headphone holder", "replacement ear pad", "headphone extension", "headphone cable", "headphone case", "case for headphones", "headphone jack adapter"],
    };
  }
  return null;
}

export function matchesProductNameConstraint(name: string, constraint: ProductNameConstraint | null): boolean {
  if (!constraint) return true;
  const value = name.toLowerCase();
  return constraint.allOf.every((part) => value.includes(part)) &&
    (!constraint.anyOf.length || constraint.anyOf.some((part) => value.includes(part))) &&
    !constraint.noneOf.some((part) => value.includes(part));
}
