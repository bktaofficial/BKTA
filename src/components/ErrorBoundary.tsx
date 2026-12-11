import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let parsedMessage = error.message || 'An unexpected application error occurred.';
    try {
      const json = JSON.parse(error.message);
      if (json && typeof json.error === 'string') {
        parsedMessage = `${json.error} (${json.operationType || 'operation'} on ${json.path || 'database'})`;
      }
    } catch {
      // Keep raw error message
    }
    return { hasError: true, message: parsedMessage };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('BKTA ErrorBoundary caught error:', error, info);
  }

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#070709] bkta-spotlight text-[#F7F3E8] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bkta-glass border-t-2 border-t-[#D4AF37] p-8">
            <div className="flex items-center gap-3 text-[#F3E5AB] mb-4">
              <AlertTriangle className="w-6 h-6 shrink-0 text-[#D4AF37]" />
              <h2 className="font-display text-2xl font-bold m-0">Workspace Attention Required</h2>
            </div>
            <p className="text-sm text-[#A8A6B3] leading-relaxed mb-6 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.hash = '#home';
                window.location.reload();
              }}
              className="inline-flex items-center gap-2 bkta-gold-gradient font-bold px-5 py-2.5 text-sm cursor-pointer hover:brightness-110 transition-all"
            >
              <RotateCcw className="w-4 h-4" />
              Reload BKTA Portal
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
