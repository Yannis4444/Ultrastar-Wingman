import { Component, type ReactNode } from "react";
import "./LoadError.css";

/**
 * The last stop for an error no page caught while drawing: without it React
 * takes the whole app off the screen and says nothing. A class, because React
 * offers this to no function component.
 */
export default class ErrorBoundary extends Component<
  { children: ReactNode },
  { broken: boolean }
> {
  state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  render() {
    if (!this.state.broken) return this.props.children;
    return (
      <div className="error-notice load-error app-load-error">
        <p role="alert">Something went wrong, and Wingman cannot go on here.</p>
        <button
          type="button"
          className="button"
          onClick={() => window.location.reload()}
        >
          Reload
        </button>
      </div>
    );
  }
}
