import React from 'react';
import { ArrowRight, CheckCircle2, Download, Play, XCircle } from 'lucide-react';
import type { ConversionJob } from '../../shared/ffmpegTypes';
import { formatBytes, formatTimecode } from '../utils/ffmpegCommand';

interface JobsQueueViewProps {
  jobs: ConversionJob[];
  onCancelJob: (id: string) => void;
  onPreviewOutput: (job: ConversionJob) => void;
  onReturnToStudio: () => void;
}

export const JobsQueueView: React.FC<JobsQueueViewProps> = ({
  jobs,
  onCancelJob,
  onPreviewOutput,
  onReturnToStudio,
}) => {
  return (
    <main
      dir="rtl"
      className="flex-1 min-h-0 overflow-y-auto p-4 md:p-6 max-w-5xl mx-auto w-full space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#232B3A] pb-4">
        <div className="text-start">
          <h1 className="text-lg font-bold text-slate-100">سجل التصدير والمهام</h1>
          <p className="mt-1 text-xs text-slate-400">
            متابعة حية لعمليات القص والتحويل عبر محرك <bdi dir="ltr">FFmpeg</bdi> مع مقارنة الأحجام والتنزيل الفوري.
          </p>
        </div>

        <button
          type="button"
          onClick={onReturnToStudio}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#161D2B] hover:bg-[#1E2738] border border-[#273145] text-xs font-medium text-slate-100 cursor-pointer"
        >
          <ArrowRight className="w-3.5 h-3.5" />
          <span>العودة لمحرر الفيديو</span>
        </button>
      </div>

      {jobs.length === 0 ? (
        <div className="rounded-xl border border-[#232B3A] bg-[#121722] p-10 text-center space-y-3">
          <p className="text-sm font-medium text-slate-200">لا توجد مهام قص أو تحويل حتى الآن</p>
          <p className="text-xs text-slate-400">
            اختر ملفاً من محرر الفيديو، حدد مقطع القص أو صيغة التحويل، ثم اضغط على زر التصدير.
          </p>
          <button
            type="button"
            onClick={onReturnToStudio}
            className="mt-2 px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B0E14] text-xs font-semibold cursor-pointer"
          >
            فتح محرر الفيديو
          </button>
        </div>
      ) : (
        <div className="divide-y divide-[#232B3A] rounded-xl border border-[#232B3A] bg-[#121722] overflow-hidden">
          {jobs.map((job) => {
            const modeLabel =
              job.mode === 'compose'
                ? 'مونتاج ودمج متعدد المسارات'
                : job.mode === 'merge'
                  ? 'دمج الفيديوهات'
                  : job.mode === 'trim'
                    ? 'قص عالي الدقة'
                    : job.mode === 'trim_convert'
                      ? 'قص + تحويل'
                      : 'تحويل وجودة';
            const statusLabel =
              job.status === 'completed' ? (
                'مكتمل'
              ) : job.status === 'running' ? (
                <>
                  جاري التنفيذ (<bdi dir="ltr">{job.progress}%</bdi>)
                </>
              ) : job.status === 'cancelled' ? (
                'ملغى'
              ) : job.status === 'failed' ? (
                'فشل'
              ) : (
                'في الانتظار'
              );

            return (
              <div key={job.id} className="p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 space-y-1 text-start">
                    <div className="text-sm font-semibold text-slate-100 truncate">
                      <bdi dir="ltr">{job.outputFilename}</bdi>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 tabular-nums">
                      <span>{modeLabel}</span>
                      <span aria-hidden="true">·</span>
                      <bdi dir="auto">{job.sourceName}</bdi>
                      {job.sourceSizeBytes > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <bdi dir="ltr" className="font-mono-tabular">
                            {formatBytes(job.sourceSizeBytes)}
                          </bdi>
                        </>
                      )}
                      {job.outputSizeBytes !== undefined && (
                        <>
                          <span aria-hidden="true">{job.sourceSizeBytes > 0 ? '←' : '·'}</span>
                          <bdi dir="ltr" className="font-mono-tabular text-slate-200 font-medium">
                            {formatBytes(job.outputSizeBytes)}
                          </bdi>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                        job.status === 'completed'
                          ? 'text-emerald-400'
                          : job.status === 'failed' || job.status === 'cancelled'
                            ? 'text-rose-400'
                            : 'text-amber-400'
                      }`}
                    >
                      {job.status === 'completed' && <CheckCircle2 className="w-4 h-4" />}
                      {(job.status === 'failed' || job.status === 'cancelled') && (
                        <XCircle className="w-4 h-4" />
                      )}
                      <span>{statusLabel}</span>
                    </span>

                    {job.status === 'running' && (
                      <button
                        type="button"
                        onClick={() => onCancelJob(job.id)}
                        className="px-3 py-1.5 rounded-md bg-rose-950/60 hover:bg-rose-900/70 border border-rose-800/60 text-xs text-rose-200 cursor-pointer"
                      >
                        إلغاء
                      </button>
                    )}

                    {job.status === 'completed' && (
                      <>
                        <button
                          type="button"
                          onClick={() => onPreviewOutput(job)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#1B2434] hover:bg-[#243045] text-xs font-medium text-slate-100 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>معاينة النتيجة</span>
                        </button>
                        <a
                          href={`/api/outputs/${encodeURIComponent(job.outputFilename)}/download`}
                          download={job.outputFilename}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-[#0B0E14] text-xs font-semibold"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>تحميل</span>
                        </a>
                      </>
                    )}
                  </div>
                </div>

                {job.status === 'running' && (
                  <div dir="ltr" className="space-y-1.5">
                    <div className="h-1.5 w-full rounded-full bg-[#1C2434] overflow-hidden">
                      <div
                        style={{ width: `${job.progress}%` }}
                        className="h-full bg-amber-500 transition-[width] duration-200"
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                      <span className="font-mono-tabular">
                        <bdi dir="ltr">
                          {formatTimecode(job.currentTimeSec)} / {formatTimecode(job.totalDurationSec)}
                        </bdi>
                      </span>
                      <span>
                        السرعة: <bdi dir="ltr" className="font-mono-tabular">{job.speed}</bdi> ·{' '}
                        <bdi dir="ltr" className="font-mono-tabular">{job.fps}</bdi> إطار/ث
                      </span>
                    </div>
                  </div>
                )}

                {job.errorMessage && (
                  <p
                    dir="ltr"
                    className="text-xs text-rose-300 bg-rose-950/40 border border-rose-900/50 rounded px-3 py-2 font-mono-tabular text-left"
                  >
                    {job.errorMessage}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
};
