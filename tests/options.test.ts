import type { FormPreset, Profile } from "../src/core/types";

const optionsHtml = `
<!doctype html>
<html>
  <body>
    <p id="status"></p>
    <select id="default-profile"></select>
    <input id="auto-load-profile" type="checkbox" />
    <input id="confirm-before-fill" type="checkbox" />
    <input id="show-backup-section" type="checkbox" />
    <button id="add-profile"></button>
    <div id="profiles"></div>
    <div id="presets"></div>
    <div id="history"></div>
    <div id="backup-section" class="hidden"></div>
    <button id="export-data"></button>
    <button id="import-data"></button>
    <button id="clear-data"></button>
    <button id="clear-history"></button>
    <textarea id="backup-payload"></textarea>
  </body>
</html>
`;

function createStorageMock(initialState: Record<string, unknown>) {
  const state: Record<string, unknown> = { ...initialState };

  return {
    state,
    chrome: {
      storage: {
        local: {
          get(keys: string[], callback: (result: Record<string, unknown>) => void) {
            callback(Object.fromEntries(keys.map((key) => [key, state[key]])));
          },
          set(value: Record<string, unknown>, callback: () => void) {
            Object.assign(state, value);
            callback();
          },
          remove(keys: string[], callback: () => void) {
            for (const key of keys) {
              delete state[key];
            }
            callback();
          },
        },
      },
      runtime: {
        lastError: undefined as chrome.runtime.LastError | undefined,
      },
    },
  };
}

function createNavigatorLocksMock() {
  let queue = Promise.resolve();

  return {
    locks: {
      request: vi.fn(async (_name: string, callback: () => Promise<unknown>) => {
        const run = queue.then(() => callback());
        queue = run.then(
          () => undefined,
          () => undefined,
        );
        return run;
      }),
    },
  };
}

async function loadOptionsModule() {
  vi.resetModules();
  await import("../src/features/options/main");
  await Promise.resolve();
  await Promise.resolve();
}

describe("options", () => {
  beforeEach(() => {
    document.documentElement.innerHTML = optionsHtml;
    vi.stubGlobal("confirm", () => true);
    vi.stubGlobal("navigator", createNavigatorLocksMock());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps comma-containing profile text values as strings when saved", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          location: "Dhaka, Bangladesh",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      history: [
        {
          id: "history-1",
          formKey: "form-1",
          formTitle: "Registration",
          lastUsedProfileId: "profile-1",
          lastUsedProfileName: "Personal",
          lastFilledAt: 1,
          filledFieldCount: 2,
          skippedFieldCount: 0,
        },
      ],
      settings: {
        defaultProfileId: "profile-1",
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const saveButton = document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!;
    saveButton.click();
    await Promise.resolve();
    await Promise.resolve();

    expect((mock.state.profiles as Profile[])[0].values.location).toBe("Dhaka, Bangladesh");
  });

  it("lets new profile rows be saved as list values for checkbox mappings", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          fullName: "Toufiq Hasan",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      history: [
        {
          id: "history-1",
          formKey: "form-1",
          formTitle: "Registration",
          lastUsedProfileId: "profile-1",
          lastUsedProfileName: "Personal",
          lastFilledAt: 1,
          filledFieldCount: 2,
          skippedFieldCount: 0,
        },
      ],
      settings: {
        defaultProfileId: "profile-1",
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const addFieldButton = document.querySelector<HTMLButtonElement>(".card-actions button")!;
    addFieldButton.click();

    const rows = Array.from(document.querySelectorAll<HTMLElement>(".value-row"));
    const newRow = rows[rows.length - 1]!;
    const keyInput = newRow.querySelector<HTMLInputElement>('[data-role="profile-key"]')!;
    const typeSelect = newRow.querySelector<HTMLSelectElement>('[data-role="profile-input-type"]')!;

    keyInput.value = "topics";
    keyInput.dispatchEvent(new Event("input", { bubbles: true }));
    typeSelect.value = "checkbox";
    typeSelect.dispatchEvent(new Event("change", { bubbles: true }));

    const valueInput = newRow.querySelector<HTMLTextAreaElement>('[data-role="profile-value"]')!;
    valueInput.value = "Math, Physics";
    valueInput.dispatchEvent(new Event("input", { bubbles: true }));

    const saveButton = document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!;
    saveButton.click();
    await vi.waitFor(() => {
      expect((mock.state.profiles as Profile[])[0].values.topics).toEqual(["Math", "Physics"]);
    });
  });

  it("ignores a completely blank added row when saving a profile", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          fullName: "Toufiq Hasan",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    document.querySelector<HTMLButtonElement>(".card-actions button")!.click();
    expect(document.querySelectorAll(".value-row")).toHaveLength(2);

    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();

    await vi.waitFor(() => {
      expect((mock.state.profiles as Profile[])[0].values).toEqual({
        fullName: "Toufiq Hasan",
      });
    });

    await vi.waitFor(() => {
      expect(document.querySelector("#status")?.textContent).toContain('Saved profile "Personal".');
    });
  });

  it("ignores an untouched blank row after switching it to yes-no", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          fullName: "Toufiq Hasan",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    document.querySelector<HTMLButtonElement>(".card-actions button")!.click();

    const rows = Array.from(document.querySelectorAll<HTMLElement>(".value-row"));
    const newRow = rows[rows.length - 1]!;
    const typeSelect = newRow.querySelector<HTMLSelectElement>('[data-role="profile-input-type"]')!;
    typeSelect.value = "boolean";
    typeSelect.dispatchEvent(new Event("change", { bubbles: true }));

    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();

    await vi.waitFor(() => {
      expect((mock.state.profiles as Profile[])[0].values).toEqual({
        fullName: "Toufiq Hasan",
      });
    });
  });

  it("persists profile input types so the editor reopens with the same control", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          bio: "Line one",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const row = document.querySelector<HTMLElement>(".value-row")!;
    const typeSelect = row.querySelector<HTMLSelectElement>('[data-role="profile-input-type"]')!;
    typeSelect.value = "textarea";
    typeSelect.dispatchEvent(new Event("change", { bubbles: true }));

    const valueInput = row.querySelector<HTMLTextAreaElement>('[data-role="profile-value"]')!;
    valueInput.value = "Line one\nLine two";
    valueInput.dispatchEvent(new Event("input", { bubbles: true }));

    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();

    await vi.waitFor(() => {
      expect((mock.state.profiles as Profile[])[0].inputTypes).toEqual({
        bio: "textarea",
      });
    });
  });

  it("rejects duplicate profile keys and shows an inline validation error", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          fullName: "Toufiq Hasan",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    document.querySelector<HTMLButtonElement>(".card-actions button")!.click();

    const rows = Array.from(document.querySelectorAll<HTMLElement>(".value-row"));
    const newRow = rows[rows.length - 1]!;
    const keyInput = newRow.querySelector<HTMLInputElement>('[data-role="profile-key"]')!;
    const valueInput = newRow.querySelector<HTMLInputElement>('[data-role="profile-value"]')!;
    keyInput.value = "fullName";
    keyInput.dispatchEvent(new Event("input", { bubbles: true }));
    valueInput.value = "Another Name";
    valueInput.dispatchEvent(new Event("input", { bubbles: true }));

    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();
    await Promise.resolve();

    expect(document.querySelector("#status")?.textContent).toContain(
      'Profile key "fullName" is duplicated.',
    );
    expect(newRow.dataset.invalid).toBe("true");
    expect((mock.state.profiles as Profile[])[0].values).toEqual({
      fullName: "Toufiq Hasan",
    });
  });

  it("rejects label-like profile keys with spaces and keeps saved data unchanged", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          fullName: "Toufiq Hasan",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    document.querySelector<HTMLButtonElement>(".card-actions button")!.click();

    const rows = Array.from(document.querySelectorAll<HTMLElement>(".value-row"));
    const newRow = rows[rows.length - 1]!;
    const keyInput = newRow.querySelector<HTMLInputElement>('[data-role="profile-key"]')!;
    const valueInput = newRow.querySelector<HTMLInputElement>('[data-role="profile-value"]')!;
    keyInput.value = "Full Name";
    keyInput.dispatchEvent(new Event("input", { bubbles: true }));
    valueInput.value = "Another Name";
    valueInput.dispatchEvent(new Event("input", { bubbles: true }));

    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();
    await Promise.resolve();

    expect(document.querySelector("#status")?.textContent).toContain(
      "Profile key must start with a letter and use only letters, numbers, _ or -.",
    );
    expect(newRow.dataset.invalid).toBe("true");
    expect((mock.state.profiles as Profile[])[0].values).toEqual({
      fullName: "Toufiq Hasan",
    });
  });

  it("rejects keys that are semantically duplicated by formatting differences", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          student_id: "2024-001",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    document.querySelector<HTMLButtonElement>(".card-actions button")!.click();

    const rows = Array.from(document.querySelectorAll<HTMLElement>(".value-row"));
    const newRow = rows[rows.length - 1]!;
    const keyInput = newRow.querySelector<HTMLInputElement>('[data-role="profile-key"]')!;
    const valueInput = newRow.querySelector<HTMLInputElement>('[data-role="profile-value"]')!;
    keyInput.value = "student-id";
    keyInput.dispatchEvent(new Event("input", { bubbles: true }));
    valueInput.value = "2024-002";
    valueInput.dispatchEvent(new Event("input", { bubbles: true }));

    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();
    await Promise.resolve();

    expect(document.querySelector("#status")?.textContent).toContain(
      'Profile key "student-id" conflicts with "student_id".',
    );
    expect(newRow.dataset.invalid).toBe("true");
  });

  it("rejects a key that conflicts with another key's built-in matching labels", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          designation: "Engineer",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    document.querySelector<HTMLButtonElement>(".card-actions button")!.click();

    const rows = Array.from(document.querySelectorAll<HTMLElement>(".value-row"));
    const newRow = rows[rows.length - 1]!;
    const keyInput = newRow.querySelector<HTMLInputElement>('[data-role="profile-key"]')!;
    const valueInput = newRow.querySelector<HTMLInputElement>('[data-role="profile-value"]')!;
    keyInput.value = "jobTitle";
    keyInput.dispatchEvent(new Event("input", { bubbles: true }));
    valueInput.value = "Builder";
    valueInput.dispatchEvent(new Event("input", { bubbles: true }));

    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();

    await vi.waitFor(() => {
      expect(document.querySelector("#status")?.textContent).toContain(
        'Profile key "jobTitle" conflicts with "designation".',
      );
      expect(newRow.dataset.invalid).toBe("true");
    });
  });

  it("rejects a key that conflicts with another key's built-in labels even when the saved key casing differs", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          Designation: "Engineer",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    document.querySelector<HTMLButtonElement>(".card-actions button")!.click();

    const rows = Array.from(document.querySelectorAll<HTMLElement>(".value-row"));
    const newRow = rows[rows.length - 1]!;
    const keyInput = newRow.querySelector<HTMLInputElement>('[data-role="profile-key"]')!;
    const valueInput = newRow.querySelector<HTMLInputElement>('[data-role="profile-value"]')!;
    keyInput.value = "jobTitle";
    keyInput.dispatchEvent(new Event("input", { bubbles: true }));
    valueInput.value = "Builder";
    valueInput.dispatchEvent(new Event("input", { bubbles: true }));

    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();

    await vi.waitFor(() => {
      expect(document.querySelector("#status")?.textContent).toContain(
        'Profile key "jobTitle" conflicts with "Designation".',
      );
      expect(newRow.dataset.invalid).toBe("true");
    });
  });

  it("rejects an alias that conflicts with another key", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          fullName: "Toufiq Hasan",
          email: "toufiq@example.com",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const rows = Array.from(document.querySelectorAll<HTMLElement>(".value-row"));
    const firstRowAliases = rows[0]!.querySelector<HTMLInputElement>('[data-role="profile-aliases"]')!;
    firstRowAliases.value = "email";
    firstRowAliases.dispatchEvent(new Event("input", { bubbles: true }));

    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();

    await vi.waitFor(() => {
      expect(document.querySelector("#status")?.textContent).toContain(
        'Alias "email" conflicts with key "email".',
      );
      expect(rows[0]!.dataset.invalid).toBe("true");
    });
  });

  it("rejects an alias that conflicts with another key's built-in matching labels", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          designation: "Engineer",
          customRole: "Builder",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const rows = Array.from(document.querySelectorAll<HTMLElement>(".value-row"));
    const secondRowAliases = rows[1]!.querySelector<HTMLInputElement>('[data-role="profile-aliases"]')!;
    secondRowAliases.value = "job title";
    secondRowAliases.dispatchEvent(new Event("input", { bubbles: true }));

    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();

    await vi.waitFor(() => {
      expect(document.querySelector("#status")?.textContent).toContain(
        'Alias "job title" conflicts with key "designation".',
      );
      expect(rows[1]!.dataset.invalid).toBe("true");
    });
  });

  it("rejects semantically duplicated aliases in the same field", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          customName: "Toufiq Hasan",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const row = document.querySelector<HTMLElement>(".value-row")!;
    const aliasInput = row.querySelector<HTMLInputElement>('[data-role="profile-aliases"]')!;
    aliasInput.value = "Full Name, full name";
    aliasInput.dispatchEvent(new Event("input", { bubbles: true }));

    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();

    await vi.waitFor(() => {
      expect(document.querySelector("#status")?.textContent).toContain(
        'Alias "full name" is duplicated in this field.',
      );
      expect(row.dataset.invalid).toBe("true");
    });

    expect((mock.state.profiles as Profile[])[0].aliases).toBeUndefined();
  });

  it("rejects aliases in the same field that only differ by hyphen or spacing", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          customRole: "Engineer",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const row = document.querySelector<HTMLElement>(".value-row")!;
    const aliasInput = row.querySelector<HTMLInputElement>('[data-role="profile-aliases"]')!;
    aliasInput.value = "job title, job-title";
    aliasInput.dispatchEvent(new Event("input", { bubbles: true }));

    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();

    await vi.waitFor(() => {
      expect(document.querySelector("#status")?.textContent).toContain(
        'Alias "job-title" is duplicated in this field.',
      );
      expect(row.dataset.invalid).toBe("true");
    });
  });

  it("rejects an alias that is already covered by the profile key itself", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          jobTitle: "Engineer",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const row = document.querySelector<HTMLElement>(".value-row")!;
    const aliasInput = row.querySelector<HTMLInputElement>('[data-role="profile-aliases"]')!;
    aliasInput.value = "job title";
    aliasInput.dispatchEvent(new Event("input", { bubbles: true }));

    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();

    await vi.waitFor(() => {
      expect(document.querySelector("#status")?.textContent).toContain(
        'Alias "job title" is already covered by the profile key "jobTitle".',
      );
      expect(row.dataset.invalid).toBe("true");
    });
  });

  it("rejects an alias that is already covered by the key's built-in matching labels", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          designation: "Engineer",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const row = document.querySelector<HTMLElement>(".value-row")!;
    const aliasInput = row.querySelector<HTMLInputElement>('[data-role="profile-aliases"]')!;
    aliasInput.value = "job title";
    aliasInput.dispatchEvent(new Event("input", { bubbles: true }));

    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();

    await vi.waitFor(() => {
      expect(document.querySelector("#status")?.textContent).toContain(
        'Alias "job title" is already covered by the profile key "designation".',
      );
      expect(row.dataset.invalid).toBe("true");
    });
  });

  it("allows resaving an unchanged legacy alias that duplicates the key coverage while normalization drops it", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          designation: "Engineer",
        },
        aliases: {
          designation: ["job title"],
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const nameInput = document.querySelector<HTMLInputElement>('[data-role="profile-name"]')!;
    nameInput.value = "Personal Updated";
    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();

    await vi.waitFor(() => {
      expect((mock.state.profiles as Profile[])[0]).toMatchObject({
        name: "Personal Updated",
      });
    });

    expect((mock.state.profiles as Profile[])[0].aliases).toBeUndefined();
  });

  it("allows resaving an unchanged legacy key that predates strict validation", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          "Full Name": "Toufiq Hasan",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const nameInput = document.querySelector<HTMLInputElement>('[data-role="profile-name"]')!;
    nameInput.value = "Personal Updated";
    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();

    await vi.waitFor(() => {
      expect((mock.state.profiles as Profile[])[0]).toMatchObject({
        name: "Personal Updated",
        values: {
          "Full Name": "Toufiq Hasan",
        },
      });
    });
  });

  it("allows resaving an unchanged legacy invalid typed value while editing other fields", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          score: "abc",
        },
        inputTypes: {
          score: "number",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const nameInput = document.querySelector<HTMLInputElement>('[data-role="profile-name"]')!;
    nameInput.value = "Personal Updated";
    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();

    await vi.waitFor(() => {
      expect((mock.state.profiles as Profile[])[0]).toMatchObject({
        name: "Personal Updated",
        values: {
          score: "abc",
        },
        inputTypes: {
          score: "number",
        },
      });
    });
  });

  it("preserves an invalid legacy yes-no value instead of silently coercing it", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          consent: "maybe",
        },
        inputTypes: {
          consent: "boolean",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const valueSelect = document.querySelector<HTMLSelectElement>('[data-role="profile-value"]')!;
    expect(valueSelect.value).toBe("maybe");
    expect(valueSelect.options[0]?.textContent).toContain("Invalid saved value: maybe");

    const nameInput = document.querySelector<HTMLInputElement>('[data-role="profile-name"]')!;
    nameInput.value = "Personal Updated";
    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();

    await vi.waitFor(() => {
      expect((mock.state.profiles as Profile[])[0]).toMatchObject({
        name: "Personal Updated",
        values: {
          consent: "maybe",
        },
        inputTypes: {
          consent: "boolean",
        },
      });
    });
  });

  it("preserves an unchanged legacy checkbox string without rewriting it to an array", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          topics: "Math",
        },
        inputTypes: {
          topics: "checkbox",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const valueInput = document.querySelector<HTMLTextAreaElement>('[data-role="profile-value"]')!;
    expect(valueInput.value).toBe("Math");

    const nameInput = document.querySelector<HTMLInputElement>('[data-role="profile-name"]')!;
    nameInput.value = "Personal Updated";
    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();

    await vi.waitFor(() => {
      expect((mock.state.profiles as Profile[])[0]).toMatchObject({
        name: "Personal Updated",
        values: {
          topics: "Math",
        },
        inputTypes: {
          topics: "checkbox",
        },
      });
    });
  });

  it("allows resaving an unchanged legacy invalid checkbox value while editing other fields", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          topics: "",
        },
        inputTypes: {
          topics: "checkbox",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const nameInput = document.querySelector<HTMLInputElement>('[data-role="profile-name"]')!;
    nameInput.value = "Personal Updated";
    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();

    await vi.waitFor(() => {
      expect((mock.state.profiles as Profile[])[0]).toMatchObject({
        name: "Personal Updated",
        values: {
          topics: "",
        },
        inputTypes: {
          topics: "checkbox",
        },
      });
    });
  });

  it("preserves an invalid legacy date value instead of losing it in the editor", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          startDate: "2024-99-99",
        },
        inputTypes: {
          startDate: "date",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const valueInput = document.querySelector<HTMLInputElement>('[data-role="profile-value"]')!;
    expect(valueInput.type).toBe("text");
    expect(valueInput.inputMode).toBe("numeric");
    expect(valueInput.value).toBe("2024-99-99");

    const nameInput = document.querySelector<HTMLInputElement>('[data-role="profile-name"]')!;
    nameInput.value = "Personal Updated";
    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();

    await vi.waitFor(() => {
      expect((mock.state.profiles as Profile[])[0]).toMatchObject({
        name: "Personal Updated",
        values: {
          startDate: "2024-99-99",
        },
        inputTypes: {
          startDate: "date",
        },
      });
    });
  });

  it("rejects placeholder-like example values during save", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          preferredSlot: "Morning",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const row = document.querySelector<HTMLElement>(".value-row")!;
    const typeSelect = row.querySelector<HTMLSelectElement>('[data-role="profile-input-type"]')!;
    typeSelect.value = "dropdown";
    typeSelect.dispatchEvent(new Event("change", { bubbles: true }));

    const valueInput = row.querySelector<HTMLInputElement>('[data-role="profile-value"]')!;
    valueInput.value = "Selected option";
    valueInput.dispatchEvent(new Event("input", { bubbles: true }));

    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();
    await Promise.resolve();

    expect(document.querySelector("#status")?.textContent).toContain(
      "Replace the example placeholder with a real value.",
    );
    expect(row.dataset.invalid).toBe("true");
    expect((mock.state.profiles as Profile[])[0].values.preferredSlot).toBe("Morning");
  });

  it("rejects placeholder-like example values even when casing differs", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          preferredSlot: "Morning",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const row = document.querySelector<HTMLElement>(".value-row")!;
    const typeSelect = row.querySelector<HTMLSelectElement>('[data-role="profile-input-type"]')!;
    typeSelect.value = "dropdown";
    typeSelect.dispatchEvent(new Event("change", { bubbles: true }));

    const valueInput = row.querySelector<HTMLInputElement>('[data-role="profile-value"]')!;
    valueInput.value = "selected option";
    valueInput.dispatchEvent(new Event("input", { bubbles: true }));

    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();
    await Promise.resolve();

    expect(document.querySelector("#status")?.textContent).toContain(
      "Replace the example placeholder with a real value.",
    );
    expect(row.dataset.invalid).toBe("true");
    expect((mock.state.profiles as Profile[])[0].values.preferredSlot).toBe("Morning");
  });

  it("keeps an invalid numeric draft visible so the user can correct it", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: {
          score: "abc",
        },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const row = document.querySelector<HTMLElement>(".value-row")!;
    const typeSelect = row.querySelector<HTMLSelectElement>('[data-role="profile-input-type"]')!;
    typeSelect.value = "number";
    typeSelect.dispatchEvent(new Event("change", { bubbles: true }));

    const valueInput = row.querySelector<HTMLInputElement>('[data-role="profile-value"]')!;
    expect(valueInput.type).toBe("text");
    expect(valueInput.inputMode).toBe("decimal");
    expect(valueInput.value).toBe("abc");

    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();
    await Promise.resolve();

    expect(document.querySelector("#status")?.textContent).toContain("Enter a valid number.");
    expect(row.dataset.invalid).toBe("true");
  });

  it("preserves unsaved edits on other profile cards when one profile is saved", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Alpha",
        values: { fullName: "Alice" },
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: "profile-2",
        name: "Beta",
        values: { fullName: "Bob" },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const cards = Array.from(document.querySelectorAll<HTMLElement>(".card"));
    const secondCardNameInput = cards[1]!.querySelector<HTMLInputElement>('[data-role="profile-name"]')!;
    secondCardNameInput.value = "Beta Draft";

    const firstCardSaveButton = cards[0]!.querySelector<HTMLButtonElement>(".button.accent")!;
    firstCardSaveButton.click();

    await vi.waitFor(() => {
      expect(secondCardNameInput.value).toBe("Beta Draft");
    });
  });

  it("clears deleted profile names from rendered history immediately", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Alpha",
        values: { fullName: "Alice" },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      history: [
        {
          id: "history-1",
          formKey: "form-1",
          formTitle: "Registration",
          lastUsedProfileId: "profile-1",
          lastUsedProfileName: "Alpha",
          lastFilledAt: 1,
          filledFieldCount: 2,
          skippedFieldCount: 0,
        },
      ],
      settings: {
        defaultProfileId: "profile-1",
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    expect(document.querySelector("#history")?.textContent).toContain("with Alpha");

    const deleteButton = document.querySelector<HTMLButtonElement>(".card-actions button:last-child")!;
    deleteButton.click();

    await vi.waitFor(() => {
      expect(document.querySelector("#history")?.textContent).not.toContain("with Alpha");
    });
  });

  it("does not clear form history when the confirmation is cancelled", async () => {
    const mock = createStorageMock({
      profiles: [],
      presets: [],
      history: [
        {
          id: "history-1",
          formKey: "form-1",
          formTitle: "Registration",
          lastUsedProfileId: null,
          lastUsedProfileName: null,
          lastFilledAt: 1,
          filledFieldCount: 2,
          skippedFieldCount: 0,
        },
      ],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);
    vi.stubGlobal("confirm", () => false);

    await loadOptionsModule();

    expect(document.querySelector("#history")?.textContent).toContain("Registration");

    document.querySelector<HTMLButtonElement>("#clear-history")!.click();
    await Promise.resolve();
    await Promise.resolve();

    expect(document.querySelector("#history")?.textContent).toContain("Registration");
    expect((mock.state.history as Array<unknown>)?.length).toBe(1);
    expect(document.querySelector<HTMLParagraphElement>("#status")!.textContent).not.toBe(
      "Cleared form history.",
    );
  });

  it("does not delete a profile when the confirmation is cancelled", async () => {
    const mock = createStorageMock({
      profiles: [
        {
          id: "profile-1",
          name: "Alpha",
          values: { fullName: "Alice" },
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);
    vi.stubGlobal("confirm", () => false);

    await loadOptionsModule();

    document
      .querySelector<HTMLElement>('[data-profile-id="profile-1"]')!
      .querySelector<HTMLButtonElement>(".card-actions button:last-child")!
      .click();
    await Promise.resolve();
    await Promise.resolve();

    expect((mock.state.profiles as Profile[])).toHaveLength(1);
    expect(document.querySelector('[data-profile-id="profile-1"]')).not.toBeNull();
    expect(document.querySelector<HTMLParagraphElement>("#status")!.textContent).not.toBe(
      'Deleted profile "Alpha".',
    );
  });

  it("does not delete a saved form when the confirmation is cancelled", async () => {
    const mock = createStorageMock({
      profiles: [],
      presets: [
        {
          id: "preset-1",
          name: "Registration",
          formKey: "form-1",
          formTitle: "Registration",
          fields: [],
          values: {},
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);
    vi.stubGlobal("confirm", () => false);

    await loadOptionsModule();

    document
      .querySelector<HTMLElement>('[data-preset-id="preset-1"]')!
      .querySelector<HTMLButtonElement>(".card-actions button:last-child")!
      .click();
    await Promise.resolve();
    await Promise.resolve();

    expect((mock.state.presets as FormPreset[])).toHaveLength(1);
    expect(document.querySelector('[data-preset-id="preset-1"]')).not.toBeNull();
    expect(document.querySelector<HTMLParagraphElement>("#status")!.textContent).not.toBe(
      'Deleted saved form "Registration".',
    );
  });

  it("updates rendered history names immediately after saving a renamed profile", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Alpha",
        values: { fullName: "Alice" },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      history: [
        {
          id: "history-1",
          formKey: "form-1",
          formTitle: "Registration",
          lastUsedProfileId: "profile-1",
          lastUsedProfileName: "Alpha",
          lastFilledAt: 1,
          filledFieldCount: 2,
          skippedFieldCount: 0,
        },
      ],
      settings: {
        defaultProfileId: "profile-1",
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    expect(document.querySelector("#history")?.textContent).toContain("with Alpha");

    const nameInput = document.querySelector<HTMLInputElement>('[data-role="profile-name"]')!;
    nameInput.value = "Alpha Renamed";
    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();

    await vi.waitFor(() => {
      expect(document.querySelector("#history")?.textContent).toContain("with Alpha Renamed");
      expect(document.querySelector("#history")?.textContent).not.toContain("with Alpha |");
    });
  });

  it("preserves profile drafts when settings save and add profile run", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Alpha",
        values: { fullName: "Alice" },
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: "profile-2",
        name: "Beta",
        values: { fullName: "Bob" },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const cards = Array.from(document.querySelectorAll<HTMLElement>(".card"));
    const draftInput = cards[1]!.querySelector<HTMLInputElement>('[data-role="profile-name"]')!;
    draftInput.value = "Beta Draft";

    const autoLoadCheckbox = document.querySelector<HTMLInputElement>("#auto-load-profile")!;
    autoLoadCheckbox.checked = false;
    autoLoadCheckbox.dispatchEvent(new Event("change", { bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();

    document.querySelector<HTMLButtonElement>("#add-profile")!.click();
    await vi.waitFor(() => {
      expect(draftInput.value).toBe("Beta Draft");
      expect((mock.state.profiles as Profile[])).toHaveLength(3);
    });
    expect(document.querySelector(".card .profile-meta")?.textContent).toContain("saved value");
  });

  it("restores normalized settings after saving a stale default profile selection", async () => {
    const mock = createStorageMock({
      profiles: [],
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const defaultProfileSelect = document.querySelector<HTMLSelectElement>("#default-profile")!;
    const staleOption = document.createElement("option");
    staleOption.value = "missing-profile";
    staleOption.textContent = "Missing Profile";
    defaultProfileSelect.append(staleOption);
    defaultProfileSelect.value = "missing-profile";
    defaultProfileSelect.dispatchEvent(new Event("change", { bubbles: true }));

    await vi.waitFor(() => {
      expect((mock.state.settings as Record<string, unknown>).defaultProfileId).toBeNull();
      expect(defaultProfileSelect.value).toBe("");
    });
  });

  it("keeps the first existing profile meta after adding another profile", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Alpha",
        values: { fullName: "Alice", email: "alice@example.com" },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const firstMeta = document.querySelector<HTMLElement>('[data-profile-id="profile-1"] .profile-meta')!;
    expect(firstMeta.textContent).toContain("2 saved values");

    document.querySelector<HTMLButtonElement>("#add-profile")!.click();
    await vi.waitFor(() => {
      expect(document.querySelectorAll<HTMLElement>(".card[data-profile-id]")).toHaveLength(2);
    });

    expect(document.querySelector<HTMLElement>('[data-profile-id="profile-1"] .profile-meta')?.textContent).toContain("2 saved values");
  });

  it("preserves profile drafts when presets change and other profiles are deleted", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Alpha",
        values: { fullName: "Alice" },
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: "profile-2",
        name: "Beta",
        values: { fullName: "Bob" },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [
        {
          id: "preset-1",
          name: "Registration",
          formKey: "form-1",
          formTitle: "Registration",
          fields: [],
          values: {},
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const cards = Array.from(document.querySelectorAll<HTMLElement>(".card"));
    const draftInput = cards[1]!.querySelector<HTMLInputElement>('[data-role="profile-name"]')!;
    draftInput.value = "Beta Draft";

    const presetTitleInput = document.querySelectorAll<HTMLInputElement>(".card input")[2]!;
    presetTitleInput.value = "Renamed preset";
    document.querySelectorAll<HTMLButtonElement>(".button.accent")[1]!.click();
    await Promise.resolve();
    await Promise.resolve();

    document.querySelector<HTMLButtonElement>(".card button:last-child")!.click();
    await Promise.resolve();
    await Promise.resolve();

    expect(draftInput.value).toBe("Beta Draft");
  });

  it("shows an error message when adding a profile fails", async () => {
    const mock = createStorageMock({
      profiles: [],
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    const runtimeWithLastError = mock.chrome.runtime as {
      lastError?: chrome.runtime.LastError;
      sendMessage?: (message: unknown, callback: (response: unknown) => void) => void;
    };
    mock.chrome.storage.local.set = (_value: Record<string, unknown>, callback: () => void) => {
      runtimeWithLastError.lastError = { message: "Disk full" } as chrome.runtime.LastError;
      callback();
      delete runtimeWithLastError.lastError;
    };

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    document.querySelector<HTMLButtonElement>("#add-profile")!.click();
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLParagraphElement>("#status")!.textContent).toBe("Disk full");
    });
  });

  it("still shows a settings save error when save fallback and settings reload both fail", async () => {
    const mock = createStorageMock({
      profiles: [],
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    const runtimeWithLastError = mock.chrome.runtime as {
      lastError?: chrome.runtime.LastError;
      sendMessage?: (message: unknown, callback: (response: unknown) => void) => void;
    };
    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    vi.stubGlobal("navigator", {
      locks: {
        request() {
          return Promise.reject(new Error("locks unavailable"));
        },
      },
    });

    runtimeWithLastError.sendMessage = (_message: unknown, callback: (response: unknown) => void) => {
      callback({ ok: false, error: "runtime save failed" });
    };
    mock.chrome.storage.local.get = (_keys: string[], callback: (result: Record<string, unknown>) => void) => {
      runtimeWithLastError.lastError = { message: "settings read failed" } as chrome.runtime.LastError;
      callback({});
      delete runtimeWithLastError.lastError;
    };

    const autoLoadCheckbox = document.querySelector<HTMLInputElement>("#auto-load-profile")!;
    autoLoadCheckbox.checked = !autoLoadCheckbox.checked;
    autoLoadCheckbox.dispatchEvent(new Event("change", { bubbles: true }));

    await vi.waitFor(() => {
      expect(document.querySelector<HTMLParagraphElement>("#status")!.textContent).toBe("runtime save failed");
    });
  });

  it("adds a new empty profile that can be saved without placeholder-value failures", async () => {
    const mock = createStorageMock({
      profiles: [],
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    document.querySelector<HTMLButtonElement>("#add-profile")!.click();

    await vi.waitFor(() => {
      expect((mock.state.profiles as Profile[])).toHaveLength(1);
    });

    const card = document.querySelector<HTMLElement>('[data-profile-id]')!;
    expect(card.querySelectorAll(".value-row")).toHaveLength(0);

    const nameInput = card.querySelector<HTMLInputElement>('[data-role="profile-name"]')!;
    nameInput.value = "Applicant";
    document.querySelector<HTMLButtonElement>(".card-actions .button.accent")!.click();

    await vi.waitFor(() => {
      expect((mock.state.profiles as Profile[])[0]).toMatchObject({
        name: "Applicant",
        values: {},
      });
    });
  });

  it("refreshes a saved profile card from normalized storage state", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: { fullName: "Toufiq Hasan" },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const card = document.querySelector<HTMLElement>('[data-profile-id="profile-1"]')!;
    const aliasInput = card.querySelector<HTMLInputElement>('[data-role="profile-aliases"]')!;
    aliasInput.value = " Legal Name , , Old Email ";
    aliasInput.dispatchEvent(new Event("input", { bubbles: true }));

    const addFieldButton = card.querySelector<HTMLButtonElement>(".card-actions button")!;
    addFieldButton.click();

    const rows = Array.from(card.querySelectorAll<HTMLElement>(".value-row"));
    const newRow = rows[rows.length - 1]!;
    const newKeyInput = newRow.querySelector<HTMLInputElement>('[data-role="profile-key"]')!;
    const newAliasInput = newRow.querySelector<HTMLInputElement>('[data-role="profile-aliases"]')!;
    newKeyInput.value = "email";
    newKeyInput.dispatchEvent(new Event("input", { bubbles: true }));
    newAliasInput.value = " Email Address ";
    newAliasInput.dispatchEvent(new Event("input", { bubbles: true }));
    newRow.remove();

    const saveButton = card.querySelector<HTMLButtonElement>(".button.accent")!;
    saveButton.click();

    await vi.waitFor(() => {
      expect((mock.state.profiles as Profile[])[0]).toEqual({
        id: "profile-1",
        name: "Personal",
        values: { fullName: "Toufiq Hasan" },
        inputTypes: {
          fullName: "text",
        },
        aliases: {
          fullName: ["Legal Name", "Old Email"],
        },
        createdAt: 1,
        updatedAt: expect.any(Number),
      });
    });

    const refreshedCard = document.querySelector<HTMLElement>('[data-profile-id="profile-1"]')!;
    const refreshedAliasInput = refreshedCard.querySelector<HTMLInputElement>('[data-role="profile-aliases"]')!;
    expect(refreshedAliasInput.value).toBe("Legal Name, Old Email");
  });

  it("refreshes a saved profile card when storage rewrites the profile id", async () => {
    const profiles: Profile[] = [
      {
        id: "profile-1",
        name: "Personal",
        values: { fullName: "Toufiq Hasan" },
        createdAt: 1,
        updatedAt: 1,
      },
    ];

    const mock = createStorageMock({
      profiles,
      presets: [],
      history: [
        {
          id: "history-1",
          formKey: "form-1",
          formTitle: "Registration",
          lastUsedProfileId: "profile-1",
          lastUsedProfileName: "Personal",
          lastFilledAt: 1,
          filledFieldCount: 2,
          skippedFieldCount: 0,
        },
      ],
      settings: {
        defaultProfileId: "profile-1",
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    const originalSet = mock.chrome.storage.local.set;
    mock.chrome.storage.local.set = (
      value: Record<string, unknown>,
      callback: () => void,
    ) => {
      if (Array.isArray(value.profiles)) {
        value.profiles = (value.profiles as Profile[]).map((profile) =>
          profile.id === "profile-1"
            ? {
                ...profile,
                id: "profile-normalized",
              }
            : profile,
        );
      }

      originalSet(value, callback);
    };

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const card = document.querySelector<HTMLElement>('[data-profile-id="profile-1"]')!;
    const nameInput = card.querySelector<HTMLInputElement>('[data-role="profile-name"]')!;
    nameInput.value = "Personal";

    card.querySelector<HTMLButtonElement>(".button.accent")!.click();

    await vi.waitFor(() => {
      expect(
        document.querySelector<HTMLElement>('[data-profile-id="profile-normalized"]'),
      ).not.toBeNull();
      expect(document.querySelector<HTMLSelectElement>("#default-profile")!.value).toBe(
        "profile-normalized",
      );
      expect((mock.state.settings as Record<string, unknown>).defaultProfileId).toBe(
        "profile-normalized",
      );
      expect(document.querySelector("#history")?.textContent).toContain(
        "with Personal",
      );
    });

    document
      .querySelector<HTMLElement>('[data-profile-id="profile-normalized"]')!
      .querySelector<HTMLButtonElement>(".card-actions button:last-child")!
      .click();

    await vi.waitFor(() => {
      expect(document.querySelector("#history")?.textContent).not.toContain(
        "with Personal",
      );
    });
  });

  it("refreshes a newly added profile card from persisted storage state", async () => {
    const mock = createStorageMock({
      profiles: [],
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    const originalSet = mock.chrome.storage.local.set;
    mock.chrome.storage.local.set = (
      value: Record<string, unknown>,
      callback: () => void,
    ) => {
      if (Array.isArray(value.profiles)) {
        value.profiles = (value.profiles as Profile[]).map((profile) =>
          profile.id === "profile-new"
            ? {
                ...profile,
                id: "profile-normalized",
                name: "Normalized Profile",
              }
            : profile,
        );
      }

      originalSet(value, callback);
    };

    vi.stubGlobal("chrome", mock.chrome);
    vi.stubGlobal("crypto", {
      randomUUID: vi.fn(() => "profile-new"),
    });

    await loadOptionsModule();

    document.querySelector<HTMLButtonElement>("#add-profile")!.click();

    await vi.waitFor(() => {
      expect(
        document.querySelector<HTMLInputElement>(
          '[data-profile-id="profile-normalized"] [data-role="profile-name"]',
        )?.value,
      ).toBe("Normalized Profile");
    });
  });

  it("refreshes a renamed preset card from persisted storage state", async () => {
    const mock = createStorageMock({
      profiles: [],
      presets: [
        {
          id: "preset-1",
          name: "Registration",
          formKey: "form-1",
          formTitle: "Registration",
          fields: [],
          values: {},
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    const originalSet = mock.chrome.storage.local.set;
    mock.chrome.storage.local.set = (
      value: Record<string, unknown>,
      callback: () => void,
    ) => {
      if (Array.isArray(value.presets)) {
        value.presets = value.presets.map((preset) =>
          (preset as { id: string }).id === "preset-1"
            ? {
                ...(preset as Record<string, unknown>),
                name: "Normalized Registration",
              }
            : preset,
        );
      }

      originalSet(value, callback);
    };

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const presetCard = document.querySelector<HTMLElement>(
      '[data-preset-id="preset-1"]',
    )!;
    const titleInput = presetCard.querySelector<HTMLInputElement>("input")!;
    titleInput.value = "Draft Registration";

    presetCard.querySelector<HTMLButtonElement>(".button.accent")!.click();

    await vi.waitFor(() => {
      expect(
        document.querySelector<HTMLElement>('[data-preset-id="preset-1"] input')
          ?.getAttribute("value") ??
          document.querySelector<HTMLInputElement>(
            '[data-preset-id="preset-1"] input',
          )?.value,
      ).toBe("Normalized Registration");
    });
  });

  it("downloads the exported backup payload instead of only populating the text area", async () => {
    const mock = createStorageMock({
      profiles: [
        {
          id: "profile-1",
          name: "Personal",
          values: { fullName: "Toufiq Hasan" },
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: true,
      },
    });

    const createObjectURL = vi.fn(() => "blob:fillo-backup");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("chrome", mock.chrome);
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;
    Object.defineProperty(URL, "createObjectURL", {
      value: createObjectURL,
      configurable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      value: revokeObjectURL,
      configurable: true,
    });

    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);

    await loadOptionsModule();

    document.querySelector<HTMLButtonElement>("#export-data")!.click();

    await vi.waitFor(() => {
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:fillo-backup");
      expect(document.querySelector<HTMLTextAreaElement>("#backup-payload")!.value).toContain(
        '"version": 1',
      );
      expect(document.querySelector<HTMLParagraphElement>("#status")!.textContent).toContain(
        "Downloaded local backup",
      );
    });

    clickSpy.mockRestore();
    Object.defineProperty(URL, "createObjectURL", {
      value: originalCreateObjectURL,
      configurable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      value: originalRevokeObjectURL,
      configurable: true,
    });
  });

  it("deletes the persisted preset after rename even when storage rewrites its id", async () => {
    const mock = createStorageMock({
      profiles: [],
      presets: [
        {
          id: "preset-1",
          name: "Registration",
          formKey: "form-1",
          formTitle: "Registration",
          fields: [],
          values: {},
          createdAt: 1,
          updatedAt: 1,
        },
      ],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    const originalSet = mock.chrome.storage.local.set;
    mock.chrome.storage.local.set = (
      value: Record<string, unknown>,
      callback: () => void,
    ) => {
      if (Array.isArray(value.presets)) {
        value.presets = value.presets.map((preset) =>
          (preset as { id: string }).id === "preset-1"
            ? {
                ...(preset as Record<string, unknown>),
                id: "preset-normalized",
              }
            : preset,
        );
      }

      originalSet(value, callback);
    };

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const presetCard = document.querySelector<HTMLElement>(
      '[data-preset-id="preset-1"]',
    )!;
    presetCard.querySelector<HTMLInputElement>("input")!.value = "Renamed";
    presetCard.querySelector<HTMLButtonElement>(".button.accent")!.click();

    await vi.waitFor(() => {
      expect(
        document.querySelector<HTMLElement>('[data-preset-id="preset-normalized"]'),
      ).not.toBeNull();
    });

    document
      .querySelector<HTMLElement>('[data-preset-id="preset-normalized"]')!
      .querySelector<HTMLButtonElement>(".card-actions button:last-child")!
      .click();

    await vi.waitFor(() => {
      expect((mock.state.presets as FormPreset[] | undefined) ?? []).toEqual([]);
      expect(document.querySelector("#presets")?.textContent).toContain(
        "No saved forms yet.",
      );
    });
  });

  it("rejects backup payloads without version 1", async () => {
    const mock = createStorageMock({
      profiles: [],
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const backupPayload = document.querySelector<HTMLTextAreaElement>("#backup-payload")!;
    backupPayload.value = JSON.stringify({
      profiles: [],
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    document.querySelector<HTMLButtonElement>("#import-data")!.click();
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLParagraphElement>("#status")!.textContent).toBe(
        "Import payload must be a valid version 1 backup with well-formed profiles, presets, settings, and history.",
      );
    });
  });

  it("rejects structurally invalid presets during backup import", async () => {
    const mock = createStorageMock({
      profiles: [],
      presets: [],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    vi.stubGlobal("chrome", mock.chrome);

    await loadOptionsModule();

    const backupPayload = document.querySelector<HTMLTextAreaElement>("#backup-payload")!;
    backupPayload.value = JSON.stringify({
      version: 1,
      profiles: [],
      presets: [{}],
      settings: {
        defaultProfileId: null,
        autoLoadMatchingProfile: true,
        confirmBeforeFill: true,
        showBackupSection: false,
      },
    });

    document.querySelector<HTMLButtonElement>("#import-data")!.click();
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLParagraphElement>("#status")!.textContent).toBe(
        "Import payload must be a valid version 1 backup with well-formed profiles, presets, settings, and history.",
      );
    });
  });

  it("keeps the latest settings when a second toggle changes during a write", async () => {
    const mock = createStorageMock({ profiles: [], presets: [] });
    vi.stubGlobal("chrome", mock.chrome);
    await loadOptionsModule();
    const original = mock.chrome.storage.local.set;
    let finish: (() => void) | undefined;
    mock.chrome.storage.local.set = (data, done) => {
      finish = () => original(data, done);
    };
    document.querySelector<HTMLInputElement>("#auto-load-profile")!.click();
    await vi.waitFor(() => expect(finish).toBeDefined());
    document.querySelector<HTMLInputElement>("#confirm-before-fill")!.click();
    mock.chrome.storage.local.set = original;
    finish!();
    await vi.waitFor(() => expect(mock.state.settings).toMatchObject({
      autoLoadMatchingProfile: false, confirmBeforeFill: false,
    }));
  });

  it("keeps two newly added profiles with identical names separate", async () => {
    const mock = createStorageMock({ profiles: [], presets: [] });
    vi.stubGlobal("chrome", mock.chrome);
    await loadOptionsModule();
    const add = document.querySelector<HTMLButtonElement>("#add-profile")!;
    add.click();
    await vi.waitFor(() => expect(document.querySelectorAll("[data-profile-id]")).toHaveLength(1));
    add.click();
    await vi.waitFor(() => expect(document.querySelectorAll("[data-profile-id]")).toHaveLength(2));
    const ids = Array.from(document.querySelectorAll<HTMLElement>("[data-profile-id]"), (card) => card.dataset.profileId);
    expect(new Set(ids).size).toBe(2);
  });

  it("leaves data intact when a confirmation dialog is unavailable", async () => {
    const mock = createStorageMock({ profiles: [], presets: [] });
    const write = vi.spyOn(mock.chrome.storage.local, "set");
    vi.stubGlobal("chrome", mock.chrome);
    vi.stubGlobal("confirm", () => { throw new Error("Dialog unavailable"); });
    await loadOptionsModule();
    document.querySelector<HTMLTextAreaElement>("#backup-payload")!.value = '{"version":1,"profiles":[]}';
    document.querySelector<HTMLButtonElement>("#import-data")!.click();
    document.querySelector<HTMLButtonElement>("#clear-data")!.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(write).not.toHaveBeenCalled();
  });
});
