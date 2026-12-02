import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useUser, useAuth } from '@clerk/clerk-react';
import { useIsAdmin } from '../hooks/useIsAdmin.js';
import { ChevronLeft, Shield, CheckCircle2, Clock, AlertTriangle, Loader, Save, Pencil } from 'lucide-react';

export default function POSIQuestionnaire() {
  const { moduleKey } = useParams();
  const navigate      = useNavigate();
  const { user }      = useUser();
  const { getToken }  = useAuth();
  const isAdmin       = useIsAdmin();

  const [questionnaire, setQuestionnaire] = useState(null);
  const [questions, setQuestions]         = useState([]);
  const [answers, setAnswers]             = useState({});
  const [submission, setSubmission]       = useState(null);
  const [loading, setLoading]             = useState(true);
  const [loadError, setLoadError]         = useState(false);
  const [saving, setSaving]               = useState(false);
  const [submitting, setSubmitting]       = useState(false);
  const [submitted, setSubmitted]         = useState(false);
  const [errors, setErrors]               = useState({});
  const [saveMsg, setSaveMsg]             = useState('');
  const saveTimer = useRef(null);

  useEffect(() => {
    if (!user?.id) return;
    load();
  }, [moduleKey, user?.id]);

  async function load() {
    setLoading(true);
    setLoadError(false);
    try {
      const token = await getToken().catch(() => null);
      const authH = token ? { Authorization: `Bearer ${token}` } : {};
      const [qRes, subRes] = await Promise.all([
        fetch(`/api/posi/questionnaire/${moduleKey}`, { headers: authH }),
        fetch(`/api/posi/my/submission/${moduleKey}`, { headers: authH }),
      ]);
      if (!qRes.ok) { setLoadError(true); return; }
      const qData   = await qRes.json();
      const subData = await subRes.json();
      setQuestionnaire(qData.questionnaire);
      setQuestions(qData.questions || []);
      setSubmission(subData.submission);
      if (subData.submission?.answers) setAnswers(subData.submission.answers);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }

  // Auto-save draft with debounce
  const saveDraft = useCallback(async (currentAnswers) => {
    if (!user?.id || !questionnaire) return;
    if (submission?.status === 'submitted' || submission?.status === 'approved') return;
    setSaving(true);
    const token = await getToken().catch(() => null);
    await fetch(`/api/posi/my/submission/${moduleKey}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ answers: currentAnswers, questionnaire_id: questionnaire.id }),
    });
    setSaving(false);
    setSaveMsg('נשמר');
    setTimeout(() => setSaveMsg(''), 2000);
  }, [user?.id, questionnaire, submission?.status, moduleKey]);

  function handleAnswer(qId, value) {
    if (submission?.status === 'submitted' || submission?.status === 'approved') return;
    const next = { ...answers, [qId]: value };
    setAnswers(next);
    setErrors(e => ({ ...e, [qId]: null }));
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => saveDraft(next), 1200);
  }

  function handleCheckbox(qId, optId, checked) {
    const current = Array.isArray(answers[qId]) ? answers[qId] : [];
    const next = checked ? [...current, optId] : current.filter(x => x !== optId);
    handleAnswer(qId, next);
  }

  async function handleSubmit() {
    // Validate required questions
    const errs = {};
    for (const q of questions) {
      if (!q.required) continue;
      const a = answers[q.id];
      if (q.question_type === 'text' && (!a || !String(a).trim())) errs[q.id] = 'שדה חובה';
      if (q.question_type === 'radio' && !a) errs[q.id] = 'יש לבחור תשובה';
      if (q.question_type === 'checkbox' && (!a || a.length === 0)) errs[q.id] = 'יש לבחור לפחות אפשרות אחת';
    }
    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      document.querySelector('.posi-error-first')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    setSubmitting(true);
    const token = await getToken().catch(() => null);
    const res = await fetch(`/api/posi/my/submission/${moduleKey}/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ answers, questionnaire_id: questionnaire?.id }),
    });
    setSubmitting(false);
    if (res.ok) {
      setSubmitted(true);
      setSubmission(prev => ({ ...prev, status: 'submitted' }));
    }
  }

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <Loader size={22} className="animate-spin" style={{ color: 'rgba(255,255,255,0.3)' }} />
    </div>
  );

  if (loadError) return (
    <div className="flex flex-col items-center justify-center h-64 gap-3">
      <AlertTriangle size={32} style={{ color: '#f97316' }} />
      <p style={{ color: 'rgba(255,255,255,0.6)', fontSize: 15 }}>שגיאה בטעינת השאלון</p>
      <button onClick={load} style={{ fontSize: 13, color: 'var(--accent)', textDecoration: 'underline', background: 'none', border: 'none', cursor: 'pointer' }}>נסה שוב</button>
    </div>
  );

  if (!questionnaire) return (
    <div className="flex flex-col items-center justify-center h-64 gap-3">
      <Shield size={32} style={{ color: 'rgba(255,255,255,0.2)' }} />
      <p style={{ color: 'rgba(255,255,255,0.4)', fontSize: 15 }}>השאלון עדיין לא פורסם לשלב זה</p>
      <BackBtn moduleKey={moduleKey} navigate={navigate} />
    </div>
  );

  const isReadOnly = submission?.status === 'submitted' || submission?.status === 'approved';
  const isRejected = submission?.status === 'rejected';

  if (submitted || (submission?.status === 'submitted' && !isRejected)) {
    return <SuccessScreen moduleKey={moduleKey} navigate={navigate} />;
  }

  return (
    <div dir="rtl" style={{ maxWidth: 680, margin: '0 auto', padding: '32px 20px 80px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <BackBtn moduleKey={moduleKey} navigate={navigate} />
        {isAdmin && (
          <button onClick={() => navigate(`/training/${moduleKey}/posi-editor`)}
            style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 8, background: 'rgba(253,211,36,0.1)', border: '1px solid rgba(253,211,36,0.25)', color: 'var(--yellow)', cursor: 'pointer', fontSize: 13, fontWeight: 600, marginBottom: 20 }}>
            <Pencil size={13} /> ערוך שאלון
          </button>
        )}
      </div>

      {/* Header */}
      <div style={{ marginBottom: 32 }}>
        <div className="flex items-center gap-2 mb-2">
          <Shield size={22} style={{ color: 'var(--yellow)' }} />
          <h1 style={{ fontSize: 24, fontWeight: 800, color: 'white', margin: 0 }}>
            {questionnaire.title}
          </h1>
        </div>
        {questionnaire.description && (
          <p style={{ fontSize: 14, color: 'rgba(255,255,255,0.55)', margin: 0, lineHeight: 1.7, whiteSpace: 'pre-line' }}>
            {questionnaire.description}
          </p>
        )}

        {/* Rejection feedback */}
        {isRejected && submission?.feedback && (
          <div style={{ marginTop: 16, padding: '14px 16px', borderRadius: 10, background: 'rgba(239,79,64,0.1)', border: '1px solid rgba(239,79,64,0.3)' }}>
            <div className="flex items-center gap-2 mb-1">
              <AlertTriangle size={14} style={{ color: 'var(--st-bad)' }} />
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--st-bad)' }}>הוחזר לתיקון</span>
            </div>
            <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.65)', margin: 0, lineHeight: 1.5 }}>
              {submission.feedback}
            </p>
          </div>
        )}
      </div>

      {/* Questions */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {questions.map((q, i) => (
          <QuestionCard
            key={q.id}
            question={q}
            index={i}
            answer={answers[q.id]}
            error={errors[q.id]}
            readOnly={isReadOnly}
            onAnswer={(val) => handleAnswer(q.id, val)}
            onCheckbox={(optId, checked) => handleCheckbox(q.id, optId, checked)}
          />
        ))}
      </div>

      {/* Footer */}
      {!isReadOnly && (
        <div style={{ marginTop: 32, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div className="flex items-center gap-2">
            {saving && <Loader size={13} className="animate-spin" style={{ color: 'rgba(255,255,255,0.3)' }} />}
            {saveMsg && <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.35)' }}>{saveMsg}</span>}
          </div>
          <button
            onClick={handleSubmit}
            disabled={submitting}
            style={{
              padding: '12px 28px', borderRadius: 10, fontWeight: 700, fontSize: 15,
              background: 'var(--yellow)', color: '#1a1200', border: 'none', cursor: submitting ? 'not-allowed' : 'pointer',
              opacity: submitting ? 0.7 : 1, display: 'flex', alignItems: 'center', gap: 8,
            }}>
            {submitting ? <Loader size={15} className="animate-spin" /> : <Shield size={15} />}
            הגש שאלון לאישור
          </button>
        </div>
      )}
    </div>
  );
}

function QuestionCard({ question, index, answer, error, readOnly, onAnswer, onCheckbox }) {
  return (
    <div
      className={error ? 'posi-error-first' : ''}
      style={{
        padding: '20px 20px', borderRadius: 8,
        background: 'rgb(var(--bg-surface))',
        border: `1px solid ${error ? 'rgba(239,79,64,0.5)' : 'rgba(255,255,255,0.08)'}`,
      }}>
      <p style={{ fontSize: 15, fontWeight: 700, color: 'white', margin: '0 0 16px', lineHeight: 1.5 }}>
        <span style={{ color: 'rgba(255,255,255,0.3)', marginLeft: 6 }}>{index + 1}.</span>
        {question.question_text}
        {question.required && <span style={{ color: 'var(--yellow)', marginRight: 4, fontSize: 12 }}>*</span>}
      </p>

      {question.question_type === 'radio' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {(question.options || []).map(opt => (
            <label key={opt.id} style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: readOnly ? 'default' : 'pointer' }}>
              <div style={{
                width: 18, height: 18, borderRadius: '50%', flexShrink: 0,
                border: `2px solid ${answer === opt.id ? 'var(--yellow)' : 'rgba(255,255,255,0.25)'}`,
                background: answer === opt.id ? 'var(--yellow)' : 'transparent',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                {answer === opt.id && <div style={{ width: 7, height: 7, borderRadius: '50%', background: '#1a1200' }} />}
              </div>
              <input type="radio" name={question.id} value={opt.id} checked={answer === opt.id}
                onChange={() => !readOnly && onAnswer(opt.id)} style={{ display: 'none' }} />
              <span style={{ fontSize: 14, color: answer === opt.id ? 'white' : 'rgba(255,255,255,0.7)' }}>
                {opt.text}
              </span>
            </label>
          ))}
        </div>
      )}

      {question.question_type === 'checkbox' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {(question.options || []).map(opt => {
            const checked = Array.isArray(answer) && answer.includes(opt.id);
            return (
              <label key={opt.id} style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: readOnly ? 'default' : 'pointer' }}>
                <div style={{
                  width: 18, height: 18, borderRadius: 5, flexShrink: 0,
                  border: `2px solid ${checked ? 'var(--yellow)' : 'rgba(255,255,255,0.25)'}`,
                  background: checked ? 'var(--yellow)' : 'transparent',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                  {checked && <CheckCircle2 size={11} style={{ color: '#1a1200' }} />}
                </div>
                <input type="checkbox" checked={checked}
                  onChange={e => !readOnly && onCheckbox(opt.id, e.target.checked)} style={{ display: 'none' }} />
                <span style={{ fontSize: 14, color: checked ? 'white' : 'rgba(255,255,255,0.7)' }}>
                  {opt.text}
                </span>
              </label>
            );
          })}
        </div>
      )}

      {question.question_type === 'text' && (
        <textarea
          value={answer || ''}
          onChange={e => {
            if (readOnly) return;
            onAnswer(e.target.value);
            e.target.style.height = 'auto';
            e.target.style.height = Math.min(e.target.scrollHeight, 140) + 'px';
          }}
          onFocus={e => {
            e.target.style.height = 'auto';
            e.target.style.height = Math.min(e.target.scrollHeight, 140) + 'px';
          }}
          readOnly={readOnly}
          placeholder="כתוב את התשובה שלך..."
          rows={1}
          style={{
            width: '100%', boxSizing: 'border-box',
            background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.12)',
            borderRadius: 8, padding: '10px 12px', fontSize: 14,
            color: 'rgba(255,255,255,0.85)', resize: 'none', outline: 'none',
            fontFamily: 'inherit', lineHeight: 1.6, direction: 'rtl',
            minHeight: 44, maxHeight: 140, overflow: 'auto',
          }}
        />
      )}

      {error && (
        <p style={{ fontSize: 12, color: 'var(--st-bad)', margin: '8px 0 0' }}>{error}</p>
      )}
    </div>
  );
}

function SuccessScreen({ moduleKey, navigate }) {
  return (
    <div dir="rtl" style={{ maxWidth: 560, margin: '80px auto', textAlign: 'center', padding: '0 20px' }}>
      <div style={{ width: 72, height: 72, borderRadius: '50%', background: 'rgba(253,211,36,0.15)', border: '2px solid rgba(253,211,36,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 24px' }}>
        <Clock size={32} style={{ color: 'var(--yellow)' }} />
      </div>
      <h2 style={{ fontSize: 22, fontWeight: 800, color: 'white', marginBottom: 12 }}>
        השאלון נשלח בהצלחה!
      </h2>
      <p style={{ fontSize: 15, color: 'rgba(255,255,255,0.55)', lineHeight: 1.7, marginBottom: 32 }}>
        עכשיו הוא ממתין לבדיקה. ברגע שאאשר אותו, השלב הבא ייפתח לך אוטומטית.
      </p>
      <button onClick={() => navigate(`/training/${moduleKey}`)}
        style={{ padding: '11px 24px', borderRadius: 10, background: 'rgba(255,255,255,0.08)', color: 'white', border: '1px solid rgba(255,255,255,0.15)', cursor: 'pointer', fontSize: 14, fontWeight: 600 }}>
        חזרה לשלב
      </button>
    </div>
  );
}

function BackBtn({ moduleKey, navigate }) {
  return (
    <button onClick={() => navigate(`/training/${moduleKey}`)}
      style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'rgba(255,255,255,0.4)', background: 'none', border: 'none', cursor: 'pointer', padding: '0 0 20px', marginRight: -4 }}>
      <ChevronLeft size={16} />
      חזרה לשלב
    </button>
  );
}
