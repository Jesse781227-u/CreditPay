import type { NigerianState } from "@creditpay/shared";

/** One pick-list entry. Only area, city and state are ever stored; the label is for display. */
export interface AddressSuggestion {
  label: string;
  area: string;
  city: string;
  state: NigerianState;
}

export interface AddressLookup {
  /** Suggestions in Nigeria for what the person has typed so far. Never throws: no results on failure. */
  search(query: string): Promise<AddressSuggestion[]>;
}
