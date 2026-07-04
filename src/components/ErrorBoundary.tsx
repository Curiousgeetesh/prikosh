/** Last line of defence: a page crash shows a recovery card, never a blank app. */
import { Component, type ReactNode } from 'react';

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="page" style={{ maxWidth: 560 }}>
        <div className="card card-pad" style={{ textAlign: 'center', padding: '48px 24px' }}>
          <h1 style={{ fontSize: 22, marginBottom: 8 }}>Something broke on this page</h1>
          <p className="muted" style={{ fontSize: 13.5, marginBottom: 6 }}>
            Your watchlist and settings are safe. The error was:
          </p>
          <p className="mono" style={{ fontSize: 12, color: 'var(--loss)', marginBottom: 18 }}>
            {this.state.error.message.slice(0, 200)}
          </p>
          <button className="btn btn-primary" onClick={() => window.location.assign('/')}>
            Back to my desk
          </button>
        </div>
      </div>
    );
  }
}
