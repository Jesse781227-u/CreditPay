import { matchState, tidyPlace } from "@creditpay/shared";
import { gazetteerSearch } from "./gazetteer";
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

/** Place kinds whose own name is the area people live in (Surulere, Festac, Gwarinpa). */
const PLACE_TYPES = new Set(["city", "town", "village", "hamlet", "locality", "district", "county", "suburb", "neighbourhood", "quarter"]);

/** How long one try may take. The public server is often slow; two tries fit inside what people will wait. */
const TRY_MS = 3500;
const CACHE_SIZE = 500;

/**
 * Photon (https://photon.komoot.io): type-ahead search over OpenStreetMap data. Free and keyless on the
 * public server, which is fair-use and sometimes slow; point PHOTON_URL at a self-hosted instance if traffic grows.
 * Requests go from the server, so people's IP addresses aren't passed on.
 *
 * Well-known areas come from the built-in list (gazetteer.ts) first, so they appear even when Photon is down.
 */
export class PhotonAddressLookup implements AddressLookup {
  private readonly cache = new Map<string, AddressSuggestion[]>();

  constructor(private readonly baseUrl = "https://photon.komoot.io") {}

  async search(query: string): Promise<AddressSuggestion[]> {
    const key = query.toLowerCase();
    const known = gazetteerSearch(query);
    const cached = this.cache.get(key);
    const remote = cached ?? (await this.remote(query));
    if (!cached && remote) {
      if (this.cache.size >= CACHE_SIZE) this.cache.delete(this.cache.keys().next().value as string);
      this.cache.set(key, remote);
    }
    return merge(known, remote ?? []);
  }

  /** Photon's answer, or null when it failed twice (so a failure isn't cached). */
  private async remote(query: string): Promise<AddressSuggestion[] | null> {
    const url = `${this.baseUrl.replace(/\/+$/, "")}/api/?${new URLSearchParams({ q: query, limit: "10", lang: "en", bbox: NIGERIA })}`;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const response = await fetch(url, { headers: { "user-agent": "CreditPay-waitlist/1.0" }, signal: AbortSignal.timeout(TRY_MS) });
        if (response.status === 429) return null;
        if (!response.ok) continue;
        const body = (await response.json()) as { features?: { properties?: PhotonProperties }[] };
        return toSuggestions((body.features ?? []).map((feature) => feature.properties ?? {}));
      } catch {
        // Timed out or the connection dropped: try once more.
      }
    }
    return null;
  }
}

/** Built-in matches first, then Photon's, without repeating the same area. */
function merge(known: AddressSuggestion[], remote: AddressSuggestion[]): AddressSuggestion[] {
  const seen = new Set(known.map((item) => `${item.area}|${item.city}|${item.state}`.toLowerCase()));
  const out = [...known];
  for (const item of remote) {
    const key = `${item.area}|${item.city}|${item.state}`.toLowerCase();
    // A street result adds detail even when its area is already listed, so only exact repeats are dropped.
    if (seen.has(key) && item.label.split(",").length <= 3) continue;
    if (out.some((existing) => existing.label === item.label)) continue;
    out.push(item);
  }
  return out.slice(0, 7);
}

export function toSuggestions(results: PhotonProperties[]): AddressSuggestion[] {
  const seen = new Set<string>();
  const out: AddressSuggestion[] = [];
  for (const place of results) {
    if (place.countrycode && place.countrycode !== "NG") continue;
    if (place.type === "state" || place.type === "country") continue;
    const state = place.state ? matchState(place.state) : null;
    if (!state) continue;
    const name = place.name?.trim();
    const isPlace = Boolean(name) && PLACE_TYPES.has(place.type ?? "");
    let area: string;
    let city: string;
    if (isPlace) {
      area = name!;
      // The wider place it sits in: its city, else its LGA, else the state alone.
      city = [place.city, place.county].find((wider) => wider && wider !== area) ?? state;
    } else {
      city = place.city ?? place.county ?? state;
      area = place.district ?? place.locality ?? (place.city && place.city !== city ? place.city : undefined) ?? city;
      if (area === city && place.county && place.county !== city) city = place.county;
    }
    const line = isPlace
      ? ""
      : place.street
        ? [place.housenumber, place.street].filter(Boolean).join(" ")
        : name && name !== area && name !== city
          ? [place.housenumber, name].filter(Boolean).join(" ")
          : "";
    const parts = [line, area, city, state].map((part) => (part ? tidyPlace(part) : "")).filter(Boolean);
    const label = parts.filter((part, index) => parts.indexOf(part) === index).join(", ");
    if (seen.has(label)) continue;
    seen.add(label);
    out.push({ label, area: tidyPlace(area), city: tidyPlace(city), state });
  }
  return out.slice(0, 6);
}
