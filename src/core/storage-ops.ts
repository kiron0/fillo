import { cleanFormUrl } from "./form-key";
import {
  hasOnlyOwnEnumerableProperties, hasOwnKey, hasOwnOptionalString, hasOwnString,
  hasUniqueDetectedFieldIds, isDenseArrayOf, isDetectedField, isFieldValue, isStringArray, isStringRecord,
} from "./validation";
import { storageGet, storageSet } from "./browser-api";
import { isEmailConsentField, normalizeFieldValueForField } from "./field-value-normalization";
import { normalizeProfileCandidate, profileKeyCandidates } from "./normalization";
import { DEFAULT_EXPORT_SELECTION, DEFAULT_SETTINGS } from "./types";
import type {
  AppSettings,
  ExportSelection,
  FieldValue,
  FormHistoryEntry,
  FormPreset,
  ImportedAppData,
  Profile,
  ProfileInputType,
  ProfileValue,
} from "./types";

export const STORAGE_KEYS = {
  profiles: "profiles",
  presets: "presets",
  history: "history",
  settings: "settings",
} as const;

type StorageShape = {
  [STORAGE_KEYS.profiles]?: Profile[];
  [STORAGE_KEYS.presets]?: FormPreset[];
  [STORAGE_KEYS.history]?: FormHistoryEntry[];
  [STORAGE_KEYS.settings]?: AppSettings;
};

const MAX_HISTORY_ENTRIES = 25;

const LEGACY_NO_MAPPING_SENTINEL = "__no_mapping__";

function hasOnlyAllowedOwnKeys(value: Record<string, unknown>, allowedKeys: ReadonlySet<string>): boolean {
  return Object.keys(value).every((key) => allowedKeys.has(key));
}

function hasOwnFiniteNumber(value: Record<string, unknown>, key: string): boolean {
  return hasOwnKey(value, key) && isFiniteNumber(value[key]);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isProfileValue(value: unknown): boolean {
  if (typeof value === "string" || typeof value === "boolean") {
    return true;
  }

  if (typeof value === "number") {
    return Number.isFinite(value);
  }

  return isStringArray(value);
}

function isProfileInputType(value: unknown): value is ProfileInputType {
  return (
    value === "text" ||
    value === "textarea" ||
    value === "date" ||
    value === "time" ||
    value === "number" ||
    value === "boolean" ||
    value === "radio" ||
    value === "checkbox" ||
    value === "dropdown" ||
    value === "scale"
  );
}

function isInputTypeCompatibleWithProfileValue(
  inputType: ProfileInputType,
  value: ProfileValue,
): boolean {
  switch (inputType) {
    case "checkbox":
      return Array.isArray(value);
    case "boolean":
      return typeof value === "boolean";
    case "number":
      return typeof value === "number";
    default:
      return typeof value === "string";
  }
}

function getInputTypeSpecificity(inputType: ProfileInputType): number {
  return inputType === "text" ? 0 : 1;
}

function isAppSettings(value: unknown): value is AppSettings {
  return (
    isStringRecord(value) &&
    (!("defaultProfileId" in value) ||
      (hasOwnKey(value, "defaultProfileId") && (value.defaultProfileId === null || typeof value.defaultProfileId === "string"))) &&
    hasOwnKey(value, "autoLoadMatchingProfile") &&
    typeof value.autoLoadMatchingProfile === "boolean" &&
    hasOwnKey(value, "confirmBeforeFill") &&
    typeof value.confirmBeforeFill === "boolean" &&
    hasOwnKey(value, "showBackupSection") &&
    typeof value.showBackupSection === "boolean"
  );
}

function isProfile(value: unknown): value is Profile {
  if (!isStringRecord(value) || !hasOwnKey(value, "values") || !isStringRecord(value.values) || !hasOnlyOwnEnumerableProperties(value.values)) {
    return false;
  }

  return (
    hasOwnString(value, "id") &&
    hasOwnString(value, "name") &&
    hasOwnFiniteNumber(value, "createdAt") &&
    hasOwnFiniteNumber(value, "updatedAt") &&
    Object.values(value.values).every(isProfileValue) &&
    (!("inputTypes" in value) ||
      (hasOwnKey(value, "inputTypes") &&
        isStringRecord(value.inputTypes) &&
        hasOnlyOwnEnumerableProperties(value.inputTypes) &&
        Object.values(value.inputTypes).every(isProfileInputType))) &&
    (!("aliases" in value) ||
      (hasOwnKey(value, "aliases") &&
        isStringRecord(value.aliases) &&
        hasOnlyOwnEnumerableProperties(value.aliases) &&
        Object.values(value.aliases).every(
          (aliasList) => isStringArray(aliasList),
        )))
  );
}

function normalizeProfile(profile: Profile): Profile {
  const { aliases, inputTypes, ...rest } = profile;
  const claimedKeyCandidates = new Set<string>();
  const canonicalKeyBySourceKey = new Map<string, string>();
  const normalizedValues = Object.fromEntries(
    Object.entries(profile.values).filter(([key]) => {
      const candidates = profileKeyCandidates(key);
      const conflictingCandidate = candidates.find((candidate) => claimedKeyCandidates.has(candidate));
      if (conflictingCandidate) {
        const canonicalKey = canonicalKeyBySourceKey.get(conflictingCandidate);
        if (canonicalKey) {
          canonicalKeyBySourceKey.set(key, canonicalKey);
        }
        return false;
      }

      for (const candidate of candidates) {
        claimedKeyCandidates.add(candidate);
        canonicalKeyBySourceKey.set(candidate, key);
      }
      canonicalKeyBySourceKey.set(key, key);

      return true;
    }),
  );
  const liveValueKeys = new Set(Object.keys(normalizedValues));
  const keyCandidateOwners = new Map<string, string>();
  for (const key of liveValueKeys) {
    for (const candidate of profileKeyCandidates(key)) {
      if (!keyCandidateOwners.has(candidate)) {
        keyCandidateOwners.set(candidate, key);
      }
    }
  }
  const normalizedInputTypes = inputTypes
    ? Object.fromEntries(
        (() => {
          const inputTypesByCanonicalKey = new Map<
            string,
            {
              inputType: ProfileInputType;
              compatible: boolean;
              fromCanonical: boolean;
            }
          >();

          for (const [key, inputType] of Object.entries(inputTypes)) {
            const canonicalKey = canonicalKeyBySourceKey.get(key) ?? key;
            if (
              !liveValueKeys.has(canonicalKey) ||
              !isProfileInputType(inputType)
            ) {
              continue;
            }

            const candidate = {
              inputType,
              compatible: isInputTypeCompatibleWithProfileValue(
                inputType,
                normalizedValues[canonicalKey] as ProfileValue,
              ),
              fromCanonical: key === canonicalKey,
            };
            const selected = inputTypesByCanonicalKey.get(canonicalKey);

            if (!selected) {
              if (!candidate.fromCanonical && !candidate.compatible) {
                continue;
              }
              inputTypesByCanonicalKey.set(canonicalKey, candidate);
              continue;
            }

            if (!selected.compatible && candidate.compatible) {
              inputTypesByCanonicalKey.set(canonicalKey, candidate);
              continue;
            }

            if (
              selected.compatible &&
              candidate.compatible &&
              getInputTypeSpecificity(candidate.inputType) >
                getInputTypeSpecificity(selected.inputType)
            ) {
              inputTypesByCanonicalKey.set(canonicalKey, candidate);
              continue;
            }

            if (
              selected.compatible === candidate.compatible &&
              candidate.fromCanonical &&
              !selected.fromCanonical
            ) {
              inputTypesByCanonicalKey.set(canonicalKey, candidate);
            }
          }

          return Array.from(inputTypesByCanonicalKey.entries()).map(
            ([key, value]) => [key, value.inputType] as const,
          );
        })(),
      )
    : undefined;
  const normalizedAliases = aliases
    ? Object.fromEntries(
        (() => {
          const seenAliasOwners = new Map<string, string>();
          const aliasesByCanonicalKey = new Map<string, string[]>();

          for (const [key, aliasList] of Object.entries(aliases)) {
            const canonicalKey = canonicalKeyBySourceKey.get(key) ?? key;
            if (!liveValueKeys.has(canonicalKey)) {
              continue;
            }

            const existingAliases = aliasesByCanonicalKey.get(canonicalKey);
            if (existingAliases) {
              existingAliases.push(...aliasList);
            } else {
              aliasesByCanonicalKey.set(canonicalKey, [...aliasList]);
            }
          }

          return Array.from(aliasesByCanonicalKey.entries())
          .map(([key, aliases]) => {
            const ownKeyCandidates = new Set(profileKeyCandidates(key));
            const seenAliasSignatures = new Set<string>();
            const uniqueAliases: string[] = [];

            for (const alias of aliases) {
              const trimmedAlias = alias.trim();
              const aliasSignature = normalizeProfileCandidate(trimmedAlias);
              const conflictingKeyOwner = keyCandidateOwners.get(aliasSignature);
              const conflictingAliasOwner = seenAliasOwners.get(aliasSignature);
              if (
                !aliasSignature ||
                ownKeyCandidates.has(aliasSignature) ||
                (conflictingKeyOwner !== undefined && conflictingKeyOwner !== key) ||
                (conflictingAliasOwner !== undefined && conflictingAliasOwner !== key) ||
                seenAliasSignatures.has(aliasSignature)
              ) {
                continue;
              }

              seenAliasSignatures.add(aliasSignature);
              seenAliasOwners.set(aliasSignature, key);
              uniqueAliases.push(trimmedAlias);
            }

            return [key, uniqueAliases] as const;
          })
          .filter(([, aliases]) => aliases.length > 0);
        })(),
      )
    : undefined;

  return {
    ...rest,
    values: normalizedValues,
    ...(normalizedInputTypes && Object.keys(normalizedInputTypes).length > 0
      ? { inputTypes: normalizedInputTypes }
      : {}),
    ...(normalizedAliases && Object.keys(normalizedAliases).length > 0 ? { aliases: normalizedAliases } : {}),
  };
}

function isPresetSectionSnapshot(value: unknown): boolean {
  return (
    isStringRecord(value) &&
    hasOwnString(value, "id") &&
    hasOwnString(value, "title") &&
    hasOwnFiniteNumber(value, "updatedAt") &&
    hasOwnKey(value, "fieldIds") &&
    isStringArray(value.fieldIds)
  );
}

function isFormPreset(value: unknown): value is FormPreset {
  if (!isStringRecord(value) || !hasOwnKey(value, "values") || !isStringRecord(value.values) || !hasOnlyOwnEnumerableProperties(value.values)) {
    return false;
  }

  return (
    hasOwnString(value, "id") &&
    hasOwnString(value, "formKey") &&
    hasOwnString(value, "name") &&
    hasOwnFiniteNumber(value, "createdAt") &&
    hasOwnFiniteNumber(value, "updatedAt") &&
    hasOwnKey(value, "fields") &&
    isDenseArrayOf(value.fields, isDetectedField) &&
    hasUniqueDetectedFieldIds(value.fields) &&
    Object.values(value.values).every(isFieldValue) &&
    hasOwnOptionalString(value, "formTitle") &&
    hasOwnOptionalString(value, "formUrl") &&
    (!("mappings" in value) ||
      (hasOwnKey(value, "mappings") &&
        isStringRecord(value.mappings) &&
        hasOnlyOwnEnumerableProperties(value.mappings) &&
        Object.values(value.mappings).every((item) => typeof item === "string"))) &&
    (!("unmappedFieldIds" in value) ||
      (hasOwnKey(value, "unmappedFieldIds") && isStringArray(value.unmappedFieldIds))) &&
    (!("excludedFieldIds" in value) ||
      (hasOwnKey(value, "excludedFieldIds") && isStringArray(value.excludedFieldIds))) &&
    (!("sections" in value) || (hasOwnKey(value, "sections") && isDenseArrayOf(value.sections, isPresetSectionSnapshot))) &&
    (!("mappingSchemaVersion" in value) || (hasOwnKey(value, "mappingSchemaVersion") && value.mappingSchemaVersion === 2))
  );
}

function isFormHistoryEntry(value: unknown): value is FormHistoryEntry {
  return (
    isStringRecord(value) &&
    hasOwnString(value, "id") &&
    hasOwnString(value, "formKey") &&
    hasOwnString(value, "formTitle") &&
    hasOwnOptionalString(value, "formUrl") &&
    hasOwnKey(value, "lastUsedProfileId") &&
    (value.lastUsedProfileId === null || typeof value.lastUsedProfileId === "string") &&
    (!("lastUsedProfileName" in value) ||
      (hasOwnKey(value, "lastUsedProfileName") && (value.lastUsedProfileName === null || typeof value.lastUsedProfileName === "string"))) &&
    hasOwnFiniteNumber(value, "lastFilledAt") &&
    hasOwnFiniteNumber(value, "filledFieldCount") &&
    hasOwnFiniteNumber(value, "skippedFieldCount")
  );
}

function isExportSelection(value: unknown): value is ExportSelection {
  const allowedKeys = new Set(["profiles", "presets", "settings", "history"]);
  return (
    isStringRecord(value) &&
    hasOnlyAllowedOwnKeys(value, allowedKeys) &&
    hasOwnKey(value, "profiles") &&
    typeof value.profiles === "boolean" &&
    hasOwnKey(value, "presets") &&
    typeof value.presets === "boolean" &&
    hasOwnKey(value, "settings") &&
    typeof value.settings === "boolean" &&
    hasOwnKey(value, "history") &&
    typeof value.history === "boolean"
  );
}

function isPartialExportSelection(value: unknown): value is Partial<ExportSelection> {
  const allowedKeys = new Set(["profiles", "presets", "settings", "history"]);
  return (
    isStringRecord(value) &&
    hasOnlyAllowedOwnKeys(value, allowedKeys) &&
    (!("profiles" in value) || (hasOwnKey(value, "profiles") && typeof value.profiles === "boolean")) &&
    (!("presets" in value) || (hasOwnKey(value, "presets") && typeof value.presets === "boolean")) &&
    (!("settings" in value) || (hasOwnKey(value, "settings") && typeof value.settings === "boolean")) &&
    (!("history" in value) || (hasOwnKey(value, "history") && typeof value.history === "boolean"))
  );
}

export function validateImportedAppData(payload: unknown): payload is ImportedAppData {
  return (
    isStringRecord(payload) &&
    hasOwnKey(payload, "version") &&
    payload.version === 1 &&
    (!("profiles" in payload) || (hasOwnKey(payload, "profiles") && isDenseArrayOf(payload.profiles, isProfile))) &&
    (!("presets" in payload) || (hasOwnKey(payload, "presets") && isDenseArrayOf(payload.presets, isFormPreset))) &&
    (!("settings" in payload) || (hasOwnKey(payload, "settings") && isAppSettings(payload.settings))) &&
    (!("history" in payload) || (hasOwnKey(payload, "history") && isDenseArrayOf(payload.history, isFormHistoryEntry))) &&
    (!("selection" in payload) ||
      (hasOwnKey(payload, "selection") &&
        isPartialExportSelection(payload.selection) &&
        isExportSelection({ ...DEFAULT_EXPORT_SELECTION, ...payload.selection })))
  );
}

function normalizePreset(preset: FormPreset): FormPreset {
  const {
    formUrl,
    mappings: rawMappings,
    unmappedFieldIds: rawUnmappedFieldIds,
    excludedFieldIds: rawExcludedFieldIds,
    sections: rawSections,
    mappingSchemaVersion,
    values: rawValues,
    ...rest
  } = preset;
  const cleanUrl = formUrl && cleanFormUrl(formUrl);
  const fields = rest.fields.filter((field) => !isEmailConsentField(field));
  const activeFieldsById = rest.fields.length > 0 ? new Map(fields.map((field) => [field.id, field])) : null;
  const mappings = rawMappings ? { ...rawMappings } : undefined;
  const values = activeFieldsById
    ? Object.fromEntries(
        Object.entries(rawValues)
          .filter(([fieldId]) => activeFieldsById.has(fieldId))
          .map(([fieldId, value]) => {
            const field = activeFieldsById.get(fieldId);
            const normalizedValue = field ? normalizeFieldValueForField(field, value) : value;
            return normalizedValue === undefined ? null : ([fieldId, normalizedValue] as const);
          })
          .filter((entry): entry is readonly [string, FieldValue] => Boolean(entry)),
      )
    : rawValues;
  const unmappedFieldIds = new Set(rawUnmappedFieldIds ?? []);

  if (mappingSchemaVersion !== 2 && mappings) {
    for (const [fieldId, mappingKey] of Object.entries(mappings)) {
      if (mappingKey === LEGACY_NO_MAPPING_SENTINEL) {
        delete mappings[fieldId];
        unmappedFieldIds.add(fieldId);
      }
    }
  }

  const normalizedUnmappedFieldIds = Array.from(unmappedFieldIds);
  const normalizedMappings =
    mappings
      ? Object.fromEntries(Object.entries(mappings).filter(([fieldId]) => !activeFieldsById || activeFieldsById.has(fieldId)))
      : undefined;
  const mappedFieldIds = new Set(Object.keys(normalizedMappings ?? {}));
  const normalizedUnmappedFieldIdsInSchema = activeFieldsById
    ? normalizedUnmappedFieldIds.filter((fieldId) => activeFieldsById.has(fieldId) && !mappedFieldIds.has(fieldId))
    : normalizedUnmappedFieldIds.filter((fieldId) => !mappedFieldIds.has(fieldId));
  const normalizedExcludedFieldIds = activeFieldsById
    ? rawExcludedFieldIds?.filter((fieldId) => activeFieldsById.has(fieldId))
    : rawExcludedFieldIds;
  const normalizedSections = rawSections
    ? Array.from(
        rawSections
          .map((section) => ({
            ...section,
            fieldIds: activeFieldsById ? section.fieldIds.filter((fieldId) => activeFieldsById.has(fieldId)) : section.fieldIds,
          }))
          .filter((section) => section.fieldIds.length > 0)
          .reduce<Map<string, (typeof rawSections)[number]>>((map, section) => {
            const previous = map.get(section.id);
            if (!previous || section.updatedAt >= previous.updatedAt) {
              map.set(section.id, section);
            }
            return map;
          }, new Map())
          .values(),
      )
    : undefined;

  return {
    ...rest,
    fields,
    ...(cleanUrl ? { formUrl: cleanUrl } : {}),
    values,
    ...(normalizedMappings && Object.keys(normalizedMappings).length ? { mappings: normalizedMappings } : {}),
    ...(normalizedUnmappedFieldIdsInSchema.length ? { unmappedFieldIds: normalizedUnmappedFieldIdsInSchema } : {}),
    ...(normalizedExcludedFieldIds?.length ? { excludedFieldIds: Array.from(new Set(normalizedExcludedFieldIds)) } : {}),
    ...(normalizedSections?.length
      ? { sections: normalizedSections.map((section) => ({ ...section, fieldIds: Array.from(new Set(section.fieldIds)) })) }
      : {}),
    ...(mappingSchemaVersion === 2 ? { mappingSchemaVersion } : {}),
  };
}

function normalizePresetCollection(presets: FormPreset[]): FormPreset[] {
  return dedupePresets(presets.filter(isFormPreset).map(normalizePreset));
}

function dedupePresets(presets: FormPreset[]): FormPreset[] {
  const normalizedPresets = presets
    .map((preset, index) => ({ preset, index }))
    .sort(
      (left, right) =>
        left.preset.updatedAt - right.preset.updatedAt || left.index - right.index,
    );
  const seenIds = new Set<string>();
  const seenFormKeys = new Set<string>();
  const deduped: FormPreset[] = [];

  for (let index = normalizedPresets.length - 1; index >= 0; index -= 1) {
    const preset = normalizedPresets[index]!.preset;
    if (seenIds.has(preset.id) || seenFormKeys.has(preset.formKey)) {
      continue;
    }

    seenIds.add(preset.id);
    seenFormKeys.add(preset.formKey);
    deduped.push(preset);
  }

  return deduped.reverse();
}

function normalizeProfileCollection(profiles: Profile[]): Profile[] {
  const latestById = new Map<string, Profile>();

  for (const profile of profiles.filter(isProfile).map(normalizeProfile)) {
    const previous = latestById.get(profile.id);
    if (!previous || profile.updatedAt >= previous.updatedAt) {
      latestById.set(profile.id, profile);
    }
  }

  return Array.from(latestById.values());
}

function normalizeHistoryEntry(
  entry: FormHistoryEntry,
  profiles: ReadonlyMap<string, Profile>,
): FormHistoryEntry {
  const profile = entry.lastUsedProfileId ? profiles.get(entry.lastUsedProfileId) : undefined;
  const formUrl = entry.formUrl && cleanFormUrl(entry.formUrl);
  return {
    id: entry.id,
    formKey: entry.formKey,
    formTitle: entry.formTitle,
    ...(formUrl ? { formUrl } : {}),
    lastUsedProfileId: profile?.id ?? null,
    lastUsedProfileName: profile?.name ?? null,
    lastFilledAt: entry.lastFilledAt,
    filledFieldCount: entry.filledFieldCount,
    skippedFieldCount: entry.skippedFieldCount,
  };
}

function normalizeHistoryEntries(
  history: FormHistoryEntry[],
  profiles: Profile[] = [],
): FormHistoryEntry[] {
  const latestByFormKey = new Map<string, FormHistoryEntry>();

  for (const entry of history.filter(isFormHistoryEntry)) {
    const previous = latestByFormKey.get(entry.formKey);
    if (!previous || entry.lastFilledAt >= previous.lastFilledAt) {
      latestByFormKey.set(entry.formKey, entry);
    }
  }

  const byId = new Map(profiles.map((profile) => [profile.id, profile]));
  return Array.from(latestByFormKey.values())
    .sort((left, right) => right.lastFilledAt - left.lastFilledAt)
    .slice(0, MAX_HISTORY_ENTRIES)
    .map((entry) => normalizeHistoryEntry(entry, byId));
}

function normalizeSettings(settings: AppSettings | undefined, profiles: Profile[]): AppSettings {
  const nextSettings: AppSettings = {
    defaultProfileId: settings?.defaultProfileId ?? null,
    autoLoadMatchingProfile: settings?.autoLoadMatchingProfile ?? DEFAULT_SETTINGS.autoLoadMatchingProfile,
    confirmBeforeFill: settings?.confirmBeforeFill ?? DEFAULT_SETTINGS.confirmBeforeFill,
    showBackupSection: settings?.showBackupSection ?? DEFAULT_SETTINGS.showBackupSection,
  };
  if (nextSettings.defaultProfileId && !profiles.some((profile) => profile.id === nextSettings.defaultProfileId)) {
    nextSettings.defaultProfileId = null;
  }

  return nextSettings;
}

export async function readProfilesDirect(): Promise<Profile[]> {
  const result = await storageGet<StorageShape>([STORAGE_KEYS.profiles]);
  return Array.isArray(result.profiles) ? normalizeProfileCollection(result.profiles) : [];
}

export async function readPresetsDirect(): Promise<FormPreset[]> {
  const result = await storageGet<StorageShape>([STORAGE_KEYS.presets]);
  return Array.isArray(result.presets) ? normalizePresetCollection(result.presets) : [];
}

function normalizeOverview(result: StorageShape) {
  const profiles = Array.isArray(result.profiles) ? normalizeProfileCollection(result.profiles) : [];
  return {
    profiles,
    history: Array.isArray(result.history) ? normalizeHistoryEntries(result.history, profiles) : [],
    settings: normalizeSettings(isAppSettings(result.settings) ? result.settings : undefined, profiles),
  };
}

export async function readOverviewDirect() {
  return normalizeOverview(await storageGet<StorageShape>([STORAGE_KEYS.profiles, STORAGE_KEYS.settings, STORAGE_KEYS.history]));
}

export async function readHistoryDirect(): Promise<FormHistoryEntry[]> {
  const result = await storageGet<StorageShape>([STORAGE_KEYS.profiles, STORAGE_KEYS.history]);
  return normalizeOverview(result).history;
}

export async function readSettingsDirect(): Promise<AppSettings> {
  const result = await storageGet<StorageShape>([STORAGE_KEYS.profiles, STORAGE_KEYS.settings]);
  return normalizeOverview(result).settings;
}

export async function readAllDirect(): Promise<Required<StorageShape>> {
  const result = await storageGet<StorageShape>(Object.values(STORAGE_KEYS));
  return {
    ...normalizeOverview(result),
    presets: Array.isArray(result.presets) ? normalizePresetCollection(result.presets) : [],
  };
}

export async function writeAllDirect(data: Required<StorageShape>): Promise<void> {
  await storageSet(data);
}

export async function saveProfileDirect(profile: Profile): Promise<void> {
  const profiles = await readProfilesDirect();
  const normalized = normalizeProfile(profile);
  const existingIndex = profiles.findIndex((item) => item.id === profile.id);

  if (existingIndex >= 0) {
    profiles[existingIndex] = normalized;
  } else {
    profiles.push(normalized);
  }

  await storageSet({ [STORAGE_KEYS.profiles]: profiles });
}

export async function deleteProfileDirect(profileId: string): Promise<void> {
  const { profiles, settings, history } = await readOverviewDirect();
  const nextState: StorageShape = {
    [STORAGE_KEYS.profiles]: profiles.filter((item) => item.id !== profileId),
  };
  const nextHistory = history.map((entry) =>
    entry.lastUsedProfileId === profileId
      ? {
          ...entry,
          lastUsedProfileId: null,
          lastUsedProfileName: null,
        }
      : entry,
  );

  if (settings.defaultProfileId === profileId) {
    nextState[STORAGE_KEYS.settings] = {
      ...settings,
      defaultProfileId: null,
    };
  }

  if (
    nextHistory.some(
      (entry, index) =>
        entry.lastUsedProfileId !== history[index]?.lastUsedProfileId ||
        entry.lastUsedProfileName !== history[index]?.lastUsedProfileName,
    )
  ) {
    nextState[STORAGE_KEYS.history] = nextHistory;
  }

  await storageSet(nextState);
}

export async function savePresetDirect(preset: FormPreset): Promise<void> {
  const normalizedPreset = normalizePreset(preset);
  const presets = await readPresetsDirect();
  const existingIndex = presets.findIndex((item) => item.id === normalizedPreset.id || item.formKey === normalizedPreset.formKey);

  if (existingIndex >= 0) {
    presets[existingIndex] = normalizedPreset;
  } else {
    presets.push(normalizedPreset);
  }

  await storageSet({ [STORAGE_KEYS.presets]: dedupePresets(presets) });
}

export async function deletePresetDirect(presetId: string): Promise<void> {
  const presets = await readPresetsDirect();
  await storageSet({
    [STORAGE_KEYS.presets]: presets.filter((item) => item.id !== presetId),
  });
}

export async function saveSettingsDirect(settings: AppSettings): Promise<void> {
  const profiles = await readProfilesDirect();
  await storageSet({
    [STORAGE_KEYS.settings]: normalizeSettings(settings, profiles),
  });
}

export async function saveHistoryEntryDirect(entry: FormHistoryEntry): Promise<void> {
  const result = await storageGet<StorageShape>([STORAGE_KEYS.profiles, STORAGE_KEYS.history]);
  const profiles = Array.isArray(result.profiles) ? normalizeProfileCollection(result.profiles) : [];
  const history = Array.isArray(result.history) ? result.history : [];
  await storageSet({
    [STORAGE_KEYS.history]: normalizeHistoryEntries([...history, entry], profiles),
  });
}

export async function clearHistoryDirect(): Promise<void> {
  await storageSet({ [STORAGE_KEYS.history]: [] });
}

export async function clearAllDataDirect(): Promise<void> {
  await writeAllDirect({
    profiles: [],
    presets: [],
    history: [],
    settings: DEFAULT_SETTINGS,
  });
}

export async function importAppDataDirect(payload: ImportedAppData): Promise<void> {
  if (!isStringRecord(payload) || payload.version !== 1) {
    throw new Error("Import payload must be a version 1 backup.");
  }

  if (!validateImportedAppData(payload)) {
    throw new Error("Import payload must be a valid version 1 backup with well-formed profiles, presets, settings, and history.");
  }

  const currentState = await readAllDirect();
  const nextProfiles = Array.isArray(payload.profiles) ? normalizeProfileCollection(payload.profiles) : currentState.profiles;
  const nextPresets = Array.isArray(payload.presets) ? normalizePresetCollection(payload.presets) : currentState.presets;
  const nextHistory = normalizeHistoryEntries(Array.isArray(payload.history) ? payload.history : currentState.history, nextProfiles);
  await writeAllDirect({
    profiles: nextProfiles,
    presets: nextPresets,
    history: nextHistory,
    settings: normalizeSettings(payload.settings ? { ...DEFAULT_SETTINGS, ...payload.settings } : currentState.settings, nextProfiles),
  });
}
