import { hasBrowserRuntime } from "../../core/browser-api";
import {
  clearAllData,
  clearHistory,
  deletePreset,
  deleteProfile,
  exportAppData,
  getAppData,
  getPresets,
  getProfiles,
  getSettings,
  importAppData,
  saveProfile,
  savePreset,
  saveSettings,
} from "../../core/storage";
import { isValidDateValue, isValidTimeValue } from "../../core/field-value-normalization";
import {
  normalizeProfileCandidate,
  normalizeText,
  profileKeyCandidates,
  toProfileLabel,
} from "../../core/normalization";
import { validateImportedAppData } from "../../core/storage-ops";
import { DEFAULT_EXPORT_SELECTION } from "../../core/types";
import type {
  AppSettings,
  ExportSelection,
  FormHistoryEntry,
  FormPreset,
  ImportedAppData,
  Profile,
  ProfileInputType,
  ProfileValue,
} from "../../core/types";

const statusNode = document.querySelector<HTMLParagraphElement>("#status")!;
const defaultProfileSelect = document.querySelector<HTMLSelectElement>("#default-profile")!;
const autoLoadCheckbox = document.querySelector<HTMLInputElement>("#auto-load-profile")!;
const confirmBeforeFillCheckbox = document.querySelector<HTMLInputElement>("#confirm-before-fill")!;
const showBackupSectionCheckbox = document.querySelector<HTMLInputElement>("#show-backup-section")!;
const addProfileButton = document.querySelector<HTMLButtonElement>("#add-profile")!;
const profilesContainer = document.querySelector<HTMLDivElement>("#profiles")!;
const presetsContainer = document.querySelector<HTMLDivElement>("#presets")!;
const historyContainer = document.querySelector<HTMLDivElement>("#history");
const backupSection = document.querySelector<HTMLDivElement>("#backup-section")!;
const exportButton = document.querySelector<HTMLButtonElement>("#export-data")!;
const importButton = document.querySelector<HTMLButtonElement>("#import-data")!;
const clearDataButton = document.querySelector<HTMLButtonElement>("#clear-data")!;
const clearHistoryButton = document.querySelector<HTMLButtonElement>("#clear-history");
const backupPayload = document.querySelector<HTMLTextAreaElement>("#backup-payload")!;
const storageSummary = document.querySelector<HTMLDivElement>("#storage-summary");
const exportProfilesCheckbox = document.querySelector<HTMLInputElement>("#export-profiles");
const exportPresetsCheckbox = document.querySelector<HTMLInputElement>("#export-presets");
const exportSettingsCheckbox = document.querySelector<HTMLInputElement>("#export-settings");
const exportHistoryCheckbox = document.querySelector<HTMLInputElement>("#export-history");
const importProfilesCheckbox = document.querySelector<HTMLInputElement>("#import-profiles");
const importPresetsCheckbox = document.querySelector<HTMLInputElement>("#import-presets");
const importSettingsCheckbox = document.querySelector<HTMLInputElement>("#import-settings");
const importHistoryCheckbox = document.querySelector<HTMLInputElement>("#import-history");

const state: {
  profiles: Profile[];
  presets: FormPreset[];
  history: FormHistoryEntry[];
  settings: AppSettings;
} = {
  profiles: [],
  presets: [],
  history: [],
  settings: {
    defaultProfileId: null,
    autoLoadMatchingProfile: true,
    confirmBeforeFill: true,
    showBackupSection: false,
  },
};

let settingsSaveQueue: Promise<void> = Promise.resolve();
let latestSettingsRequestId = 0;

function setStatus(message: string): void {
  statusNode.textContent = message;
}

function readSettingsControls(): AppSettings {
  return {
    defaultProfileId: defaultProfileSelect.value || null,
    autoLoadMatchingProfile: autoLoadCheckbox.checked,
    confirmBeforeFill: confirmBeforeFillCheckbox.checked,
    showBackupSection: showBackupSectionCheckbox.checked,
  };
}

function restoreSettingsControls(settings: AppSettings): void {
  state.settings = settings;
  renderDefaultProfileOptions();
  autoLoadCheckbox.checked = settings.autoLoadMatchingProfile;
  confirmBeforeFillCheckbox.checked = settings.confirmBeforeFill;
  showBackupSectionCheckbox.checked = settings.showBackupSection;
  backupSection.classList.toggle("hidden", !settings.showBackupSection);
}

function readExportSelectionControls(): ExportSelection {
  return {
    profiles: exportProfilesCheckbox?.checked ?? DEFAULT_EXPORT_SELECTION.profiles,
    presets: exportPresetsCheckbox?.checked ?? DEFAULT_EXPORT_SELECTION.presets,
    settings: exportSettingsCheckbox?.checked ?? DEFAULT_EXPORT_SELECTION.settings,
    history: exportHistoryCheckbox?.checked ?? DEFAULT_EXPORT_SELECTION.history,
  };
}

function readImportSelectionControls(): ExportSelection {
  return {
    profiles: importProfilesCheckbox?.checked ?? DEFAULT_EXPORT_SELECTION.profiles,
    presets: importPresetsCheckbox?.checked ?? DEFAULT_EXPORT_SELECTION.presets,
    settings: importSettingsCheckbox?.checked ?? DEFAULT_EXPORT_SELECTION.settings,
    history: importHistoryCheckbox?.checked ?? DEFAULT_EXPORT_SELECTION.history,
  };
}

const PROFILE_INPUT_TYPE_OPTIONS: ReadonlyArray<{
  value: ProfileInputType;
  label: string;
}> = [
  { value: "text", label: "Short answer" },
  { value: "textarea", label: "Paragraph" },
  { value: "date", label: "Date" },
  { value: "time", label: "Time" },
  { value: "number", label: "Number" },
  { value: "boolean", label: "Yes / No" },
  { value: "radio", label: "Multiple choice" },
  { value: "checkbox", label: "Checkboxes" },
  { value: "dropdown", label: "Dropdown" },
  { value: "scale", label: "Linear scale" },
] as const;

function isImportedData(value: unknown): value is ImportedAppData {
  return validateImportedAppData(value);
}

function createEmptyProfile(): Profile {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    name: "New Profile",
    values: {},
    inputTypes: {},
    aliases: {},
    createdAt: now,
    updatedAt: now,
  };
}

function inferProfileInputType(
  value: ProfileValue,
  explicitType?: ProfileInputType,
): ProfileInputType {
  if (explicitType) {
    return explicitType;
  }

  if (Array.isArray(value)) {
    return "checkbox";
  }

  if (typeof value === "number") {
    return "number";
  }

  if (typeof value === "boolean") {
    return "boolean";
  }

  return "text";
}

function getProfileInputPlaceholder(inputType: ProfileInputType): string {
  switch (inputType) {
    case "textarea":
      return "Paragraph answer";
    case "date":
      return "YYYY-MM-DD";
    case "time":
      return "HH:MM";
    case "number":
      return "Number";
    case "radio":
    case "dropdown":
    case "scale":
      return "Selected option";
    case "checkbox":
      return "Option 1, Option 2";
    default:
      return "Your answer";
  }
}

function getProfileValueFieldLabel(inputType: ProfileInputType): string {
  switch (inputType) {
    case "textarea":
      return "Profile value (paragraph)";
    case "date":
      return "Profile value (date)";
    case "time":
      return "Profile value (time)";
    case "number":
      return "Profile value (number)";
    case "boolean":
      return "Profile value (yes or no)";
    case "radio":
      return "Profile value (choice)";
    case "checkbox":
      return "Profile value (choices)";
    case "dropdown":
      return "Profile value (dropdown option)";
    case "scale":
      return "Profile value (scale option)";
    default:
      return "Profile value";
  }
}

function isValidProfileKeyFormat(key: string): boolean {
  return /^[A-Za-z][A-Za-z0-9_-]*$/.test(key);
}

function getProfileKeySignature(key: string): string {
  return normalizeText(toProfileLabel(key));
}

function createFieldStack(labelText: string, control: HTMLElement): HTMLLabelElement {
  const field = document.createElement("label");
  field.className = "value-field";

  const label = document.createElement("span");
  label.className = "value-field-label";
  label.textContent = labelText;

  field.append(label, control);
  return field;
}

function serializeProfileValue(
  value: ProfileValue,
  inputType: ProfileInputType,
): string {
  if (inputType === "checkbox") {
    return Array.isArray(value) ? value.join(", ") : String(value ?? "");
  }

  if (inputType === "boolean") {
    return typeof value === "boolean" ? String(value) : String(value ?? "");
  }

  return Array.isArray(value) ? value.join(", ") : String(value ?? "");
}

function renderProfileValueEditor(
  container: HTMLElement,
  inputType: ProfileInputType,
  value: ProfileValue,
): void {
  container.replaceChildren();

  if (inputType === "textarea" || inputType === "checkbox") {
    const textarea = document.createElement("textarea");
    textarea.rows = inputType === "textarea" ? 3 : 2;
    textarea.dataset.role = "profile-value";
    textarea.placeholder = getProfileInputPlaceholder(inputType);
    textarea.value = serializeProfileValue(value, inputType);
    container.append(textarea);
    return;
  }

  if (inputType === "boolean") {
    const select = document.createElement("select");
    select.dataset.role = "profile-value";
    const serializedValue = serializeProfileValue(value, inputType);

    if (serializedValue !== "true" && serializedValue !== "false") {
      const invalidOption = document.createElement("option");
      invalidOption.value = serializedValue;
      invalidOption.textContent = `Invalid saved value: ${serializedValue}`;
      invalidOption.selected = true;
      select.append(invalidOption);
    }

    for (const optionValue of ["true", "false"] as const) {
      const option = document.createElement("option");
      option.value = optionValue;
      option.textContent = optionValue === "true" ? "Yes" : "No";
      option.selected = serializedValue === optionValue;
      select.append(option);
    }
    container.append(select);
    return;
  }

  const input = document.createElement("input");
  input.dataset.role = "profile-value";
  input.placeholder = getProfileInputPlaceholder(inputType);
  input.type = "text";
  if (inputType === "date") {
    input.inputMode = "numeric";
  }
  if (inputType === "time") {
    input.inputMode = "decimal";
  }
  if (inputType === "number") {
    input.inputMode = "decimal";
  }
  input.value = serializeProfileValue(value, inputType);
  container.append(input);
}

function readProfileValueEditorValue(row: HTMLElement): string {
  const field = row.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
    '[data-role="profile-value"]',
  );
  return field?.value ?? "";
}

function getProfileRowKey(row: HTMLElement): string {
  return (
    row.querySelector<HTMLInputElement>('[data-role="profile-key"]')?.value.trim() ??
    ""
  );
}

function getProfileRowOriginalKey(row: HTMLElement): string {
  return row.dataset.originalKey?.trim() ?? "";
}

function isProfileRowUsingOriginalKey(row: HTMLElement): boolean {
  const originalKey = getProfileRowOriginalKey(row);
  return originalKey.length > 0 && getProfileRowKey(row) === originalKey;
}

function getProfileRowOriginalInputType(row: HTMLElement): ProfileInputType | undefined {
  return row.dataset.originalInputType as ProfileInputType | undefined;
}

function getProfileRowOriginalValue(row: HTMLElement): string {
  return row.dataset.originalValue ?? "";
}

function getProfileRowOriginalParsedValue(row: HTMLElement): ProfileValue | undefined {
  const raw = row.dataset.originalParsedValue;
  if (raw === undefined) {
    return undefined;
  }

  try {
    return JSON.parse(raw) as ProfileValue;
  } catch {
    return undefined;
  }
}

function getProfileRowAliases(row: HTMLElement): string[] {
  return (
    row.querySelector<HTMLInputElement>('[data-role="profile-aliases"]')?.value ?? ""
  )
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function getProfileRowOriginalAliases(row: HTMLElement): string[] {
  const raw = row.dataset.originalAliases;
  if (!raw) {
    return [];
  }

  try {
    const parsed = JSON.parse(raw) as string[];
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function getAliasSignature(alias: string): string {
  return normalizeProfileCandidate(alias);
}

function areProfileRowAliasesUnchanged(row: HTMLElement): boolean {
  const current = Array.from(new Set(getProfileRowAliases(row).map(getAliasSignature))).sort();
  const original = Array.from(new Set(getProfileRowOriginalAliases(row).map(getAliasSignature))).sort();

  if (current.length !== original.length) {
    return false;
  }

  return current.every((item, index) => item === original[index]);
}

function getProfileRowInputType(row: HTMLElement): ProfileInputType | undefined {
  return row.querySelector<HTMLSelectElement>('[data-role="profile-input-type"]')
    ?.value as ProfileInputType | undefined;
}

function isProfileRowBlank(row: HTMLElement): boolean {
  const key = getProfileRowKey(row);
  const inputType = getProfileRowInputType(row);
  const rawValue = readProfileValueEditorValue(row).trim();
  const aliases = getProfileRowAliases(row);

  if (key || aliases.length > 0) {
    return false;
  }

  if (!rawValue) {
    return true;
  }

  if (inputType === "boolean" && rawValue === "false") {
    return true;
  }

  return normalizeText(rawValue) === normalizeText(getProfileInputPlaceholder(inputType ?? "text"));
}

function getProfileRowValidationMessage(
  row: HTMLElement,
  seenKeys: Set<string>,
  seenAliases: Map<string, { key: string; alias: string; row: HTMLElement }>,
  allKeyCandidates: Map<string, { key: string; candidate: string; row: HTMLElement }>,
  allKeySignatures: Map<string, { key: string; row: HTMLElement }>,
  seenSignatures: Map<string, { key: string; row: HTMLElement }>,
): string | null {
  if (isProfileRowBlank(row)) {
    return null;
  }

  const key = getProfileRowKey(row);
  const inputType = getProfileRowInputType(row);
  const rawValue = readProfileValueEditorValue(row);
  const normalizedKey = key.toLowerCase();

  if (!key) {
    return "Profile key is required.";
  }

  const originalKey = getProfileRowOriginalKey(row);
  const isGrandfatheredLegacyKey =
    originalKey.length > 0 && key === originalKey && !isValidProfileKeyFormat(originalKey);

  if (!isValidProfileKeyFormat(key) && !isGrandfatheredLegacyKey) {
    return "Profile key must start with a letter and use only letters, numbers, _ or -.";
  }

  if (seenKeys.has(normalizedKey)) {
    return `Profile key "${key}" is duplicated.`;
  }

  seenKeys.add(normalizedKey);

  const keySignature = getProfileKeySignature(key);
  const conflictingSignature = seenSignatures.get(keySignature);
  if (conflictingSignature && conflictingSignature.key.toLowerCase() !== normalizedKey) {
    const priorRowUsesOriginalKey = isProfileRowUsingOriginalKey(conflictingSignature.row);
    const currentRowUsesOriginalKey = isProfileRowUsingOriginalKey(row);
    if (!(priorRowUsesOriginalKey && currentRowUsesOriginalKey)) {
      return `Profile key "${key}" conflicts with "${conflictingSignature.key}". Keep one stable key and move wording variations to aliases.`;
    }
  } else if (!conflictingSignature) {
    seenSignatures.set(keySignature, { key, row });
  }

  const conflictingBuiltInCandidate = allKeyCandidates.get(keySignature);
  if (conflictingBuiltInCandidate && conflictingBuiltInCandidate.row !== row) {
    const priorRowUsesOriginalKey = isProfileRowUsingOriginalKey(conflictingBuiltInCandidate.row);
    const currentRowUsesOriginalKey = isProfileRowUsingOriginalKey(row);
    if (!(priorRowUsesOriginalKey && currentRowUsesOriginalKey)) {
      return `Profile key "${key}" conflicts with "${conflictingBuiltInCandidate.key}". Keep one stable key and move wording variations to aliases.`;
    }
  }

  const conflictingAlias = seenAliases.get(keySignature);
  if (conflictingAlias && conflictingAlias.row !== row) {
    const priorAliasesUnchanged = areProfileRowAliasesUnchanged(conflictingAlias.row);
    const currentRowUsesOriginalKey = isProfileRowUsingOriginalKey(row);
    if (!(priorAliasesUnchanged && currentRowUsesOriginalKey)) {
      return `Profile key "${key}" conflicts with alias "${conflictingAlias.alias}" on "${conflictingAlias.key}".`;
    }
  }

  if (!inputType) {
    return "Choose an input style.";
  }

  const originalInputType = getProfileRowOriginalInputType(row);
  const originalValue = getProfileRowOriginalValue(row);
  const isGrandfatheredLegacyValue =
    originalInputType === inputType && rawValue === originalValue;

  if (inputType === "boolean") {
    if (!isGrandfatheredLegacyValue && rawValue !== "true" && rawValue !== "false") {
      return "Choose Yes or No.";
    }
  }

  if (inputType === "checkbox" && !isGrandfatheredLegacyValue) {
    const items = rawValue
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    if (items.length === 0) {
      return "Add at least one checkbox option.";
    }
  }

  if (!isGrandfatheredLegacyValue && inputType !== "boolean" && inputType !== "checkbox") {
    const trimmedValue = rawValue.trim();
    if (!trimmedValue) {
      return "Profile value is required.";
    }

    if (
      normalizeText(trimmedValue) ===
      normalizeText(getProfileInputPlaceholder(inputType))
    ) {
      return "Replace the example placeholder with a real value.";
    }

    if (inputType === "date" && !isValidDateValue(trimmedValue)) {
      return "Use YYYY-MM-DD for date values.";
    }

    if (inputType === "time" && !isValidTimeValue(trimmedValue)) {
      return "Use 24-hour HH:MM for time values.";
    }

    if (inputType === "number" && !Number.isFinite(Number(trimmedValue))) {
      return "Enter a valid number.";
    }
  }

  const ownKeyCandidates = new Set(profileKeyCandidates(key));
  const seenAliasesInRow = new Map<string, string>();
  for (const alias of getProfileRowAliases(row)) {
    const aliasSignature = getAliasSignature(alias);
    if (!aliasSignature) {
      continue;
    }

    if (ownKeyCandidates.has(aliasSignature)) {
      const currentAliasesUnchanged = areProfileRowAliasesUnchanged(row);
      const currentRowUsesOriginalKey = isProfileRowUsingOriginalKey(row);
      if (!(currentAliasesUnchanged && currentRowUsesOriginalKey)) {
        return `Alias "${alias}" is already covered by the profile key "${key}".`;
      }
      continue;
    }

    const priorAliasInRow = seenAliasesInRow.get(aliasSignature);
    if (priorAliasInRow) {
      return `Alias "${alias}" is duplicated in this field.`;
    }
    seenAliasesInRow.set(aliasSignature, alias);

    const aliasKeyConflict =
      allKeySignatures.get(aliasSignature) ??
      allKeyCandidates.get(aliasSignature);
    if (aliasKeyConflict && aliasKeyConflict.row !== row) {
      const priorKeyUnchanged = isProfileRowUsingOriginalKey(aliasKeyConflict.row);
      const currentAliasesUnchanged = areProfileRowAliasesUnchanged(row);
      if (!(priorKeyUnchanged && currentAliasesUnchanged)) {
        return `Alias "${alias}" conflicts with key "${aliasKeyConflict.key}".`;
      }
    }

    const priorAliasConflict = seenAliases.get(aliasSignature);
    if (priorAliasConflict && priorAliasConflict.row !== row) {
      const priorAliasesUnchanged = areProfileRowAliasesUnchanged(priorAliasConflict.row);
      const currentAliasesUnchanged = areProfileRowAliasesUnchanged(row);
      if (!(priorAliasesUnchanged && currentAliasesUnchanged)) {
        return `Alias "${alias}" conflicts with alias "${priorAliasConflict.alias}" on "${priorAliasConflict.key}".`;
      }
      continue;
    }

    if (!priorAliasConflict) {
      seenAliases.set(aliasSignature, { key, alias, row });
    }
  }

  return null;
}

function setProfileRowValidationState(row: HTMLElement, message: string | null): void {
  row.dataset.invalid = message ? "true" : "false";

  let errorNode = row.querySelector<HTMLParagraphElement>(".value-row-error");
  if (!message) {
    errorNode?.remove();
    return;
  }

  if (!errorNode) {
    errorNode = document.createElement("p");
    errorNode.className = "value-row-error";
    row.append(errorNode);
  }

  errorNode.textContent = message;
}

function validateProfileCard(card: HTMLElement): string | null {
  const rows = Array.from(card.querySelectorAll<HTMLElement>(".value-row"));
  const seenKeys = new Set<string>();
  const seenAliases = new Map<string, { key: string; alias: string; row: HTMLElement }>();
  const allKeyCandidates = new Map<string, { key: string; candidate: string; row: HTMLElement }>();
  const seenSignatures = new Map<string, { key: string; row: HTMLElement }>();
  const allKeySignatures = new Map<string, { key: string; row: HTMLElement }>();
  let firstError: string | null = null;

  for (const row of rows) {
    const key = getProfileRowKey(row);
    if (!key) {
      continue;
    }

    const signature = getProfileKeySignature(key);
    if (!allKeySignatures.has(signature)) {
      allKeySignatures.set(signature, { key, row });
    }

    for (const candidate of profileKeyCandidates(key)) {
      const candidateSignature = normalizeText(candidate);
      if (!candidateSignature || candidateSignature === signature) {
        continue;
      }

      if (!allKeyCandidates.has(candidateSignature)) {
        allKeyCandidates.set(candidateSignature, { key, candidate, row });
      }
    }
  }

  for (const row of rows) {
    const message = getProfileRowValidationMessage(
      row,
      seenKeys,
      seenAliases,
      allKeyCandidates,
      allKeySignatures,
      seenSignatures,
    );
    setProfileRowValidationState(row, message);
    if (!firstError && message) {
      firstError = message;
    }
  }

  return firstError;
}

function renderDefaultProfileOptions(): void {
  defaultProfileSelect.replaceChildren();

  const none = document.createElement("option");
  none.value = "";
  none.textContent = "No default profile";
  defaultProfileSelect.append(none);

  for (const profile of state.profiles) {
    const option = document.createElement("option");
    option.value = profile.id;
    option.textContent = profile.name;
    option.selected = state.settings.defaultProfileId === profile.id;
    defaultProfileSelect.append(option);
  }
}

function createProfileValueRow(
  key: string,
  value: ProfileValue,
  inputType: ProfileInputType,
  aliases: string[],
  onDelete: () => void,
): HTMLElement {
  let currentInputType = inputType;
  const initialSerializedValue = serializeProfileValue(value, inputType);
  const row = document.createElement("div");
  row.className = "value-row";
  row.dataset.originalKey = key;
  row.dataset.originalInputType = inputType;
  row.dataset.originalValue = initialSerializedValue;
  row.dataset.originalParsedValue = JSON.stringify(value);
  row.dataset.originalAliases = JSON.stringify(aliases);

  const topRow = document.createElement("div");
  topRow.className = "value-row-top";

  const keyInput = document.createElement("input");
  keyInput.dataset.role = "profile-key";
  keyInput.placeholder = "fullName";
  keyInput.value = key;

  const inputTypeSelect = document.createElement("select");
  inputTypeSelect.dataset.role = "profile-input-type";

  for (const optionConfig of PROFILE_INPUT_TYPE_OPTIONS) {
    const option = document.createElement("option");
    option.value = optionConfig.value;
    option.textContent = optionConfig.label;
    option.selected = optionConfig.value === inputType;
    inputTypeSelect.append(option);
  }

  const removeButton = document.createElement("button");
  removeButton.type = "button";
  removeButton.className = "button value-row-remove";
  removeButton.textContent = "Remove";
  removeButton.addEventListener("click", onDelete);

  topRow.append(keyInput, inputTypeSelect, removeButton);

  const valuePanel = document.createElement("div");
  valuePanel.className = "profile-value-editor";

  const valueHint = document.createElement("p");
  valueHint.className = "value-row-hint";
  valueHint.textContent =
    inputType === "checkbox"
      ? "Enter multiple values separated by commas."
      : "This value will be adapted to matching Google Form fields.";

  renderProfileValueEditor(valuePanel, inputType, value);

  const bottomRow = document.createElement("div");
  bottomRow.className = "value-row-bottom";

  const aliasInput = document.createElement("input");
  aliasInput.dataset.role = "profile-aliases";
  aliasInput.value = aliases.join(", ");
  aliasInput.placeholder = "Aliases: applicant name, legal name";

  const keyField = createFieldStack("Profile key (example: fullName)", keyInput);
  const inputTypeField = createFieldStack("Input style", inputTypeSelect);
  const valueField = createFieldStack(
    getProfileValueFieldLabel(inputType),
    valuePanel,
  );
  const aliasesField = createFieldStack("Match aliases", aliasInput);

  topRow.replaceChildren(keyField, inputTypeField, removeButton);

  const bindValueValidationReset = (): void => {
    const valueControl = row.querySelector<HTMLElement>('[data-role="profile-value"]');
    valueControl?.addEventListener("input", () => {
      setProfileRowValidationState(row, null);
    });
    valueControl?.addEventListener("change", () => {
      setProfileRowValidationState(row, null);
    });
  };

  inputTypeSelect.addEventListener("change", () => {
    const nextType = inputTypeSelect.value as ProfileInputType;
    valueHint.textContent =
      nextType === "checkbox"
        ? "Enter multiple values separated by commas."
        : "This value will be adapted to matching Google Form fields.";
    const currentValue = parseValue(
      readProfileValueEditorValue(row),
      currentInputType,
    );
    currentInputType = nextType;
    renderProfileValueEditor(valuePanel, nextType, currentValue);
    valueField.querySelector<HTMLElement>(".value-field-label")!.textContent =
      getProfileValueFieldLabel(nextType);
    setProfileRowValidationState(row, null);
    bindValueValidationReset();
  });

  keyInput.addEventListener("input", () => {
    setProfileRowValidationState(row, null);
  });
  aliasInput.addEventListener("input", () => {
    setProfileRowValidationState(row, null);
  });

  bottomRow.append(valueField, aliasesField);
  row.append(topRow, valueHint, bottomRow);
  bindValueValidationReset();
  return row;
}

function parseValue(
  raw: string,
  inputType: ProfileInputType | undefined,
): ProfileValue {
  if (inputType === "checkbox") {
    return raw
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  }

  if (inputType === "number") {
    const trimmed = raw.trim();
    if (!trimmed) {
      return raw;
    }

    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : raw;
  }

  if (inputType === "boolean") {
    const normalized = raw.trim().toLowerCase();
    if (normalized === "true") {
      return true;
    }

    if (normalized === "false") {
      return false;
    }
  }

  return raw;
}

function createProfileCard(profile: Profile): HTMLElement {
  const card = document.createElement("article");
  card.className = "card";
  card.dataset.profileId = profile.id;

  const nameInput = document.createElement("input");
  nameInput.value = profile.name;
  nameInput.dataset.role = "profile-name";

  const meta = document.createElement("p");
  meta.className = "profile-meta";
  const aliasCount = Object.values(profile.aliases ?? {}).reduce((total, items) => total + items.length, 0);
  meta.textContent = `${Object.keys(profile.values).length} saved value${Object.keys(profile.values).length === 1 ? "" : "s"}${aliasCount > 0 ? ` | ${aliasCount} alias${aliasCount === 1 ? "" : "es"}` : ""}`;

  const values = document.createElement("div");
  values.className = "profile-values";

  const addValueRow = (
    key = "",
    value: ProfileValue = "",
    aliases: string[] = [],
    inputType: ProfileInputType = inferProfileInputType(value),
  ): void => {
    const row = createProfileValueRow(key, value, inputType, aliases, () => row.remove());
    values.append(row);
  };

  for (const [key, value] of Object.entries(profile.values)) {
    addValueRow(
      key,
      value,
      profile.aliases && Object.hasOwn(profile.aliases, key) ? profile.aliases[key] : [],
      inferProfileInputType(value, profile.inputTypes && Object.hasOwn(profile.inputTypes, key) ? profile.inputTypes[key] : undefined),
    );
  }

  const actions = document.createElement("div");
  actions.className = "card-actions";

  const addEntryButton = document.createElement("button");
  addEntryButton.textContent = "Add field";
  addEntryButton.addEventListener("click", () => addValueRow());

  const saveButton = document.createElement("button");
  saveButton.className = "button accent";
  saveButton.textContent = "Save profile";
  saveButton.addEventListener("click", () => {
    void persistProfile(card, profile).catch((error) => {
      setStatus(error instanceof Error ? error.message : "Unable to save profile.");
    });
  });

  const deleteButton = document.createElement("button");
  deleteButton.textContent = "Delete profile";
  deleteButton.addEventListener("click", () => {
    if (!confirmAction(`Delete profile "${profile.name}"?`)) {
      return;
    }

    void deleteProfile(profile.id)
      .then(() => {
        state.profiles = state.profiles.filter((item) => item.id !== profile.id);
        state.history = state.history.map((entry) =>
          entry.lastUsedProfileId === profile.id
            ? {
                ...entry,
                lastUsedProfileId: null,
                lastUsedProfileName: null,
              }
            : entry,
        );
        if (state.settings.defaultProfileId === profile.id) {
          state.settings = {
            ...state.settings,
            defaultProfileId: null,
          };
        }
        renderDefaultProfileOptions();
        renderHistory();
        card.remove();
        if (!state.profiles.length) {
          renderProfiles();
        }
        renderPrivacySummary();
        setStatus(`Deleted profile "${profile.name}".`);
      })
      .catch((error) => {
        setStatus(error instanceof Error ? error.message : "Unable to delete profile.");
      });
  });

  actions.append(addEntryButton, saveButton, deleteButton);
  card.append(nameInput, meta, values, actions);
  return card;
}

function updatePresetCardMeta(card: HTMLElement, preset: FormPreset): void {
  const meta = card.querySelector<HTMLParagraphElement>(".preset-meta");
  if (!meta) {
    return;
  }

  meta.textContent = `${preset.fields.length} field${preset.fields.length === 1 ? "" : "s"} | Updated ${new Date(preset.updatedAt).toLocaleString()}`;
}

function createPresetCard(preset: FormPreset): HTMLElement {
  const card = document.createElement("article");
  card.className = "card";
  card.dataset.presetId = preset.id;

  const titleInput = document.createElement("input");
  titleInput.value = preset.name;

  const meta = document.createElement("p");
  meta.className = "preset-meta";
  meta.textContent = `${preset.fields.length} field${preset.fields.length === 1 ? "" : "s"} | Updated ${new Date(preset.updatedAt).toLocaleString()}`;

  const saveButton = document.createElement("button");
  saveButton.className = "button accent";
  saveButton.textContent = "Rename";
  saveButton.addEventListener("click", async () => {
    try {
      const nextPreset: FormPreset = {
        ...preset,
        name: titleInput.value.trim() || preset.name,
        updatedAt: Date.now(),
      };
      await savePreset(nextPreset);
      const savedPreset =
        (await getPresets()).find((item) => item.formKey === nextPreset.formKey) ??
        nextPreset;
      const presetIndex = state.presets.findIndex(
        (item) =>
          item.id === preset.id ||
          item.id === savedPreset.id ||
          item.formKey === savedPreset.formKey,
      );
      if (presetIndex >= 0) {
        state.presets[presetIndex] = savedPreset;
      }
      Object.assign(preset, savedPreset);
      card.dataset.presetId = savedPreset.id;
      titleInput.value = savedPreset.name;
      updatePresetCardMeta(card, savedPreset);
      setStatus("Updated preset name.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Unable to rename saved form.");
    }
  });

  const deleteButton = document.createElement("button");
  deleteButton.textContent = "Delete";
  deleteButton.addEventListener("click", () => {
    if (!confirmAction(`Delete saved form "${preset.name}"?`)) {
      return;
    }

    void deletePreset(preset.id)
      .then(() => {
        state.presets = state.presets.filter((item) => item.id !== preset.id);
        card.remove();
        if (!state.presets.length) {
          renderPresets();
        }
        renderPrivacySummary();
        setStatus(`Deleted saved form "${preset.name}".`);
      })
      .catch((error) => {
        setStatus(error instanceof Error ? error.message : "Unable to delete saved form.");
      });
  });

  const actions = document.createElement("div");
  actions.className = "card-actions";
  actions.append(saveButton, deleteButton);

  card.append(titleInput, meta, actions);
  return card;
}

async function findSavedProfile(profile: Profile): Promise<Profile> {
  const profiles = await getProfiles();
  const exact = profiles.find((item) => item.id === profile.id);
  if (exact) return exact;

  // Some storage providers may rewrite ids. Never identify a profile by name alone.
  const candidates = profiles.filter((item) => item.createdAt === profile.createdAt);
  return candidates.length === 1 ? candidates[0] : profile;
}

async function persistProfile(card: HTMLElement, profile: Profile): Promise<void> {
  const validationError = validateProfileCard(card);
  if (validationError) {
    throw new Error(validationError);
  }

  const nameInput = card.querySelector<HTMLInputElement>('[data-role="profile-name"]')!;
  const rows = Array.from(card.querySelectorAll<HTMLElement>(".value-row"));
  const values: Profile["values"] = Object.create(null);
  const inputTypes: NonNullable<Profile["inputTypes"]> = Object.create(null);
  const aliases: NonNullable<Profile["aliases"]> = Object.create(null);

  for (const row of rows) {
    const key = row
      .querySelector<HTMLInputElement>('[data-role="profile-key"]')
      ?.value.trim();
    if (!key) {
      continue;
    }
    const inputType =
      row.querySelector<HTMLSelectElement>('[data-role="profile-input-type"]')
        ?.value as ProfileInputType | undefined;
    const rawValue = readProfileValueEditorValue(row);
    const originalKey = getProfileRowOriginalKey(row);
    const originalInputType = getProfileRowOriginalInputType(row);
    const originalValue = getProfileRowOriginalValue(row);
    const originalParsedValue = getProfileRowOriginalParsedValue(row);
    const isUnchangedLegacyValue =
      key === originalKey &&
      inputType === originalInputType &&
      rawValue === originalValue &&
      originalParsedValue !== undefined;

    values[key] = isUnchangedLegacyValue
      ? originalParsedValue
      : parseValue(rawValue, inputType);
    if (inputType) {
      inputTypes[key] = inputType;
    }
    const aliasValues = (
      row.querySelector<HTMLInputElement>('[data-role="profile-aliases"]')
        ?.value ?? ""
    )
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    if (aliasValues.length > 0) {
      aliases[key] = aliasValues;
    }
  }

  const next: Profile = {
    ...profile,
    name: nameInput.value.trim() || profile.name,
    values,
    inputTypes,
    aliases,
    updatedAt: Date.now(),
  };

  await saveProfile(next);
  const savedProfile = await findSavedProfile(next);
  const profileIndex = state.profiles.findIndex(
    (item) => item.id === profile.id || item.id === savedProfile.id,
  );
  if (profileIndex >= 0) {
    state.profiles[profileIndex] = savedProfile;
  }
  Object.assign(profile, savedProfile);
  if (state.settings.defaultProfileId === next.id && savedProfile.id !== next.id) {
    state.settings = {
      ...state.settings,
      defaultProfileId: savedProfile.id,
    };
    await saveSettings(state.settings);
    state.settings = await getSettings();
  }
  state.history = state.history.map((entry) =>
    entry.lastUsedProfileId === next.id ||
    entry.lastUsedProfileId === savedProfile.id
      ? {
          ...entry,
          lastUsedProfileId: savedProfile.id,
          lastUsedProfileName: savedProfile.name,
        }
      : entry,
  );
  const refreshedCard = createProfileCard(savedProfile);
  card.replaceWith(refreshedCard);
  renderDefaultProfileOptions();
  renderHistory();
  renderPrivacySummary();
  setStatus(`Saved profile "${savedProfile.name}".`);
}

function renderProfiles(): void {
  profilesContainer.replaceChildren();

  if (!state.profiles.length) {
    const empty = document.createElement("p");
    empty.className = "profile-meta";
    empty.textContent = "No profiles yet. Add one to map repeated data like name, email, or student ID.";
    profilesContainer.append(empty);
    return;
  }

  for (const profile of state.profiles) {
    profilesContainer.append(createProfileCard(profile));
  }
}

function renderPresets(): void {
  presetsContainer.replaceChildren();

  if (!state.presets.length) {
    const empty = document.createElement("p");
    empty.className = "preset-meta";
    empty.textContent = "No saved forms yet. Forms you review in the popup will be saved automatically.";
    presetsContainer.append(empty);
    return;
  }

  for (const preset of state.presets) {
    presetsContainer.append(createPresetCard(preset));
  }
}

function renderHistory(): void {
  historyContainer?.replaceChildren();
  if (!historyContainer) {
    return;
  }

  if (!state.history.length) {
    const empty = document.createElement("p");
    empty.className = "preset-meta";
    empty.textContent = "No fills recorded yet. Recent forms and profile usage will appear here after a fill run.";
    historyContainer.append(empty);
    return;
  }

  for (const entry of state.history) {
    const card = document.createElement("article");
    card.className = "card";
    const title = document.createElement("p");
    title.className = "history-item-title";
    title.textContent = entry.formTitle;
    const meta = document.createElement("p");
    meta.className = "preset-meta";
    meta.textContent = `Last used ${new Date(entry.lastFilledAt).toLocaleString()}${entry.lastUsedProfileName ? ` with ${entry.lastUsedProfileName}` : ""} | Filled ${entry.filledFieldCount}, skipped ${entry.skippedFieldCount}`;
    card.append(title, meta);
    historyContainer.append(card);
  }
}

function renderPrivacySummary(): void {
  storageSummary?.replaceChildren();
  if (!storageSummary) {
    return;
  }

  for (const line of [
    `${state.profiles.length} profile${state.profiles.length === 1 ? "" : "s"} stored locally`,
    `${state.presets.length} saved form${state.presets.length === 1 ? "" : "s"} stored locally`,
    `${state.history.length} history entr${state.history.length === 1 ? "y" : "ies"} stored locally`,
  ]) {
    const item = document.createElement("p");
    item.className = "preset-meta";
    item.textContent = line;
    storageSummary.append(item);
  }
}

async function refresh(): Promise<void> {
  const { profiles, presets, history, settings } = await getAppData();
  state.profiles = profiles;
  state.presets = presets;
  state.history = history;
  state.settings = settings;

  renderDefaultProfileOptions();
  autoLoadCheckbox.checked = settings.autoLoadMatchingProfile;
  confirmBeforeFillCheckbox.checked = settings.confirmBeforeFill;
  showBackupSectionCheckbox.checked = settings.showBackupSection;
  backupSection.classList.toggle("hidden", !settings.showBackupSection);
  renderProfiles();
  renderPresets();
  renderHistory();
  renderPrivacySummary();
}

function syncBackupSectionVisibility(): void {
  backupSection.classList.toggle("hidden", !showBackupSectionCheckbox.checked);
}

function confirmAction(message: string): boolean {
  try {
    return window.confirm(message) === true;
  } catch {
    return false;
  }
}

function createBackupFilename(timestamp: number): string {
  return `fillo-backup-${new Date(timestamp).toISOString().replace(/[:.]/g, "-")}.json`;
}

function downloadBackupPayload(payloadText: string, timestamp: number): boolean {
  if (typeof URL.createObjectURL !== "function" || typeof URL.revokeObjectURL !== "function") {
    return false;
  }

  const link = document.createElement("a");
  const objectUrl = URL.createObjectURL(
    new Blob([payloadText], { type: "application/json" }),
  );

  link.href = objectUrl;
  link.download = createBackupFilename(timestamp);
  link.style.display = "none";
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
  return true;
}

async function runTopLevelAction(task: () => Promise<void>, fallbackMessage: string): Promise<void> {
  try {
    await task();
  } catch (error) {
    setStatus(error instanceof Error ? error.message : fallbackMessage);
  }
}

async function persistSettingsFromControls(): Promise<void> {
  const requestId = ++latestSettingsRequestId;
  const settings = readSettingsControls();
  settingsSaveQueue = settingsSaveQueue
    .catch(() => undefined)
    .then(async () => {
      try {
        await saveSettings(settings);
        const saved = await getSettings();
        if (requestId === latestSettingsRequestId) {
          restoreSettingsControls(saved);
        }
      } catch (error) {
        if (requestId !== latestSettingsRequestId) {
          return;
        }

        try {
          const storedSettings = await getSettings();
          if (requestId !== latestSettingsRequestId) return;
          restoreSettingsControls(storedSettings);
        } catch {
          // If re-reading settings also fails, keep current controls and still show the original save error.
        }
        setStatus(error instanceof Error ? error.message : "Unable to save settings.");
      }
    });

  await settingsSaveQueue;
}

defaultProfileSelect.addEventListener("change", () => {
  void persistSettingsFromControls();
});

autoLoadCheckbox.addEventListener("change", () => {
  void persistSettingsFromControls();
});

confirmBeforeFillCheckbox.addEventListener("change", () => {
  void persistSettingsFromControls();
});

showBackupSectionCheckbox.addEventListener("change", () => {
  syncBackupSectionVisibility();
  void persistSettingsFromControls();
});

addProfileButton.addEventListener("click", () => {
  void runTopLevelAction(async () => {
    const profile = createEmptyProfile();
    await saveProfile(profile);
    const savedProfile = await findSavedProfile(profile);
    const existingIndex = state.profiles.findIndex(
      (item) => item.id === profile.id || item.id === savedProfile.id,
    );
    if (existingIndex >= 0) {
      state.profiles[existingIndex] = savedProfile;
    } else {
      state.profiles = [...state.profiles, savedProfile];
    }
    renderDefaultProfileOptions();
    if (state.profiles.length === 1) {
      renderProfiles();
    } else {
      profilesContainer.append(createProfileCard(savedProfile));
    }
    renderPrivacySummary();
    setStatus("Added a new profile.");
  }, "Unable to add profile.");
});

exportButton.addEventListener("click", () => {
  void runTopLevelAction(async () => {
    const exported = await exportAppData(readExportSelectionControls());
    const payloadText = JSON.stringify(exported, null, 2);
    backupPayload.value = payloadText;
    const downloaded = downloadBackupPayload(payloadText, exported.exportedAt);
    setStatus(downloaded ? "Downloaded local backup and copied it to the text area." : "Exported local data to the text area.");
  }, "Unable to export local data.");
});

importButton.addEventListener("click", () => {
  void runTopLevelAction(async () => {
    let payload: unknown;

    try {
      payload = JSON.parse(backupPayload.value);
    } catch {
      throw new Error("Invalid backup JSON. Paste a complete Fillo backup.");
    }

    if (!isImportedData(payload)) {
      throw new Error("Import payload must be a valid version 1 backup with well-formed profiles, presets, settings, and history.");
    }

    const selection = readImportSelectionControls();
    const sections = (Object.keys(selection) as (keyof ExportSelection)[])
      .filter((key) => selection[key] && payload[key] !== undefined);
    if (!sections.length) {
      throw new Error("Select at least one section present in the backup.");
    }
    if (!confirmAction(`Replace saved ${sections.join(", ")} with the backup? Unsaved edits will be lost.`)) {
      return;
    }
    await importAppData(payload, selection);
    backupPayload.value = "";
    await refresh();
    setStatus("Imported local data.");
  }, "Invalid import payload.");
});

clearDataButton.addEventListener("click", () => {
  void runTopLevelAction(async () => {
    if (!confirmAction("Clear every saved profile, preset, history entry, and setting?")) {
      return;
    }
    await clearAllData();
    backupPayload.value = "";
    await refresh();
    setStatus("Cleared all local data.");
  }, "Unable to clear local data.");
});

clearHistoryButton?.addEventListener("click", () => {
  void runTopLevelAction(async () => {
    if (!confirmAction("Clear the saved form history for this browser?")) {
      return;
    }
    await clearHistory();
    state.history = [];
    renderHistory();
    renderPrivacySummary();
    setStatus("Cleared form history.");
  }, "Unable to clear form history.");
});

if (!hasBrowserRuntime()) {
  setStatus("Open this page from your browser's extension manager or the extension popup.");
} else {
  void refresh().catch((error) => {
    setStatus(error instanceof Error ? error.message : "Failed to load settings");
  });
}
