import { isSupportedCurrency } from "./locale-currency";

export type CreateOptionInput = {
  date: string;
  time: string;
  location: string;
  cost: string;
  placeName?: string;
  placeCategory?: string;
  placeProvider?: string;
  placeProviderId?: string;
  placeLatitude?: number | null;
  placeLongitude?: number | null;
  placePriceLevel?: string;
};

export type CreateDraft = {
  version: 1;
  step?: number;
  title: string;
  description: string;
  location: string;
  discoveryCity: string;
  currency: string;
  expectedParticipants: string;
  closeAt: string;
  optionDatesTouched?: boolean;
  optionInputs: CreateOptionInput[];
};

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const CREATE_DRAFT_KEY = "plancloser_draft_v1";
export const CREATE_DRAFT_VERSION = 1;

export function defaultCloseAtIso(nowMs = Date.now()): string {
  const d = new Date(nowMs + 3 * 86400000);
  return `${d.toISOString().slice(0, 10)}T20:00`;
}

export function newOptionInput(
  index: number,
  overrides?: Partial<CreateOptionInput>,
  nowMs = Date.now(),
): CreateOptionInput {
  const date = new Date(nowMs + (7 + index) * 86400000);
  date.setHours(index % 2 ? 19 : 18, 0, 0, 0);
  return {
    date: date.toISOString().slice(0, 10),
    time: `${String(date.getHours()).padStart(2, "0")}:00`,
    location: "",
    cost: "",
    placeName: "",
    ...overrides,
  };
}

export function ensureFutureOption(
  item: CreateOptionInput,
  index: number,
  nowMs = Date.now(),
): CreateOptionInput {
  const fallback = newOptionInput(index, undefined, nowMs);
  const parsed = item.date && item.time ? new Date(`${item.date}T${item.time}`) : null;
  if (!parsed || Number.isNaN(parsed.getTime()) || parsed.getTime() <= nowMs + 3600000) {
    return { ...item, date: fallback.date, time: fallback.time };
  }
  return item;
}

function getDefaultStorage(): StorageLike | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadCreateDraft(
  storage: StorageLike | null = getDefaultStorage(),
  nowMs = Date.now(),
): CreateDraft | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(CREATE_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CreateDraft> | null;
    if (!parsed || typeof parsed !== "object") return null;
    if (parsed.version !== CREATE_DRAFT_VERSION) return null;
    if (!Array.isArray(parsed.optionInputs)) return null;

    const sanitizedOptions = parsed.optionInputs.slice(0, 5).map((item, index) => {
      const obj: Partial<CreateOptionInput> = item && typeof item === "object" ? item : {};
      const merged: CreateOptionInput = {
        ...newOptionInput(index, undefined, nowMs),
        date: typeof obj.date === "string" ? obj.date : newOptionInput(index, undefined, nowMs).date,
        time: typeof obj.time === "string" ? obj.time : newOptionInput(index, undefined, nowMs).time,
        location: typeof obj.location === "string" ? obj.location : "",
        cost: typeof obj.cost === "string" ? obj.cost : "",
        placeName: typeof obj.placeName === "string" ? obj.placeName : "",
        placeCategory: typeof obj.placeCategory === "string" ? obj.placeCategory : undefined,
        placeProvider: typeof obj.placeProvider === "string" ? obj.placeProvider : undefined,
        placeProviderId: typeof obj.placeProviderId === "string" ? obj.placeProviderId : undefined,
        placeLatitude: typeof obj.placeLatitude === "number" ? obj.placeLatitude : null,
        placeLongitude: typeof obj.placeLongitude === "number" ? obj.placeLongitude : null,
        placePriceLevel: typeof obj.placePriceLevel === "string" ? obj.placePriceLevel : undefined,
        ...(obj.placeProvider === "google"
          ? { placeName: undefined, placeLatitude: null, placeLongitude: null, placePriceLevel: undefined }
          : {}),
      };
      return ensureFutureOption(merged, index, nowMs);
    });

    while (sanitizedOptions.length < 2) {
      sanitizedOptions.push(newOptionInput(sanitizedOptions.length, undefined, nowMs));
    }

    return {
      version: CREATE_DRAFT_VERSION,
      step:
        Number.isInteger(parsed.step) && Number(parsed.step) >= 1 && Number(parsed.step) <= 2
          ? Number(parsed.step)
          : 1,
      title: typeof parsed.title === "string" ? parsed.title : "",
      description: typeof parsed.description === "string" ? parsed.description : "",
      location: typeof parsed.location === "string" ? parsed.location : "",
      discoveryCity: typeof parsed.discoveryCity === "string" ? parsed.discoveryCity : "Madinah",
      currency:
        typeof parsed.currency === "string" && isSupportedCurrency(parsed.currency)
          ? parsed.currency
          : "",
      expectedParticipants:
        typeof parsed.expectedParticipants === "string" ? parsed.expectedParticipants : "8",
      closeAt: typeof parsed.closeAt === "string" ? parsed.closeAt : "",
      optionDatesTouched: Boolean(parsed.optionDatesTouched),
      optionInputs: sanitizedOptions,
    };
  } catch {
    return null;
  }
}

export function saveCreateDraft(
  draft: Omit<CreateDraft, "version">,
  storage: StorageLike | null = getDefaultStorage(),
): boolean {
  if (!storage) return false;
  try {
    const payload: CreateDraft = {
      ...draft,
      version: CREATE_DRAFT_VERSION,
      optionInputs: draft.optionInputs.slice(0, 5).map((item) =>
        item.placeProvider === "google"
          ? { ...item, placeName: undefined, placeLatitude: null, placeLongitude: null, placePriceLevel: undefined }
          : item,
      ),
    };
    storage.setItem(CREATE_DRAFT_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function clearCreateDraft(storage: StorageLike | null = getDefaultStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(CREATE_DRAFT_KEY);
  } catch {
    // Ignore storage removal errors in restricted environments.
  }
}

export function validateCreateStep1(params: {
  title: string;
  optionInputs: CreateOptionInput[];
  ar: boolean;
}): Record<string, string> {
  const { title, optionInputs, ar } = params;
  const errors: Record<string, string> = {};
  const trimmedTitle = title.trim();

  if (!trimmedTitle) {
    errors["activity-title"] = ar ? "أدخل اسم الطلعة أولاً." : "Enter a plan title.";
  } else if (trimmedTitle.length > 200) {
    errors["activity-title"] = ar
      ? "يجب ألا يتجاوز اسم الطلعة ٢٠٠ حرف."
      : "Keep the plan title under 200 characters.";
  }

  optionInputs.forEach((item, index) => {
    const nameValue = (item.placeName ?? "").trim() || item.location.trim();
    if (!nameValue) {
      errors[`option-${index}-name`] = ar
        ? `أضف اسماً للخيار ${index + 1} أو اختر فكرة سريعة.`
        : `Add a name for Option ${index + 1} or tap a starter chip.`;
    }
    const costTrimmed = item.cost.trim();
    const cost = Number(costTrimmed);
    if (!costTrimmed || !Number.isFinite(cost) || cost < 0 || cost > 1000000) {
      errors[`option-${index}-cost`] = ar
        ? "أدخل سعراً صالحاً بين ٠ و١٬٠٠٠٬٠٠٠."
        : "Enter a valid price between 0 and 1,000,000.";
    }
  });

  return errors;
}

export function validateCreateStep2(params: {
  closeAt: string;
  expectedParticipants: string;
  optionInputs: CreateOptionInput[];
  ar: boolean;
  nowMs?: number;
}): Record<string, string> {
  const { closeAt, expectedParticipants, optionInputs, ar, nowMs = Date.now() } = params;
  const errors: Record<string, string> = {};

  const expected = Number(expectedParticipants || "8");
  if (!Number.isInteger(expected) || expected < 2 || expected > 500) {
    errors["guest-limit"] = ar
      ? "أدخل حداً للردود بين ٢ و٥٠٠."
      : "Enter a guest response limit between 2 and 500.";
  }

  let earliestOption = Infinity;
  optionInputs.forEach((item, index) => {
    if (!item.date) {
      errors[`option-${index}-date`] = ar ? "اختر تاريخاً صالحاً." : "Choose a valid date.";
    }
    if (!item.time) {
      errors[`option-${index}-time`] = ar ? "اختر وقتاً صالحاً." : "Choose a valid time.";
    }
    if (item.date && item.time) {
      const startsAt = new Date(`${item.date}T${item.time}`);
      if (Number.isNaN(startsAt.getTime()) || startsAt.getTime() <= nowMs) {
        errors[`option-${index}-date`] = ar
          ? "اختر تاريخاً ووقتاً في المستقبل."
          : "Choose a future date and time.";
      } else {
        earliestOption = Math.min(earliestOption, startsAt.getTime());
      }
    }
  });

  const deadline = new Date(closeAt);
  if (
    !closeAt ||
    Number.isNaN(deadline.getTime()) ||
    deadline.getTime() <= nowMs ||
    (Number.isFinite(earliestOption) && deadline.getTime() >= earliestOption)
  ) {
    errors["voting-deadline"] = ar
      ? "اختر موعداً لإغلاق التصويت بعد الآن وقبل أول خيار."
      : "Choose a voting deadline after now and before the first option.";
  }

  return errors;
}

export function getFirstInvalidFieldId(
  errors: Record<string, string>,
  optionCount: number,
): string | null {
  const ordered: string[] = ["activity-title"];
  for (let i = 0; i < optionCount; i += 1) {
    ordered.push(`option-${i}-name`, `option-${i}-cost`);
  }
  ordered.push("voting-deadline", "guest-limit");
  for (let i = 0; i < optionCount; i += 1) {
    ordered.push(`option-${i}-date`, `option-${i}-time`);
  }
  for (const id of ordered) {
    if (errors[id]) return id;
  }
  const keys = Object.keys(errors);
  return keys.length > 0 ? keys[0] : null;
}

export function countFilledOptionalFields(params: {
  location: string;
  description: string;
  expectedParticipants: string;
  closeAt: string;
  initialCloseAt: string;
  optionDatesTouched: boolean;
}): number {
  let count = 0;
  if (params.closeAt && params.closeAt !== params.initialCloseAt) count += 1;
  if (params.expectedParticipants.trim() && params.expectedParticipants.trim() !== "8") count += 1;
  if (params.location.trim()) count += 1;
  if (params.description.trim()) count += 1;
  if (params.optionDatesTouched) count += 1;
  return count;
}
