import { useMemo, useState } from "react";
import { requireSupabase } from "../lib/supabase";
import { buildBalancedThreePack, formatProviderPriceLevel, PLACE_CATEGORIES, type PlaceCategoryId, type PlaceSuggestion } from "../places";

const CITIES = ["Madinah", "Riyadh", "Jeddah", "Dubai", "London"];

type Props = {
  language: "en" | "ar";
  city: string;
  onCityChange: (city: string) => void;
  availableSlots: number;
  onAddPlace: (place: PlaceSuggestion) => void;
};

export function PlaceDiscovery({ language, city, onCityChange, availableSlots, onAddPlace }: Props) {
  const ar = language === "ar";
  const [neighborhood, setNeighborhood] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<PlaceCategoryId>("casual_dining");
  const [nearby, setNearby] = useState<{ latitude: number; longitude: number } | null>(null);
  const [places, setPlaces] = useState<PlaceSuggestion[]>([]);
  const [sponsored, setSponsored] = useState<PlaceSuggestion[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [added, setAdded] = useState<Set<string>>(() => new Set());
  const full = availableSlots <= 0;
  const canSuggestThree = availableSlots >= 3;
  const direction = ar ? "rtl" : "ltr";

  const callSearch = async (categoryId: PlaceCategoryId) => {
    const { data, error: functionError } = await requireSupabase().functions.invoke("place-search", {
      body: { action: "search", city, neighborhood, query, category: categoryId, nearby, language },
    });
    if (functionError) throw new Error("Place search is unavailable. You can still enter a location manually.");
    if (!data || typeof data !== "object") throw new Error("Place search returned no results.");
    if (typeof data.error === "string") throw new Error(data.error);
    return data as { places?: PlaceSuggestion[]; sponsored?: PlaceSuggestion[]; attribution?: string };
  };

  async function search() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (!city.trim() && !nearby) throw new Error("Choose a city, enter a location, or use Near Me.");
      const result = await callSearch(category);
      setPlaces(Array.isArray(result.places) ? result.places : []);
      setSponsored(Array.isArray(result.sponsored) ? result.sponsored : []);
      if (!result.places?.length && !result.sponsored?.length) setNotice("No venues found. Try another category or keep entering options manually.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Place search is unavailable.");
    } finally {
      setBusy(false);
    }
  }

  async function suggestBalanced() {
    if (availableSlots < 3) {
      setError("Make room for three options before using Smart Mix.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (!city.trim() && !nearby) throw new Error("Choose a city, enter a location, or use Near Me.");
      const settled = await Promise.allSettled(PLACE_CATEGORIES.map(({ id }) => callSearch(id)));
      const found = settled.flatMap((result) => result.status === "fulfilled" ? result.value.places ?? [] : []);
      // Sponsored placements never affect the balanced suggestion algorithm.
      const mix = buildBalancedThreePack(found.filter((place) => !place.isSponsored));
      if (!mix.length) throw new Error("No real venues were returned. Search a category or enter options manually.");
      if (mix.length < 3) setNotice(`Found ${mix.length} real venue${mix.length === 1 ? "" : "s"}; no other suggestions were fabricated.`);
      for (const place of mix) onAddPlace(place);
      setPlaces(found);
      setSponsored([]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Smart Mix is temporarily unavailable.");
    } finally {
      setBusy(false);
    }
  }

  function useNearMe() {
    if (!navigator.geolocation) {
      setError("Location is unavailable in this browser. Choose a city or enter a location.");
      return;
    }
    setBusy(true);
    setError("");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setNearby({ latitude: position.coords.latitude, longitude: position.coords.longitude });
        setNotice("Near Me is active for this search only. Your coordinates are not saved with the plan.");
        setBusy(false);
      },
      () => {
        setError("Location permission was not granted. Choose a city or enter a location instead.");
        setBusy(false);
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 },
    );
  }

  const allPlaces = useMemo(() => [...sponsored, ...places], [sponsored, places]);

  function addPlace(place: PlaceSuggestion) {
    onAddPlace(place);
    setAdded((current) => new Set(current).add(place.id));
  }

  return (
    <section className="place-discovery" dir={direction} aria-labelledby="place-discovery-title">
      <div className="place-discovery-heading">
        <div>
          <h4 id="place-discovery-title">{ar ? "اكتشف أماكن اختيارية" : "Optional place discovery"}</h4>
          <p className="field-hint">{ar ? "نتائج حقيقية؛ يمكنك دائماً إدخال الخيارات يدوياً." : "Real provider results; manual options always remain available."}</p>
        </div>
        <button type="button" className="secondary near-me-button" onClick={useNearMe} disabled={busy}>
          {ar ? "بالقرب مني" : "Near Me"}
        </button>
      </div>
      <div className="place-search-fields">
        <label>
          {ar ? "المدينة أو المنطقة" : "City or area"}
          <input list="plancloser-city-list" value={city} onChange={(event) => { onCityChange(event.target.value); setNearby(null); }} placeholder={ar ? "اختر مدينة أو اكتب موقعاً" : "Choose a city or enter a location"} maxLength={120} />
          <datalist id="plancloser-city-list">{CITIES.map((item) => <option key={item} value={item} />)}</datalist>
        </label>
        <label>
          {ar ? "الحي، اختيارياً" : "Neighborhood, optional"}
          <input value={neighborhood} onChange={(event) => setNeighborhood(event.target.value)} placeholder={ar ? "مثال: وسط المدينة" : "e.g. city center"} maxLength={120} />
        </label>
        <label>
          {ar ? "ابحث عن مكان" : "Search for a place"}
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={ar ? "اسم مكان أو نشاط" : "Venue name or activity"} maxLength={120} />
        </label>
      </div>
      <div className="place-categories" role="group" aria-label={ar ? "تصنيف المكان" : "Place category"}>
        {PLACE_CATEGORIES.map((item) => (
          <button type="button" key={item.id} className={category === item.id ? "active" : ""} aria-pressed={category === item.id} onClick={() => setCategory(item.id)}>
            {ar ? ({ coffee: "قهوة واسترخاء", casual_dining: "طعام بسيط", nice_dinner: "عشاء مميز", activities: "أنشطة", outdoor_free: "خارجي / مجاني" } as const)[item.id] : item.label}
          </button>
        ))}
      </div>
      <div className="place-actions">
        <button type="button" className="secondary" onClick={search} disabled={busy || full}>{busy ? (ar ? "جارٍ البحث…" : "Searching…") : (ar ? "ابحث عن أماكن" : "Search places")}</button>
        <button type="button" className="secondary smart-mix-button" onClick={suggestBalanced} disabled={busy || full || !canSuggestThree}>{ar ? "اقترح ٣ خيارات متوازنة" : "Suggest a balanced 3-pack"}</button>
        {!full && !canSuggestThree && <span className="field-hint">{ar ? "أفرغ مساحة لثلاثة خيارات لاستخدام الاقتراح المتوازن." : "Make room for three options to use Smart Mix."}</span>}
        {full && <span className="field-hint">{ar ? "وصلت إلى الحد الأقصى البالغ ٥ خيارات." : "The plan already has five options."}</span>}
      </div>
      {error && <p role="alert" className="form-error">{error}</p>}
      {notice && <p role="status" className="field-hint">{notice}</p>}
      {allPlaces.length > 0 && (
        <div className="place-results" aria-live="polite">
          {sponsored.length > 0 && (
            <section className="place-result-group sponsored-results" aria-label={ar ? "أماكن برعاية" : "Sponsored locations"}>
              <h5>{ar ? "مواقع مميزة" : "Featured places"}</h5>
              {sponsored.map((place) => <PlaceCard key={place.id} place={place} language={language} disabled={full || added.has(place.id)} onAdd={() => addPlace(place)} />)}
            </section>
          )}
          {places.length > 0 && (
            <section className="place-result-group" aria-label={ar ? "نتائج عادية" : "Regular place results"}>
              {sponsored.length > 0 && <h5>{ar ? "نتائج أخرى" : "Other results"}</h5>}
              {places.map((place) => <PlaceCard key={place.id} place={place} language={language} disabled={full || added.has(place.id)} onAdd={() => addPlace(place)} />)}
            </section>
          )}
          <p className="places-attribution" translate="no">Google Maps</p>
        </div>
      )}
    </section>
  );
}

function PlaceCard({ place, language, disabled, onAdd }: { place: PlaceSuggestion; language: "en" | "ar"; disabled: boolean; onAdd: () => void }) {
  const ar = language === "ar";
  const priceLevel = formatProviderPriceLevel(place.priceLevel);
  return (
    <article className="place-result-card">
      <div className="place-result-copy">
        <strong>{place.name}</strong>
        {place.isSponsored && <span className="sponsored-label">{ar ? `إعلان مدفوع · ${place.sponsorLabel ?? ""}` : `Sponsored · ${place.sponsorLabel ?? ""}`}</span>}
        <small>{place.address || place.category}</small>
        <small>{ar ? "السعر غير متاح" : "Price not available"}{priceLevel ? ` · ${ar ? "مستوى السعر" : "provider price level"}: ${priceLevel}` : ""}</small>
        <a href={place.mapsUrl} target="_blank" rel="noreferrer" className="place-provider-link">Google Maps</a>
      </div>
      <button type="button" className="secondary place-add-button" onClick={onAdd} disabled={disabled}>
        {disabled ? (ar ? "تمت الإضافة" : "Added") : (ar ? "+ أضف للخطة" : "+ Add to plan")}
      </button>
    </article>
  );
}
