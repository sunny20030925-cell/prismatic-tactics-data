/** Exact patch metadata plus the visible date filter establish coverage. */
export const PATCH_SOURCE_URL = 'https://api-hc.metatft.com/tft-stat-api/patch';
const FULL_PATCH_LABELS = new Set(['Current Patch', 'Full Patch', 'Patch']);
const DAY_MS = 86_400_000;
const MAX_METADATA_BYTES = 16_384;
const normalize = value => String(value ?? '').replace(/\s+/g, ' ').trim();

// Only the third (date) control may supply these choices. A loading label
// in the separate patch selector must never count as a full-patch option.
export function reviewedWindow(label) {
  if (FULL_PATCH_LABELS.has(label)) return Infinity;
  const days = Number(/^Last ([1-9]\d*) Days?$/.exec(label)?.[1]);
  return Number.isSafeInteger(days) && days <= 366 ? days : 0;
}

export function sharedWindow(menus) {
  const lists = ['comps','units','items'].map(kind => menus[kind]);
  requireValue(lists.every(list => Array.isArray(list) && list.length > 0),
    'WINDOW_COVERAGE_UNVERIFIED', 'Missing visible date options on one or more ranked pages.');
  const choices = lists[0].filter(label => reviewedWindow(label) &&
    lists.every(list => list.filter(item => item === label).length === 1));
  requireValue(choices.length, 'WINDOW_COVERAGE_UNVERIFIED', 'No unambiguous shared date option on all three pages.');
  return choices.sort((a,b) => reviewedWindow(b) - reviewedWindow(a))[0];
}

export function chooseSharedWindow(scope, menus, at = new Date(), priorStart = null) {
  const window = sharedWindow(menus);
  const proof = verifyPatchCoverage({...scope,window}, window, {at});
  // An earlier start observed for this exact patch may only veto coverage.
  // It never replaces either of the two live metadata observations.
  if (priorStart && proof.days) requireValue(Date.parse(priorStart) >= Date.parse(proof.conservativeLowerBound),
    'WINDOW_COVERAGE_INSUFFICIENT', 'The window omits an earlier observed start of the same patch: ' + priorStart);
  return window;
}

function requireValue(value, code, message) {
  if (!value) throw Object.assign(new Error(message), {code});
}

export function assertCurrentPatch(scope, observedPatch) {
  const actual = normalize(observedPatch);
  requireValue(actual === normalize(scope.patch), 'CURRENT_PATCH_REVIEW_REQUIRED',
    'The source defaults to patch "' + actual + '", while the reviewed model is "' + scope.patch + '". Review the new patch before capture; do not silently select the older patch.');
}

/** The API's start field is evidence; a patch announcement date is not. */
export function parsePatchEvidence(payload, scope, fetchedAt) {
  requireValue(payload && typeof payload === 'object' && !Array.isArray(payload)
    && /^\d+\.\d+$/.test(payload.patch) && typeof payload.b_patch_version === 'string'
    && /^[a-z]?$/.test(payload.b_patch_version), 'PATCH_METADATA_INVALID', 'The public patch metadata schema changed.');
  const patch = payload.patch + payload.b_patch_version;
  assertCurrentPatch(scope, patch);
  const start = Date.parse(payload.start), fetched = Date.parse(fetchedAt);
  requireValue(typeof payload.start === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(payload.start)
    && Number.isFinite(start) && new Date(start).toISOString().slice(0,19) === payload.start.slice(0,19)
    && Number.isFinite(fetched) && start <= fetched,
  'PATCH_START_UNVERIFIED', 'The public source has no valid exact patch start, or it lies after this capture.');
  return {source: PATCH_SOURCE_URL, patch, startedAt: new Date(start).toISOString(), fetchedAt: new Date(fetched).toISOString(),
    metadata: {patch: payload.patch, b_patch_version: payload.b_patch_version, start: payload.start}};
}

/** One anonymous request to the fixed, observed public URL. Never retry or bypass a denial. */
export async function fetchPatchEvidence(scope, {fetchImpl = fetch, clock = () => new Date(), timeoutMs = 20_000} = {}) {
  const response = await fetchImpl(PATCH_SOURCE_URL, {redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(timeoutMs)});
  requireValue(response.ok, 'PATCH_METADATA_UNAVAILABLE', 'Public patch metadata returned HTTP ' + response.status + '; capture was stopped.');
  requireValue(/application\/json/i.test(response.headers.get('content-type') || ''), 'PATCH_METADATA_INVALID', 'Public patch metadata is not JSON.');
  const declaredSize = Number(response.headers.get('content-length') || 0);
  requireValue(!declaredSize || declaredSize <= MAX_METADATA_BYTES, 'PATCH_METADATA_INVALID', 'Public patch metadata exceeds the expected size.');
  requireValue(response.body, 'PATCH_METADATA_INVALID', 'Public patch metadata has no body.');
  const reader = response.body.getReader(), chunks = [];
  let bytes = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > MAX_METADATA_BYTES) {
      await reader.cancel();
      throw Object.assign(new Error('Public patch metadata exceeds the expected size.'), {code: 'PATCH_METADATA_INVALID'});
    }
    chunks.push(value);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  let payload;
  try { payload = JSON.parse(text); } catch { throw Object.assign(new Error('Public patch metadata is not valid JSON.'), {code: 'PATCH_METADATA_INVALID'}); }
  return parsePatchEvidence(payload, scope, clock().toISOString());
}

export function assertSamePatchEvidence(before, after) {
  requireValue(before && after && before.source === PATCH_SOURCE_URL && after.source === PATCH_SOURCE_URL
    && before.patch === after.patch && before.startedAt === after.startedAt,
  'PATCH_CHANGED_DURING_CAPTURE', 'The exact current patch or its start changed during capture. Keep the previous complete output.');
}

export function measureWindow(scope, observedWindow, {patchEvidence = scope.patchEvidence, observedPatch = scope.patch, at = new Date()} = {}) {
  const actual = normalize(observedWindow);
  requireValue(actual === normalize(scope.window), 'WINDOW_SCOPE_CHANGED', 'The selected source window changed.');
  assertCurrentPatch(scope, observedPatch);
  requireValue(patchEvidence?.source === PATCH_SOURCE_URL && patchEvidence.patch === scope.patch && patchEvidence.metadata,
    'WINDOW_COVERAGE_UNVERIFIED', 'Coverage needs this run’s exact current-patch start from the public patch metadata; a day-range label or announcement date is insufficient.');
  const verifiedEvidence = parsePatchEvidence(patchEvidence.metadata, scope, patchEvidence.fetchedAt);
  requireValue(verifiedEvidence.startedAt === patchEvidence.startedAt, 'PATCH_START_UNVERIFIED', 'Patch-start evidence is internally inconsistent.');
  const instant = new Date(at).getTime(), fetched = Date.parse(patchEvidence.fetchedAt), start = Date.parse(patchEvidence.startedAt);
  requireValue(Number.isFinite(instant) && fetched <= instant && start <= instant, 'PATCH_START_UNVERIFIED', 'Patch evidence must precede the actual observation.');
  const common = {patch: scope.patch, window: actual, patchSource: PATCH_SOURCE_URL, patchStartedAt: patchEvidence.startedAt,
    patchFetchedAt: patchEvidence.fetchedAt, verifiedAt: new Date(instant).toISOString()};
  if (FULL_PATCH_LABELS.has(actual)) return {...common, method: 'visible-full-patch-filter'};
  const match = actual.match(/^Last ([1-9]\d*) Days?$/);
  requireValue(match, 'WINDOW_COVERAGE_UNVERIFIED', 'The visible date filter is not a reviewed full-patch or day-range label.');
  const days = Number(match[1]);
  requireValue(Number.isSafeInteger(days) && days <= 366, 'WINDOW_COVERAGE_UNVERIFIED', 'The visible day range is invalid.');
  // Rolling N days starts at now - N*24h. A calendar window including today
  // starts at the beginning of today minus (N-1) days. Whatever the source's
  // calendar timezone is, that boundary cannot be later than now-(N-1)*24h.
  // Choose this later, narrower bound; do not assume UTC, Taipei or server days.
  const rollingLower = instant - days * DAY_MS;
  const latestCalendarLower = instant - (days - 1) * DAY_MS;
  const lower = Math.max(rollingLower, latestCalendarLower);
  return {...common, method: 'exact-patch-start-with-conservative-day-bound', days,
    rollingLowerBound: new Date(rollingLower).toISOString(), latestCalendarLowerBound: new Date(latestCalendarLower).toISOString(),
    conservativeLowerBound: new Date(lower).toISOString(), marginMs: start - lower};
}


// Measurement is mandatory for archives too. Only the strict full-patch
// result can enter the separate publication path.
export function verifyPatchCoverage(scope, window, options) {
  const proof = measureWindow(scope, window, options);
  requireValue(!(proof.marginMs < 0), 'WINDOW_COVERAGE_INSUFFICIENT',
    'The visible ' + proof.window + ' filter cannot prove coverage of the whole ' + proof.patch +
    ' patch. Exact patch start: ' + proof.patchStartedAt + '; conservative latest lower bound: ' + proof.conservativeLowerBound);
  return proof;
}
