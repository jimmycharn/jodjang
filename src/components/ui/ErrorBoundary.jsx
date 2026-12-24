import React from 'react';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'เกิดข้อผิดพลาดที่ไม่คาดคิด'
    };
  }

  componentDidCatch(error, errorInfo) {
    console.error('App ErrorBoundary caught:', error, errorInfo);
  }

  handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0a0a0a] text-white flex items-center justify-center p-6">
          <div className="max-w-sm w-full glass-dark border border-red-500/30 rounded-2xl p-8 text-center shadow-2xl">
            <div className="w-14 h-14 mx-auto mb-4 rounded-full bg-red-500/15 border border-red-500/30 flex items-center justify-center text-red-400 text-2xl font-black">
              !
            </div>
            <h1 className="text-xl font-black mb-2">เกิดข้อผิดพลาดในแอป</h1>
            <p className="text-xs text-gray-400 mb-6 break-words">
              {this.state.errorMessage}
            </p>
            <button
              onClick={this.handleReload}
              className="w-full py-3.5 rounded-xl gold-bg text-black font-black text-sm active:scale-95 transition-all"
            >
              โหลดหน้าใหม่
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
