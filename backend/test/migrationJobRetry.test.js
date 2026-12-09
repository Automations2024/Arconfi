const test = require("node:test");
const assert = require("node:assert");
const Module = require("node:module");

// Load the worker with a fake job service so no MongoDB is needed.
function loadWorker(fakeService) {
  const originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === "./migrationJobService") return fakeService;
    if (request === "./migrationService") return { createMigrationPlan: async () => ({ id: "plan1" }) };
    if (request === "./migrationWorkbookStore") return { readMigrationWorkbook: async () => Buffer.alloc(0) };
    return originalLoad.call(this, request, parent, isMain);
  };
  delete require.cache[require.resolve("../src/migrationJobWorker")];
  try { return require("../src/migrationJobWorker"); } finally { Module._load = originalLoad; }
}

test("logger exposes warn (used by the migration worker)", () => {
  const logger = require("../src/logger");
  assert.strictEqual(typeof logger.warn, "function");
});

test("worker source no longer stops a retry because a task COMPLETED earlier", () => {
  const fs = require("node:fs");
  const source = fs.readFileSync(require.resolve("../src/migrationJobWorker"), "utf8");
  assert.doesNotMatch(source, /throw recoveryError\(\s*`Task "\$\{task\.name \|\| taskCode\}" was already completed/);
  assert.match(source, /re-reading Oracle process/);
  // The uncertain-submission guard (no process ID saved) is still in place.
  assert.match(source, /may already have been submitted to Oracle, but its process ID was not saved/);
  assert.ok(loadWorker({}).startMigrationJobWorker);
});

function fakeService(calls) {
  return {
    beginOracleSubmission: async () => true,
    cancelMigrationJob: async () => true,
    claimNextMigrationJob: async () => null,
    failMigrationJob: async (...a) => { calls.failed = a; return true; },
    finishMigrationJob: async (...a) => { calls.finished = a; return true; },
    heartbeatMigrationJob: async () => true,
    isMigrationJobCancelled: async () => false,
    makeWorkerId: () => "w1",
    markMigrationJobRecoveryRequired: async (...a) => { calls.recovery = a; return true; },
    updateTaskCheckpoint: async (...a) => { (calls.checkpoints ||= []).push(a); },
  };
}

test("retry of a job whose first task COMPLETED re-reads the saved Oracle process and finishes", async () => {
  const calls = {};
  const originalLoad = Module._load;
  let seenContext;
  Module._load = function (request, parent, isMain) {
    if (request === "./migrationJobService") return fakeService(calls);
    if (request === "./migrationService") return {
      createMigrationPlan: async ({ jobCallbacks }) => {
        seenContext = await jobCallbacks.onTaskStart({ code: "POR_MANAGE_AGENT_ASSIGNMENTS_CATEGORY_HIERARCHY", name: "Manage Procurement Category Hierarchy" }, 0);
        await jobCallbacks.onTaskFinish({ code: "POR_MANAGE_AGENT_ASSIGNMENTS_CATEGORY_HIERARCHY" }, 0, { status: "success", recordCount: 924 });
        return { id: "plan-123" };
      },
    };
    if (request === "./migrationWorkbookStore") return { readMigrationWorkbook: async () => Buffer.alloc(0) };
    return originalLoad.call(this, request, parent, isMain);
  };
  delete require.cache[require.resolve("../src/migrationJobWorker")];
  const worker = require("../src/migrationJobWorker");
  Module._load = originalLoad;

  await worker._test.processMigrationJob({
    _id: "job1",
    ownerId: "o1",
    sourceType: "EXTRACTION",
    input: { body: { tasks: [{}] } },
    taskCheckpoints: [{ taskCode: "POR_MANAGE_AGENT_ASSIGNMENTS_CATEGORY_HIERARCHY", status: "COMPLETED", oracleProcessId: "100009418801455" }],
  }, "w1");

  assert.strictEqual(calls.recovery, undefined, "must not be marked RECOVERY_REQUIRED");
  assert.strictEqual(seenContext.oracleProcessId, "100009418801455", "must reuse the saved Oracle process (no new export)");
  assert.deepStrictEqual(calls.finished, ["job1", "w1", "plan-123"]);
});

test("uncertain submission (no process ID saved) still requires recovery", async () => {
  const calls = {};
  const originalLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === "./migrationJobService") return fakeService(calls);
    if (request === "./migrationService") return {
      createMigrationPlan: async ({ jobCallbacks }) => {
        await jobCallbacks.onTaskStart({ code: "T1", name: "Task 1" }, 0);
        return { id: "x" };
      },
    };
    if (request === "./migrationWorkbookStore") return { readMigrationWorkbook: async () => Buffer.alloc(0) };
    return originalLoad.call(this, request, parent, isMain);
  };
  delete require.cache[require.resolve("../src/migrationJobWorker")];
  const worker = require("../src/migrationJobWorker");
  Module._load = originalLoad;

  await worker._test.processMigrationJob({
    _id: "job2", ownerId: "o1", sourceType: "EXTRACTION", input: { body: { tasks: [{}] } },
    taskCheckpoints: [{ taskCode: "T1", status: "SUBMITTING" }],
  }, "w1");
  assert.ok(calls.recovery, "uncertain Oracle submission must still stop for recovery");
  assert.strictEqual(calls.finished, undefined);
});
