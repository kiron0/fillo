import { addRuntimeMessageListener, runtimeManifestVersion } from "../../core/browser-api";
import { isFieldValue } from "../../core/storage-ops";
import { fillFormDocumentAsync, scanFormDocument } from "./form-dom";
import type { ContentRequest, FillRequest, MessageResponse } from "../../core/types";

function respond<T>(data: T): MessageResponse<T> {
  return { ok: true, data };
}

function respondError(error: unknown): MessageResponse<never> {
  return { ok: false, error: error instanceof Error ? error.message : "Unknown content-script error" };
}

function isStringRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOwnKey(value: Record<string, unknown>, key: string): boolean {
  return Object.hasOwn(value, key);
}

function hasOnlyOwnEnumerableProperties(value: Record<string, unknown>): boolean {
  for (const key in value) {
    if (!hasOwnKey(value, key)) {
      return false;
    }
  }

  return true;
}

function hasOwnString(value: Record<string, unknown>, key: string): boolean {
  return hasOwnKey(value, key) && typeof value[key] === "string";
}

function hasOwnBoolean(value: Record<string, unknown>, key: string): boolean {
  return hasOwnKey(value, key) && typeof value[key] === "boolean";
}

function isStringArray(value: unknown): value is string[] {
  if (!Array.isArray(value)) {
    return false;
  }

  for (let index = 0; index < value.length; index += 1) {
    if (!Object.hasOwn(value, index) || typeof value[index] !== "string") {
      return false;
    }
  }

  return true;
}

function hasUniqueStrings(value: string[]): boolean {
  return new Set(value).size === value.length;
}

function hasUniqueDetectedFieldIds(fields: unknown[]): boolean {
  const fieldIds = fields
    .filter(isStringRecord)
    .map((field) => field.id)
    .filter((fieldId): fieldId is string => typeof fieldId === "string");
  return hasUniqueStrings(fieldIds) && fieldIds.length === fields.length;
}

function isDenseArrayOf(value: unknown, isItem: (item: unknown) => boolean): value is unknown[] {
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

function hasOwnOptionalString(value: Record<string, unknown>, key: string): boolean {
  return !(key in value) || (hasOwnKey(value, key) && (value[key] === undefined || typeof value[key] === "string"));
}

function hasOwnOptionalStringArray(value: Record<string, unknown>, key: string): boolean {
  const fieldValue = value[key];
  return (
    !(key in value) ||
    (hasOwnKey(value, key) && (fieldValue === undefined || isStringArray(fieldValue)))
  );
}

function isDetectedField(value: unknown): boolean {
  const allowedTypes = new Set(["text", "textarea", "radio", "checkbox", "dropdown", "scale", "date", "time", "grid"]);
  if (!isStringRecord(value)) {
    return false;
  }

  const field = value;
  const optionBackedTypes = new Set(["radio", "checkbox", "dropdown", "scale", "grid"]);
  const otherOptionTypes = new Set(["radio", "checkbox"]);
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

function isFillRequest(value: unknown): value is FillRequest {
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

function isContentRequest(value: unknown): value is ContentRequest {
  if (!isStringRecord(value) || !hasOwnString(value, "type")) {
    return false;
  }

  if (value.type === "PING" || value.type === "SCAN_FORM") {
    return true;
  }

  return value.type === "FILL_FORM" && hasOwnKey(value, "payload") && isFillRequest(value.payload);
}

addRuntimeMessageListener<ContentRequest>((message, _sender, sendResponse) => {
  if (!isContentRequest(message)) {
    sendResponse(respondError(new Error("Malformed content-script message")));
    return false;
  }

  switch (message.type) {
    case "PING":
      sendResponse(respond({ ready: true, version: runtimeManifestVersion() }));
      return false;
    case "SCAN_FORM":
      try {
        sendResponse(respond(scanFormDocument(document)));
      } catch (error) {
        sendResponse(respondError(error));
      }
      return false;
    case "FILL_FORM":
      void fillFormDocumentAsync(document, message.payload)
        .then((result) => sendResponse(respond(result)))
        .catch((error) => sendResponse(respondError(error)));
      return true;
    default:
      sendResponse(respondError(new Error("Unsupported content-script message")));
      return false;
  }
});
