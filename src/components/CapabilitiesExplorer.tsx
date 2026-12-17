import React, { useState } from 'react';
import { Search } from 'lucide-react';
import type { CapabilitiesResponse } from '../../shared/ffmpegTypes';

interface CapabilitiesExplorerProps {
  capabilities: CapabilitiesResponse | null;
  onSelectTargetFormat: (formatName: string) => void;
}

export const CapabilitiesExplorer: React.FC<CapabilitiesExplorerProps> = ({
  capabilities,
  onSelectTargetFormat,
}) => {
  const [query, setQuery] = useState('');
  const [viewType, setViewType] = useState<'formats' | 'codecs'>('formats');

  if (!capabilities) {
    return (
      <main dir="rtl" className="flex-1 min-h-0 overflow-y-auto p-6 max-w-5xl mx-auto w-full">
        <div className="rounded-xl border border-[#232B3A] bg-[#121722] p-8 text-center text-xs text-slate-400">
          جاري تحميل قائمة الصيغ والترميزات المدعومة من محرك <bdi dir="ltr">FFmpeg</bdi>...
        </div>
      </main>
    );
  }

  const q = query.trim().toLowerCase();
  const filteredFormats = capabilities.formats.filter(
    (f) => f.name.toLowerCase().includes(q) || f.description.toLowerCase().includes(q)
  );
  const filteredCodecs = capabilities.codecs.filter(
    (c) => c.name.toLowerCase().includes(q) || c.description.toLowerCase().includes(q)
  );

  return (
    <main
      dir="rtl"
      className="flex-1 min-h-0 overflow-y-auto p-4 md:p-6 max-w-5xl mx-auto w-full space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232B3A] pb-4">
        <div className="text-start">
          <h1 className="text-lg font-bold text-slate-100">
            دليل صيغ وترميزات <bdi dir="ltr">FFmpeg</bdi> المدعومة
          </h1>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            <bdi dir="ltr">{capabilities.formats.length}</bdi> صيغة مدعومة ·{' '}
            <bdi dir="ltr">{capabilities.codecs.length}</bdi> ترميز فيديو وصوت · محرك{' '}
            <bdi dir="ltr">FFmpeg</bdi>
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-[#141A26] p-0.5 border border-[#232B3A]">
            <button
              type="button"
              onClick={() => setViewType('formats')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer tabular-nums whitespace-nowrap ${
                viewType === 'formats'
                  ? 'bg-amber-500 text-[#0B0E14] font-semibold'
                  : 'text-slate-300'
              }`}
            >
              الحاويات والصيغ (<bdi dir="ltr">{capabilities.formats.length}</bdi>)
            </button>
            <button
              type="button"
              onClick={() => setViewType('codecs')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer tabular-nums whitespace-nowrap ${
                viewType === 'codecs'
                  ? 'bg-amber-500 text-[#0B0E14] font-semibold'
                  : 'text-slate-300'
              }`}
            >
              الترميزات (<bdi dir="ltr">{capabilities.codecs.length}</bdi>)
            </button>
          </div>
        </div>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="ابحث عن صيغة أو ترميز مثل mkv أو hevc أو flac"
          className="w-full bg-[#121722] border border-[#232B3A] rounded-lg ps-10 pe-4 py-2.5 text-sm text-slate-100 text-start placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
        />
      </div>

      <div className="rounded-xl border border-[#232B3A] bg-[#121722] overflow-x-auto">
        {viewType === 'formats' ? (
          <table className="w-full text-start border-collapse min-w-[600px]">
            <thead>
              <tr className="border-b border-[#232B3A] bg-[#0E131C] text-xs text-slate-400">
                <th className="py-3 px-4 font-medium text-start">الصيغة</th>
                <th className="py-3 px-4 font-medium text-start">الوصف</th>
                <th className="py-3 px-4 font-medium text-start">يدعم القراءة</th>
                <th className="py-3 px-4 font-medium text-start">يدعم الحفظ</th>
                <th className="py-3 px-4 font-medium text-end">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1B2230] text-xs">
              {filteredFormats.slice(0, 120).map((f) => {
                const primaryName = f.name.split(',')[0].trim();
                return (
                  <tr key={f.name} className="hover:bg-[#171E2C]">
                    <td className="py-2.5 px-4 font-mono-tabular font-semibold text-amber-400 text-start">
                      <bdi dir="ltr">{f.name}</bdi>
                    </td>
                    <td className="py-2.5 px-4 text-slate-300 text-start">
                      <bdi dir="ltr">{f.description}</bdi>
                    </td>
                    <td className="py-2.5 px-4 text-slate-400 text-start">
                      {f.demuxing ? 'مدعوم' : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-slate-400 text-start">
                      {f.muxing ? 'مدعوم' : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-end">
                      {f.muxing && (
                        <button
                          type="button"
                          onClick={() => onSelectTargetFormat(primaryName)}
                          className="text-xs text-amber-400 hover:text-amber-300 hover:underline cursor-pointer whitespace-nowrap"
                        >
                          تحويل لهذه الصيغة
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-start border-collapse min-w-[600px]">
            <thead>
              <tr className="border-b border-[#232B3A] bg-[#0E131C] text-xs text-slate-400">
                <th className="py-3 px-4 font-medium text-start">الترميز</th>
                <th className="py-3 px-4 font-medium text-start">النوع</th>
                <th className="py-3 px-4 font-medium text-start">الوصف</th>
                <th className="py-3 px-4 font-medium text-start">فك الضغط</th>
                <th className="py-3 px-4 font-medium text-start">الترميز</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1B2230] text-xs">
              {filteredCodecs.slice(0, 120).map((c) => (
                <tr key={`${c.type}-${c.name}`} className="hover:bg-[#171E2C]">
                  <td className="py-2.5 px-4 font-mono-tabular font-semibold text-amber-400 text-start">
                    <bdi dir="ltr">{c.name}</bdi>
                  </td>
                  <td className="py-2.5 px-4 text-slate-300 text-start">
                    {c.type === 'video' ? 'فيديو' : c.type === 'audio' ? 'صوت' : 'ترجمة'}
                  </td>
                  <td className="py-2.5 px-4 text-slate-300 text-start">
                    <bdi dir="ltr">{c.description}</bdi>
                  </td>
                  <td className="py-2.5 px-4 text-slate-400 text-start">
                    {c.decoding ? 'نعم' : '—'}
                  </td>
                  <td className="py-2.5 px-4 text-slate-400 text-start">
                    {c.encoding ? 'نعم' : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </main>
  );
};
