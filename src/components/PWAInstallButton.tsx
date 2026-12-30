import { useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        title="تثبيت نواة ستوديو على الهاتف"
        className="h-9 px-3 rounded-full bg-[#1B2A41] hover:bg-[#223552] text-[#A8C7FA] text-xs font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0 transition-colors"
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">تثبيت التطبيق</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          title="تثبيت على آيفون"
          className="h-9 px-3 rounded-full bg-[#1E1F20] hover:bg-[#282A2C] border border-[#2E3033] text-[#E3E3E3] text-xs font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer shrink-0"
        >
          <Download className="w-3.5 h-3.5 text-[#A8C7FA]" />
          <span className="hidden sm:inline">تثبيت</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
            <div className="w-full max-w-sm bg-[#1E1F20] border border-[#3C4043] rounded-2xl p-6 space-y-4 text-right">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-white">تثبيت نواة على iPhone</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1.5 rounded-full text-[#9AA0A6] hover:text-white hover:bg-[#282A2C] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="text-xs text-[#C4C7C5] space-y-2 list-decimal list-inside leading-relaxed">
                <li>اضغط على زر <strong>مشاركة (Share)</strong> أسفل متصفح Safari.</li>
                <li>اختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.</li>
                <li>افتح التطبيق من الشاشة الرئيسية وفعّل الإشعارات.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full h-9 rounded-full bg-[#A8C7FA] text-[#062E6F] text-xs font-semibold cursor-pointer"
              >
                حسناً
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
