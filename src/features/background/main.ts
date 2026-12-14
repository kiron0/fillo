import { cleanFormUrl, extractGoogleFormId } from "../../core/form-key";
import { hasOwnKey, hasOwnString, isFillRequest, isFillResult, isScanResult, isStringRecord } from "../../core/validation";
import {
  addRuntimeMessageListener, isExtensionPage, restrictLocalStorage, runtimeManifestVersion,
  scriptingExecuteScript, tabsQuery, tabsSendMessage,
} from "../../core/browser-api";
import {
  clearAllDataDirect,
  clearHistoryDirect,
  deletePresetDirect,
  deleteProfileDirect,
  importAppDataDirect,
  saveHistoryEntryDirect,
  savePresetDirect,
  saveProfileDirect,
  saveSettingsDirect,
  validateImportedAppData,
} from "../../core/storage-ops";
import type { ActiveFormLookup, BackgroundRequest, ContentRequest, FillResult, MessageResponse, ScanResult } from "../../core/types";

void restrictLocalStorage().catch(() => {
  console.warn("Fillo could not restrict local storage to extension pages.");
});

const SCAN_RETRY_ATTEMPTS = 6;
const SCAN_RETRY_DELAY_MS = 400;
let storageMutationQueue: Promise<void> = Promise.resolve();

async function getActiveTab(): Promise<chrome.tabs.Tab | null> {
  const tabs = await tabsQuery({ active: true, currentWindow: true });
  return tabs[0] ?? null;
}

async function sendToTab<T>(tabId: number, message: ContentRequest): Promise<T> {
  const response = (await tabsSendMessage<MessageResponse<T>>(tabId, message)) as MessageResponse<T>;
  if (!response?.ok) {
    throw new Error(response?.error ?? "Content script did not respond");
  }

  if (response.data === undefined) {
    throw new Error("Content script response was missing data");
  }

  return response.data as T;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isCurrentContentScriptPing(
  ping: { ready?: boolean; version?: string | null } | null | undefined,
  expectedVersion: string | null,
): boolean {
  return Boolean(ping?.ready && (!expectedVersion || ping.version === expectedVersion));
}

function isStorageMutationPayload(value: unknown): value is Extract<BackgroundRequest, { type: "RUN_STORAGE_MUTATION" }>["payload"] {
  if (!isStringRecord(value) || !hasOwnString(value, "kind")) {
    return false;
  }

  switch (value.kind) {
    case "save_profile":
      return hasOwnKey(value, "profile") && validateImportedAppData({ version: 1, profiles: [value.profile] });
    case "delete_profile":
      return hasOwnString(value, "profileId");
    case "save_preset":
      return hasOwnKey(value, "preset") && validateImportedAppData({ version: 1, presets: [value.preset] });
    case "delete_preset":
      return hasOwnString(value, "presetId");
    case "save_history_entry":
      return hasOwnKey(value, "entry") && validateImportedAppData({ version: 1, history: [value.entry] });
    case "clear_history":
      return true;
    case "save_settings":
      return hasOwnKey(value, "settings") && validateImportedAppData({ version: 1, settings: value.settings });
    case "clear_all_data":
      return true;
    case "import_app_data":
      return hasOwnKey(value, "data") && validateImportedAppData(value.data);
    default:
      return false;
  }
}

function isBackgroundRequest(value: unknown): value is BackgroundRequest {
  if (!isStringRecord(value) || !hasOwnString(value, "type")) {
    return false;
  }

  if (value.type === "GET_ACTIVE_FORM_CONTEXT") {
    return true;
  }

  if (value.type === "FILL_ACTIVE_FORM") {
    return hasOwnKey(value, "payload") && isFillRequest(value.payload);
  }

  return value.type === "RUN_STORAGE_MUTATION" && hasOwnKey(value, "payload") && isStorageMutationPayload(value.payload);
}

async function ensureContentScript(tabId: number): Promise<void> {
  const expectedVersion = runtimeManifestVersion();

  try {
    const ping = await sendToTab<{ ready: boolean; version?: string | null }>(tabId, { type: "PING" });
    if (isCurrentContentScriptPing(ping, expectedVersion)) {
      return;
    }

    throw new Error("Reload the Google Form tab to use the latest extension code, then open Fillo again.");
  } catch (error) {
    if (error instanceof Error && error.message.includes("latest extension code")) {
      throw error;
    }

    try {
      await scriptingExecuteScript({
        target: { tabId },
        files: ["content/index.js"],
      });
      const injectedPing = await sendToTab<{ ready: boolean; version?: string | null }>(tabId, { type: "PING" });
      if (!isCurrentContentScriptPing(injectedPing, expectedVersion)) {
        throw new Error("Content script version mismatch");
      }
      return;
    } catch {
      throw new Error("Reload the Google Form tab to use the latest extension code, then open Fillo again.");
    }
  }
}

async function scanActiveFormWithRetry(tabId: number, formKey: string): Promise<ScanResult> {
  await ensureContentScript(tabId);

  let lastScan: ScanResult | null = null;

  for (let attempt = 0; attempt < SCAN_RETRY_ATTEMPTS; attempt += 1) {
    const scan = await sendToTab<ScanResult>(tabId, { type: "SCAN_FORM" });
    if (!isScanResult(scan)) {
      throw new Error("Content script scan response was malformed");
    }

    if (scan.formKey !== formKey || extractGoogleFormId(scan.url) !== formKey) {
      throw new Error("The form changed during scanning. Reopen Fillo on the current form.");
    }
    lastScan = scan;

    if (scan.fields.length > 0) {
      return scan;
    }

    if (attempt + 1 < SCAN_RETRY_ATTEMPTS) {
      await sleep(SCAN_RETRY_DELAY_MS);
    }
  }

  if (lastScan) {
    return lastScan;
  }

  throw new Error("Unable to scan the active Google Form.");
}

function hasSupportedFillableField(scan: ScanResult): boolean {
  return scan.fields.length > 0;
}

function enqueueStorageMutation<T>(action: () => Promise<T>): Promise<T> {
  const run = storageMutationQueue.then(() => action());
  storageMutationQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

addRuntimeMessageListener<BackgroundRequest>((message, sender, sendResponse) => {
  (async () => {
    try {
      if (!isExtensionPage(sender)) {
        throw new Error("Open Fillo to perform this action.");
      }
      if (!isBackgroundRequest(message)) {
        throw new Error("Malformed background message");
      }

      switch (message.type) {
        case "GET_ACTIVE_FORM_CONTEXT": {
          const tab = await getActiveTab();
          if (typeof tab?.id !== "number") {
            sendResponse({
              ok: true,
              data: {
                status: "no_active_tab",
              } satisfies ActiveFormLookup,
            } satisfies MessageResponse<ActiveFormLookup>);
            return;
          }

          const formKey = extractGoogleFormId(tab.url ?? "");
          if (!formKey) {
            sendResponse({
              ok: true,
              data: {
                status: "invalid_url",
                pageUrl: tab.url?.split(/[?#]/, 1)[0],
              } satisfies ActiveFormLookup,
            } satisfies MessageResponse<ActiveFormLookup>);
            return;
          }

          const scan = await scanActiveFormWithRetry(tab.id, formKey);
          sendResponse({
            ok: true,
            data: {
              status: hasSupportedFillableField(scan) ? "ready" : "unsupported_only",
              pageUrl: cleanFormUrl(scan.url),
              context: scan,
            } satisfies ActiveFormLookup,
          } satisfies MessageResponse<ActiveFormLookup>);
          return;
        }
        case "FILL_ACTIVE_FORM": {
          const tab = await getActiveTab();
          const formKey = extractGoogleFormId(tab?.url ?? "");
          if (typeof tab?.id !== "number" || !formKey) {
            throw new Error("Open a live Google Form before filling fields.");
          }

          if (formKey !== message.payload.formKey) {
            throw new Error("The active tab changed to a different Google Form. Reopen the popup on the current form and try again.");
          }
          const scan = await scanActiveFormWithRetry(tab.id, formKey);
          const result = await sendToTab<FillResult>(tab.id, {
            type: "FILL_FORM",
            payload: {
              ...message.payload,
              fields: message.payload.fields ?? scan.fields,
            },
          });
          if (!isFillResult(result)) {
            throw new Error("Content script fill response was malformed");
          }

          sendResponse({
            ok: true,
            data: result,
          } satisfies MessageResponse<FillResult>);
          return;
        }
        case "RUN_STORAGE_MUTATION": {
          await enqueueStorageMutation(async () => {
            switch (message.payload.kind) {
              case "save_profile":
                await saveProfileDirect(message.payload.profile);
                return;
              case "delete_profile":
                await deleteProfileDirect(message.payload.profileId);
                return;
              case "save_preset":
                await savePresetDirect(message.payload.preset);
                return;
              case "delete_preset":
                await deletePresetDirect(message.payload.presetId);
                return;
              case "save_history_entry":
                await saveHistoryEntryDirect(message.payload.entry);
                return;
              case "clear_history":
                await clearHistoryDirect();
                return;
              case "save_settings":
                await saveSettingsDirect(message.payload.settings);
                return;
              case "clear_all_data":
                await clearAllDataDirect();
                return;
              case "import_app_data":
                await importAppDataDirect(message.payload.data);
                return;
              default:
                throw new Error("Unsupported storage mutation");
            }
          });
          sendResponse({
            ok: true,
            data: null,
          } satisfies MessageResponse<null>);
          return;
        }
        default:
          throw new Error("Unsupported background message");
      }
    } catch (error) {
      sendResponse({
        ok: false,
        error: error instanceof Error ? error.message : "Unknown background error",
      } satisfies MessageResponse<never>);
    }
  })();

  return true;
});
