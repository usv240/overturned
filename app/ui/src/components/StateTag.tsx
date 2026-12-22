import Lozenge from '@atlaskit/lozenge';
import { STATE } from '../copy/states';
import type { ReversalState } from '../types';

const APPEARANCE = { success: 'success', warning: 'moved', neutral: 'default', inprogress: 'inprogress', removed: 'removed' } as const;

export function StateTag({ state }: { state: ReversalState }) {
  const s = STATE[state];
  return <span className="tag-wrap"><Lozenge appearance={APPEARANCE[s.tone]}>{s.label}</Lozenge></span>;
}
