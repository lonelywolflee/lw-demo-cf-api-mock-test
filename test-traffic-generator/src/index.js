// test-traffic-generator
//   scheduled(): every cron tick, run a few randomly chosen sequences against the target.
//   fetch():     GET /      shows the sequence set and settings
//                POST /run  runs sequences now (only when ALLOW_MANUAL_RUN is "true")

import { createClient, parseRange, pickBetween, StepFailed } from "./client.js";
import { SEQUENCES, pickSequences } from "./sequences.js";

async function runSequence(sequence, env, pauseRange) {
  const api = createClient(env.TARGET_BASE_URL, pauseRange, env.GENERATOR_KEY);
  const started = Date.now();
  let error;
  try {
    await sequence.run(api);
  } catch (caught) {
    // A failed step ends this sequence only. Anything else is a bug worth seeing in the logs.
    error = caught instanceof StepFailed ? caught.message : `unexpected: ${caught.message}`;
  }
  return { sequence: sequence.id, ok: !error, ms: Date.now() - started, steps: api.steps, ...(error ? { error } : {}) };
}

async function runBatch(sequences, env, pauseRange) {
  const results = [];
  for (const sequence of sequences) results.push(await runSequence(sequence, env, pauseRange));
  const summary = {
    target: env.TARGET_BASE_URL,
    ran: results.length,
    failed: results.filter((r) => !r.ok).length,
    requests: results.reduce((sum, r) => sum + r.steps.length, 0),
    results,
  };
  console.log(JSON.stringify(summary));
  return summary;
}

export default {
  async scheduled(controller, env, ctx) {
    const count = pickBetween(parseRange(env.SEQUENCES_PER_RUN, [1, 3]));
    ctx.waitUntil(runBatch(pickSequences(count), env, parseRange(env.STEP_PAUSE_MS, [200, 1500])));
  },

  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === "GET" && url.pathname === "/") {
      return Response.json({
        target: env.TARGET_BASE_URL,
        sequencesPerRun: env.SEQUENCES_PER_RUN,
        stepPauseMs: env.STEP_PAUSE_MS,
        manualRun: env.ALLOW_MANUAL_RUN === "true",
        generatorKey: Boolean(env.GENERATOR_KEY), // only whether it is set, never the value
        sequences: SEQUENCES.map(({ id, title, weight }) => ({ id, title, weight })),
      });
    }

    if (request.method === "POST" && url.pathname === "/run") {
      if (env.ALLOW_MANUAL_RUN !== "true") return Response.json({ error: "manual runs are turned off" }, { status: 403 });
      // ?sequence=<id> runs that one, ?sequence=all runs each once, nothing picks at random. ?fast=1 skips the pauses.
      const wanted = url.searchParams.get("sequence");
      const chosen = wanted === "all" ? SEQUENCES : wanted ? SEQUENCES.filter((s) => s.id === wanted) : pickSequences(pickBetween(parseRange(env.SEQUENCES_PER_RUN, [1, 3])));
      if (chosen.length === 0) return Response.json({ error: `unknown sequence '${wanted}'` }, { status: 400 });
      const pauses = url.searchParams.has("fast") ? [0, 0] : parseRange(env.STEP_PAUSE_MS, [200, 1500]);
      return Response.json(await runBatch(chosen, env, pauses));
    }

    return Response.json({ error: "not found" }, { status: 404 });
  },
};
