const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const { join } = require('node:path');
const workflowPath = existsSync(join(__dirname, '../.github/workflows/repository-maintenance-operations.yml'))
  ? join(__dirname, '../.github/workflows/repository-maintenance-operations.yml')
  : join(__dirname, 'repository-maintenance-operations.yml');
const workflow = readFileSync(workflowPath, 'utf8');
const source = workflow.split('// maintenance-handler-start\n')[1].split('// maintenance-handler-end')[0]
  .split('\n').map(line => line.replace(/^ {12}/, '')).join('\n');
const handler = new Function(`${source}\nreturn handler;`)();
const sha = 'a'.repeat(40), next = 'b'.repeat(40);
function fixture() {
  const pr = { number: 12, state: 'closed', draft: false, user: { login: 'dependabot[bot]' }, head: { sha, ref: 'dependabot/npm/update', repo: { full_name: 'chrismuha/example' } }, base: { ref: 'main', sha: next } };
  const context = { repo: { owner: 'chrismuha', repo: 'example' }, actor: 'maintainer', eventName: 'issue_comment', payload: { action: 'created', issue: { number: 12, pull_request: {} }, comment: { body: `/repository-maintenance cleanup ${sha}`, user: { login: 'maintainer', type: 'User' } } } };
  const calls = []; let deleted = false;
  const github = { rest: {
    repos: {
      getCollaboratorPermissionLevel: async () => ({ data: { permission: 'admin' } }),
      get: async () => ({ data: { default_branch: 'main' } }),
      getBranch: async ({ branch }) => ({ data: { protected: false, commit: { sha: branch === 'main' ? next : sha } } }),
      compareCommitsWithBasehead: async () => ({ data: { behind_by: 0 } }),
    },
    pulls: { get: async () => ({ data: structuredClone(pr) }), list: () => {}, updateBranch: async () => { calls.push('update'); pr.head.sha = next; } },
    git: {
      getRef: async () => { if (deleted) throw Object.assign(new Error('absent'), { status: 404 }); return { data: { object: { sha } } }; },
      deleteRef: async () => { calls.push('delete'); deleted = true; },
    },
    actions: { createWorkflowDispatch: async params => calls.push(['dispatch', params]) },
  }, paginate: async () => [], graphql: async () => ({ repository: { ref: { branchProtectionRule: { requiresStatusChecks: true } } } }) };
  const core = { info: text => calls.push(text), summary: { addRaw() { return this; }, write: async () => {} } };
  return { pr, context, github, core, calls, run() { return handler(this); } };
}
test('deletes only an unchanged resolved bot branch and verifies absence', async () => {
  const f = fixture(); await f.run(); assert.ok(f.calls.includes('delete')); assert.match(f.calls.at(-1), /verified absent/);
});
test('refuses unauthorized, forged, bot-authored, and non-PR commands', async () => {
  for (const mutate of [
    f => { f.github.rest.repos.getCollaboratorPermissionLevel = async () => ({ data: { permission: 'write' } }); },
    f => { f.context.actor = 'other'; },
    f => { f.context.payload.comment.user.type = 'Bot'; },
  ]) { const f = fixture(); mutate(f); await assert.rejects(f.run()); assert.ok(!f.calls.includes('delete')); }
  const f = fixture(); delete f.context.payload.issue.pull_request; await f.run(); assert.equal(f.calls.length, 0);
});
test('preserves open, protected, forked, changed, main and shared branches', async () => {
  for (const mutate of [
    f => { f.pr.state = 'open'; },
    f => { f.pr.head.sha = next; },
    f => { f.pr.head.repo.full_name = 'attacker/example'; },
    f => { f.pr.head.ref = 'main'; },
    f => { f.pr.user.login = 'human'; },
    f => { f.github.rest.repos.getBranch = async () => ({ data: { protected: true, commit: { sha } } }); },
    f => { f.github.rest.repos.getBranch = async () => ({ data: { protected: false, commit: { sha: next } } }); },
    f => { f.github.rest.git.getRef = async () => ({ data: { object: { sha: next } } }); },
    f => { f.github.paginate = async () => [{ number: 15 }]; },
  ]) { const f = fixture(); mutate(f); await assert.rejects(f.run()); assert.ok(!f.calls.includes('delete')); }
});
test('requires exact SHA and refuses out-of-account execution', async () => {
  for (const command of ['/repository-maintenance cleanup', '/repository-maintenance refresh']) {
    const f = fixture(); f.context.payload.comment.body = command; await assert.rejects(f.run(), /exact reviewed head SHA/);
  }
  const f = fixture(); f.context.repo.owner = 'other'; await assert.rejects(f.run(), /authorized account/);
});
test('closed event cleanup is limited to the event PR and preserves user branches', async () => {
  const f = fixture(); f.context.eventName = 'pull_request'; f.context.payload = { action: 'closed', pull_request: structuredClone(f.pr) }; await f.run(); assert.ok(f.calls.includes('delete'));
  const user = fixture(); user.pr.user.login = 'human'; user.context.eventName = 'pull_request'; user.context.payload = { action: 'closed', pull_request: structuredClone(user.pr) }; await user.run(); assert.equal(user.calls.length, 0);
});
test('reports already absent closed branches without deleting anything', async () => {
  const f = fixture(); f.github.rest.repos.getBranch = async () => { throw Object.assign(new Error('absent'), { status: 404 }); };
  await f.run(); assert.match(f.calls.at(-1), /already absent/); assert.ok(!f.calls.includes('delete'));
});
test('does not claim success if deletion verification or permissions fail', async () => {
  const f = fixture(); f.github.rest.git.deleteRef = async () => {}; await assert.rejects(f.run(), /could not be verified/);
  const denied = fixture(); denied.github.rest.git.deleteRef = async () => { throw Object.assign(new Error('denied'), { status: 403 }); }; await assert.rejects(denied.run(), /denied/);
});
test('refreshes stale PRs with expected SHA and explicitly dispatches fresh CI without merging', async () => {
  const f = fixture(); f.pr.state = 'open'; f.pr.mergeable_state = 'behind'; f.context.payload.comment.body = `/repository-maintenance refresh ${sha}`;
  f.github.rest.pulls.updateBranch = async params => { assert.equal(params.expected_head_sha, sha); f.calls.push('update'); f.pr.head.sha = next; };
  await f.run(); assert.ok(f.calls.includes('update')); assert.ok(!f.calls.includes('delete'));
  const dispatch = f.calls.find(x => Array.isArray(x) && x[0] === 'dispatch')[1];
  assert.equal(dispatch.workflow_id, 'code-quality.yml'); assert.equal(dispatch.ref, f.pr.head.ref); assert.match(f.calls.at(-1), /does not merge or approve/);
});
test('inspect uses GraphQL classic protections and paginated rulesets', async () => {
  const f = fixture(); f.context.payload.comment.body = '/repository-maintenance inspect';
  f.github.paginate = async (route, params) => { assert.match(route, /rules\/branches/); assert.equal(params.branch, 'main'); return [{ type: 'required_status_checks' }]; };
  await f.run(); assert.match(f.calls.at(-1), /classicProtection/); assert.match(f.calls.at(-1), /required_status_checks/); assert.ok(!f.calls.includes('delete'));
});
test('workflow executes only the pinned trusted handler without caller checkout', () => {
  assert.match(workflow, /workflow_call:/); assert.match(workflow, /actions\/github-script@[a-f0-9]{40}/); assert.doesNotMatch(workflow, /actions\/checkout|pull_request_target|secrets: inherit/);
});

test('refresh has explicit pull-request, contents, and Actions write permissions', () => {
  const permissions = workflow.split('permissions:\n')[1].split('concurrency:')[0];
  for (const resource of ['actions', 'contents', 'pull-requests']) assert.match(permissions, new RegExp('  ' + resource + ': write'));
});
