import { Component, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.jsx';

class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('Nexus Control Plane UI Error:', error, errorInfo);
  }

  handleResetSessionAndReload = () => {
    try {
      if (typeof window !== 'undefined') {
        window.sessionStorage?.clear();
        window.localStorage?.removeItem('nexus_rag_theme');
      }
    } catch {
      // Ignore storage access errors in restricted modes
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      const message =
        this.state.error?.message ||
        (this.state.error ? String(this.state.error) : 'Unexpected UI runtime error.');

      return (
        <div className="min-h-screen bg-[#F6F9FC] text-[#0A2540] flex items-center justify-center p-6">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 space-y-4 shadow-[0_12px_32px_-8px_rgba(10,37,64,0.12),0_4px_12px_-2px_rgba(10,37,64,0.06)]">
            <div className="space-y-1">
              <span className="inline-block px-2 py-0.5 rounded-md text-[10px] font-mono font-bold uppercase tracking-wider bg-rose-50 text-rose-700 border border-rose-200">
                Runtime Recovery
              </span>
              <h1 className="text-lg font-extrabold tracking-tight text-[#0A2540]">
                Nexus Control Plane encountered a display error
              </h1>
              <p className="text-xs text-[#425466] leading-relaxed">
                A frontend component threw an unhandled exception. Resetting your session clears cached workspace state and reloads the interface.
              </p>
            </div>

            <pre className="p-3 rounded-xl bg-[#F6F9FC] border border-slate-200 text-[11px] font-mono text-rose-700 overflow-x-auto whitespace-pre-wrap break-words">
              {message}
            </pre>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={this.handleResetSessionAndReload}
                className="px-4 py-2 rounded-xl bg-[#533AFD] hover:bg-[#432CE0] text-white text-xs font-bold transition-colors shadow-xs"
              >
                Reset Session &amp; Reload
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-xl bg-white hover:bg-[#F6F9FC] border border-slate-200 text-[#0A2540] text-xs font-semibold transition-colors"
              >
                Reload Page
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
