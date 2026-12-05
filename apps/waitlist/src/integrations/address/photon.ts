import { matchState, tidyPlace } from "@creditpay/shared";
import type { AddressLookup, AddressSuggestion } from "./provider";

/** Nigeria's bounding box (west, south, east, north), so results stay in the country. */
const NIGERIA = "2.6,4.2,14.7,13.9";

interface PhotonProperties {
  countrycode?: string;
  type?: string;
  name?: string;
  housenumber?: string;
  street?: string;
  locality?: string;
  district?: string;
  city?: string;
  county?: string;
  state?: string;
}

/**
 * Photon (https://photon.komoot.io): type-ahead search over OpenStreetMap data. Free and keyless on the
 * public server, which is fair-use; point PHOTON_URL at a self-hosted instance if traffic grows.
 * Requests go from the Worker, so people's IP addresses aren't passed on.
 */
export class PhotonAddressLookup implements AddressLookup {
  constructor(private readonly baseUrl = "https://photon.komoot.io") {}

  async search(query: string): Promise<AddressSuggestion[]> {
    const url = `${this.baseUrl.replace(/\/+$/, "")}/api/?${new URLSearchParams({ q: query, limit: "8", lang: "en", bbox: NIGERIA })}`;
    try {
      const response = await fetch(url, {
        headers: { "user-agent": "CreditPay-waitlist/1.0" },
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) return [];
      const body = (await response.json()) as { features?: { properties?: PhotonProperties }[] };
      return toSuggestions((body.features ?? []).map((feature) => feature.properties ?? {}));
    } catch {
      return [];
    }
  }
}

export function toSuggestions(results: PhotonProperties[]): AddressSuggestion[] {
  const seen = new Set<string>();
  const out: AddressSuggestion[] = [];
  for (const place of results) {
    if (place.countrycode && place.countrycode !== "NG") continue;
    const state = place.state ? matchState(place.state) : null;
    if (!state) continue;
    const isPlace = place.type === "locality" || place.type === "district";
    const city = place.city ?? place.county ?? state;
    const area = place.district ?? place.locality ?? (isPlace ? place.name : undefined) ?? city;
    const line = place.street
      ? [place.housenumber, place.street].filter(Boolean).join(" ")
      : place.name && place.name !== area && place.name !== city
        ? [place.housenumber, place.name].filter(Boolean).join(" ")
        : "";
    const parts = [line, area, city, state].map((part) => (part ? tidyPlace(part) : "")).filter(Boolean);
    const label = parts.filter((part, index) => parts.indexOf(part) === index).join(", ");
    if (seen.has(label)) continue;
    seen.add(label);
    out.push({ label, area: tidyPlace(area), city: tidyPlace(city), state });
  }
  return out.slice(0, 6);
}
