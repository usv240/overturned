import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { view } from '@forge/bridge';
import '@atlaskit/css-reset';
import './styles.css';
import { App } from './App';
import { IssuePanel } from './screens/IssuePanel';

// Follow the person's Jira theme (light by default, dark when they chose it).
view.theme.enable().catch(() => {});

// If a screen throws while drawing, say so on the page instead of leaving it blank.
class Boundary extends Component<{ children: ReactNode }, { message: string | null }> {
  state = { message: null as string | null };
  static getDerivedStateFromError(e: unknown) { return { message: e instanceof Error ? e.message : String(e) }; }
  render() {
    return this.state.message
      ? <div className="panel-pad"><p>Overturned could not draw this screen. Reload the page to try again.</p><p className="subtle small">{this.state.message}</p></div>
      : this.props.children;
  }
}

// One bundle serves the global page and the issue panel. The global page draws at
// once; the issue panel replaces it when the context says this is an issue panel.
const root = createRoot(document.getElementById('root')!);
const draw = (panel: boolean) => root.render(<Boundary>{panel ? <IssuePanel /> : <App />}</Boundary>);
draw(false);
view.getContext()
  .then((ctx) => { if ((ctx as { extension?: { type?: string } })?.extension?.type === 'jira:issuePanel') draw(true); })
  .catch(() => {});
