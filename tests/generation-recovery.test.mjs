import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { loader, withEnv } from './helpers/load-ts.mjs';

const owner = 'synthetic-owner';
const path = 'http://localhost:3052/api/generate-list';
const baseInput = { budget: 75, diet: 'No preference', householdSize: 2, combinedPantryItems: 'Carrots' };
const initialHousehold = { complete: true };
const env = { DIETARY_CANDIDATE_ENABLED: undefined, VERCEL_ENV: 'production' };
const tick = () => new Promise(resolve => setImmediate(resolve));
const makeJob = (status, input = baseInput) => ({ id: randomUUID(), status, input, result: null, error: null });
const success = job => Response.json({ job });
const blocked = (jobId, status) => Response.json({ recovery: { jobId, status } }, { status: 422 });
const defer = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};

async function scenario(run) {
  const original = { document: globalThis.document, fetch: globalThis.fetch, setTimeout, clearTimeout };
  const timers = new Map();
  const storage = new Map();
  const completed = [];
  const submissions = [];
  let timerId = 0;
  let component;
  let userId = owner;
  let household = initialHousehold;
  let dispatches = 0;
  let reservations = 0;
  let denied = false;
  let reads = 0;
  const jobs = new Map();
  const mockReact = {
    useCallback: fn => fn,
    useRef(value) { return component.refs[component.refIndex++] ??= { current: value }; },
    useState(value) {
      const instance = component;
      const slot = instance.stateIndex++;
      if (!(slot in instance.state)) instance.state[slot] = value;
      return [instance.state[slot], next => {
        instance.state[slot] = typeof next === 'function' ? next(instance.state[slot]) : next;
      }];
    },
    useEffect(effect) { if (!component.cleanup) component.cleanup = effect(); },
  };
  const load = loader({
    react: mockReact,
    '@/lib/product-access': { requireProductAccess: async () => denied ? new Response(null, { status: 403 }) : null },
    '@/lib/legal-agreements': { requireAgreements: async () => null },
    '@/lib/generation-identity': { generationIdentity: async () => ({ owner: 'user:' + userId, userId, plan: 'free' }) },
    '@/lib/generation-jobs': {
      readGenerationJob: async (key, id) => {
        reads++;
        const job = jobs.get(key);
        return job && (!id || job.id === id) ? job : null;
      },
      publicGenerationJob: job => job,
      reserveGenerationJob: async (identity, _key, input) => {
        reservations++;
        const job = makeJob('queued', input);
        jobs.set(identity.owner, job);
        return { job };
      },
    },
    '@/lib/generation-dispatch': { dispatchGenerationJob: async () => { dispatches++; } },
    './supabase-admin': { getSupabaseAdminClient: () => ({
      auth: { admin: { getUserById: async id => ({
        data: { user: { id, user_metadata: { mealcaddie_household_v1: household } } }, error: null,
      }) } },
    }) },
    '../lib/meal-request-headers': { getMealRequestHeaders: async () => ({}) },
    '../lib/smart-cart-persistence': {
      loadStoredJson: key => storage.get(key) ?? null,
      saveStoredJson: (key, value) => storage.set(key, value),
      clearStoredJson: key => storage.delete(key),
    },
  });
  const api = load('app/api/generate-list/route.ts');
  const { useGenerationJob: executeHook } = load('hooks/use-generation-job.ts');
  const { inspectHousehold } = load('lib/household-continuity.ts');
  const currentInput = () => ({ ...baseInput, householdRevision: inspectHousehold({ mealcaddie_household_v1: household }).revision });
  const setJob = job => jobs.set('user:' + userId, job);
  const get = (id = '') => api.GET(new Request(path + (id ? '?id=' + id : '')));
  const render = () => {
    component.stateIndex = 0;
    component.refIndex = 0;
    return executeHook({ userId, enabled: true, onCompleted: job => completed.push(job) });
  };
  const mount = async (nextOwner = userId) => {
    component?.cleanup?.();
    userId = nextOwner;
    component = { refs: [], state: [] };
    render();
    await tick();
    return render();
  };
  const poll = async () => {
    assert.equal(timers.size, 1, 'one scheduled poll');
    const [id, callback] = timers.entries().next().value;
    timers.delete(id);
    await callback();
    return render();
  };
  let onGet = () => get();
  let onPost = options => api.POST(new Request(path, options));
  try {
    await withEnv(env, async () => {
      globalThis.document = { hidden: false };
      globalThis.setTimeout = callback => { timers.set(++timerId, callback); return timerId; };
      globalThis.clearTimeout = id => { timers.delete(id); };
      globalThis.fetch = async (url, options) => {
        assert.equal(url, '/api/generate-list');
        if (options.method !== 'POST') return onGet();
        submissions.push(options);
        return onPost(options);
      };
      await run({
        render, mount, poll, get, setJob, currentInput, completed, submissions, storage,
        counts: () => ({ dispatches, reservations, reads }),
        setHousehold: value => { household = value; },
        deny: () => { denied = true; },
        routeGet: handler => { onGet = handler; },
        routePost: handler => { onPost = handler; },
      });
    });
  } finally {
    component?.cleanup?.();
    Object.assign(globalThis, original);
  }
}

test('Assignment 12 reproduction: failed owner job replaces cached queued progress; review is explicit', async () => scenario(async f => {
  const job = makeJob('queued', f.currentInput());
  f.setJob(job);
  assert.equal((await f.mount()).job.status, 'queued');
  assert.equal(await f.render().start(job.input), true);
  f.setHousehold({ ...initialHousehold, restrictions: 'Milk allergy' });
  f.setJob({ ...job, status: 'failed', error: 'Synthetic failure' });
  const dispatches = f.counts().dispatches;
  for (let index = 0; index < 2; index++) {
    const view = await f.poll();
    assert.deepEqual(view.recovery, { jobId: job.id, status: 'failed' });
    assert.equal(view.job, null);
    assert.equal(view.busy, false);
    assert.equal(view.showProgress, false);
    assert.equal(await view.start(job.input), false);
  }
  assert.equal(f.counts().dispatches, dispatches);
  assert.equal(f.submissions.length, 0);
  let view = await f.mount();
  assert.equal(view.recovery.status, 'failed');
  view.reviewRecovery(job.id, f.currentInput().householdRevision);
  assert.equal(f.submissions.length, 0);
  assert.equal(await view.start(f.currentInput()), false, 'the server still refuses the current restriction');
  assert.equal(f.counts().reservations, 0);
  assert.match(f.render().message, /restrict|allerg/i);
  f.setHousehold({ ...initialHousehold, budget: 90 });
  view = await f.poll();
  assert.equal(await view.start(f.currentInput()), false, 'review of the prior revision cannot authorize a new one');
  view.reviewRecovery(job.id, f.currentInput().householdRevision);
  assert.equal(f.submissions.length, 1, 'review does not submit');
  assert.equal(await view.start(f.currentInput()), true);
  assert.equal(f.counts().reservations, 1);
  assert.equal(f.render().recovery, null);
}));

for (const status of ['queued', 'running', 'completed']) {
  test(`GET reports the blocked ${status} job without inputs, result or redispatch`, async () => scenario(async f => {
    const job = makeJob(status, f.currentInput());
    f.setJob({ ...job, result: { marker: 'synthetic private result' } });
    f.setHousehold({ ...initialHousehold, restrictions: 'Milk allergy' });
    const response = await f.get();
    assert.equal(response.status, 422);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(await response.json(), {
      code: 'ALLERGY_GENERATION_RESTRICTED', recovery: { jobId: job.id, status }, retryable: false,
    });
    const view = await f.mount();
    view.reviewRecovery(job.id, f.currentInput().householdRevision);
    if (status !== 'completed') assert.equal(await view.start(f.currentInput()), false);
    assert.equal(view.busy, false);
    assert.equal(f.completed.length, 0);
    assert.equal(f.submissions.length, 0);
    assert.equal(f.counts().dispatches, 0);
  }));
}

test('a current unrestricted owner can recover a valid completed result after a temporary block', async () => scenario(async f => {
  const job = { ...makeJob('completed', f.currentInput()), result: { meals: [], desserts: [] } };
  f.setJob(job);
  f.setHousehold({ ...initialHousehold, restrictions: 'Milk allergy' });
  await f.mount();
  f.setHousehold(initialHousehold);
  const view = await f.poll();
  assert.deepEqual(f.completed, [job]);
  assert.equal(view.job.id, job.id);
  await f.poll();
  assert.deepEqual(f.completed, [job]);
  assert.equal(f.submissions.length, 0);
}));

test('unauthorized polling exposes no status; another owner cannot retrieve or inherit recovery', async () => scenario(async f => {
  const job = makeJob('failed', f.currentInput());
  f.setJob(job);
  f.setHousehold({ ...initialHousehold, restrictions: 'Milk allergy' });
  assert.equal((await f.mount()).recovery.jobId, job.id);
  assert.equal((await f.mount('second-synthetic-owner')).recovery, null);
  assert.equal((await f.get(job.id)).status, 404);
  await f.mount(owner);
  f.deny();
  const reads = f.counts().reads;
  const view = await f.poll();
  assert.equal(f.counts().reads, reads);
  assert.equal(view.statusCheck, 'denied');
  assert.equal(view.recovery, null);
  assert.equal(view.job, null);
  view.reviewRecovery(job.id, f.currentInput().householdRevision);
  assert.equal(await view.start(f.currentInput()), false);
  assert.equal(f.submissions.length, 0);
}));

test('an in-flight poll cannot overwrite a new submission; repeated Generate sends one POST', async () => scenario(async f => {
  const job = makeJob('failed', f.currentInput());
  f.routeGet(() => blocked(job.id, 'failed'));
  const recovered = await f.mount();
  recovered.reviewRecovery(job.id, f.currentInput().householdRevision);
  const oldGet = defer();
  const submit = defer();
  f.routeGet(() => oldGet.promise);
  f.routePost(() => submit.promise);
  const polling = f.poll();
  await tick();
  const posting = recovered.start(f.currentInput());
  assert.equal(await recovered.start(f.currentInput()), true);
  const next = makeJob('queued');
  submit.resolve(success(next));
  assert.equal(await posting, true);
  oldGet.resolve(blocked(job.id, 'failed'));
  await polling;
  assert.equal(f.render().job.id, next.id);
  assert.equal(f.render().recovery, null);
  assert.equal(f.submissions.length, 1);
}));

test('a network interruption blocks recovery until confirmed; uncertain POST retries use the same key', async () => scenario(async f => {
  const job = makeJob('failed', f.currentInput());
  f.routeGet(() => blocked(job.id, 'failed'));
  const view = await f.mount();
  view.reviewRecovery(job.id, f.currentInput().householdRevision);
  f.routeGet(() => { throw new Error('synthetic offline'); });
  assert.equal((await f.poll()).statusCheck, 'unavailable');
  assert.equal(await view.start(f.currentInput()), false);
  assert.equal(f.submissions.length, 0);
  f.routeGet(() => blocked(job.id, 'failed'));
  await f.poll();
  f.routePost(() => { throw new Error('synthetic ambiguous POST'); });
  assert.equal(await view.start(f.currentInput()), false);
  assert.equal(await view.start(f.currentInput()), false);
  assert.equal(f.submissions.length, 1);
  await f.poll();
  f.routePost(() => Response.json({ error: 'Weekly limit reached' }, { status: 429 }));
  assert.equal(await view.start(f.currentInput()), false);
  assert.equal(f.submissions.length, 2);
  assert.equal(f.submissions[0].headers['Idempotency-Key'], f.submissions[1].headers['Idempotency-Key']);
  assert.match(f.render().message, /Weekly limit/);
}));

test('normal failed job retries can create a fresh request; successful plans survive refresh', async () => scenario(async f => {
  await f.mount();
  const failed = { ...makeJob('failed'), error: 'Synthetic generation failure' };
  f.routePost(() => success(failed));
  assert.equal(await f.render().start(f.currentInput()), true);
  assert.match(f.render().message, /Synthetic generation failure/);
  const finished = { ...makeJob('completed'), result: { meals: [], desserts: [] } };
  f.routePost(() => success(finished));
  assert.equal(await f.render().start(f.currentInput()), true);
  assert.notEqual(f.submissions[0].headers['Idempotency-Key'], f.submissions[1].headers['Idempotency-Key']);
  f.setJob(finished);
  await f.mount();
  assert.deepEqual(f.completed, [finished]);
  assert.equal(f.render().job.id, finished.id);
}));
