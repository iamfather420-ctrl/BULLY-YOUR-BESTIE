import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

interface BoundaryState {
  hasError: boolean;
  message: string;
}

class RootErrorBoundary extends React.Component<{ children: React.ReactNode }, BoundaryState> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): BoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering issue occurred.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('BULLY YOUR BESTIE UI boundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#070816] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full byb-glass-panel rounded-3xl p-6 space-y-4 text-center">
            <h1 className="font-display text-2xl font-bold text-white">Let&apos;s Refresh Your World</h1>
            <p className="text-sm text-indigo-200/85 leading-relaxed">
              Something interrupted the view while loading. Reload to jump right back into Bully Your Bestie.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 rounded-xl byb-glossy-btn text-white text-sm font-semibold min-h-[44px]"
            >
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <RootErrorBoundary>
    <App />
  </RootErrorBoundary>
);
