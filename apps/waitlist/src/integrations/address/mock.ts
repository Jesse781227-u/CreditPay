import { toSuggestions } from "./photon";
import type { AddressLookup, AddressSuggestion } from "./provider";

/** A few fixed places, for tests. */
const PLACES = [
  { type: "street", name: "Allen Avenue", district: "Oregun", city: "Ikeja", state: "Lagos", countrycode: "NG" },
  { type: "locality", name: "Bodija", county: "Ibadan North", state: "Oyo", countrycode: "NG" },
  { type: "street", name: "Ring Road", locality: "Challenge", county: "Ibadan South-West", state: "Oyo", countrycode: "NG" },
];

export class MockAddressLookup implements AddressLookup {
  queries: string[] = [];
  async search(query: string): Promise<AddressSuggestion[]> {
    this.queries.push(query);
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return toSuggestions(PLACES.filter((place) => words.some((word) => JSON.stringify(place).toLowerCase().includes(word))));
  }
}
