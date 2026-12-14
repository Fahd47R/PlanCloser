import { describe, expect, it } from "vitest";
import {
  clearCreateDraft,
  countFilledOptionalFields,
  CREATE_DRAFT_KEY,
  CREATE_DRAFT_VERSION,
  defaultCloseAtIso,
  getFirstInvalidFieldId,
  loadCreateDraft,
  newOptionInput,
  saveCreateDraft,
  validateCreateStep1,
  validateCreateStep2,
  type StorageLike,
} from "./create-draft";

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

describe("versioned /create localStorage draft persistence", () => {
  it("saves and restores a valid v1 draft under plancloser_draft_v1", () => {
    const storage = createMemoryStorage();
    const now = Date.UTC(2026, 11, 13, 12, 0, 0);
    const saved = saveCreateDraft(
      {
        step: 2,
        title: "Friday Dinner",
        description: "Casual spot near downtown",
        location: "Riyadh",
        discoveryCity: "Riyadh",
        currency: "SAR",
        expectedParticipants: "6",
        closeAt: defaultCloseAtIso(now),
        optionDatesTouched: true,
        optionInputs: [
          newOptionInput(0, { placeName: "Steakhouse", cost: "85" }, now),
          newOptionInput(1, { placeName: "Italian Bistro", cost: "45" }, now),
        ],
      },
      storage,
    );
    expect(saved).toBe(true);
    expect(storage.store.has(CREATE_DRAFT_KEY)).toBe(true);

    const loaded = loadCreateDraft(storage, now);
    expect(loaded).not.toBeNull();
    expect(loaded?.version).toBe(CREATE_DRAFT_VERSION);
    expect(loaded?.step).toBe(2);
    expect(loaded?.title).toBe("Friday Dinner");
    expect(loaded?.currency).toBe("SAR");
    expect(loaded?.optionInputs).toHaveLength(2);
    expect(loaded?.optionInputs[0].placeName).toBe("Steakhouse");
    expect(loaded?.optionInputs[1].cost).toBe("45");
    expect(loaded?.optionDatesTouched).toBe(true);
  });

  it("recovers safely from corrupt JSON, wrong schema version, and throwing storage", () => {
    const storage = createMemoryStorage();
    storage.setItem(CREATE_DRAFT_KEY, "{not valid json");
    expect(loadCreateDraft(storage)).toBeNull();

    storage.setItem(CREATE_DRAFT_KEY, JSON.stringify({ version: 99, optionInputs: [] }));
    expect(loadCreateDraft(storage)).toBeNull();

    storage.setItem(CREATE_DRAFT_KEY, JSON.stringify({ version: 1, title: "Missing options" }));
    expect(loadCreateDraft(storage)).toBeNull();

    const brokenStorage: StorageLike = {
      getItem: () => {
        throw new Error("Quota/security error");
      },
      setItem: () => {
        throw new Error("Quota exceeded");
      },
      removeItem: () => {
        throw new Error("Blocked");
      },
    };
    expect(loadCreateDraft(brokenStorage)).toBeNull();
    expect(
      saveCreateDraft(
        {
          step: 1,
          title: "Test",
          description: "",
          location: "",
          discoveryCity: "Madinah",
          currency: "USD",
          expectedParticipants: "8",
          closeAt: "",
          optionInputs: [newOptionInput(0), newOptionInput(1)],
        },
        brokenStorage,
      ),
    ).toBe(false);
    expect(() => clearCreateDraft(brokenStorage)).not.toThrow();
  });

  it("strips transient Google Place fields, clamps options, and clears draft on publish", () => {
    const storage = createMemoryStorage();
    const now = Date.UTC(2026, 11, 13, 12, 0, 0);
    saveCreateDraft(
      {
        step: 1,
        title: "Outing",
        description: "",
        location: "",
        discoveryCity: "Madinah",
        currency: "INVALID",
        expectedParticipants: "8",
        closeAt: "",
        optionInputs: [
          newOptionInput(
            0,
            {
              placeName: "Secret Google Name",
              placeProvider: "google",
              placeProviderId: "gp-123",
              placeLatitude: 24.4,
              placeLongitude: 39.6,
              cost: "35",
            },
            now,
          ),
        ],
      },
      storage,
    );

    const loaded = loadCreateDraft(storage, now);
    expect(loaded?.currency).toBe("");
    expect(loaded?.optionInputs).toHaveLength(2);
    expect(loaded?.optionInputs[0].placeProvider).toBe("google");
    expect(loaded?.optionInputs[0].placeName).toBeUndefined();
    expect(loaded?.optionInputs[0].placeLatitude).toBeNull();

    clearCreateDraft(storage);
    expect(storage.store.has(CREATE_DRAFT_KEY)).toBe(false);
  });
});

describe("inline /create per-field validation & optional badge counter", () => {
  it("flags empty title, blank option names, and invalid prices with deterministic focus order", () => {
    const errors = validateCreateStep1({
      title: "   ",
      optionInputs: [
        newOptionInput(0, { placeName: "", cost: "" }),
        newOptionInput(1, { placeName: "Coffee", cost: "-5" }),
      ],
      ar: false,
    });
    expect(errors["activity-title"]).toBeTruthy();
    expect(errors["option-0-name"]).toBeTruthy();
    expect(errors["option-0-cost"]).toBeTruthy();
    expect(errors["option-1-name"]).toBeUndefined();
    expect(errors["option-1-cost"]).toBeTruthy();
    expect(getFirstInvalidFieldId(errors, 2)).toBe("activity-title");

    const arErrors = validateCreateStep1({
      title: "عشاء",
      optionInputs: [
        newOptionInput(0, { placeName: "مطعم", cost: "45" }),
        newOptionInput(1, { placeName: "", cost: "20" }),
      ],
      ar: true,
    });
    expect(Object.keys(arErrors)).toEqual(["option-1-name"]);
    expect(getFirstInvalidFieldId(arErrors, 2)).toBe("option-1-name");
  });

  it("validates Step 2 deadline and guest limit and counts filled optional fields", () => {
    const now = Date.UTC(2026, 11, 13, 12, 0, 0);
    const step2Errors = validateCreateStep2({
      closeAt: "2020-01-01T10:00",
      expectedParticipants: "1",
      optionInputs: [newOptionInput(0, { placeName: "A", cost: "10" }, now), newOptionInput(1, { placeName: "B", cost: "20" }, now)],
      ar: false,
      nowMs: now,
    });
    expect(step2Errors["voting-deadline"]).toBeTruthy();
    expect(step2Errors["guest-limit"]).toBeTruthy();
    expect(getFirstInvalidFieldId(step2Errors, 2)).toBe("voting-deadline");

    const baseCloseAt = defaultCloseAtIso(now);
    expect(
      countFilledOptionalFields({
        location: "",
        description: "",
        expectedParticipants: "8",
        closeAt: baseCloseAt,
        initialCloseAt: baseCloseAt,
        optionDatesTouched: false,
      }),
    ).toBe(0);
    expect(
      countFilledOptionalFields({
        location: "Downtown",
        description: "Dress casual",
        expectedParticipants: "12",
        closeAt: baseCloseAt,
        initialCloseAt: baseCloseAt,
        optionDatesTouched: true,
      }),
    ).toBe(4);
  });
});
