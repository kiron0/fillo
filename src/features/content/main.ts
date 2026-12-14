import { extractGoogleFormId } from "../../core/form-key";
import { hasOwnKey, hasOwnString, isFillRequest, isStringRecord } from "../../core/validation";
import { addRuntimeMessageListener, runtimeManifestVersion } from "../../core/browser-api";
import { fillFormDocumentAsync, scanFormDocument } from "./form-dom";
import type { ContentRequest, MessageResponse } from "../../core/types";

function respond<T>(data: T): MessageResponse<T> {
  return { ok: true, data };
}

function respondError(error: unknown): MessageResponse<never> {
  return { ok: false, error: error instanceof Error ? error.message : "Unknown content-script error" };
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

let filling = false;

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
      if (extractGoogleFormId(document.location.href) !== message.payload.formKey) {
        sendResponse(respondError(new Error("The form changed. Reopen Fillo before filling.")));
        return false;
      }
      if (filling) {
        sendResponse(respondError(new Error("Fillo is already filling this form.")));
        return false;
      }
      filling = true;
      void fillFormDocumentAsync(document, message.payload)
        .finally(() => { filling = false; })
        .then((result) => sendResponse(respond(result)))
        .catch((error) => sendResponse(respondError(error)));
      return true;
    default:
      sendResponse(respondError(new Error("Unsupported content-script message")));
      return false;
  }
});
