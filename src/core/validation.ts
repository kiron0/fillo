import { isChoiceWithOtherValue, isGridValue } from "./field-value-normalization";
import type { DetectedField, FillRequest, FillResult, ScanResult } from "./types";

export function isStringRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function hasOwnKey(value: Record<string, unknown>, key: string): boolean {
  return Object.hasOwn(value, key);
}

export function hasOnlyOwnEnumerableProperties(value: Record<string, unknown>): boolean {
  for (const key in value) {
    if (!hasOwnKey(value, key)) {
      return false;
    }
  }

  return true;
}

export function isDenseArrayOf(value: unknown, isItem: (item: unknown) => boolean): value is unknown[] {
  if (!Array.isArray(value)) {
    return false;
  }

  for (let index = 0; index < value.length; index += 1) {
    if (!Object.hasOwn(value, index) || !isItem(value[index])) {
      return false;
    }
  }

  return true;
}

export function hasOwnString(value: Record<string, unknown>, key: string): boolean {
  return hasOwnKey(value, key) && typeof value[key] === "string";
}

function hasOwnBoolean(value: Record<string, unknown>, key: string): boolean {
  return hasOwnKey(value, key) && typeof value[key] === "boolean";
}

export function isStringArray(value: unknown): value is string[] {
  return isDenseArrayOf(value, (item) => typeof item === "string");
}

function hasUniqueStrings(value: string[]): boolean {
  return new Set(value).size === value.length;
}

export function hasUniqueDetectedFieldIds(fields: unknown[]): boolean {
  const fieldIds = fields
    .filter(isStringRecord)
    .map((field) => field.id)
    .filter((fieldId): fieldId is string => typeof fieldId === "string");
  return hasUniqueStrings(fieldIds) && fieldIds.length === fields.length;
}

export function hasOwnOptionalString(value: Record<string, unknown>, key: string): boolean {
  return !(key in value) || (hasOwnKey(value, key) && (value[key] === undefined || typeof value[key] === "string"));
}

function hasOwnOptionalStringArray(value: Record<string, unknown>, key: string): boolean {
  const fieldValue = value[key];
  return (
    !(key in value) ||
    (hasOwnKey(value, key) && (fieldValue === undefined || isStringArray(fieldValue)))
  );
}

const allowedTypes = new Set(["text", "textarea", "radio", "checkbox", "dropdown", "scale", "date", "time", "grid"]);
const optionBackedTypes = new Set(["radio", "checkbox", "dropdown", "scale", "grid"]);
const otherOptionTypes = new Set(["radio", "checkbox"]);

export function isDetectedField(value: unknown): value is DetectedField {
  if (!isStringRecord(value)) {
    return false;
  }

  const field = value;
  const gridRows = field.gridRows;
  const gridRowIds = field.gridRowIds;
  const optionsValid = optionBackedTypes.has(field.type as string)
    ? hasOwnKey(field, "options") &&
      isStringArray(field.options)
    : hasOwnOptionalStringArray(field, "options");
  const textSubtypeValid =
    field.type === "text"
      ? !("textSubtype" in field) ||
        (hasOwnKey(field, "textSubtype") &&
          (field.textSubtype === undefined ||
            field.textSubtype === "text" ||
            field.textSubtype === "email" ||
            field.textSubtype === "number" ||
            field.textSubtype === "tel" ||
            field.textSubtype === "url"))
      : !("textSubtype" in field) || (hasOwnKey(field, "textSubtype") && field.textSubtype === undefined);
  const otherOptionValid =
    otherOptionTypes.has(field.type as string)
      ? hasOwnOptionalString(field, "otherOption") &&
        (typeof field.otherOption !== "string" || (isStringArray(field.options) && field.options.includes(field.otherOption)))
      : !("otherOption" in field) || (hasOwnKey(field, "otherOption") && field.otherOption === undefined);
  const gridMetadataValid =
    field.type === "grid"
      ? hasOwnKey(field, "gridRows") &&
        isStringArray(gridRows) &&
        (!("gridRowIds" in field) ||
          (hasOwnKey(field, "gridRowIds") &&
            (gridRowIds === undefined ||
              (isStringArray(gridRowIds) &&
                gridRowIds.length === gridRows.length &&
                hasUniqueStrings(gridRowIds))))) &&
        hasOwnKey(field, "gridMode") &&
        (field.gridMode === "radio" || field.gridMode === "checkbox")
      : !("gridRows" in field) && !("gridRowIds" in field) && !("gridMode" in field);
  const scaleMetadataValid =
    field.type === "scale"
      ? hasOwnOptionalString(field, "scaleLowLabel") && hasOwnOptionalString(field, "scaleHighLabel")
      : !("scaleLowLabel" in field) && !("scaleHighLabel" in field);

  return (
    hasOwnString(field, "id") &&
    hasOwnString(field, "label") &&
    hasOwnString(field, "normalizedLabel") &&
    hasOwnString(field, "type") &&
    allowedTypes.has(field.type as string) &&
    hasOwnBoolean(field, "required") &&
    textSubtypeValid &&
    optionsValid &&
    otherOptionValid &&
    gridMetadataValid &&
    scaleMetadataValid &&
    hasOwnOptionalString(field, "sectionKey") &&
    hasOwnOptionalString(field, "sectionTitle") &&
    hasOwnOptionalString(field, "helpText")
  );
}

export function isScanResult(value: unknown): value is ScanResult {
  if (!isStringRecord(value)) {
    return false;
  }

  return (
    hasOwnString(value, "title") &&
    hasOwnString(value, "url") &&
    hasOwnString(value, "formKey") &&
    hasOwnKey(value, "fields") &&
    isDenseArrayOf(value.fields, isDetectedField) &&
    hasUniqueDetectedFieldIds(value.fields)
  );
}

export function isFillResult(value: unknown): value is FillResult {
  if (!isStringRecord(value)) {
    return false;
  }

  return (
    hasOwnKey(value, "filledFieldIds") &&
    isStringArray(value.filledFieldIds) &&
    hasOwnKey(value, "skippedFieldIds") &&
    isStringArray(value.skippedFieldIds)
  );
}

export function isFieldValue(value: unknown): boolean {
  return value === null || typeof value === "string" || typeof value === "boolean" ||
    (typeof value === "number" && Number.isFinite(value)) ||
    isStringArray(value) || isChoiceWithOtherValue(value) || isGridValue(value);
}

export function isFillRequest(value: unknown): value is FillRequest {
  if (
    !isStringRecord(value) ||
    !hasOwnString(value, "formKey") ||
    !hasOwnKey(value, "values") ||
    !isStringRecord(value.values) ||
    !hasOnlyOwnEnumerableProperties(value.values) ||
    !Object.values(value.values).every(isFieldValue)
  ) {
    return false;
  }

  return (
    !("fields" in value) ||
    (hasOwnKey(value, "fields") &&
      isDenseArrayOf(value.fields, isDetectedField) &&
      hasUniqueDetectedFieldIds(value.fields))
  );
}
