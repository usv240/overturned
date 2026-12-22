// "Built on Atlassian:" line at the foot of every screen (DESIGN.md 12.6).
// Each item says when it last did work on this site, from the metrics store.
import { InfoButton } from './InfoButton';
import type { InfoId } from '../copy/info';
import { since } from '../format';

const ITEMS: { id: InfoId; name: string; metric?: string }[] = [
  { id: 'stack.customUi', name: 'Forge Custom UI', metric: 'customUi' },
  { id: 'stack.functions', name: 'Forge functions', metric: 'forgeFunctions' },
  { id: 'stack.events', name: 'Forge events', metric: 'forgeEvents' },
  { id: 'stack.queue', name: 'Forge Queue', metric: 'forgeQueue' },
  { id: 'stack.kvs', name: 'Forge KVS', metric: 'forgeKvs' },
  { id: 'stack.llm', name: 'Forge LLM', metric: 'forgeLlm' },
  { id: 'stack.jsm', name: 'Jira Service Management', metric: 'jsm' },
  { id: 'stack.rest', name: 'Jira REST', metric: 'jiraRest' },
  { id: 'stack.rovoAgent', name: 'Rovo agent', metric: 'rovoAgent' },
  { id: 'stack.rovoSkills', name: 'Rovo skills', metric: 'rovoSkills' },
  { id: 'stack.rovoActions', name: 'Rovo actions', metric: 'rovoActions' },
  { id: 'stack.mcp', name: 'Rovo MCP', metric: 'rovoMcp' },
  { id: 'stack.ads', name: 'Atlassian Design System' },
];

export function StackStrip({ lastUsed }: { lastUsed: Record<string, string> }) {
  return (
    <footer className="stack" aria-label="Built on Atlassian">
      <span className="stack-lead">Built on Atlassian:</span>
      <ul>
        {ITEMS.map((it) => {
          const at = it.metric ? lastUsed[it.metric] : undefined;
          return (
            <li key={it.id}>
              <span>{it.name}</span>
              <span className="stack-when">{at ? `used ${since(at)}` : 'ready'}</span>
              <InfoButton id={it.id} />
            </li>
          );
        })}
      </ul>
    </footer>
  );
}
