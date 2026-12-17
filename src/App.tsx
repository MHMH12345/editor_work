import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CapabilitiesResponse,
  ComposeRequestPayload,
  ConversionJob,
  MediaItem,
  OperationMode,
  QualityConfig,
  TrimConfig,
} from '../shared/ffmpegTypes';
import { getFormatMeta } from './utils/ffmpegCommand';
import { Header, type StudioTab } from './components/Header';
import { MediaLibrary } from './components/MediaLibrary';
import { UniversalPlayer } from './components/UniversalPlayer';
import { TimelineTrimmer } from './components/TimelineTrimmer';
import { QualityConverterPanel } from './components/QualityConverterPanel';
import { JobsQueueView } from './components/JobsQueueView';
import { CapabilitiesExplorer } from './components/CapabilitiesExplorer';
import { PremiereStudioView } from './components/PremiereStudioView';

const APP_STATE_STORAGE_KEY = 'framepro-app-state-v1';

function readAppState<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(APP_STATE_STORAGE_KEY);
    if (!raw) return fallback;
    const state = JSON.parse(raw) as Record<string, unknown>;
    return (state[key] as T) ?? fallback;
  } catch {
    return fallback;
  }
}

const DEFAULT_QUALITY: QualityConfig = {
  targetFormat: 'mp4',
  videoMode: 'crf',
  videoCodec: 'libx264',
  crf: 20,
  videoBitrateKbps: 3500,
  preset: 'fast',
  resolution: 'original',
  fps: 'original',
  audioMode: 'encode',
  audioCodec: 'aac',
  audioBitrateKbps: 192,
  audioSampleRate: 'original',
  audioChannels: 'original',
  faststart: true,
};

export default function App() {
  const [activeTab, setActiveTab] = useState<StudioTab>(() => readAppState('activeTab', 'studio' as StudioTab));
  const [mediaList, setMediaList] = useState<MediaItem[]>([]);
  const [mediaListLoaded, setMediaListLoaded] = useState(false);
  const [selectedMediaId, setSelectedMediaId] = useState<string | null>(null);
  const [filmstripFrames, setFilmstripFrames] = useState<string[]>([]);
  const [jobs, setJobs] = useState<ConversionJob[]>([]);
  const [capabilities, setCapabilities] = useState<CapabilitiesResponse | null>(null);

  const [mode, setMode] = useState<OperationMode>('trim_convert');
  const [trim, setTrim] = useState<TrimConfig>({
    enabled: true,
    startSec: 0,
    endSec: 8,
    precision: 'lossless_copy',
  });
  const [quality, setQuality] = useState<QualityConfig>(DEFAULT_QUALITY);

  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loopSelection, setLoopSelection] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isSubmittingJob, setIsSubmittingJob] = useState(false);
  const [jobError, setJobError] = useState<string | null>(null);
  const [globalDragOver, setGlobalDragOver] = useState(false);

  const mediaElementRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);
  const globalFileInputRef = useRef<HTMLInputElement | null>(null);
  const prevCompletedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    try {
      localStorage.setItem(APP_STATE_STORAGE_KEY, JSON.stringify({ activeTab }));
    } catch (error) {
      console.warn('Could not save FramePro app state:', error);
    }
  }, [activeTab]);

  const selectedMedia = useMemo(
    () => mediaList.find((m) => m.id === selectedMediaId) || null,
    [mediaList, selectedMediaId]
  );

  const applyMediaSelection = useCallback((item: MediaItem) => {
    setSelectedMediaId(item.id);
    setCurrentTimeSec(0);
    setIsPlaying(false);
    setTrim((prev) => ({
      ...prev,
      enabled: true,
      startSec: 0,
      endSec: Math.max(0.2, item.durationSec || 1),
    }));

    setQuality((prev) => {
      const currentMeta = getFormatMeta(prev.targetFormat);
      if (item.kind === 'audio') {
        if (!currentMeta?.audioOnly) {
          return {
            ...prev,
            targetFormat: 'mp3',
            audioMode: 'encode',
            audioCodec: 'libmp3lame',
          };
        }
        return prev;
      }
      if (currentMeta?.audioOnly) {
        return {
          ...prev,
          targetFormat: 'mp4',
          videoMode: 'crf',
          videoCodec: 'libx264',
          audioMode: 'encode',
          audioCodec: 'aac',
        };
      }
      return prev;
    });
  }, []);

  const fetchMediaList = useCallback(
    async (preferSelectId?: string) => {
      try {
        const res = await fetch('/api/media');
        if (!res.ok) return;
        const data = (await res.json()) as { items: MediaItem[] };
        setMediaList(data.items);
        setMediaListLoaded(true);

        if (preferSelectId) {
          const found = data.items.find((i) => i.id === preferSelectId);
          if (found) {
            applyMediaSelection(found);
            return;
          }
        }

        setSelectedMediaId((prevId) => {
          if (prevId && data.items.some((i) => i.id === prevId)) return prevId;
          const first = data.items[0];
          if (first) {
            setTrim((t) => ({
              ...t,
              enabled: true,
              startSec: 0,
              endSec: Math.max(0.2, first.durationSec || 1),
            }));
            return first.id;
          }
          return null;
        });
      } catch (err) {
        console.error('Failed loading media list:', err);
      }
    },
    [applyMediaSelection]
  );

  const fetchJobs = useCallback(async () => {
    try {
      const res = await fetch('/api/jobs');
      if (!res.ok) return;
      const data = (await res.json()) as { jobs: ConversionJob[] };
      setJobs(data.jobs);

      let newlyCompleted = false;
      for (const j of data.jobs) {
        if (j.status === 'completed' && !prevCompletedIdsRef.current.has(j.id)) {
          prevCompletedIdsRef.current.add(j.id);
          newlyCompleted = true;
        }
      }
      if (newlyCompleted) {
        fetchMediaList();
      }
    } catch (err) {
      console.error('Failed fetching jobs:', err);
    }
  }, [fetchMediaList]);

  useEffect(() => {
    fetchMediaList();
    fetchJobs();
    fetch('/api/capabilities')
      .then((r) => (r.ok ? r.json() : null))
      .then((caps: CapabilitiesResponse | null) => {
        if (caps) setCapabilities(caps);
      })
      .catch(() => {});
  }, [fetchMediaList, fetchJobs]);

  const activeJobsCount = useMemo(
    () => jobs.filter((j) => j.status === 'running' || j.status === 'queued').length,
    [jobs]
  );

  useEffect(() => {
    if (activeJobsCount === 0) return;
    const timer = window.setInterval(fetchJobs, 600);
    return () => window.clearInterval(timer);
  }, [activeJobsCount, fetchJobs]);

  useEffect(() => {
    if (!selectedMedia || selectedMedia.kind !== 'video') {
      setFilmstripFrames([]);
      return;
    }
    let cancelled = false;
    setFilmstripFrames([]);
    fetch(`/api/media/${encodeURIComponent(selectedMedia.id)}/filmstrip`)
      .then((r) => (r.ok ? r.json() : { frames: [] }))
      .then((data: { frames?: string[] }) => {
        if (!cancelled) {
          setFilmstripFrames(data.frames || []);
        }
      })
      .catch(() => {
        if (!cancelled) setFilmstripFrames([]);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedMedia?.id, selectedMedia?.kind]);

  const handleSelectMedia = (id: string) => {
    const found = mediaList.find((m) => m.id === id);
    if (found) {
      applyMediaSelection(found);
    }
  };

  const handleDeleteMedia = async (id: string) => {
    try {
      const response = await fetch(`/api/media/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'تعذر حذف الملف من الخادم.');
      }
      const remaining = mediaList.filter((m) => m.id !== id);
      setMediaList(remaining);
      if (selectedMediaId === id) {
        if (remaining[0]) {
          applyMediaSelection(remaining[0]);
        } else {
          setSelectedMediaId(null);
        }
      }
    } catch (err) {
      console.error('Delete media failed:', err);
    }
  };

  const handleUploadFiles = async (files: FileList): Promise<MediaItem[]> => {
    if (!files || files.length === 0) return [];
    setIsUploading(true);
    setUploadError(null);
    let lastUploadedId: string | undefined;
    const uploadedItems: MediaItem[] = [];

    try {
      for (const file of Array.from(files)) {
        const formData = new FormData();
        formData.append('file', file);
        const res = await fetch('/api/media/upload', {
          method: 'POST',
          body: formData,
        });
        const data = (await res.json()) as { item?: MediaItem; error?: string };
        if (!res.ok || !data.item) {
          setUploadError(data.error || `فشل رفع الملف ${file.name}`);
        } else {
          lastUploadedId = data.item.id;
          uploadedItems.push(data.item);
        }
      }
      await fetchMediaList(lastUploadedId);
      setActiveTab((prev) => (prev === 'merge' ? 'merge' : 'studio'));
    } catch (err) {
      setUploadError((err as Error).message || 'حدث خطأ أثناء رفع الملف.');
    } finally {
      setIsUploading(false);
    }

    return uploadedItems;
  };

  const handleSeek = useCallback((timeSec: number) => {
    const el = mediaElementRef.current;
    const duration = el && Number.isFinite(el.duration) ? el.duration : timeSec;
    const clamped = Math.max(0, Math.min(duration || timeSec, timeSec));
    if (el) {
      el.currentTime = clamped;
    }
    setCurrentTimeSec(clamped);
  }, []);

  const handleTogglePlay = useCallback(() => {
    const el = mediaElementRef.current;
    if (!el) return;
    if (el.paused) {
      if (loopSelection && (el.currentTime < trim.startSec || el.currentTime >= trim.endSec)) {
        el.currentTime = trim.startSec;
      }
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  }, [loopSelection, trim.startSec, trim.endSec]);

  const handleStepFrame = useCallback(
    (direction: -1 | 1) => {
      const fps = selectedMedia?.fps && selectedMedia.fps > 0 ? selectedMedia.fps : 30;
      const step = 1 / fps;
      const baseTime = mediaElementRef.current?.currentTime ?? currentTimeSec;
      if (mediaElementRef.current && !mediaElementRef.current.paused) {
        mediaElementRef.current.pause();
      }
      handleSeek(baseTime + direction * step);
    },
    [selectedMedia?.fps, currentTimeSec, handleSeek]
  );

  const handleTimeUpdate = useCallback(
    (timeSec: number) => {
      setCurrentTimeSec(timeSec);
      if (loopSelection && trim.endSec > trim.startSec && timeSec >= trim.endSec) {
        const el = mediaElementRef.current;
        if (el) {
          el.currentTime = trim.startSec;
        }
      }
    },
    [loopSelection, trim.startSec, trim.endSec]
  );

  const handleSetTrimInAtPlayhead = useCallback(() => {
    if (!selectedMedia) return;
    const t = Math.min(currentTimeSec, Math.max(0, trim.endSec - 0.1));
    setTrim((prev) => ({ ...prev, enabled: true, startSec: Number(t.toFixed(3)) }));
  }, [selectedMedia, currentTimeSec, trim.endSec]);

  const handleSetTrimOutAtPlayhead = useCallback(() => {
    if (!selectedMedia) return;
    const t = Math.max(currentTimeSec, Math.min(selectedMedia.durationSec, trim.startSec + 0.1));
    setTrim((prev) => ({ ...prev, enabled: true, endSec: Number(t.toFixed(3)) }));
  }, [selectedMedia, currentTimeSec, trim.startSec]);

  // Studio keyboard shortcuts (Space, I, O, ArrowLeft/Right)
  useEffect(() => {
    if (activeTab !== 'studio' || !selectedMedia) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.code === 'KeyI') {
        e.preventDefault();
        handleSetTrimInAtPlayhead();
      } else if (e.code === 'KeyO') {
        e.preventDefault();
        handleSetTrimOutAtPlayhead();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        handleStepFrame(-1);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        handleStepFrame(1);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeTab,
    selectedMedia,
    handleTogglePlay,
    handleSetTrimInAtPlayhead,
    handleSetTrimOutAtPlayhead,
    handleStepFrame,
  ]);

  const handleStartJob = async () => {
    if (!selectedMedia || isSubmittingJob) return;
    setIsSubmittingJob(true);
    setJobError(null);

    try {
      const res = await fetch('/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mediaId: selectedMedia.id,
          mode,
          trim,
          quality,
        }),
      });
      const data = (await res.json()) as { job?: ConversionJob; error?: string };
      if (!res.ok || !data.job) {
        setJobError(data.error || 'تعذر بدء مهمة التحويل.');
        return;
      }
      await fetchJobs();
      setActiveTab('queue');
    } catch (err) {
      setJobError((err as Error).message || 'حدث خطأ أثناء الاتصال بالخادم.');
    } finally {
      setIsSubmittingJob(false);
    }
  };

  const handleStartComposeJob = async (payload: ComposeRequestPayload) => {
    if (isSubmittingJob) return;
    setIsSubmittingJob(true);
    setJobError(null);

    try {
      const res = await fetch('/api/compose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { job?: ConversionJob; error?: string };
      if (!res.ok || !data.job) {
        setJobError(data.error || 'تعذر بدء مهمة المونتاج النهائي.');
        return;
      }
      await fetchJobs();
      setActiveTab('queue');
    } catch (err) {
      setJobError((err as Error).message || 'حدث خطأ أثناء الاتصال بالخادم.');
    } finally {
      setIsSubmittingJob(false);
    }
  };

  const handleCancelJob = async (jobId: string) => {
    try {
      await fetch(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST' });
      await fetchJobs();
    } catch (err) {
      console.error('Cancel job failed:', err);
    }
  };

  const handlePreviewOutput = async (job: ConversionJob) => {
    const outMediaId = `out-${job.id}`;
    await fetchMediaList(outMediaId);
    setActiveTab('studio');
  };

  const handleSelectTargetFormat = (formatName: string) => {
    const meta = getFormatMeta(formatName);
    setMode((m) => (m === 'trim' ? 'trim_convert' : m));
    setQuality((prev) => ({
      ...prev,
      targetFormat: formatName,
      videoCodec: meta?.supportedVideoCodecs[0] || prev.videoCodec,
      audioCodec: meta?.supportedAudioCodecs[0] || prev.audioCodec,
    }));
    setActiveTab('studio');
  };

  const streamUrl = selectedMedia
    ? `/api/media/${encodeURIComponent(selectedMedia.id)}/stream`
    : null;

  return (
    <div
      dir="rtl"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setGlobalDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        // Clear the full-screen import overlay when the pointer leaves the app,
        // including when it leaves from a nested timeline/library element.
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setGlobalDragOver(false);
        }
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          e.preventDefault();
          setGlobalDragOver(false);
          // The editing timeline handles its own upload + placement flow.
          // Do not upload the same dropped files a second time here.
          const target = e.target as HTMLElement | null;
          if (target?.closest('[data-testid="premiere-timeline-scroll"]')) return;
          handleUploadFiles(e.dataTransfer.files);
        }
      }}
      className="relative h-screen min-h-0 flex flex-col bg-[#0B0E14] text-slate-100 overflow-hidden"
    >
      {/* Hidden global file input triggered by Header primary CTA */}
      <input
        ref={globalFileInputRef}
        type="file"
        tabIndex={-1}
        aria-hidden="true"
        className="hidden"
        multiple
        accept="video/*,audio/*,image/*,.gif,.png,.jpg,.jpeg,.webp,.bmp,.mkv,.avi,.flv,.wmv,.ts,.vob,.mov,.webm,.flac,.ogg,.opus,.m4a,.aac,.wav,.mp3"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleUploadFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />

      <Header
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        activeJobsCount={activeJobsCount}
        totalJobsCount={jobs.length}
        onOpenFilePicker={() => globalFileInputRef.current?.click()}
      />

      {jobError && (
        <div
          dir="rtl"
          role="alert"
          className="bg-rose-950/80 border-b border-rose-800 px-4 py-2 text-xs text-rose-200 flex items-center justify-between gap-2 shrink-0"
        >
          <span>
            <bdi>{jobError}</bdi>
          </span>
          <button
            type="button"
            onClick={() => setJobError(null)}
            className="text-rose-300 hover:text-white underline cursor-pointer shrink-0"
          >
            إغلاق
          </button>
        </div>
      )}

      {activeTab === 'studio' && (
        <div
          dir="rtl"
          className="flex-1 flex flex-col lg:flex-row min-h-0 min-w-0 overflow-y-auto lg:overflow-hidden"
        >
          <div className="order-3 lg:order-1 shrink-0 lg:flex lg:min-h-0">
            <MediaLibrary
              items={mediaList}
              selectedId={selectedMediaId}
              onSelect={handleSelectMedia}
              onDelete={handleDeleteMedia}
              onUploadFiles={handleUploadFiles}
              isUploading={isUploading}
              uploadError={uploadError}
            />
          </div>

          <main className="order-1 lg:order-2 shrink-0 lg:shrink lg:flex-1 min-w-0 lg:min-h-0 lg:overflow-y-auto flex flex-col bg-[#0B0E14]">
            <UniversalPlayer
              media={selectedMedia}
              mediaRef={mediaElementRef}
              streamUrl={streamUrl}
              currentTimeSec={currentTimeSec}
              isPlaying={isPlaying}
              onTimeUpdate={handleTimeUpdate}
              onPlayStateChange={setIsPlaying}
              onSeek={handleSeek}
              onStepFrame={handleStepFrame}
              onTogglePlay={handleTogglePlay}
              onSetTrimInAtPlayhead={handleSetTrimInAtPlayhead}
              onSetTrimOutAtPlayhead={handleSetTrimOutAtPlayhead}
              loopSelection={loopSelection}
              onToggleLoopSelection={() => setLoopSelection((l) => !l)}
            />

            <TimelineTrimmer
              media={selectedMedia}
              filmstripFrames={filmstripFrames}
              currentTimeSec={currentTimeSec}
              trim={trim}
              onChangeTrim={setTrim}
              onSeek={handleSeek}
            />

            {selectedMedia && selectedMedia.streams.length > 0 && (
              <section
                dir="rtl"
                aria-label="تفاصيل مسارات الملف"
                className="p-4 border-t border-[#232B3A] bg-[#0B0E14] space-y-2.5 shrink-0"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-xs font-semibold text-slate-200 text-start">
                    تحليل مسارات الملف
                  </h2>
                  <span dir="ltr" className="text-[11px] font-mono-tabular text-slate-400">
                    <bdi dir="ltr">{selectedMedia.formatLongName}</bdi>
                  </span>
                </div>

                <div className="rounded-lg border border-[#232B3A] bg-[#0E131C] overflow-x-auto">
                  <table className="w-full text-start border-collapse min-w-[520px] text-xs">
                    <thead>
                      <tr className="border-b border-[#232B3A] text-[11px] text-slate-400">
                        <th className="py-2 px-3 font-medium text-start">المسار</th>
                        <th className="py-2 px-3 font-medium text-start">النوع</th>
                        <th className="py-2 px-3 font-medium text-start">الترميز</th>
                        <th className="py-2 px-3 font-medium text-start">المواصفات</th>
                        <th className="py-2 px-3 font-medium text-end">معدل البت</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1A212E]">
                      {selectedMedia.streams.map((st) => {
                        return (
                          <tr key={st.index}>
                            <td className="py-2 px-3 font-mono-tabular text-slate-300 text-start">
                              <bdi dir="ltr">#{st.index}</bdi>
                            </td>
                            <td className="py-2 px-3 text-slate-200 text-start">
                              {st.codecType === 'video'
                                ? 'فيديو'
                                : st.codecType === 'audio'
                                  ? 'صوت'
                                  : st.codecType === 'subtitle'
                                    ? 'ترجمة'
                                    : 'بيانات'}
                            </td>
                            <td className="py-2 px-3 font-mono-tabular text-amber-400 text-start">
                              <bdi dir="ltr">{st.codecName.toUpperCase()}</bdi>
                            </td>
                            <td className="py-2 px-3 text-slate-300 text-start tabular-nums">
                              {st.codecType === 'video' ? (
                                <span>
                                  {st.width && st.height ? (
                                    <bdi dir="ltr" className="font-mono-tabular">
                                      {st.width}×{st.height}
                                    </bdi>
                                  ) : null}
                                  {st.fps ? (
                                    <>
                                      {' · '}
                                      <bdi dir="ltr" className="font-mono-tabular">{st.fps}</bdi> إطار/ث
                                    </>
                                  ) : null}
                                  {st.pixelFormat ? (
                                    <>
                                      {' · '}
                                      <bdi dir="ltr" className="font-mono-tabular">{st.pixelFormat}</bdi>
                                    </>
                                  ) : null}
                                </span>
                              ) : st.codecType === 'audio' ? (
                                <span>
                                  {st.sampleRate ? (
                                    <>
                                      <bdi dir="ltr" className="font-mono-tabular">{st.sampleRate}</bdi> هرتز
                                    </>
                                  ) : null}
                                  {st.channels ? (
                                    <>
                                      {' · '}
                                      <bdi dir="ltr" className="font-mono-tabular">{st.channels}</bdi> قنوات
                                    </>
                                  ) : null}
                                  {st.channelLayout ? (
                                    <>
                                      {' · '}
                                      <bdi dir="ltr" className="font-mono-tabular">{st.channelLayout}</bdi>
                                    </>
                                  ) : null}
                                </span>
                              ) : (
                                <bdi dir="ltr">{st.language || '—'}</bdi>
                              )}
                            </td>
                            <td className="py-2 px-3 font-mono-tabular text-slate-400 text-end">
                              <bdi dir="ltr">
                                {st.bitrate ? `${Math.round(st.bitrate / 1000)} kbps` : '—'}
                              </bdi>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </main>

          <div className="order-2 lg:order-3 shrink-0 lg:flex lg:min-h-0">
            <QualityConverterPanel
              media={selectedMedia}
              mode={mode}
              trim={trim}
              quality={quality}
              onChangeMode={setMode}
              onChangeQuality={setQuality}
              onStartJob={handleStartJob}
              onOpenFormatsExplorer={() => setActiveTab('formats')}
              isSubmitting={isSubmittingJob}
            />
          </div>
        </div>
      )}

      {activeTab === 'merge' && (
        <PremiereStudioView
          mediaList={mediaList}
          mediaLoaded={mediaListLoaded}
          onDeleteMedia={handleDeleteMedia}
          onUploadFiles={handleUploadFiles}
          isUploading={isUploading}
          onStartComposeJob={handleStartComposeJob}
          isSubmitting={isSubmittingJob}
        />
      )}

      {activeTab === 'queue' && (
        <JobsQueueView
          jobs={jobs}
          onCancelJob={handleCancelJob}
          onPreviewOutput={handlePreviewOutput}
          onReturnToStudio={() => setActiveTab('studio')}
        />
      )}

      {activeTab === 'formats' && (
        <CapabilitiesExplorer
          capabilities={capabilities}
          onSelectTargetFormat={handleSelectTargetFormat}
        />
      )}

      {globalDragOver && (
        <div
          dir="rtl"
          className="fixed inset-0 z-50 bg-[#0B0E14]/85 border-2 border-dashed border-amber-400 flex flex-col items-center justify-center p-6 pointer-events-none"
        >
          <p className="text-lg font-bold text-amber-300">أفلت ملفات الوسائط هنا لاستيرادها فوراً</p>
          <p className="mt-1 text-xs text-slate-300">
            يدعم جميع صيغ الفيديو والصوت عبر <bdi dir="ltr">FFmpeg</bdi>
          </p>
        </div>
      )}
    </div>
  );
}
