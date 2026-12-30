import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class CloudErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'حدث خطأ أثناء الاتصال بقاعدة البيانات السحابية.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('CloudSync ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="bg-[#131314] border border-[#F28B82]/30 rounded-xl p-5 space-y-3 text-right">
          <div className="text-sm font-semibold text-[#F28B82]">
            تعذر إتمام عملية المزامنة السحابية
          </div>
          <p className="text-xs text-[#C4C7C5] font-mono break-all" dir="ltr">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="h-8 px-4 rounded-full bg-[#282A2C] hover:bg-[#333639] text-xs text-white cursor-pointer"
          >
            إعادة المحاولة
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
