import { useState } from 'react';
import { AlertTriangle, Check, Copy, X } from 'lucide-react';
import type { EscalationPack } from '../types';

interface EscalationModalProps {
  pack: EscalationPack;
  onClose: () => void;
}

export function EscalationModal({ pack, onClose }: EscalationModalProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    const fullText = [
      '=== حزمة التصعيد إلى Google AI Studio — نواة ستوديو ===',
      `المعرف: ${pack.id}`,
      `التوقيت: ${new Date(pack.createdAt).toLocaleString('ar-EG')}`,
      `النموذج المُنفّذ: ${pack.modelUsed}`,
      `نسبة الثقة: ${pack.confidence}%`,
      `السبب: ${pack.reason}`,
      '',
      '--- برومبت جاهز للصق اليدوي في Google AI Studio ---',
      pack.readyPrompt,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(fullText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = fullText;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="escalation-title"
    >
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col bg-[#1E1F20] border border-[#FDD663]/35 rounded-2xl overflow-hidden">
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[#2E3033]">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-full bg-[#FDD663]/15 text-[#FDD663] flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h2 id="escalation-title" className="text-base font-semibold text-white">
                توقف التنفيذ التلقائي — بوابة الثقة
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#9AA0A6]">
                <span className="text-[#FDD663] tabular-nums font-medium">الثقة: {pack.confidence}%</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{pack.modelUsed}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{pack.id}</span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق نافذة التصعيد"
            className="p-2 rounded-full text-[#9AA0A6] hover:text-white hover:bg-[#282A2C] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 text-sm">
          <div>
            <div className="text-xs font-medium text-[#FDD663] mb-1.5">سبب الشك أو إيقاف التنفيذ</div>
            <p className="text-[#E3E3E3] leading-relaxed">{pack.reason}</p>
            {pack.councilConflict && (
              <p className="mt-2 text-xs text-[#F28B82]">{pack.councilConflict}</p>
            )}
          </div>

          {pack.risks.length > 0 && (
            <div className="pt-4 border-t border-[#2E3033]">
              <div className="text-xs font-medium text-[#C4C7C5] mb-2">قائمة المخاطر المرصودة</div>
              <ul className="space-y-1.5 text-xs text-[#9AA0A6] list-disc pr-5">
                {pack.risks.map((risk, idx) => (
                  <li key={idx}>{risk}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="pt-4 border-t border-[#2E3033]">
            <div className="text-xs font-medium text-[#C4C7C5] mb-1.5">الأمر الأصلي</div>
            <div className="text-xs text-[#E3E3E3] bg-[#131314] border border-[#2E3033] rounded-xl p-3 whitespace-pre-wrap">
              {pack.originalPrompt}
            </div>
          </div>

          {(pack.affectedFiles.length > 0 || pack.diffPreview) && (
            <div className="pt-4 border-t border-[#2E3033]">
              <div className="text-xs font-medium text-[#C4C7C5] mb-1.5">
                الملفات والـ Diff المتأثر {pack.affectedFiles.length > 0 ? `(${pack.affectedFiles.join('، ')})` : ''}
              </div>
              <pre
                dir="ltr"
                className="text-xs font-mono text-[#A8C7FA] bg-[#131314] border border-[#2E3033] rounded-xl p-3 overflow-x-auto max-h-36 whitespace-pre"
              >
                {pack.diffPreview || pack.affectedFiles.join('\n')}
              </pre>
            </div>
          )}

          <div className="pt-4 border-t border-[#2E3033]">
            <div className="text-xs font-medium text-[#C4C7C5] mb-1.5">
              برومبت جاهز للصق اليدوي في Google AI Studio
            </div>
            <pre className="text-xs text-[#E3E3E3] bg-[#131314] border border-[#2E3033] rounded-xl p-3.5 overflow-x-auto max-h-48 whitespace-pre-wrap leading-relaxed">
              {pack.readyPrompt}
            </pre>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-[#2E3033] bg-[#131314]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-[#C4C7C5] hover:bg-[#282A2C] rounded-full cursor-pointer"
          >
            إغلاق ومتابعة المراجعة
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="px-5 py-2 text-xs font-semibold rounded-full bg-[#FDD663] hover:bg-[#FCC934] text-[#202124] flex items-center gap-2 cursor-pointer transition-colors"
          >
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? 'تم نسخ حزمة التصعيد' : 'نسخ حزمة التصعيد'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
