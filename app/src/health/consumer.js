// One queue (overturned-scan, 900 s) carries the read-only measurement jobs:
// scale scans and the apply-test batch build from Health, the scenario rerun and the Forge LLM proposer run from Evidence.
import { scaleConsumer } from './scale.js';
import { rerunConsumer } from './rerun.js';
import { applyTestConsumer } from './applyTest.js';
import { proposerRunConsumer } from './proposerRun.js';

export async function measureConsumer(event) {
  if (event.body?.rerunId) return rerunConsumer(event);
  if (event.body?.proposerRunId) return proposerRunConsumer(event);
  if (event.body?.applyTestBatch) return applyTestConsumer(event);
  return scaleConsumer(event);
}
