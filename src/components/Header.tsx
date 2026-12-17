import React from 'react';
import { Clapperboard, Upload } from 'lucide-react';

export type StudioTab = 'studio' | 'merge' | 'queue' | 'formats';

interface HeaderProps {
  activeTab: StudioTab;
  onSelectTab: (tab: StudioTab) => void;
  activeJobsCount: number;
  totalJobsCount: number;
  onOpenFilePicker: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  onSelectTab,
  activeJobsCount,
  totalJobsCount,
  onOpenFilePicker,
}) => {
  return (
    <header
      dir="rtl"
      className="border-b border-[#232B3A] bg-[#0E131C] px-4 lg:px-5 py-2.5 lg:py-0 lg:h-14 flex flex-wrap lg:grid lg:grid-cols-[1fr_auto_1fr] items-center justify-between gap-y-2 gap-x-3 shrink-0"
    >
      {/* Zone 1: Arabic Brand Mark at inline-start (Right in RTL) */}
      <div className="justify-self-start shrink-0">
        <button
          type="button"
          onClick={() => onSelectTab('studio')}
          className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 rounded"
        >
          <span className="w-7 h-7 rounded-md bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-400 shrink-0">
            <Clapperboard className="w-4 h-4" />
          </span>
          <span className="text-sm lg:text-base font-bold tracking-tight text-slate-100">
            فريم برو ستوديو
          </span>
        </button>
      </div>

      {/* Zone 2: Centered 4-tab switcher */}
      <nav
        aria-label="التنقل الرئيسي"
        className="order-3 lg:order-2 w-full lg:w-auto justify-self-center flex flex-wrap items-center justify-center gap-1 rounded-lg bg-[#090C11] border border-[#1E2636] p-1 shrink-0"
      >
        <button
          type="button"
          onClick={() => onSelectTab('studio')}
          className={`px-2.5 lg:px-3 py-1.5 rounded-md text-xs lg:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === 'studio'
              ? 'bg-[#1A2232] text-amber-400 border border-[#2D384E]'
              : 'text-slate-300 hover:text-slate-100 hover:bg-[#141A26] border border-transparent'
          }`}
        >
          محرر الفيديو والقص
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('merge')}
          className={`px-2.5 lg:px-3 py-1.5 rounded-md text-xs lg:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === 'merge'
              ? 'bg-[#1A2232] text-amber-400 border border-[#2D384E]'
              : 'text-slate-300 hover:text-slate-100 hover:bg-[#141A26] border border-transparent'
          }`}
        >
          مونتاج ودمج متعدد
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('queue')}
          className={`px-2.5 lg:px-3 py-1.5 rounded-md text-xs lg:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
            activeTab === 'queue'
              ? 'bg-[#1A2232] text-amber-400 border border-[#2D384E]'
              : 'text-slate-300 hover:text-slate-100 hover:bg-[#141A26] border border-transparent'
          }`}
        >
          {activeJobsCount > 0 ? (
            <>
              المهام الجارية (<bdi dir="ltr">{activeJobsCount}</bdi>)
            </>
          ) : totalJobsCount > 0 ? (
            <>
              سجل التصدير (<bdi dir="ltr">{totalJobsCount}</bdi>)
            </>
          ) : (
            'سجل التصدير'
          )}
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('formats')}
          className={`px-2.5 lg:px-3 py-1.5 rounded-md text-xs lg:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            activeTab === 'formats'
              ? 'bg-[#1A2232] text-amber-400 border border-[#2D384E]'
              : 'text-slate-300 hover:text-slate-100 hover:bg-[#141A26] border border-transparent'
          }`}
        >
          صيغ <bdi dir="ltr">FFmpeg</bdi> المدعومة
        </button>
      </nav>

      {/* Zone 3: Primary Action pinned to inline-end (Left in RTL) */}
      <div className="order-2 lg:order-3 justify-self-end shrink-0">
        <button
          type="button"
          onClick={onOpenFilePicker}
          className="inline-flex items-center gap-1.5 lg:gap-2 px-3 lg:px-4 py-1.5 lg:py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B0E14] text-xs lg:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
        >
          <Upload className="w-4 h-4 shrink-0" />
          <span>إضافة ملف وسائط</span>
        </button>
      </div>
    </header>
  );
};
