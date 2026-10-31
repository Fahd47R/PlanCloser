import { useMemo, useState } from "react";
import { buildCuratedMadinahThreePack, findCuratedMadinahPlaces, formatProviderPriceLevel, isMadinahCity, PLACE_CATEGORIES, type PlaceCategoryId, type PlaceSuggestion } from "../places";

const CITIES = ["Madinah", "Riyadh", "Jeddah", "Dubai", "London"];
const NEIGHBORHOOD_SUGGESTIONS = ["Sultana", "Quba Boulevard", "2nd Ring Road", "Al-Hijrah", "Khalidiyah", "Uhud"];
type PlaceSort = "recommended" | "name" | "category" | "area";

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
  const [category, setCategory] = useState<PlaceCategoryId | "all">("all");
  const [sort, setSort] = useState<PlaceSort>("recommended");
  const [sponsored, setSponsored] = useState<PlaceSuggestion[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [added, setAdded] = useState<Set<string>>(() => new Set());
  const [visibleLimit, setVisibleLimit] = useState(4);
  const full = availableSlots <= 0;
  const canSuggestThree = availableSlots >= 3;
  const direction = ar ? "rtl" : "ltr";

  const places = useMemo(() => {
    if (!isMadinahCity(city)) return [];
    const matches = findCuratedMadinahPlaces({
      ...(category === "all" ? {} : { categoryId: category }),
      neighborhood,
    });
    const collator = new Intl.Collator(ar ? "ar" : "en", { sensitivity: "base", numeric: true });
    return [...matches].sort((a, b) => {
      if (sort === "name") return collator.compare(ar && a.nameAr ? a.nameAr : a.name, ar && b.nameAr ? b.nameAr : b.name);
      if (sort === "category") return collator.compare(a.category, b.category) || collator.compare(a.name, b.name);
      if (sort === "area") return collator.compare(a.address, b.address) || collator.compare(a.name, b.name);
      return 0;
    });
  }, [ar, category, city, neighborhood, sort]);

  const outsidePilot = !isMadinahCity(city);
  const noMatches = !outsidePilot && places.length === 0;
  const visiblePlaces = places.slice(0, visibleLimit);

  async function suggestBalanced() {
    if (availableSlots < 3) {
      setError("Make room for three options before using Smart Mix.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (!isMadinahCity(city)) {
        setNotice(ar ? "الاقتراحات متاحة في المدينة المنورة حالياً فقط. يمكنك إضافة الخيارات يدوياً." : "Venue suggestions are currently available in Madinah only. You can add options manually.");
        return;
      }
      const found = findCuratedMadinahPlaces({ neighborhood });
      const mix = buildCuratedMadinahThreePack(found);
      if (!mix.length) throw new Error(ar ? "لم نعثر على اقتراحات كافية. جرّب بحثاً أوسع أو أدخل الخيارات يدوياً." : "No matching catalog suggestions were found. Broaden the search or enter options manually.");
      if (mix.length < 3) setNotice(ar ? `وجدنا ${mix.length} أماكن حقيقية فقط؛ لم نضف أماكن غير موجودة.` : `Found ${mix.length} catalog venues; no missing suggestions were invented.`);
      for (const place of mix) onAddPlace(place);
      setSponsored([]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Smart Mix is temporarily unavailable.");
    } finally {
      setBusy(false);
    }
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
          <p className="field-hint">{ar ? "اقتراحات تجريبية من قائمة المدينة المنورة؛ مدن أخرى قريباً. يمكنك دائماً إدخال الخيارات يدوياً." : "Madinah pilot catalog; more cities coming soon. Manual options always remain available."}</p>
        </div>
        <span className="field-hint" aria-label={ar ? "ميزة بالقرب مني ستتوفر لاحقاً" : "Near Me coming soon"}>{ar ? "بالقرب مني · قريباً" : "Near Me · coming soon"}</span>
      </div>
      <div className="place-search-fields">
        <label>
          {ar ? "المدينة أو المنطقة" : "City or area"}
          <input list="plancloser-city-list" value={city} onChange={(event) => { setVisibleLimit(4); onCityChange(event.target.value); }} placeholder={ar ? "اختر مدينة أو اكتب موقعاً" : "Choose a city or enter a location"} maxLength={120} />
          <datalist id="plancloser-city-list">{CITIES.map((item) => <option key={item} value={item} />)}</datalist>
        </label>
        <label>
          {ar ? "الحي، اختيارياً" : "Neighborhood, optional"}
          <input list="plancloser-madinah-neighborhood-list" value={neighborhood} onChange={(event) => { setNeighborhood(event.target.value); setVisibleLimit(4); }} placeholder={ar ? "اختر حياً أو اكتب اسمه" : "Choose or type a neighborhood"} maxLength={120} />
          <datalist id="plancloser-madinah-neighborhood-list">{NEIGHBORHOOD_SUGGESTIONS.map((item) => <option key={item} value={item} />)}</datalist>
        </label>
      </div>
      <div className="place-categories" role="group" aria-label={ar ? "تصنيف المكان" : "Place category"}>
        <button type="button" className={category === "all" ? "active" : ""} aria-pressed={category === "all"} onClick={() => setCategory("all")}>
          {ar ? "كل الأماكن" : "All places"}
        </button>
        {PLACE_CATEGORIES.map((item) => (
          <button type="button" key={item.id} className={category === item.id ? "active" : ""} aria-pressed={category === item.id} onClick={() => { setCategory(item.id); setVisibleLimit(4); }}>
            {ar ? ({ coffee: "قهوة واسترخاء", casual_dining: "طعام بسيط", nice_dinner: "عشاء مميز", activities: "أنشطة", outdoor_free: "خارجي / مجاني" } as const)[item.id] : item.label}
          </button>
        ))}
      </div>
      <div className="place-actions">
        <button type="button" className="secondary smart-mix-button" onClick={suggestBalanced} disabled={busy || full || !canSuggestThree}>{ar ? "اقترح ٣ خيارات متوازنة" : "Suggest a balanced 3-pack"}</button>
        {!full && !canSuggestThree && <span className="field-hint">{ar ? "أفرغ مساحة لثلاثة خيارات لاستخدام الاقتراح المتوازن." : "Make room for three options to use Smart Mix."}</span>}
        {full && <span className="field-hint">{ar ? "وصلت إلى الحد الأقصى البالغ ٥ خيارات." : "The plan already has five options."}</span>}
      </div>
      {error && <p role="alert" className="form-error">{error}</p>}
      {outsidePilot && <p role="status" className="field-hint">{ar ? "اقتراحات الأماكن متاحة في المدينة المنورة حالياً. ستتوفر مدن أخرى قريباً؛ ويمكنك إدخال الخيارات يدوياً." : "Venue suggestions are available in Madinah for now. More cities are coming soon; you can still enter options manually."}</p>}
      {noMatches && <p role="status" className="field-hint">{ar ? "لم نعثر على أماكن مطابقة. جرّب حياً أو تصنيفاً آخر، أو أدخل الخيار يدوياً." : "No matching venues found. Try another neighborhood or category, or enter the option manually."}</p>}
      {notice && <p role="status" className="field-hint">{notice}</p>}
      {allPlaces.length > 0 && (
        <div className="place-results" aria-live="polite">
          <div className="place-results-toolbar">
            <p className="field-hint" aria-live="polite">{ar ? `${places.length} مكان` : `${places.length} ${places.length === 1 ? "place" : "places"}`}</p>
            <label className="place-sort-control">
              {ar ? "ترتيب حسب" : "Sort by"}
              <select value={sort} onChange={(event) => setSort(event.target.value as PlaceSort)}>
                <option value="recommended">{ar ? "الترتيب المقترح" : "Recommended"}</option>
                <option value="name">{ar ? "الاسم" : "Name A–Z"}</option>
                <option value="category">{ar ? "التصنيف" : "Category"}</option>
                <option value="area">{ar ? "الحي" : "Area"}</option>
              </select>
            </label>
          </div>
          {sponsored.length > 0 && (
            <section className="place-result-group sponsored-results" aria-label={ar ? "أماكن برعاية" : "Sponsored locations"}>
              <h5>{ar ? "مواقع مميزة" : "Featured places"}</h5>
              {sponsored.map((place) => <PlaceCard key={place.id} place={place} language={language} disabled={full || added.has(place.id)} onAdd={() => addPlace(place)} />)}
            </section>
          )}
          {places.length > 0 && (
            <section className="place-result-group" aria-label={ar ? "نتائج عادية" : "Regular place results"}>
              {sponsored.length > 0 && <h5>{ar ? "نتائج أخرى" : "Other results"}</h5>}
              {visiblePlaces.map((place) => <PlaceCard key={place.id} place={place} language={language} disabled={full || added.has(place.id)} onAdd={() => addPlace(place)} />)}
            </section>
          )}
          {places.length > visiblePlaces.length && (
            <button type="button" className="secondary place-show-more" onClick={() => setVisibleLimit((current) => current + 20)}>
              {ar ? `عرض ${Math.min(20, places.length - visiblePlaces.length)} أماكن إضافية` : `Show ${Math.min(20, places.length - visiblePlaces.length)} more places`}
            </button>
          )}
          <p className="places-attribution">{ar ? "مصادر المواقع وأمثلة الأسعار مقدمة ضمن القائمة؛ تحقق من التفاصيل والأسعار الحالية قبل الزيارة." : "Venue details and source names come from the submitted catalog; verify details and current prices before visiting."}</p>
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
        <strong>{ar && place.nameAr ? place.nameAr : place.name}</strong>
        {place.isSponsored && <span className="sponsored-label">{ar ? `إعلان مدفوع · ${place.sponsorLabel ?? ""}` : `Sponsored · ${place.sponsorLabel ?? ""}`}</span>}
        <small>{place.address || place.category}</small>
        <small>{place.reportedPriceNote
          ? `${ar ? "أمثلة أسعار مدرجة؛ تحقق من السعر الحالي" : "Reported price examples; check current prices"}: ${place.reportedPriceNote}`
          : (ar ? "لا يوجد سعر مدرج" : "No price listed")}{place.catalogNote ? ` · ${ar ? "معلومة مدرجة" : "Submitted venue note"}: ${place.catalogNote}` : ""}{priceLevel ? ` · ${ar ? "مستوى السعر" : "provider price level"}: ${priceLevel}` : ""}</small>
        {place.sourceNames && <small>{ar ? "المصادر المذكورة" : "Sources listed"}: {place.sourceNames}{place.checkedOn ? ` · ${place.checkedOn}` : ""}</small>}
        <a href={place.mapsUrl} target="_blank" rel="noreferrer" className="place-provider-link">Google Maps</a>
      </div>
      <button type="button" className="secondary place-add-button" onClick={onAdd} disabled={disabled}>
        {disabled ? (ar ? "تمت الإضافة" : "Added") : (ar ? "+ أضف للخطة" : "+ Add to plan")}
      </button>
    </article>
  );
}
