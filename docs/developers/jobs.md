# Jobs and workers

Anything that can take more than a moment runs on a **BullMQ** queue, in the **worker** process, never in a request handler.

## Queues

| Queue | Work | Handler |
|---|---|---|
| `research` | research reports | `research` module |
| `engineering-generation` | generate project files | `KitService.run` |
| `procurement-search` | Mouser price search | `SourcingService.run` |
| `build-planning` | the build plan | `BuildService.runPlan` |
| `firmware-planning` | identify hardware, verify toolchain | `firmware` planner |
| `firmware-build` | compile in the sandbox | `FirmwareService.run` |
| `image-generation` | concept images | uploads module |

The worker entry is `src/server/workers/index.ts`. Each handler updates the task, calls the service's `run`, and marks unrecoverable errors so they aren't retried pointlessly.

## Task records

`createTaskRecord({ projectId, userId, taskType })` inserts into `ai_tasks`, and the **job id is that record's id**. `updateTaskProgress(taskId, { status, progress, message, error, … })` updates it. The client reads them with `GET /projects/:id/tasks` or the SSE stream, so the Activity panel shows **real** status, not simulated progress.

## Enqueueing

Every service does the same:

1. `assertWritable` and check preconditions (for example a provider exists, the file exists).
2. `createTaskRecord(…)`.
3. `getQueue(name).add(name, { projectId, userId, taskId, … }, { jobId: taskId, attempts, backoff, removeOnComplete, removeOnFail })`.
4. `updateTaskProgress(taskId, { status: "pending", message: "Queued" })`.
5. Return `{ taskId }` with `202`.

## Rules

- **Idempotent.** A job may run twice (retry, restart). Running it again must not duplicate or corrupt data. Writes use revisions and checks like `writeAsAgent`, which skips unchanged content.
- **Safe on failure.** A failed job must leave project data valid. Validate before writing.
- **Re-read before writing.** Merge into the latest saved file, as the price search does, because the user may have edited it meanwhile.
- **Retries:** 2–3 attempts with exponential backoff for transient work; 1 for expensive, non-idempotent AI planning.
- **Namespacing:** `QUEUE_PREFIX` separates Redis keys. Tests use `meknovia-test`, e2e `meknovia-e2e`, and screenshots `meknovia-shots`, so they never reach a real worker.

## Adding a job

1. Add the queue name to `QUEUE_NAMES` (`src/shared/constants.ts`).
2. Write `run(job)` in the module's service, with validation and a final `updateTaskProgress(completed)`.
3. Add the enqueue method as above, and a route that returns `202`.
4. Register a handler in `workers/index.ts`.
5. In tests, call `service.run(...)` directly with a stubbed provider rather than starting a worker (see the integration tests).

## Running them

```bash
npm run dev:worker      # development (watches files)
npm run worker          # production
```

If a task stays *pending*, the worker isn't running or can't reach Redis. **Settings → System** shows the queue state.
