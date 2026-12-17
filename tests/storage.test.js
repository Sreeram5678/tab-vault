const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function createStorageSandbox(initialData = {}) {
  const store = { ...initialData };
  let setCalls = 0;

  const chromeMock = {
    storage: {
      local: {
        async get(keys) {
          if (typeof keys === 'string') {
            return { [keys]: store[keys] };
          }
          if (Array.isArray(keys)) {
            const out = {};
            for (const k of keys) out[k] = store[k];
            return out;
          }
          return { ...store };
        },
        async set(obj) {
          setCalls++;
          Object.assign(store, obj);
        }
      }
    }
  };

  const sandbox = {
    chrome: chromeMock,
    URL,
    Date,
    Math,
    Set,
    Array,
    Number,
    String,
    Object,
    JSON,
    Boolean,
    console
  };
  sandbox.self = sandbox;

  const storageSrc = fs.readFileSync(
    path.join(__dirname, '..', 'utils', 'storage.js'),
    'utf8'
  );
  vm.runInNewContext(storageSrc, sandbox, { filename: 'utils/storage.js' });

  return {
    CapsuleStorage: sandbox.CapsuleStorage,
    store,
    getSetCalls: () => setCalls
  };
}

function makeValidCapsule(overrides = {}) {
  return {
    id: 'cap_valid_1',
    title: 'Design Review',
    createdMs: 1765823400000,
    createdDateStr: '12/15/2026 at 10:30 AM',
    tabCount: 2,
    tags: ['Workspace', 'Research'],
    tabs: [
      { title: 'MDN Docs', url: 'https://developer.mozilla.org', favIconUrl: 'https://developer.mozilla.org/favicon.ico', pinned: false },
      { title: 'Example', url: 'http://example.com', favIconUrl: '', pinned: true }
    ],
    ...overrides
  };
}

test('normalizeCapsule validates objects and fills missing optional fields', () => {
  const { CapsuleStorage } = createStorageSandbox();

  assert.equal(CapsuleStorage.normalizeCapsule(null), null);
  assert.equal(CapsuleStorage.normalizeCapsule({}), null);
  assert.equal(CapsuleStorage.normalizeCapsule([]), null);
  assert.equal(CapsuleStorage.normalizeCapsule({ tabs: [] }), null);
  assert.equal(
    CapsuleStorage.normalizeCapsule({
      tabs: [{ url: 'javascript:alert(1)' }, { url: 'chrome://settings' }]
    }),
    null
  );

  const minimal = CapsuleStorage.normalizeCapsule({
    tabs: [{ url: 'https://example.org/docs' }]
  });
  assert.ok(minimal);
  assert.match(minimal.id, /^cap_/);
  assert.match(minimal.title, /^Workspace Capsule - /);
  assert.equal(typeof minimal.createdMs, 'number');
  assert.equal(typeof minimal.createdDateStr, 'string');
  assert.deepEqual(plain(minimal.tags), ['Workspace']);
  assert.equal(minimal.tabCount, 1);
  assert.deepEqual(plain(minimal.tabs), [
    {
      title: 'https://example.org/docs',
      url: 'https://example.org/docs',
      favIconUrl: '',
      pinned: false
    }
  ]);

  // Filters invalid tabs and unsafe favIconUrl inside a partially valid capsule
  const sanitized = CapsuleStorage.normalizeCapsule({
    title: '  Mixed Tabs  ',
    tags: ['  Dev  ', '', 123],
    tabs: [
      { url: 'javascript:void(0)', title: 'Bad' },
      { url: 'https://github.com', title: 'GitHub', favIconUrl: 'javascript:alert(1)', pinned: 1 }
    ]
  });
  assert.ok(sanitized);
  assert.equal(sanitized.title, 'Mixed Tabs');
  assert.deepEqual(plain(sanitized.tags), ['Dev']);
  assert.equal(sanitized.tabCount, 1);
  assert.equal(sanitized.tabs[0].favIconUrl, '');
  assert.equal(sanitized.tabs[0].pinned, true);
});

test('importCapsules rejects [{}] without modifying chrome.storage.local', async () => {
  const existing = [makeValidCapsule()];
  const { CapsuleStorage, store, getSetCalls } = createStorageSandbox({
    timeCapsules: existing
  });

  const result = await CapsuleStorage.importCapsules('[{}]');
  assert.equal(result.success, false);
  assert.equal(result.count, 0);
  assert.equal(result.skipped, 1);
  assert.ok(result.error);
  assert.equal(getSetCalls(), 0);
  assert.deepEqual(store.timeCapsules, existing);
});

test('importCapsules rejects malformed JSON syntax and non-array JSON without modifying storage', async () => {
  const existing = [makeValidCapsule()];
  const { CapsuleStorage, store, getSetCalls } = createStorageSandbox({
    timeCapsules: existing
  });

  const syntaxErr = await CapsuleStorage.importCapsules('[{bad json');
  assert.equal(syntaxErr.success, false);
  assert.equal(syntaxErr.count, 0);
  assert.equal(syntaxErr.skipped, 0);
  assert.ok(syntaxErr.error);

  const nonArray = await CapsuleStorage.importCapsules('{"title":"Not an array"}');
  assert.equal(nonArray.success, false);
  assert.equal(nonArray.count, 0);
  assert.equal(nonArray.skipped, 0);

  const emptyArray = await CapsuleStorage.importCapsules('[]');
  assert.equal(emptyArray.success, false);
  assert.equal(emptyArray.count, 0);

  assert.equal(getSetCalls(), 0);
  assert.deepEqual(store.timeCapsules, existing);
});

test('importCapsules saves valid entries from mixed import, reports skipped, and deduplicates colliding IDs', async () => {
  const existing = [makeValidCapsule({ id: 'cap_dup', title: 'Existing Vault' })];
  const { CapsuleStorage, store } = createStorageSandbox({
    timeCapsules: existing
  });

  const payload = [
    {},
    { id: 'cap_dup', title: 'Imported Colliding Vault', tabs: [{ url: 'https://news.ycombinator.com', title: 'HN' }] },
    { id: 'cap_dup', title: 'Second Colliding Vault', tabs: [{ url: 'https://nodejs.org', title: 'Node' }] },
    { title: 'Bad URLs Only', tabs: [{ url: 'file:///etc/passwd' }] }
  ];

  const result = await CapsuleStorage.importCapsules(JSON.stringify(payload));
  assert.equal(result.success, true);
  assert.equal(result.count, 2);
  assert.equal(result.skipped, 2);
  assert.equal(result.error, null);

  assert.equal(store.timeCapsules.length, 3);
  const ids = store.timeCapsules.map(c => c.id);
  assert.equal(new Set(ids).size, 3, 'All capsule IDs should be unique');
  assert.equal(store.timeCapsules[2].id, 'cap_dup');
  assert.equal(store.timeCapsules[2].title, 'Existing Vault');
});

test('getCapsulesWithDiagnostics and cleanCorruptedCapsules handle corrupted entries safely', async () => {
  const valid1 = makeValidCapsule({ id: 'cap_1', title: 'Vault One' });
  const valid2 = makeValidCapsule({ id: 'cap_2', title: 'Vault Two' });
  const { CapsuleStorage, store } = createStorageSandbox({
    timeCapsules: [valid1, {}, null, { title: 'Broken', tabs: [] }, valid2]
  });

  const diag = await CapsuleStorage.getCapsulesWithDiagnostics();
  assert.equal(diag.capsules.length, 2);
  assert.equal(diag.corruptedCount, 3);
  assert.equal(diag.storageInvalid, false);

  const normalized = await CapsuleStorage.getCapsules();
  assert.equal(normalized.length, 2);
  assert.deepEqual(plain(normalized.map(c => c.id)), ['cap_1', 'cap_2']);

  const cleaned = await CapsuleStorage.cleanCorruptedCapsules();
  assert.equal(cleaned.removedCount, 3);
  assert.equal(cleaned.remainingCount, 2);
  assert.equal(store.timeCapsules.length, 2);

  const afterDiag = await CapsuleStorage.getCapsulesWithDiagnostics();
  assert.equal(afterDiag.corruptedCount, 0);
  assert.equal(afterDiag.capsules.length, 2);
});

test('getCapsules and cleanCorruptedCapsules handle non-array timeCapsules safely', async () => {
  for (const corruptedValue of [null, { broken: true }, 'invalid', 42]) {
    const { CapsuleStorage, store } = createStorageSandbox({
      timeCapsules: corruptedValue
    });

    const diag = await CapsuleStorage.getCapsulesWithDiagnostics();
    assert.deepEqual(plain(diag.capsules), []);
    assert.equal(diag.corruptedCount, 1);
    assert.equal(diag.storageInvalid, true);

    const capsules = await CapsuleStorage.getCapsules();
    assert.deepEqual(plain(capsules), []);

    const cleaned = await CapsuleStorage.cleanCorruptedCapsules();
    assert.equal(cleaned.removedCount, 1);
    assert.equal(cleaned.remainingCount, 0);
    assert.equal(cleaned.storageInvalid, true);
    assert.deepEqual(plain(store.timeCapsules), []);
  }
});
