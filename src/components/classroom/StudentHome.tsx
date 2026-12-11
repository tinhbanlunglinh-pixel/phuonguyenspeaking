import React, { useCallback, useEffect, useState, useMemo } from 'react';
import { LessonCard } from './LessonCard';
import {
  LogOut, Mic, Square, RefreshCw, Send, ArrowLeft, ArrowRight, CheckCircle2, Clock, Sparkles, BookOpen,
  Headphones, Repeat, Puzzle, Check, Lightbulb, Music, Target,
} from 'lucide-react';
import { Shadowing } from './Shadowing';
import { SentencePractice } from './SentencePractice';
import { MarkedText, ShowOptsBar, useShowOpts, IntonationView } from './IntonationView';
import { textToSentences, type SentenceItem } from '../../utils/intonation';
import { BrandLogo } from '../BrandLogo';
import { CoverBanner } from '../CoverBanner';
import { Footer } from '../Footer';
import {
  Assignment, StudentSession, Submission, listenAssignments, listenMySubmissions, submitRecording,
  buildParentReport, listenCallName, DEFAULT_CALL_NAME, requestInstantGrade, listenClassName,
} from '../../services/classroom';
import { GradeSheet, GradingWait } from './GradeSheet';
import { fetchLessonAudio, fetchMyExerciseScore, saveLessonResult } from '../../services/classroom';
import { ExerciseSection } from '../ExerciseSection';
import { speakWithBrowser, stopBrowserTTS, EnglishLevel } from '../../services/geminiService';
import { useRecorder } from '../../hooks/useRecorder';

interface Props {
  session: StudentSession;
  onLogout: () => void;
  onOpenStudio: () => void;
}

const MAX_SECONDS = 120;

export const StudentHome: React.FC<Props> = ({ session, onLogout, onOpenStudio }) => {
  const [assignments, setAssignments] = useState<Record<string, Assignment>>({});
  const [subs, setSubs] = useState<Record<string, Submission>>({});
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);
  const [callName, setCallName] = useState(DEFAULT_CALL_NAME);

  useEffect(() => listenAssignments(session.code, a => { setAssignments(a); setLoading(false); }), [session.code]);
  useEffect(() => listenMySubmissions(session, setSubs), [session.code, session.sid]);
  useEffect(() => listenCallName(setCallName), []);
  const [className, setClassName] = useState(session.className);
  useEffect(() => listenClassName(session.code, setClassName), [session.code]);

  const lessons = (Object.entries(assignments) as [string, Assignment][])
    .filter(([, a]) => !!a.readingText)
    .sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0));

  const open = openId ? assignments[openId] : null;

  return (
    <div className="min-h-screen bg-blue-50/40">
      <header className="bg-brand-green border-b border-brand-green-dark sticky top-0 z-40 shadow-lg">
        <div className="max-w-4xl mx-auto px-3 sm:px-4 h-16 sm:h-20 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <BrandLogo className="w-10 h-10 sm:w-12 sm:h-12 shrink-0" />
            <div className="min-w-0">
              <h1 className="text-base sm:text-2xl font-black tracking-tight text-brand-yellow uppercase truncate">Cô Phượng Uyên</h1>
              <p className="text-[11px] text-blue-100 font-bold truncate">🎒 {session.name} · {className}</p>
            </div>
          </div>
          <button onClick={onLogout} className="shrink-0 flex items-center gap-1 px-3 py-2 rounded-xl bg-white/15 text-white text-xs font-bold hover:bg-white/25">
            <LogOut size={14} /> Thoát lớp
          </button>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-3 sm:px-4 py-6 sm:py-10">
        {open && openId ? (
          <LessonRunner
            key={openId}
            session={session} aid={openId} a={open} sub={subs[openId]} callName={callName}
            onBack={() => setOpenId(null)}
          />
        ) : (
          <div className="space-y-5">
            <CoverBanner compact />
            <div className="text-center space-y-1">
              <h2 className="text-xl sm:text-2xl font-black text-brand-green-dark uppercase tracking-tight">Bài cô giao</h2>
              <p className="text-sm text-slate-500">Con bấm vào một bài để bắt đầu.</p>
            </div>

            <div className="bg-white rounded-3xl border-4 border-amber-100 p-4 sm:p-5">
              <p className="text-sm font-black text-amber-800 mb-3 flex items-center gap-1.5"><Lightbulb size={18} /> Mỗi bài con làm theo các bước</p>
              <ol className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {([[Headphones, 'Nghe', 'Nghe cả bài mẫu'], [Repeat, 'Đọc theo', 'Máy đọc từng câu, con đọc theo'],
                   [Target, 'Luyện từng câu', 'Đọc từng câu, cô chấm ngay câu đó'],
                   [Puzzle, 'Bài tập', 'Làm bài tập cô giao (nếu có)'], [Mic, 'Ghi âm & nộp', 'Đọc cả bài, nộp cho cô']] as const).map(([Icon, t, d], i) => (
                  <li key={t} className={`rounded-2xl bg-amber-50/70 p-3 text-center ${i === 4 ? 'col-span-2 sm:col-span-1' : ''}`}>
                    <span className="mx-auto mb-1.5 w-10 h-10 rounded-full bg-brand-green text-white flex items-center justify-center"><Icon size={20} /></span>
                    <p className="text-sm font-black text-slate-800">Bước {i + 1}. {t}</p>
                    <p className="text-[11px] text-slate-500 leading-snug">{d}</p>
                  </li>
                ))}
              </ol>
            </div>

            {loading ? (
              <p className="text-center text-slate-400 py-10">Đang tải bài...</p>
            ) : lessons.length === 0 ? (
              <div className="bg-white rounded-3xl shadow-xl border-4 border-blue-100 p-8 text-center text-slate-400">
                <BookOpen size={44} className="mx-auto mb-3 text-blue-200" />
                Cô chưa giao bài nào. Con quay lại sau nhé!
              </div>
            ) : (
              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {lessons.map(([id, a]) => {
                  const s = subs[id];
                  return (
                    <li key={id}>
                      <button onClick={() => setOpenId(id)}
                        className="w-full text-left bg-white rounded-3xl shadow-lg border-4 border-blue-100 hover:border-brand-green overflow-hidden transition-all">
                        {a.image && <img src={a.image} alt="" loading="lazy" onError={e => { e.currentTarget.style.display = 'none'; }} className="w-full aspect-[2/1] object-cover bg-slate-100" />}
                        <div className="p-4">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-black text-slate-800">{a.topic}</p>
                          <span className="shrink-0 text-[11px] font-black px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">{a.level}</span>
                        </div>
                        {a.kind === 'intonation' && <p className="mt-1 inline-block text-[11px] font-black px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">🎵 Bài luyện ngữ điệu</p>}
                        {a.note && <p className="text-xs text-slate-500 mt-1">{a.note}</p>}
                        <div className="mt-3 text-xs font-black">
                          {!s ? (
                            <span className="text-amber-700 flex items-center gap-1"><Mic size={13} /> Chưa làm</span>
                          ) : s.status === 'graded' && s.result ? (
                            <span className="text-blue-700 flex items-center gap-1"><CheckCircle2 size={13} />
                              {s.result.isSilent ? 'Cô chưa nghe được tiếng con, con nộp lại nhé' : `Cô đã chấm: ${s.result.score.toFixed(1)}/10`}</span>
                          ) : s.status === 'grading' ? (
                            <span className="text-blue-700 flex items-center gap-1"><RefreshCw size={13} className="animate-spin" /> Cô đang chấm bài...</span>
                          ) : (
                            <span className="text-sky-700 flex items-center gap-1"><Clock size={13} /> Đã nộp — chờ cô chấm</span>
                          )}
                        </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="text-center pt-4">
              <button onClick={onOpenStudio} className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-brand-green underline underline-offset-4">
                <Sparkles size={14} /> Luyện nói tự do với AI (cần API key riêng)
              </button>
            </div>
          </div>
        )}
      </main>
      <Footer counter={false} />
    </div>
  );
};

// ---------------- Làm 1 bài ----------------
const LessonRunner: React.FC<{
  session: StudentSession; aid: string; a: Assignment; sub?: Submission; callName: string; onBack: () => void;
}> = ({ session, aid, a, sub, callName, onBack }) => {
  // File nghe tổng của bài: tải MỘT lần, dùng chung cho Nghe cả bài / Đọc theo / Luyện từng câu / Phiếu nhận xét
  const loadAudio = useMemo(() => {
    if (!a.hasAudio) return undefined;
    let p: Promise<string | null> | null = null;
    return () => (p ||= fetchLessonAudio(session.code, aid).catch(() => { p = null; return null; }));
  }, [a.hasAudio, session.code, aid]);
  const audioKey = `${session.code}/${aid}`;
  // Các câu của bài (để luyện & nhận xét từng câu)
  const readItems = useMemo<SentenceItem[]>(
    () => (a.sentences?.length ? a.sentences : textToSentences(a.readingText || '')), [a.sentences, a.readingText]);
  const [practiceAt, setPracticeAt] = useState<number | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [captured, setCaptured] = useState<{ b64: string; dur: number } | null>(null);
  const [sending, setSending] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [redo, setRedo] = useState(false);
  const [exScore, setExScore] = useState<number | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [later, setLater] = useState(false);
  useEffect(() => { if (a.exercise) fetchMyExerciseScore(session, aid).then(setExScore); }, [aid, session.sid, !!a.exercise]);

  const onCaptured = useCallback((b64: string, dur: number) => setCaptured({ b64, dur }), []);
  const rec = useRecorder(a.readingText || '', a.level as EnglishLevel, setError, onCaptured);

  // Đếm giờ + tự dừng khi quá dài
  useEffect(() => {
    if (!rec.isRecording) { setElapsed(0); return; }
    const t0 = Date.now();
    const iv = setInterval(() => {
      const s = Math.floor((Date.now() - t0) / 1000);
      setElapsed(s);
      if (s >= MAX_SECONDS) rec.stopRecording();
    }, 250);
    return () => clearInterval(iv);
  }, [rec.isRecording]);

  useEffect(() => () => stopBrowserTTS(), []);

  const silent = rec.evaluation?.isSilent;

  // ---- Chấm ngay & TỰ THỬ LẠI: hết lượt/quá tải tạm thời thì máy con tự gửi lại, không bắt chờ cô ----
  const [retryNote, setRetryNote] = useState<string | null>(null);
  const subRef = React.useRef(sub);
  subRef.current = sub;
  const loopId = React.useRef(0);
  useEffect(() => () => { loopId.current++; }, []);
  const isGradedNow = () => { const s = subRef.current; return !!s && s.status === 'graded' && (s.gradedAt || 0) >= (s.submittedAt || 0); };

  const gradeLoop = async () => {
    const my = ++loopId.current;
    setWaiting(true); setLater(false); setRetryNote(null);
    const t0 = Date.now();
    for (let attempt = 0; my === loopId.current && Date.now() - t0 < 12 * 60_000; attempt++) {
      if (attempt > 0 && isGradedNow()) break; // lần đầu luôn gửi (bài vừa nộp có thể chưa kịp cập nhật)
      const r = await requestInstantGrade(session.code, aid, session.sid);
      if (my !== loopId.current) return;
      if (r.ok || isGradedNow()) break;
      if (!r.retryAfter) { setLater(true); break; } // chưa bật máy chấm / lỗi bài → chờ cô chấm
      const wait = Math.min(90, r.retryAfter + attempt * 10);
      for (let s = wait; s > 0 && my === loopId.current && !isGradedNow(); s--) {
        setRetryNote(r.inProgress ? null : `Máy chấm đang đông — tự chấm lại sau ${s} giây (con không cần nộp lại).`);
        await new Promise(res => setTimeout(res, 1000));
      }
    }
    if (my !== loopId.current) return;
    setRetryNote(null);
    setWaiting(false);
    if (!isGradedNow()) setLater(true);
  };

  // Con mở lại bài đã nộp mà chưa có điểm → tự nhờ máy chấm lại
  useEffect(() => {
    if (sub && sub.status !== 'graded' && !(sub.status === 'grading' && Date.now() - (sub.gradingAt || 0) < 125_000)) gradeLoop();
    // chỉ chạy khi mở bài
  }, []);

  const send = async () => {
    if (!captured) return;
    setSending(true); setError(null);
    try {
      await submitRecording(session, aid, a, captured.b64, captured.dur);
      setCaptured(null); setRedo(false);
    } catch (e: any) { setError(e.message || 'Chưa nộp được, con thử lại nhé.'); setSending(false); return; }
    setSending(false);
    // Nhờ máy chủ chấm ngay → điểm, đáp án và phiếu nhận xét hiện ra luôn
    gradeLoop();
  };

  const graded = sub?.status === 'graded' && sub.result;
  const serverGrading = sub?.status === 'grading' && Date.now() - (sub.gradingAt || 0) < 125_000;
  const showWait = !redo && ((waiting && !graded) || serverGrading);
  const showRecorder = !showWait && (!sub || redo || (graded && sub.result!.isSilent));

  // ---- 4 bước: Nghe → Đọc theo → (Bài tập) → Ghi âm & nộp ----
  type StepKey = 'listen' | 'shadow' | 'practice' | 'intonation' | 'intoListen' | 'intoShadow' | 'exercise' | 'record';
  const onlyInto = a.kind === 'intonation';
  const pats = a.patterns || [];
  const steps: { k: StepKey; t: string; Icon: React.FC<{ size?: number }> }[] = onlyInto ? [
    { k: 'intoListen', t: 'Nghe ngữ điệu', Icon: Headphones },
    { k: 'intoShadow', t: 'Đọc theo', Icon: Repeat },
    { k: 'practice', t: 'Luyện từng câu', Icon: Target },
    { k: 'record', t: 'Ghi âm & nộp', Icon: Mic },
  ] : [
    { k: 'listen', t: 'Nghe', Icon: Headphones },
    { k: 'shadow', t: 'Đọc theo', Icon: Repeat },
    { k: 'practice', t: 'Luyện từng câu', Icon: Target },
    ...(pats.length ? [{ k: 'intonation' as StepKey, t: 'Ngữ điệu', Icon: Music }] : []),
    ...(a.exercise ? [{ k: 'exercise' as StepKey, t: 'Bài tập', Icon: Puzzle }] : []),
    { k: 'record', t: 'Ghi âm & nộp', Icon: Mic },
  ];
  const [step, setStep] = useState(() => (sub ? steps.length - 1 : 0));
  const [visited, setVisited] = useState<Set<number>>(() => new Set([sub ? steps.length - 1 : 0]));
  const goStep = (i: number) => {
    stopBrowserTTS();
    setStep(i);
    setVisited(v => new Set(v).add(i));
    setTimeout(() => document.getElementById('lesson-steps')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
  };
  const cur = steps[step];
  const isDone = (k: StepKey, i: number) =>
    k === 'record' ? !!sub : k === 'exercise' ? exScore != null : visited.has(i) && i !== step;

  const GUIDE: Record<StepKey, { title: string; lines: string[] }> = {
    intoListen: {
      title: 'Nghe và xem ngữ điệu',
      lines: ['Bấm 🔊 ở từng câu để nghe. Nhìn mũi tên: ↗ lên giọng, ↘ xuống giọng, / ngắt nhẹ.', 'Bật "Phiên âm" để xem cách đọc, bật "Dịch tiếng Việt" nếu chưa hiểu nghĩa.', 'Nghe từng câu 2–3 lần, nhại lại nhỏ theo.'],
    },
    intoShadow: {
      title: 'Đọc theo đúng ngữ điệu',
      lines: ['Bấm ▶: máy đọc một câu rồi dừng lại.', 'Khi thấy "Đến lượt con", con đọc to câu đó, lên giọng ở ↗, xuống giọng ở ↘, ngắt ở /.', 'Câu khó thì chọn tốc độ Chậm, nghỉ Dài hoặc đọc mỗi câu 2 lần.'],
    },
    intonation: {
      title: 'Luyện ngữ điệu (phần cô soạn riêng)',
      lines: ['Phần "Nghe từng câu": bấm 🔊 để nghe, nhìn mũi tên ↗ lên giọng, ↘ xuống giọng, / ngắt nhẹ.', 'Phần "Đọc theo": máy đọc một câu, dừng lại cho con đọc theo đúng ngữ điệu.', 'Bật/tắt mũi tên, phiên âm, bản dịch bằng các nút gạt.'],
    },
    listen: {
      title: 'Nghe bài mẫu',
      lines: ['Bấm nút ▶ để nghe cả bài, mắt nhìn theo chữ sáng lên.', 'Nghe 1–2 lần. Câu nào khó, kéo thanh tua để nghe lại.', 'Bấm 🔊 ở từ vựng để nghe từng từ.'],
    },
    shadow: {
      title: 'Đọc theo (shadowing)',
      lines: ['Bấm ▶: máy đọc một câu rồi dừng lại.', 'Khi thấy "Đến lượt con", con đọc to câu đó theo đúng ngữ điệu: ↗ lên giọng, ↘ xuống giọng, / ngắt nhẹ.', 'Câu khó thì chọn tốc độ Chậm, nghỉ Dài, hoặc đọc mỗi câu 2 lần. Bấm ⏸ để tạm dừng bất cứ lúc nào.'],
    },
    practice: {
      title: 'Luyện từng câu — cô chấm ngay từng câu',
      lines: ['Bấm "Nghe mẫu" (hoặc "Nghe chậm") để nghe câu đang luyện.', 'Bấm nút đỏ 🎤, đọc to câu đó, rồi bấm ⏹. Cô chấm ngay: từ xanh là đúng, từ cam cần đọc rõ hơn, từ gạch là bỏ sót.', 'Câu chưa đạt (dưới 8 điểm): nghe mẫu và đọc lại đúng câu đó. Đạt rồi thì sang câu tiếp.', 'Bật "Chỉ luyện câu chưa đạt" để chỉ ôn những câu còn sai.'],
    },
    exercise: {
      title: 'Làm bài tập',
      lines: ['Đọc từng câu hỏi, chọn đáp án con cho là đúng.', 'Làm xong bấm nộp để xem điểm và lời giải thích.', 'Điểm bài tập tự gửi về cho cô.'],
    },
    record: {
      title: 'Ghi âm và nộp bài',
      lines: ['Bấm nút đỏ 🎤 rồi đọc to, rõ cả bài bên dưới.', 'Đọc xong bấm ⏹ Dừng.', 'Nghe lại bài của mình. Chưa hay thì bấm "Đọc lại".', 'Hài lòng rồi thì bấm "Nộp bài cho cô" — con sẽ nhận điểm và lời nhận xét.'],
    },
  };

  return (
    <div className="space-y-4">
      <button onClick={() => { stopBrowserTTS(); onBack(); }} className="flex items-center gap-1 text-sm font-bold text-slate-500 hover:text-brand-green">
        <ArrowLeft size={16} /> Danh sách bài
      </button>

      <div className="space-y-1">
        <p className="text-[11px] font-black text-blue-600 uppercase tracking-[0.2em]">Bài cô giao · {a.level}</p>
        <h2 className="text-xl sm:text-2xl font-black text-brand-green-dark">{a.topic}</h2>
        {a.note && <p className="text-sm text-slate-500">📌 {a.note}</p>}
      </div>

      {/* Thanh bước */}
      <ol id="lesson-steps" className="scroll-mt-24 grid gap-1.5 bg-white p-1.5 rounded-2xl shadow border border-blue-100"
        style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
        {steps.map(({ k, t, Icon }, i) => {
          const done = isDone(k, i);
          return (
            <li key={k}>
              <button onClick={() => goStep(i)}
                className={`w-full flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-2 px-1 rounded-xl font-black text-[11px] sm:text-sm transition-all ${
                  i === step ? 'bg-brand-green text-white shadow' : 'text-slate-600 hover:bg-slate-100'}`}>
                <span className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                  i === step ? 'bg-white/20' : done ? 'bg-blue-100 text-blue-700' : 'bg-slate-100'}`}>
                  {done && i !== step ? <Check size={15} /> : <Icon size={15} />}
                </span>
                <span className="leading-tight text-center">{i + 1}. {t}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {/* Hướng dẫn của bước */}
      <div className="rounded-2xl bg-amber-50 border-2 border-amber-100 px-4 py-3">
        <p className="text-sm font-black text-amber-800 flex items-center gap-1.5"><Lightbulb size={16} /> Bước {step + 1} — {GUIDE[cur.k].title}</p>
        <ol className="mt-1.5 space-y-1 text-sm text-slate-700 list-decimal pl-5">
          {GUIDE[cur.k].lines.map((l, i) => <li key={i}>{l}</li>)}
        </ol>
      </div>

      {cur.k === 'listen' && <LessonCard a={a} loadAudio={loadAudio} />}

      {cur.k === 'shadow' && <Shadowing text={a.readingText || ''} sentences={a.sentences} level={a.level} audioKey={audioKey} loadAudio={loadAudio} />}

      {cur.k === 'practice' && (
        <SentencePractice session={session} aid={aid} level={a.level}
          items={onlyInto ? pats : readItems} startAt={practiceAt}
          audioKey={onlyInto ? undefined : audioKey} loadAudio={onlyInto ? undefined : loadAudio} />
      )}

      {cur.k === 'intoListen' && <div className="bg-white rounded-[2rem] shadow-2xl border-4 border-emerald-100 p-4 sm:p-6"><IntonationView items={pats} level={a.level} /></div>}
      {cur.k === 'intoShadow' && <Shadowing text="" sentences={pats} level={a.level} />}
      {cur.k === 'intonation' && <IntonationStep items={pats} level={a.level} />}

      {cur.k === 'exercise' && a.exercise && (
        <ExerciseSection
          exerciseData={a.exercise}
          savedScore={exScore}
          onComplete={sc => { setExScore(sc); saveLessonResult(session, aid, { topic: a.topic, level: a.level, exerciseScore: sc }); }}
        />
      )}

      {cur.k === 'record' && (
        <div className="space-y-4">
          {showWait && <GradingWait callName={callName} note={retryNote} />}

          {/* Kết quả: điểm + đáp án + phiếu nhận xét */}
          {graded && !redo && !showWait && !sub!.result!.isSilent && (
            <div className="space-y-2">
              <GradeSheet session={session} a={a} result={sub!.result!} report={sub!.report || buildParentReport(sub!.result!, callName)} gradedAt={sub!.gradedAt} callName={callName}
                items={onlyInto ? pats : readItems} audioKey={onlyInto ? undefined : audioKey} loadAudio={onlyInto ? undefined : loadAudio}
                onPractice={i => { setPracticeAt(i); goStep(steps.findIndex(x => x.k === 'practice')); }} />
              <div className="text-center">
                <button onClick={() => { setRedo(true); setCaptured(null); }} className="text-xs font-bold text-slate-500 underline underline-offset-4">Con muốn đọc lại và nộp lại</button>
              </div>
            </div>
          )}

          {sub && sub.status !== 'graded' && !redo && !showWait && (
            <div className="bg-sky-50 border-2 border-sky-100 rounded-2xl p-4 text-sm font-bold text-sky-800 flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5"><Clock size={16} /> {later ? 'Con đã nộp bài. Máy chấm đang bận, cô sẽ chấm và gửi nhận xét sớm nhé!' : 'Con đã nộp bài. Cô sẽ chấm và gửi nhận xét sớm nhé!'}</span>
              <button onClick={() => { setRedo(true); setCaptured(null); }} className="text-xs underline underline-offset-4">Nộp lại</button>
            </div>
          )}

          {showRecorder && <ReadingSheet a={a} />}

          {/* Ghi âm & nộp */}
          {showRecorder && (
            <div className="bg-white rounded-3xl shadow-xl border-4 border-blue-100 p-5 space-y-4 text-center">
              {graded && sub!.result!.isSilent && !redo && (
                <p className="text-sm font-bold text-red-600">{sub!.result!.feedback || 'Cô chưa nghe được tiếng con trong bài trước. Con kiểm tra micro rồi đọc lại nhé!'}</p>
              )}
              {!rec.isRecording && !rec.isEvaluating && !captured && (
                <>
                  <button onClick={() => { stopBrowserTTS(); rec.startRecording(); }}
                    className="mx-auto w-24 h-24 rounded-full bg-gradient-to-br from-red-500 to-rose-600 text-white shadow-xl flex items-center justify-center hover:scale-105 transition-transform">
                    <Mic size={40} />
                  </button>
                  <p className="text-xs font-black text-rose-600 uppercase">① Bấm để bắt đầu đọc</p>
                </>
              )}
              {rec.isRecording && (
                <>
                  <div className="h-3 w-full max-w-xs mx-auto bg-slate-100 rounded-full overflow-hidden">
                    <div className="h-full bg-blue-500 transition-all" style={{ width: `${rec.audioLevel}%` }} />
                  </div>
                  <p className="text-2xl font-black text-slate-700 tabular-nums">{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}</p>
                  <button onClick={rec.stopRecording}
                    className="mx-auto w-24 h-24 rounded-full bg-slate-800 text-white shadow-xl flex items-center justify-center animate-pulse">
                    <Square size={36} />
                  </button>
                  <p className="text-xs font-black text-slate-600 uppercase">② Đọc xong thì bấm Dừng</p>
                </>
              )}
              {rec.isEvaluating && <p className="text-sm font-bold text-slate-500 flex items-center justify-center gap-2"><RefreshCw size={16} className="animate-spin" /> Đang xử lý...</p>}
              {!rec.isRecording && !rec.isEvaluating && silent && !captured && (
                <p className="text-sm font-bold text-red-600">{rec.evaluation?.feedback}</p>
              )}
              {captured && (
                <div className="space-y-3">
                  <p className="text-sm font-black text-slate-600">③ Con nghe lại bài đọc của mình:</p>
                  {rec.recordedAudioUrl && <audio src={rec.recordedAudioUrl} controls className="mx-auto w-full max-w-md" />}
                  <div className="flex flex-wrap justify-center gap-2">
                    <button onClick={send} disabled={sending}
                      className="flex items-center gap-2 px-6 py-3 rounded-2xl bg-gradient-to-r from-blue-500 to-brand-green text-white font-black shadow-lg disabled:opacity-60">
                      {sending ? <RefreshCw size={18} className="animate-spin" /> : <Send size={18} />} {sending ? 'Đang gửi cho cô...' : '④ Nộp bài cho cô'}
                    </button>
                    <button onClick={() => { setCaptured(null); rec.clearRecordedAudio(); }} disabled={sending}
                      className="px-5 py-3 rounded-2xl bg-slate-100 text-slate-700 font-black">Đọc lại</button>
                  </div>
                </div>
              )}
              {error && <p role="alert" className="text-sm font-bold text-red-600">{error}</p>}
            </div>
          )}
        </div>
      )}

      {/* Chuyển bước */}
      <div className="flex items-center justify-between gap-2 pt-2">
        {step > 0 ? (
          <button onClick={() => goStep(step - 1)} className="flex items-center gap-1.5 px-4 py-3 rounded-2xl bg-white border-2 border-slate-200 text-slate-600 font-black text-sm">
            <ArrowLeft size={16} /> Bước {step}
          </button>
        ) : <span />}
        {step < steps.length - 1 && (
          <button onClick={() => goStep(step + 1)} className="flex items-center gap-1.5 px-5 py-3 rounded-2xl bg-brand-green text-white font-black text-sm shadow-lg hover:brightness-110">
            Sang bước {step + 2}: {steps[step + 1].t} <ArrowRight size={16} />
          </button>
        )}
      </div>
    </div>
  );
};

/** Bài con cần đọc khi ghi âm (có mũi tên ngữ điệu nếu cô soạn từng câu) */
/** Bước luyện ngữ điệu trong bài đọc: nghe từng câu / đọc theo */
const IntonationStep: React.FC<{ items: SentenceItem[]; level: string }> = ({ items, level }) => {
  const [tab, setTab] = useState<'listen' | 'shadow'>('listen');
  return (
    <div className="space-y-3">
      <div className="flex gap-1.5 bg-white p-1.5 rounded-2xl shadow border border-emerald-100">
        {([['listen', '🔊 Nghe từng câu'], ['shadow', '🔁 Đọc theo']] as const).map(([k, l]) => (
          <button key={k} onClick={() => { stopBrowserTTS(); setTab(k); }}
            className={`flex-1 py-2.5 rounded-xl text-sm font-black ${tab === k ? 'bg-emerald-600 text-white shadow' : 'text-slate-600 hover:bg-slate-100'}`}>{l}</button>
        ))}
      </div>
      {tab === 'listen'
        ? <div className="bg-white rounded-[2rem] shadow-2xl border-4 border-emerald-100 p-4 sm:p-6"><IntonationView items={items} level={level} /></div>
        : <Shadowing text="" sentences={items} level={level} />}
    </div>
  );
};

const ReadingSheet: React.FC<{ a: Assignment }> = ({ a }) => {
  const [opts, setOpts] = useShowOpts();
  const lines = a.kind === 'intonation' ? a.patterns : a.sentences;
  return (
    <div className="bg-white rounded-3xl shadow-xl border-4 border-blue-100 p-5 space-y-3">
      <p className="text-xs font-black text-blue-700 uppercase tracking-wider">📖 Bài con cần đọc to</p>
      {lines?.length ? (
        <>
          <ShowOptsBar opts={opts} setOpts={setOpts} hasIpa={false} hasVi={false} />
          <ol className="space-y-1.5">
            {lines.map((x, i) => (
              <li key={i} className="text-lg sm:text-xl font-semibold text-slate-800 leading-snug">
                {x.role && <b className="text-amber-700 mr-1">{x.role}:</b>}<MarkedText text={x.en} arrows={opts.arrows} />
              </li>
            ))}
          </ol>
        </>
      ) : (
        <p className="text-xl sm:text-2xl leading-relaxed font-semibold text-slate-800 whitespace-pre-wrap">{a.readingText}</p>
      )}
    </div>
  );
};
