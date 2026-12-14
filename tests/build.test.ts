// @vitest-environment-options {"url":"https://docs.google.com/forms/d/e/demo/viewform?entry.1=private#draft"}
import { execFileSync } from "node:child_process";
import { cp, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import type { BackgroundRequest, ContentRequest } from "../src/core/types";

type Listener<T> = (request: T, sender: object, respond: (result: unknown) => void) => boolean;

describe("production packages", () => {
  let root: string;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "fillo-build-"));
    for (const file of ["src", "public/icons", "public/fonts", "scripts/build.ts", "package.json"]) {
      await cp(file, join(root, file), { recursive: true });
    }
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it.each(["chrome", "firefox"])("builds %s and fills a local fixture through the popup and background", async (target) => {
    execFileSync("bun", ["run", "scripts/build.ts", target], {
      cwd: root,
      env: { ...process.env, FILLO_FIREFOX_EXTENSION_ID: "test@example.com" },
    });
    const dist = join(root, "build-" + target);
    const read = (name: string) => readFile(join(dist, name), "utf8");
    const manifest = JSON.parse(await read("manifest.json"));
    expect(manifest.version).toBe(JSON.parse(await readFile("package.json", "utf8")).version);
    expect(manifest.permissions).toEqual(["storage", "activeTab", "scripting"]);
    expect(manifest).not.toHaveProperty("host_permissions");
    expect(manifest).not.toHaveProperty("content_scripts");
    if (target === "firefox") {
      expect(manifest.background.scripts).toEqual(["background/index.js"]);
      expect(manifest.browser_specific_settings.gecko).toMatchObject({
        id: "test@example.com",
        data_collection_permissions: { required: ["none"] },
      });
    } else {
      expect(manifest.background.service_worker).toBe("background/index.js");
    }
    const files = await readdir(dist, { recursive: true });
    expect(files).toEqual(expect.arrayContaining([
      "icons/icon-128.png", "fonts/space-grotesk-variable.woff2", "fonts/OFL.txt",
      manifest.action.default_popup, manifest.options_page,
    ]));
    for (const name of ["background", "content", "options", "popup"]) {
      expect(await readdir(join(dist, name))).toEqual(["index.js"]);
      expect(await read(name + "/index.js")).not.toContain("sourceMappingURL");
    }

    document.body.innerHTML = `
      <form>
        <div role="listitem"><div role="heading">Name</div><input type="text" name="name"></div>
        <div role="listitem"><div role="heading">Plan</div><div role="radio">Basic</div></div>
      </form>`;
    const submit = vi.fn();
    document.querySelector("form")!.addEventListener("submit", submit);
    const api = target === "firefox" ? "browser" : "chrome";
    const clone = (value: unknown) => target === "firefox" ? structuredClone(value) : JSON.parse(JSON.stringify(value));
    // Chrome uses callbacks and JSON messages. Firefox uses promises and structured cloning.
    function respond(value: unknown, callback?: (result: unknown) => void) {
      const promise = Promise.resolve(value).then(clone);
      return callback ? promise.then(callback) : promise;
    }
    const data: Record<string, unknown> = {
      profiles: [{ id: "p", name: "Personal", values: { fullName: "Alex" }, createdAt: 1, updatedAt: 1 }],
    };
    const storage = {
      local: {
        get(keys: string[], callback?: (value: unknown) => void) {
          return respond(Object.fromEntries(keys.map((key) => [key, data[key]])), callback);
        },
        set(values: object, callback?: () => void) {
          Object.assign(data, values);
          return callback ? callback() : Promise.resolve();
        },
      },
    };
    const getURL = (name: string) => `${api}-extension://test/${name}`;
    const runtime = { getURL, getManifest: () => manifest };
    const content = await read("content/index.js");
    let onContent: Listener<ContentRequest> | undefined;
    let onBackground!: Listener<BackgroundRequest>;
    const inject = vi.fn(({ files }: { files: string[] }, callback?: () => void) => {
      expect(files).toEqual(["content/index.js"]);
      const addListener = (fn: Listener<ContentRequest>) => { onContent = fn; };
      runInNewContext(content, {
        [api]: { runtime: { ...runtime, onMessage: { addListener } } },
        document, window, URL, Node, HTMLElement, HTMLInputElement, HTMLTextAreaElement, Event,
      });
      return callback ? callback() : Promise.resolve();
    });
    const tabs = {
      query(_: unknown, callback?: (result: unknown) => void) {
        return respond([{ id: 1, url: document.location.href }], callback);
      },
      sendMessage(_: number, request: ContentRequest, callback?: (result: unknown) => void) {
        const listener = onContent;
        if (!listener) return respond({ ok: false }, callback);
        return respond(new Promise((resolve) => listener(clone(request), {}, resolve)), callback);
      },
    };
    const addListener = (fn: Listener<BackgroundRequest>) => { onBackground = fn; };
    runInNewContext(await read("background/index.js"), {
      [api]: { runtime: { ...runtime, onMessage: { addListener } }, storage, tabs, scripting: { executeScript: inject } },
      URL, setTimeout,
    });
    const popup = document.implementation.createHTMLDocument();
    popup.documentElement.innerHTML = await read("popup.html");
    const confirm = vi.fn(() => true);
    function sendMessage(message: BackgroundRequest, callback?: (result: unknown) => void) {
      const sender = { url: getURL("popup.html") };
      return respond(new Promise((resolve) => onBackground(clone(message), sender, resolve)), callback);
    }
    runInNewContext(await read("popup/index.js"), {
      [api]: { runtime: { ...runtime, sendMessage }, storage },
      document: popup, window: { addEventListener: vi.fn(), confirm, setTimeout, clearTimeout },
      URL, structuredClone, crypto, HTMLElement, HTMLInputElement, HTMLTextAreaElement, HTMLSelectElement,
    });
    await vi.waitFor(() => expect(popup.querySelectorAll(".field-card")).toHaveLength(2));
    expect(popup.querySelector<HTMLInputElement>('#fields input[type="text"]')!.value).toBe("Alex");
    expect(document.querySelector("input")!.value).toBe("");
    popup.querySelector<HTMLButtonElement>("#fill-form")!.click();
    await vi.waitFor(() => expect(data.history).toMatchObject([
      { formUrl: "https://docs.google.com/forms/d/e/demo/viewform", filledFieldCount: 1 },
    ]));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(inject).toHaveBeenCalledTimes(1);
    expect(document.querySelector("input")!.value).toBe("Alex");
    expect(submit).not.toHaveBeenCalled();
  });
});
