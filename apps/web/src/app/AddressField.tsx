import { useEffect, useId, useRef, useState } from "react";
import { waitlist, type AddressSuggestion } from "../api";

interface Props {
  value: string;
  picked: AddressSuggestion | null;
  error?: string | null;
  onType: (value: string) => void;
  onPick: (suggestion: AddressSuggestion) => void;
  onBlur: () => void;
}

/**
 * A normal home-address box with suggestions as you type (OpenStreetMap, through our server).
 * Picking one fills the box; only the area, city and state from it are kept.
 */
export function AddressField({ value, picked, error, onType, onPick, onBlur }: Props) {
  const id = useId();
  const listId = `${id}-list`;
  const [results, setResults] = useState<AddressSuggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [searching, setSearching] = useState(false);
  const latest = useRef(0);

  useEffect(() => {
    const query = value.trim();
    if (picked || query.length < 3) {
      setResults([]);
      setSearching(false);
      return;
    }
    const ticket = ++latest.current;
    setSearching(true);
    const timer = setTimeout(() => {
      // Well-known areas come back at once; the full map search replaces them when it lands.
      let full = false;
      let quick: AddressSuggestion[] = [];
      void waitlist
        .addressSearch(query, true)
        .then((found) => {
          if (ticket !== latest.current || full || found.length === 0) return;
          quick = found;
          setResults(found);
          setActive(-1);
        })
        .catch(() => undefined);
      void waitlist
        .addressSearch(query)
        .then((found) => {
          if (ticket !== latest.current) return;
          full = true;
          setResults(found.length > 0 ? found : quick);
          setActive(-1);
        })
        .catch(() => ticket === latest.current && setResults(quick))
        .finally(() => ticket === latest.current && setSearching(false));
    }, 200);
    return () => clearTimeout(timer);
  }, [value, picked]);

  const choose = (suggestion: AddressSuggestion) => {
    onPick(suggestion);
    setOpen(false);
    setResults([]);
  };

  const showList = open && !picked && value.trim().length >= 3;
  const note = error ?? (picked ? `We'll save: ${picked.area}, ${picked.city}, ${picked.state}` : "We're starting in Oyo State only. Start typing and pick your address from the list.");

  return (
    <div className="a-field a-address">
      <label htmlFor={id}>Home Address</label>
      <div className={`a-box${error ? " a-is-error" : ""}`}>
        <input
          id={id}
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
          aria-invalid={Boolean(error)}
          aria-describedby={`${id}-note`}
          autoComplete="off"
          placeholder="e.g. 27 Ring Road, Ibadan"
          maxLength={160}
          value={value}
          onChange={(event) => {
            onType(event.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            // Let a tap on a suggestion land before the list closes.
            setTimeout(() => setOpen(false), 150);
            onBlur();
          }}
          onKeyDown={(event) => {
            if (!showList || results.length === 0) return;
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setActive((index) => (index + 1) % results.length);
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActive((index) => (index <= 0 ? results.length - 1 : index - 1));
            } else if (event.key === "Enter" && active >= 0) {
              event.preventDefault();
              choose(results[active]!);
            } else if (event.key === "Escape") {
              setOpen(false);
            }
          }}
        />
        {searching && <span className="a-address-spin" aria-hidden="true" />}
        {picked && <span className="a-address-ok" aria-hidden="true">✓</span>}
      </div>
      {showList && (
        <ul className="a-suggestions" id={listId} role="listbox" aria-label="Address suggestions">
          {results.map((result, index) => (
            <li
              key={result.label}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              className={index === active ? "is-active" : ""}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(result)}
            >
              {result.label}
            </li>
          ))}
          {results.length === 0 && (
            <li className="a-suggestions-empty" role="presentation">
              {searching ? "Searching…" : "No match yet. Try just your area and city, e.g. Bodija, Ibadan."}
            </li>
          )}
          <li className="a-suggestions-credit" role="presentation">
            Suggestions © OpenStreetMap contributors
          </li>
        </ul>
      )}
      <p id={`${id}-note`} className={error ? "a-error" : "a-hint"} role={error ? "alert" : undefined}>
        {note}
      </p>
    </div>
  );
}
