import { Component, ErrorInfo, ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Optional label shown in the error card so the user knows which part crashed. */
  label?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * Production-grade React error boundary.
 * Catches any runtime error in the subtree and renders a clean dark card
 * instead of a blank white/dark screen, so the user always sees something
 * actionable.
 */
export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message ?? String(error) };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error(`[ErrorBoundary${this.props.label ? `:${this.props.label}` : ''}]`, error, errorInfo?.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    const label = this.props.label ?? 'Component';

    return (
      <div className="flex h-full min-h-[200px] w-full items-center justify-center bg-gray-950 p-6">
        <div className="max-w-md rounded-2xl border border-red-500/25 bg-gray-900/90 p-6 text-center shadow-xl">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-500/15 text-2xl">
            ⚠️
          </div>
          <h3 className="mb-1 text-sm font-semibold uppercase tracking-wider text-red-400">
            {label} crashed
          </h3>
          <p className="mb-4 text-sm leading-relaxed text-gray-400 break-words">
            {this.state.message || 'An unexpected rendering error occurred.'}
          </p>
          <button
            onClick={() => {
              window.location.reload();
            }}
            className="inline-flex items-center gap-2 rounded-lg bg-red-500/90 px-4 py-2 text-sm font-semibold text-white shadow transition hover:bg-red-600"
          >
            <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 0 0 4.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 0 1-15.357-2m15.357 2H15" />
            </svg>
            Reload Room
          </button>
        </div>
      </div>
    );
  }
}
