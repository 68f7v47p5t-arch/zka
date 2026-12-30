import { useState, type FormEvent } from 'react';
import { ArrowDownLeft, ArrowUpRight, Radio } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { AuditLogEntry, LedgerAccount, LedgerTransaction } from '../types';

interface ToolsAndLedgerPanelProps {
  accounts: LedgerAccount[];
  transactions: LedgerTransaction[];
  auditLogs: AuditLogEntry[];
  connectedClients: number;
  onLedgerUpdated: (accounts: LedgerAccount[], tx?: LedgerTransaction) => void;
}

const CATEGORY_LABELS: Record<AuditLogEntry['category'], string> = {
  auth: 'دخول',
  tool: 'أداة',
  github: 'GitHub',
  ledger: 'رصيد ذري',
  vault: 'خزنة',
  routing: 'راوتر',
  escalation: 'تصعيد',
  round: 'جولة',
  cloud: 'تخزين سحابي',
};

export function ToolsAndLedgerPanel({
  accounts,
  transactions,
  auditLogs,
  connectedClients,
  onLedgerUpdated,
}: ToolsAndLedgerPanelProps) {
  const [accountId, setAccountId] = useState(accounts[1]?.id ?? accounts[0]?.id ?? '');
  const [opType, setOpType] = useState<'credit' | 'debit'>('credit');
  const [amount, setAmount] = useState('100');
  const [reason, setReason] = useState('تسوية إدارية مؤكدة');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [logFilter, setLogFilter] = useState<'all' | AuditLogEntry['category']>('all');

  async function handleMutate(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    const idempotencyKey = `ui_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const res = await apiRequest<{
      ok: boolean;
      error?: string;
      accounts?: LedgerAccount[];
      transaction?: LedgerTransaction;
    }>('/api/ledger/mutate', {
      method: 'POST',
      body: JSON.stringify({
        accountId,
        type: opType,
        amount: Number(amount),
        reason,
        idempotencyKey,
      }),
    });
    setSubmitting(false);

    if (!res.ok) {
      setFeedback({ ok: false, text: res.error ?? res.data.error ?? 'فشل تنفيذ العملية الذرية.' });
      return;
    }

    if (res.data.accounts) {
      onLedgerUpdated(res.data.accounts, res.data.transaction);
    }
    setFeedback({
      ok: true,
      text: `تمت العملية الذرية وبُثّ التحديث لحظياً (${connectedClients} نسخة متصلة). الرصيد الجديد: ${res.data.transaction?.balanceAfter} نقطة.`,
    });
  }

  const filteredLogs = logFilter === 'all' ? auditLogs : auditLogs.filter((l) => l.category === logFilter);

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-6xl mx-auto space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#2E3033] pb-5">
          <div>
            <h2 className="text-xl font-semibold text-white">الأدوات والرصيد الذري وسجل المراقبة</h2>
            <p className="text-sm text-[#9AA0A6] mt-1">
              جميع عمليات الخصم والإيداع تُنفَّذ عبر معاملات ذرية مقفلة على السيرفر مع مفتاح Idempotency وتُبث لحظياً لكل الجلسات المتصلة.
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs text-[#81C995]">
            <Radio className="w-4 h-4" />
            <span className="tabular-nums">{connectedClients} نسخة متصلة لحظياً</span>
          </div>
        </div>

        {/* Live Accounts Row */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {accounts.map((acc) => (
            <div key={acc.id} className="bg-[#1A1B1E] border border-[#2E3033] rounded-xl p-4 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-[#9AA0A6]">
                <span>{acc.ownerName}</span>
                <span className="font-mono text-[11px]">v{acc.version}</span>
              </div>
              <div className="text-2xl font-semibold text-white tabular-nums">
                {acc.balance.toLocaleString('en-US')}{' '}
                <span className="text-xs font-normal text-[#9AA0A6]">{acc.currency}</span>
              </div>
              <div className="text-[11px] font-mono text-[#8E918F]">{acc.id}</div>
            </div>
          ))}
        </div>

        {/* Atomic Mutation Form + Recent Transactions */}
        <div className="grid lg:grid-cols-5 gap-6">
          <form onSubmit={handleMutate} className="lg:col-span-2 bg-[#1A1B1E] border border-[#2E3033] rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-white">تنفيذ معاملة ذرية يدوية</h3>

            <div>
              <label htmlFor="ledger-acc" className="block text-xs text-[#C4C7C5] mb-1">الحساب</label>
              <select
                id="ledger-acc"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#131314] border border-[#3C4043] text-xs text-white focus:outline-none focus:border-[#8AB4F8]"
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.ownerName} ({a.balance} {a.currency})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2 p-1 bg-[#131314] rounded-lg">
              <button
                type="button"
                onClick={() => setOpType('credit')}
                className={`py-2 text-xs font-medium rounded-md flex items-center justify-center gap-1.5 cursor-pointer ${
                  opType === 'credit' ? 'bg-[#1E8E3E] text-white' : 'text-[#9AA0A6] hover:text-white'
                }`}
              >
                <ArrowDownLeft className="w-3.5 h-3.5" />
                <span>إيداع</span>
              </button>
              <button
                type="button"
                onClick={() => setOpType('debit')}
                className={`py-2 text-xs font-medium rounded-md flex items-center justify-center gap-1.5 cursor-pointer ${
                  opType === 'debit' ? 'bg-[#D93025] text-white' : 'text-[#9AA0A6] hover:text-white'
                }`}
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                <span>خصم</span>
              </button>
            </div>

            <div>
              <label htmlFor="ledger-amount" className="block text-xs text-[#C4C7C5] mb-1">المبلغ (نقطة)</label>
              <input
                id="ledger-amount"
                type="number"
                min={1}
                max={1000000}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#131314] border border-[#3C4043] text-xs font-mono text-white tabular-nums focus:outline-none focus:border-[#8AB4F8]"
              />
            </div>

            <div>
              <label htmlFor="ledger-reason" className="block text-xs text-[#C4C7C5] mb-1">السبب (يُسجَّل في Audit Log)</label>
              <input
                id="ledger-reason"
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#131314] border border-[#3C4043] text-xs text-white focus:outline-none focus:border-[#8AB4F8]"
              />
            </div>

            {feedback && (
              <div
                className={`text-xs p-3 rounded-lg border ${
                  feedback.ok
                    ? 'text-[#81C995] bg-[#81C995]/10 border-[#81C995]/25'
                    : 'text-[#F28B82] bg-[#F28B82]/10 border-[#F28B82]/25'
                }`}
              >
                {feedback.text}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-10 rounded-lg bg-[#1A73E8] hover:bg-[#1557B0] disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
            >
              {submitting ? 'جاري التنفيذ الذري...' : 'تأكيد وتنفيذ العملية الذرية'}
            </button>
          </form>

          <div className="lg:col-span-3 bg-[#1A1B1E] border border-[#2E3033] rounded-xl p-5 flex flex-col min-h-0">
            <h3 className="text-sm font-semibold text-white mb-3">آخر الحركات الذرية ({transactions.length})</h3>
            <div className="overflow-x-auto flex-1">
              {transactions.length === 0 ? (
                <p className="text-xs text-[#8E918F] py-8 text-center">
                  لا توجد حركات منفذة بعد. نفّذ عملية يدوية أو وافق على أداة adjust_wallet_balance من المحادثة.
                </p>
              ) : (
                <table className="w-full text-right text-xs">
                  <thead className="border-b border-[#2E3033] text-[#9AA0A6]">
                    <tr>
                      <th className="py-2 px-2 font-medium">الحساب</th>
                      <th className="py-2 px-2 font-medium">النوع</th>
                      <th className="py-2 px-2 font-medium">المبلغ</th>
                      <th className="py-2 px-2 font-medium">الرصيد بعد</th>
                      <th className="py-2 px-2 font-medium">السبب</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2E3033]">
                    {transactions.slice(0, 20).map((t) => (
                      <tr key={t.id}>
                        <td className="py-2 px-2 text-[#E3E3E3]">{t.ownerName}</td>
                        <td className={`py-2 px-2 ${t.type === 'credit' ? 'text-[#81C995]' : 'text-[#F28B82]'}`}>
                          {t.type === 'credit' ? 'إيداع' : 'خصم'}
                        </td>
                        <td className="py-2 px-2 font-mono tabular-nums text-white">
                          {t.type === 'credit' ? '+' : '-'}{t.amount}
                        </td>
                        <td className="py-2 px-2 font-mono tabular-nums text-[#C4C7C5]">{t.balanceAfter}</td>
                        <td className="py-2 px-2 text-[#9AA0A6] max-w-[180px] truncate">{t.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>

        {/* Audit Log */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-white">سجل المراقبة (Audit Log)</h3>
            <div className="flex flex-wrap items-center gap-1 p-1 bg-[#1A1B1E] rounded-lg border border-[#2E3033]">
              {(['all', 'auth', 'routing', 'escalation', 'tool', 'ledger', 'round', 'cloud', 'github', 'vault'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setLogFilter(cat)}
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md cursor-pointer ${
                    logFilter === cat ? 'bg-[#1A73E8] text-white' : 'text-[#9AA0A6] hover:text-white'
                  }`}
                >
                  {cat === 'all' ? 'الكل' : CATEGORY_LABELS[cat]}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto border border-[#2E3033] rounded-xl bg-[#1A1B1E]">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-[#2E3033] text-[#9AA0A6] bg-[#18191B]">
                <tr>
                  <th className="py-2.5 px-4 font-medium">التوقيت</th>
                  <th className="py-2.5 px-4 font-medium">الفئة</th>
                  <th className="py-2.5 px-4 font-medium">العملية</th>
                  <th className="py-2.5 px-4 font-medium">التفاصيل</th>
                  <th className="py-2.5 px-4 font-medium">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2E3033]">
                {filteredLogs.slice(0, 60).map((log) => (
                  <tr key={log.id} className="hover:bg-white/[0.02]">
                    <td className="py-2.5 px-4 font-mono tabular-nums text-[#9AA0A6] whitespace-nowrap">
                      {new Date(log.timestamp).toLocaleTimeString('ar-EG')}
                    </td>
                    <td className="py-2.5 px-4 text-[#C4C7C5] whitespace-nowrap">{CATEGORY_LABELS[log.category]}</td>
                    <td className="py-2.5 px-4 text-white whitespace-nowrap">{log.action}</td>
                    <td className="py-2.5 px-4 text-[#9AA0A6]">{log.details}</td>
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <span
                        className={
                          log.status === 'ok'
                            ? 'text-[#81C995]'
                            : log.status === 'warning'
                              ? 'text-[#FDD663]'
                              : 'text-[#F28B82]'
                        }
                      >
                        {log.status === 'ok' ? 'نجاح' : log.status === 'warning' ? 'تنبيه' : 'خطأ'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
