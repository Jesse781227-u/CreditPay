import { matchState, type NigerianState } from "@creditpay/shared";
import type { AddressSuggestion } from "./provider";

/**
 * Well-known areas, answered instantly and without the map server, so the common cases always work.
 * Rows are "Area|City|State" ("City" is the LGA for Lagos and Port Harcourt, where people name it that way).
 * Areas the map server knows are still found through Photon; this list only makes the frequent ones reliable.
 */
const ROWS = `
Ikeja GRA|Ikeja|Lagos
Alausa|Ikeja|Lagos
Opebi|Ikeja|Lagos
Allen Avenue|Ikeja|Lagos
Oregun|Ikeja|Lagos
Ogba|Ikeja|Lagos
Agidingbi|Ikeja|Lagos
Omole Phase 1|Ikeja|Lagos
Omole Phase 2|Ikeja|Lagos
Ojodu|Ikeja|Lagos
Ojodu Berger|Ikeja|Lagos
Maryland|Ikeja|Lagos
Magodo|Kosofe|Lagos
Ojota|Kosofe|Lagos
Ketu|Kosofe|Lagos
Mile 12|Kosofe|Lagos
Ikosi|Kosofe|Lagos
Ogudu|Kosofe|Lagos
Gbagada|Kosofe|Lagos
Anthony Village|Kosofe|Lagos
Ilupeju|Mushin|Lagos
Mushin|Mushin|Lagos
Idi-Araba|Mushin|Lagos
Palmgrove|Shomolu|Lagos
Shomolu|Shomolu|Lagos
Bariga|Shomolu|Lagos
Akoka|Shomolu|Lagos
Yaba|Lagos Mainland|Lagos
Ebute Metta|Lagos Mainland|Lagos
Surulere|Surulere|Lagos
Ojuelegba|Surulere|Lagos
Itire|Surulere|Lagos
Ijesha|Surulere|Lagos
Oshodi|Oshodi-Isolo|Lagos
Isolo|Oshodi-Isolo|Lagos
Ejigbo|Oshodi-Isolo|Lagos
Okota|Oshodi-Isolo|Lagos
Ikoyi|Eti Osa|Lagos
Victoria Island|Eti Osa|Lagos
Lekki Phase 1|Eti Osa|Lagos
Lekki|Eti Osa|Lagos
Chevron|Eti Osa|Lagos
Ikota|Eti Osa|Lagos
Osapa London|Eti Osa|Lagos
Agungi|Eti Osa|Lagos
Jakande|Eti Osa|Lagos
Ajah|Eti Osa|Lagos
Sangotedo|Eti Osa|Lagos
Awoyaya|Ibeju-Lekki|Lagos
Ibeju-Lekki|Ibeju-Lekki|Lagos
Epe|Epe|Lagos
Lagos Island|Lagos Island|Lagos
Obalende|Lagos Island|Lagos
Marina|Lagos Island|Lagos
Apapa|Apapa|Lagos
Ajegunle|Ajeromi-Ifelodun|Lagos
Festac Town|Amuwo Odofin|Lagos
Amuwo Odofin|Amuwo Odofin|Lagos
Satellite Town|Amuwo Odofin|Lagos
Mile 2|Amuwo Odofin|Lagos
Ojo|Ojo|Lagos
Alaba|Ojo|Lagos
Iba|Ojo|Lagos
Okokomaiko|Ojo|Lagos
Igando|Alimosho|Lagos
Ikotun|Alimosho|Lagos
Egbeda|Alimosho|Lagos
Idimu|Alimosho|Lagos
Ipaja|Alimosho|Lagos
Iyana Ipaja|Alimosho|Lagos
Ayobo|Alimosho|Lagos
Akowonjo|Alimosho|Lagos
Abule Egba|Alimosho|Lagos
Agege|Agege|Lagos
Dopemu|Agege|Lagos
Ifako|Ifako-Ijaiye|Lagos
Ijaiye|Ifako-Ijaiye|Lagos
Ojokoro|Ifako-Ijaiye|Lagos
Ikorodu|Ikorodu|Lagos
Ijede|Ikorodu|Lagos
Badagry|Badagry|Lagos
Wuse|Abuja|FCT
Wuse 2|Abuja|FCT
Maitama|Abuja|FCT
Asokoro|Abuja|FCT
Garki|Abuja|FCT
Garki 2|Abuja|FCT
Central Business District|Abuja|FCT
Utako|Abuja|FCT
Jabi|Abuja|FCT
Mabushi|Abuja|FCT
Katampe|Abuja|FCT
Jahi|Abuja|FCT
Kado|Abuja|FCT
Wuye|Abuja|FCT
Life Camp|Abuja|FCT
Gwarinpa|Abuja|FCT
Durumi|Abuja|FCT
Apo|Abuja|FCT
Lokogoma|Abuja|FCT
Galadimawa|Abuja|FCT
Gudu|Abuja|FCT
Lugbe|Abuja|FCT
Karmo|Abuja|FCT
Idu|Abuja|FCT
Nyanya|Abuja|FCT
Kubwa|Bwari|FCT
Dutse|Bwari|FCT
Dawaki|Bwari|FCT
Bwari|Bwari|FCT
Gwagwalada|Gwagwalada|FCT
Kuje|Kuje|FCT
Mararaba|Karu|Nasarawa
GRA Phase 2|Port Harcourt|Rivers
Old GRA|Port Harcourt|Rivers
D-Line|Port Harcourt|Rivers
Mile 1|Port Harcourt|Rivers
Mile 3|Port Harcourt|Rivers
Diobu|Port Harcourt|Rivers
Borokiri|Port Harcourt|Rivers
Trans Amadi|Port Harcourt|Rivers
Rumuola|Obio/Akpor|Rivers
Rumuokoro|Obio/Akpor|Rivers
Rumuomasi|Obio/Akpor|Rivers
Rumuokwuta|Obio/Akpor|Rivers
Rumuigbo|Obio/Akpor|Rivers
Rumuodara|Obio/Akpor|Rivers
Ada George|Obio/Akpor|Rivers
Elelenwo|Obio/Akpor|Rivers
Woji|Obio/Akpor|Rivers
Eliozu|Obio/Akpor|Rivers
Choba|Obio/Akpor|Rivers
Alakahia|Obio/Akpor|Rivers
Eleme|Eleme|Rivers
Oyigbo|Oyigbo|Rivers
Bodija|Ibadan|Oyo
Agodi|Ibadan|Oyo
Mokola|Ibadan|Oyo
Sango|Ibadan|Oyo
Dugbe|Ibadan|Oyo
Ring Road|Ibadan|Oyo
Iwo Road|Ibadan|Oyo
Oluyole Estate|Ibadan|Oyo
Akobo|Ibadan|Oyo
Ojoo|Ibadan|Oyo
Ogbomoso|Ogbomoso|Oyo
Oyo|Oyo|Oyo
Nassarawa GRA|Kano|Kano
Sabon Gari|Kano|Kano
Fagge|Kano|Kano
Bompai|Kano|Kano
Tarauni|Kano|Kano
Barnawa|Kaduna|Kaduna
Malali|Kaduna|Kaduna
Ungwan Rimi|Kaduna|Kaduna
Kawo|Kaduna|Kaduna
Sabon Tasha|Kaduna|Kaduna
Narayi|Kaduna|Kaduna
Zaria|Zaria|Kaduna
Independence Layout|Enugu|Enugu
New Haven|Enugu|Enugu
Trans-Ekulu|Enugu|Enugu
Abakpa Nike|Enugu|Enugu
Uwani|Enugu|Enugu
Achara Layout|Enugu|Enugu
Emene|Enugu|Enugu
Nsukka|Nsukka|Enugu
GRA|Benin City|Edo
Ugbowo|Benin City|Edo
Uselu|Benin City|Edo
Ikpoba Hill|Benin City|Edo
Sapele Road|Benin City|Edo
Ekenwan|Benin City|Edo
Kuto|Abeokuta|Ogun
Ibara|Abeokuta|Ogun
Oke-Ilewo|Abeokuta|Ogun
Panseke|Abeokuta|Ogun
Asero|Abeokuta|Ogun
Ota|Ado-Odo/Ota|Ogun
Sango Ota|Ado-Odo/Ota|Ogun
Agbara|Ado-Odo/Ota|Ogun
Mowe|Obafemi Owode|Ogun
Ibafo|Obafemi Owode|Ogun
Magboro|Obafemi Owode|Ogun
Arepo|Obafemi Owode|Ogun
Ijebu-Ode|Ijebu-Ode|Ogun
Sagamu|Sagamu|Ogun
Ikenegbu|Owerri|Imo
World Bank|Owerri|Imo
New Owerri|Owerri|Imo
Ewet Housing Estate|Uyo|Akwa Ibom
Effurun|Uvwie|Delta
Warri|Warri|Delta
Asaba|Asaba|Delta
Sapele|Sapele|Delta
Onitsha|Onitsha|Anambra
Awka|Awka|Anambra
Nnewi|Nnewi|Anambra
Aba|Aba|Abia
Umuahia|Umuahia|Abia
Calabar|Calabar|Cross River
Uyo|Uyo|Akwa Ibom
Owerri|Owerri|Imo
Benin City|Benin City|Edo
Abeokuta|Abeokuta|Ogun
Ibadan|Ibadan|Oyo
Kano|Kano|Kano
Kaduna|Kaduna|Kaduna
Enugu|Enugu|Enugu
Port Harcourt|Port Harcourt|Rivers
Jos|Jos|Plateau
Ilorin|Ilorin|Kwara
Osogbo|Osogbo|Osun
Ile-Ife|Ife|Osun
Akure|Akure|Ondo
Ado-Ekiti|Ado-Ekiti|Ekiti
Abakaliki|Abakaliki|Ebonyi
Makurdi|Makurdi|Benue
Lokoja|Lokoja|Kogi
Minna|Minna|Niger
Lafia|Lafia|Nasarawa
Yenagoa|Yenagoa|Bayelsa
Sokoto|Sokoto|Sokoto
Maiduguri|Maiduguri|Borno
Bauchi|Bauchi|Bauchi
Gombe|Gombe|Gombe
Yola|Yola|Adamawa
Jalingo|Jalingo|Taraba
Katsina|Katsina|Katsina
Gusau|Gusau|Zamfara
Birnin Kebbi|Birnin Kebbi|Kebbi
Dutse|Dutse|Jigawa
Damaturu|Damaturu|Yobe
`;

interface Entry extends AddressSuggestion {
  key: string;
}

const fold = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const ENTRIES: Entry[] = ROWS.trim()
  .split("\n")
  .flatMap((row) => {
    const [area, city, stateName] = row.split("|") as [string, string, string];
    const state = matchState(stateName);
    if (!state) throw new Error(`gazetteer: unknown state in "${row}"`);
    const label = [area, city, state].filter((part, index, all) => all.indexOf(part) === index).join(", ");
    return [{ label, area, city, state: state as NigerianState, key: fold(`${area} ${city} ${state}`) }];
  });

/**
 * Entries whose area starts with what was typed, then those containing it; extra words narrow it down
 * ("bodija ibadan", "gra benin"). For a full address ("27 Allen Avenue, Ikeja", "5 Adeola Odeku St,
 * Victoria Island"), house numbers are dropped and then leading words, until the rest names a known area.
 */
export function gazetteerSearch(query: string, limit = 4): AddressSuggestion[] {
  const all = fold(query).split(" ").filter(Boolean);
  // As typed first ("Wuse 2", "Mile 12"), then without house numbers ("27 Allen Avenue").
  for (const words of [all, all.filter((word) => !/^\d+[a-z]?$/.test(word))]) {
    for (let start = 0; start < words.length; start += 1) {
      const hits = rank(words.slice(start), limit);
      if (hits.length > 0) return hits;
    }
  }
  return [];
}

function rank(words: string[], limit: number): AddressSuggestion[] {
  const typed = words.join(" ");
  const score = (entry: Entry): number => {
    if (!words.every((word) => entry.key.split(" ").some((part) => part.startsWith(word)))) return -1;
    const area = fold(entry.area);
    if (area === typed) return 3;
    if (area.startsWith(typed)) return 2;
    return 1;
  };
  return ENTRIES.map((entry) => ({ entry, score: score(entry) }))
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score || a.entry.area.length - b.entry.area.length)
    .slice(0, limit)
    .map(({ entry }) => ({ label: entry.label, area: entry.area, city: entry.city, state: entry.state }));
}
