type BrowserRuntimeApi = {
  lastError?: { message?: unknown };
  sendMessage?: (message: unknown) => Promise<unknown>;
  openOptionsPage?: () => Promise<void>;
  getManifest?: () => chrome.runtime.Manifest;
  onMessage?: {
    addListener: (listener: (...args: any[]) => unknown) => void;
  };
};

type BrowserStorageApi = {
  get?: (keys: string[]) => Promise<Record<string, unknown> | unknown>;
  set?: (value: Record<string, unknown>) => Promise<void>;
  remove?: (keys: string[]) => Promise<void>;
};

type BrowserTabsApi = {
  query?: (queryInfo: chrome.tabs.QueryInfo) => Promise<chrome.tabs.Tab[]>;
  sendMessage?: (tabId: number, message: unknown) => Promise<unknown>;
};

type BrowserScriptingApi = {
  executeScript?: (options: chrome.scripting.ScriptInjection<unknown[], unknown>) => Promise<unknown>;
};

type BrowserApi = {
  runtime?: BrowserRuntimeApi;
  storage?: { local?: BrowserStorageApi };
  tabs?: BrowserTabsApi;
  scripting?: BrowserScriptingApi;
};

type ExtensionApi =
  | { kind: "browser"; api: BrowserApi }
  | { kind: "chrome"; api: typeof chrome };

type GlobalExtensionApis = typeof globalThis & {
  browser?: BrowserApi;
  chrome?: typeof chrome;
};

function getGlobalExtensionApis(): GlobalExtensionApis {
  return globalThis as GlobalExtensionApis;
}

function getExtensionApisInPriorityOrder(): ExtensionApi[] {
  const globals = getGlobalExtensionApis();
  const apis: ExtensionApi[] = [];
  if (typeof globals.browser === "object" && globals.browser !== null) {
    apis.push({ kind: "browser", api: globals.browser });
  }

  if (typeof globals.chrome === "object" && globals.chrome !== null) {
    apis.push({ kind: "chrome", api: globals.chrome });
  }

  return apis;
}

function getExtensionApi(): ExtensionApi | null {
  return getExtensionApisInPriorityOrder()[0] ?? null;
}

function getExtensionApiWithCapability(
  hasCapability: (api: ExtensionApi["api"]) => boolean,
): ExtensionApi | null {
  return getExtensionApisInPriorityOrder().find((candidate) => hasCapability(candidate.api)) ?? null;
}

function normalizeError(error: unknown, fallback: string): Error {
  return error instanceof Error ? error : new Error(fallback);
}

function normalizeStorageResult<T extends Record<string, unknown>>(result: unknown): T {
  return (result && typeof result === "object" && !Array.isArray(result) ? result : {}) as T;
}

export function hasExtensionRuntime(): boolean {
  return getExtensionApisInPriorityOrder().some(
    (candidate) =>
      typeof candidate.api.runtime === "object" && candidate.api.runtime !== null,
  );
}

export function hasBrowserRuntime(): boolean {
  return hasExtensionRuntime();
}

function getLastErrorMessage(extensionApi: ExtensionApi): string | null {
  const lastError = extensionApi.api.runtime?.lastError;
  if (!lastError) {
    return null;
  }

  return typeof lastError.message === "string" ? lastError.message : "Extension runtime error";
}

export function addRuntimeMessageListener<TMessage>(
  listener: (
    message: TMessage,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response: unknown) => void,
  ) => boolean | void,
): void {
  const runtime = getExtensionApiWithCapability(
    (api) => typeof api.runtime?.onMessage?.addListener === "function",
  )?.api.runtime;
  if (!runtime?.onMessage || typeof runtime.onMessage.addListener !== "function") {
    throw new Error("chrome.runtime.onMessage is not available");
  }

  runtime.onMessage.addListener(listener as (...args: any[]) => unknown);
}

export function storageGet<T extends Record<string, unknown>>(keys: string[]): Promise<T> {
  const extensionApi = getExtensionApiWithCapability((api) => typeof api.storage?.local?.get === "function");
  const storageApi = extensionApi?.api.storage?.local;
  if (!extensionApi || !storageApi?.get) {
    return Promise.reject(new Error("chrome.storage.local is not available"));
  }

  if (extensionApi.kind === "browser") {
    try {
      const result = storageApi.get(keys);
      return Promise.resolve(result).then(
        (value) => normalizeStorageResult<T>(value),
        (error) => {
          throw normalizeError(error, "chrome.storage.local.get failed");
        },
      );
    } catch (error) {
      return Promise.reject(normalizeError(error, "chrome.storage.local.get failed"));
    }
  }

  return new Promise((resolve, reject) => {
    try {
      const get = extensionApi.api.storage?.local?.get;
      if (typeof get !== "function") {
        reject(new Error("chrome.storage.local is not available"));
        return;
      }

      get(keys, (result) => {
        const error = getLastErrorMessage(extensionApi);
        if (error) {
          reject(new Error(error));
          return;
        }
        resolve(normalizeStorageResult<T>(result));
      });
    } catch (error) {
      reject(normalizeError(error, "chrome.storage.local.get failed"));
    }
  });
}

export function storageSet(value: Record<string, unknown>): Promise<void> {
  const extensionApi = getExtensionApiWithCapability((api) => typeof api.storage?.local?.set === "function");
  const storageApi = extensionApi?.api.storage?.local;
  if (!extensionApi || !storageApi?.set) {
    return Promise.reject(new Error("chrome.storage.local is not available"));
  }

  if (extensionApi.kind === "browser") {
    try {
      const result = storageApi.set(value);
      return Promise.resolve(result).catch((error) => {
        throw normalizeError(error, "chrome.storage.local.set failed");
      });
    } catch (error) {
      return Promise.reject(normalizeError(error, "chrome.storage.local.set failed"));
    }
  }

  return new Promise((resolve, reject) => {
    try {
      const set = extensionApi.api.storage?.local?.set;
      if (typeof set !== "function") {
        reject(new Error("chrome.storage.local is not available"));
        return;
      }

      set(value, () => {
        const error = getLastErrorMessage(extensionApi);
        if (error) {
          reject(new Error(error));
          return;
        }
        resolve();
      });
    } catch (error) {
      reject(normalizeError(error, "chrome.storage.local.set failed"));
    }
  });
}

export function storageRemove(keys: string[]): Promise<void> {
  const extensionApi = getExtensionApiWithCapability((api) => typeof api.storage?.local?.remove === "function");
  const storageApi = extensionApi?.api.storage?.local;
  if (!extensionApi || !storageApi?.remove) {
    return Promise.reject(new Error("chrome.storage.local is not available"));
  }

  if (extensionApi.kind === "browser") {
    try {
      const result = storageApi.remove(keys);
      return Promise.resolve(result).catch((error) => {
        throw normalizeError(error, "chrome.storage.local.remove failed");
      });
    } catch (error) {
      return Promise.reject(normalizeError(error, "chrome.storage.local.remove failed"));
    }
  }

  return new Promise((resolve, reject) => {
    try {
      const remove = extensionApi.api.storage?.local?.remove;
      if (typeof remove !== "function") {
        reject(new Error("chrome.storage.local is not available"));
        return;
      }

      remove(keys, () => {
        const error = getLastErrorMessage(extensionApi);
        if (error) {
          reject(new Error(error));
          return;
        }
        resolve();
      });
    } catch (error) {
      reject(normalizeError(error, "chrome.storage.local.remove failed"));
    }
  });
}

export function runtimeSendMessage<T>(message: unknown): Promise<T> {
  const extensionApi = getExtensionApiWithCapability((api) => typeof api.runtime?.sendMessage === "function");
  const runtime = extensionApi?.api.runtime;
  if (!extensionApi || !runtime?.sendMessage) {
    return Promise.reject(new Error("chrome.runtime is not available"));
  }

  if (extensionApi.kind === "browser") {
    try {
      const response = runtime.sendMessage(message);
      return Promise.resolve(response).then(
        (value) => value as T,
        (error) => {
          throw normalizeError(error, "chrome.runtime.sendMessage failed");
        },
      );
    } catch (error) {
      return Promise.reject(normalizeError(error, "chrome.runtime.sendMessage failed"));
    }
  }

  return new Promise((resolve, reject) => {
    try {
      const sendMessage = extensionApi.api.runtime?.sendMessage;
      if (typeof sendMessage !== "function") {
        reject(new Error("chrome.runtime is not available"));
        return;
      }

      sendMessage(message, (response) => {
        const error = getLastErrorMessage(extensionApi);
        if (error) {
          reject(new Error(error));
          return;
        }
        resolve(response as T);
      });
    } catch (error) {
      reject(normalizeError(error, "chrome.runtime.sendMessage failed"));
    }
  });
}

export function runtimeOpenOptionsPage(): Promise<void> {
  const extensionApi = getExtensionApiWithCapability((api) => typeof api.runtime?.openOptionsPage === "function");
  const runtime = extensionApi?.api.runtime;
  if (!extensionApi || !runtime?.openOptionsPage) {
    return Promise.reject(new Error("chrome.runtime is not available"));
  }

  if (extensionApi.kind === "browser") {
    try {
      const result = runtime.openOptionsPage();
      return Promise.resolve(result).catch((error) => {
        throw normalizeError(error, "chrome.runtime.openOptionsPage failed");
      });
    } catch (error) {
      return Promise.reject(normalizeError(error, "chrome.runtime.openOptionsPage failed"));
    }
  }

  return new Promise((resolve, reject) => {
    try {
      const openOptionsPage = extensionApi.api.runtime?.openOptionsPage;
      if (typeof openOptionsPage !== "function") {
        reject(new Error("chrome.runtime is not available"));
        return;
      }

      openOptionsPage(() => {
        const error = getLastErrorMessage(extensionApi);
        if (error) {
          reject(new Error(error));
          return;
        }
        resolve();
      });
    } catch (error) {
      reject(normalizeError(error, "chrome.runtime.openOptionsPage failed"));
    }
  });
}

export function runtimeManifestVersion(): string | null {
  const providers = getExtensionApisInPriorityOrder().filter(
    (candidate) => typeof candidate.api.runtime?.getManifest === "function",
  );
  for (const provider of providers) {
    try {
      const version = provider.api.runtime?.getManifest?.().version;
      if (typeof version === "string") {
        return version;
      }
    } catch {
      continue;
    }
  }

  return null;
}

export function tabsQuery(queryInfo: chrome.tabs.QueryInfo): Promise<chrome.tabs.Tab[]> {
  const extensionApi = getExtensionApiWithCapability((api) => typeof api.tabs?.query === "function");
  const tabsApi = extensionApi?.api.tabs;
  if (!extensionApi || !tabsApi?.query) {
    return Promise.reject(new Error("chrome.tabs.query is not available"));
  }

  if (extensionApi.kind === "browser") {
    try {
      const result = tabsApi.query(queryInfo);
      return Promise.resolve(result).then(
        (tabs) => (Array.isArray(tabs) ? tabs : []),
        (error) => {
          throw normalizeError(error, "chrome.tabs.query failed");
        },
      );
    } catch (error) {
      return Promise.reject(normalizeError(error, "chrome.tabs.query failed"));
    }
  }

  return new Promise((resolve, reject) => {
    try {
      const query = extensionApi.api.tabs?.query;
      if (typeof query !== "function") {
        reject(new Error("chrome.tabs.query is not available"));
        return;
      }

      query(queryInfo, (tabs) => {
        const error = getLastErrorMessage(extensionApi);
        if (error) {
          reject(new Error(error));
          return;
        }
        resolve(Array.isArray(tabs) ? tabs : []);
      });
    } catch (error) {
      reject(normalizeError(error, "chrome.tabs.query failed"));
    }
  });
}

export function tabsSendMessage<T>(tabId: number, message: unknown): Promise<T> {
  const extensionApi = getExtensionApiWithCapability((api) => typeof api.tabs?.sendMessage === "function");
  const tabsApi = extensionApi?.api.tabs;
  if (!extensionApi || !tabsApi?.sendMessage) {
    return Promise.reject(new Error("chrome.tabs.sendMessage is not available"));
  }

  if (extensionApi.kind === "browser") {
    try {
      const response = tabsApi.sendMessage(tabId, message);
      return Promise.resolve(response).then(
        (value) => value as T,
        (error) => {
          throw normalizeError(error, "chrome.tabs.sendMessage failed");
        },
      );
    } catch (error) {
      return Promise.reject(normalizeError(error, "chrome.tabs.sendMessage failed"));
    }
  }

  return new Promise((resolve, reject) => {
    try {
      const sendMessage = extensionApi.api.tabs?.sendMessage;
      if (typeof sendMessage !== "function") {
        reject(new Error("chrome.tabs.sendMessage is not available"));
        return;
      }

      sendMessage(tabId, message, (response) => {
        const error = getLastErrorMessage(extensionApi);
        if (error) {
          reject(new Error(error));
          return;
        }
        resolve(response as T);
      });
    } catch (error) {
      reject(normalizeError(error, "chrome.tabs.sendMessage failed"));
    }
  });
}

export function scriptingExecuteScript(options: chrome.scripting.ScriptInjection<unknown[], unknown>): Promise<void> {
  const extensionApi = getExtensionApiWithCapability((api) => typeof api.scripting?.executeScript === "function");
  const scriptingApi = extensionApi?.api.scripting;
  if (!extensionApi || !scriptingApi?.executeScript) {
    return Promise.reject(new Error("chrome.scripting.executeScript is not available"));
  }

  if (extensionApi.kind === "browser") {
    try {
      const result = scriptingApi.executeScript(options);
      return Promise.resolve(result).then(
        () => undefined,
        (error) => {
          throw normalizeError(error, "chrome.scripting.executeScript failed");
        },
      );
    } catch (error) {
      return Promise.reject(normalizeError(error, "chrome.scripting.executeScript failed"));
    }
  }

  return new Promise((resolve, reject) => {
    try {
      const executeScript = extensionApi.api.scripting?.executeScript;
      if (typeof executeScript !== "function") {
        reject(new Error("chrome.scripting.executeScript is not available"));
        return;
      }

      executeScript(options, () => {
        const error = getLastErrorMessage(extensionApi);
        if (error) {
          reject(new Error(error));
          return;
        }
        resolve();
      });
    } catch (error) {
      reject(normalizeError(error, "chrome.scripting.executeScript failed"));
    }
  });
}
