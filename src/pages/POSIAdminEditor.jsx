import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '@clerk/clerk-react';
import { useIsAdmin } from '../hooks/useIsAdmin.js';
import {
  ChevronLeft, Plus, Trash2, Copy, GripVertical,
  Eye, Save, Shield, ChevronUp, ChevronDown, Loader,
} from 'lucide-react';


const TYPE_LABELS = { radio: 'בחירה אחת', checkbox: 'בחירה מרובה', text: 'תשובה חופשית' };

function newQuestion() {
  return {
    _id: Math.random().toString(36).slice(2),
    question_type: 'radio',
    question_text: '',
    options: [{ id: 'a', text: '' }, { id: 'b', text: '' }],
    required: true,
  };
}

export default function POSIAdminEditor() {
  const { moduleKey } = useParams();
  const navigate      = useNavigate();
  const isAdmin       = useIsAdmin();
  const { getToken }  = useAuth();

  const [title, setTitle]         = useState('הוכחת יישום');
  const [description, setDesc]    = useState('');
  const [published, setPublished] = useState(false);
  const [questions, setQuestions] = useState([newQuestion()]);
  const [loading, setLoading]     = useState(true);
  const [saving, setSaving]       = useState(false);
  const [saved, setSaved]         = useState(false);
  const [moduleTitle, setModuleTitle] = useState('');

  useEffect(() => {
    if (!isAdmin) return;
    load();
  }, [moduleKey, isAdmin]);

  async function load() {
    setLoading(true);
    const token = await getToken().catch(() => null);
    const authHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
    const [qRes, modRes] = await Promise.all([
      fetch(`/api/posi/admin/questionnaire/${moduleKey}`, { headers: authHeaders }),
      fetch(`/api/posi/admin/questionnaire/${moduleKey}`, { headers: authHeaders }),
    ]);
    const data = await qRes.json();
    setLoading(false);

    if (data.questionnaire) {
      setTitle(data.questionnaire.title || 'הוכחת יישום');
      setDesc(data.questionnaire.description || '');
      setPublished(data.questionnaire.published || false);
      if (data.questions?.length > 0) {
        setQuestions(data.questions.map(q => ({ ...q, _id: q.id || Math.random().toString(36).slice(2) })));
      }
    }
  }

  async function save(pub) {
    setSaving(true);
    const token = await getToken().catch(() => null);
    const res = await fetch(`/api/posi/admin/questionnaire/${moduleKey}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        title, description,
        published: pub ?? published,
        questions: questions.map(q => ({
          question_type: q.question_type,
          question_text: q.question_text,
          options: ['radio','checkbox'].includes(q.question_type) ? q.options : null,
          required: q.required !== false,
        })),
      }),
    });
    setSaving(false);
    if (res.ok) {
      if (pub !== undefined) setPublished(pub);
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    }
  }

  function addQuestion() {
    setQuestions(prev => [...prev, newQuestion()]);
  }

  function removeQuestion(idx) {
    setQuestions(prev => prev.filter((_, i) => i !== idx));
  }

  function duplicateQuestion(idx) {
    const q = { ...questions[idx], _id: Math.random().toString(36).slice(2) };
    setQuestions(prev => [...prev.slice(0, idx + 1), q, ...prev.slice(idx + 1)]);
  }

  function moveQuestion(idx, dir) {
    const arr = [...questions];
    const to = idx + dir;
    if (to < 0 || to >= arr.length) return;
    [arr[idx], arr[to]] = [arr[to], arr[idx]];
    setQuestions(arr);
  }

  function updateQuestion(idx, patch) {
    setQuestions(prev => prev.map((q, i) => i === idx ? { ...q, ...patch } : q));
  }

  function addOption(qIdx) {
    const q = questions[qIdx];
    const nextId = String.fromCharCode(97 + (q.options?.length || 0));
    updateQuestion(qIdx, { options: [...(q.options || []), { id: nextId + Date.now(), text: '' }] });
  }

  function updateOption(qIdx, oIdx, text) {
    const opts = [...(questions[qIdx].options || [])];
    opts[oIdx] = { ...opts[oIdx], text };
    updateQuestion(qIdx, { options: opts });
  }

  function toggleCorrect(qIdx, oIdx) {
    const q = questions[qIdx];
    const opts = (q.options || []).map((o, i) => {
      if (q.question_type === 'radio') return { ...o, correct: i === oIdx };
      return i === oIdx ? { ...o, correct: !o.correct } : o;
    });
    updateQuestion(qIdx, { options: opts });
  }

  function removeOption(qIdx, oIdx) {
    const opts = questions[qIdx].options.filter((_, i) => i !== oIdx);
    updateQuestion(qIdx, { options: opts });
  }

  if (!isAdmin) return null;

  if (loading) return (
    <div className="flex items-center justify-center h-64">
      <Loader size={22} className="animate-spin" style={{ color: 'rgba(255,255,255,0.3)' }} />
    </div>
  );

  return (
    <div dir="rtl" style={{ maxWidth: 760, margin: '0 auto', padding: '32px 20px 100px' }}>
      {/* Back */}
      <button onClick={() => navigate(`/training/${moduleKey}`)}
        style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: 'rgba(255,255,255,0.4)', background: 'none', border: 'none', cursor: 'pointer', padding: '0 0 20px' }}>
        <ChevronLeft size={16} /> חזרה לשלב
      </button>

      {/* Header */}
      <div style={{ marginBottom: 28, display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div className="flex items-center gap-2">
          <Shield size={20} style={{ color: 'var(--yellow)' }} />
          <h1 style={{ fontSize: 20, fontWeight: 800, color: 'white', margin: 0 }}>
            עריכת שאלון POSI — {moduleKey}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          {saved && <span style={{ fontSize: 13, color: 'var(--st-good)' }}>✓ נשמר</span>}
          <StatusBadge published={published} />
          <button onClick={() => save()} disabled={saving}
            style={{ padding: '8px 16px', borderRadius: 8, background: 'rgba(255,255,255,0.08)', color: 'white', border: '1px solid rgba(255,255,255,0.15)', cursor: 'pointer', fontSize: 13, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
            {saving ? <Loader size={13} className="animate-spin" /> : <Save size={13} />}
            שמור טיוטה
          </button>
          <button onClick={() => save(true)} disabled={saving}
            style={{ padding: '8px 16px', borderRadius: 8, background: 'var(--yellow)', color: 'var(--navy)', border: 'none', cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>
            פרסם
          </button>
        </div>
      </div>

      {/* Meta */}
      <div style={{ background: 'rgb(var(--bg-surface))', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 8, padding: 20, marginBottom: 20 }}>
        <div style={{ marginBottom: 14 }}>
          <label style={{ fontSize: 12, color: 'rgba(255,255,255,0.4)', display: 'block', marginBottom: 6 }}>כותרת השאלון</label>
          <input value={title} onChange={e => setTitle(e.target.value)} dir="rtl"
            style={{ width: '100%', boxSizing: 'border-box', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 8, padding: '10px 12px', fontSize: 15, color: 'white', outline: 'none', fontFamily: 'inherit' }} />
        </div>
        <div>
          <label style={{ fontSize: 12, color: 'rgba(255,255,255,0.4)', display: 'block', marginBottom: 6 }}>תיאור קצר (אופציונלי)</label>
          <textarea value={description} onChange={e => setDesc(e.target.value)} dir="rtl" rows={2}
            style={{ width: '100%', boxSizing: 'border-box', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 8, padding: '10px 12px', fontSize: 14, color: 'rgba(255,255,255,0.8)', outline: 'none', fontFamily: 'inherit', resize: 'vertical' }} />
        </div>
      </div>

      {/* Questions */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {questions.map((q, idx) => (
          <QuestionEditor
            key={q._id || idx}
            question={q}
            index={idx}
            total={questions.length}
            onUpdate={patch => updateQuestion(idx, patch)}
            onRemove={() => removeQuestion(idx)}
            onDuplicate={() => duplicateQuestion(idx)}
            onMoveUp={() => moveQuestion(idx, -1)}
            onMoveDown={() => moveQuestion(idx, 1)}
            onAddOption={() => addOption(idx)}
            onUpdateOption={(oIdx, text) => updateOption(idx, oIdx, text)}
            onToggleCorrect={oIdx => toggleCorrect(idx, oIdx)}
            onRemoveOption={oIdx => removeOption(idx, oIdx)}
          />
        ))}
      </div>

      <button onClick={addQuestion}
        style={{ marginTop: 16, width: '100%', padding: '12px', borderRadius: 10, background: 'rgba(255,255,255,0.04)', border: '1px dashed rgba(255,255,255,0.15)', color: 'rgba(255,255,255,0.5)', cursor: 'pointer', fontSize: 14, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        <Plus size={15} /> הוסף שאלה
      </button>
    </div>
  );
}

function StatusBadge({ published }) {
  return (
    <span style={{
      padding: '4px 10px', borderRadius: 8, fontSize: 11, fontWeight: 700,
      background: published ? 'rgba(99,204,89,0.12)' : 'rgba(255,255,255,0.08)',
      color: published ? 'var(--st-good)' : 'rgba(255,255,255,0.4)',
      border: `1px solid ${published ? 'rgba(99,204,89,0.3)' : 'rgba(255,255,255,0.1)'}`,
    }}>
      {published ? 'פורסם' : 'טיוטה'}
    </span>
  );
}

function QuestionEditor({ question, index, total, onUpdate, onRemove, onDuplicate, onMoveUp, onMoveDown, onAddOption, onUpdateOption, onToggleCorrect, onRemoveOption }) {
  return (
    <div style={{ background: 'rgb(var(--bg-surface))', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 8, padding: 18 }}>
      {/* Question header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: 'rgba(255,255,255,0.3)', minWidth: 20 }}>{index + 1}</span>

        {/* Type selector */}
        <select value={question.question_type}
          onChange={e => {
            const t = e.target.value;
            const opts = ['radio','checkbox'].includes(t) && !question.options?.length
              ? [{ id: 'a', text: '' }, { id: 'b', text: '' }]
              : question.options;
            onUpdate({ question_type: t, options: opts });
          }}
          style={{ flex: 'none', background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 6, padding: '4px 8px', fontSize: 12, color: 'rgba(255,255,255,0.7)', cursor: 'pointer' }}>
          {Object.entries(TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>

        {/* Required toggle */}
        <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'rgba(255,255,255,0.4)', cursor: 'pointer', marginRight: 'auto' }}>
          <input type="checkbox" checked={question.required !== false} onChange={e => onUpdate({ required: e.target.checked })} />
          חובה
        </label>

        {/* Actions */}
        <button onClick={onMoveUp} disabled={index === 0} style={iconBtn}><ChevronUp size={13} /></button>
        <button onClick={onMoveDown} disabled={index === total - 1} style={iconBtn}><ChevronDown size={13} /></button>
        <button onClick={onDuplicate} style={iconBtn}><Copy size={13} /></button>
        <button onClick={onRemove} style={{ ...iconBtn, color: 'var(--st-bad)' }}><Trash2 size={13} /></button>
      </div>

      {/* Question text */}
      <input
        value={question.question_text}
        onChange={e => onUpdate({ question_text: e.target.value })}
        placeholder="טקסט השאלה..."
        dir="rtl"
        style={{ width: '100%', boxSizing: 'border-box', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, padding: '9px 12px', fontSize: 14, color: 'white', outline: 'none', fontFamily: 'inherit', marginBottom: 12 }}
      />

      {/* Options */}
      {['radio','checkbox'].includes(question.question_type) && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {(question.options || []).map((opt, oIdx) => (
            <div key={opt.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button onClick={() => onToggleCorrect(oIdx)} title="סמן כנכון"
                style={{ width: 18, height: 18, borderRadius: question.question_type === 'radio' ? '50%' : 4, flexShrink: 0, background: opt.correct ? 'var(--st-good)' : 'transparent', border: `2px solid ${opt.correct ? 'var(--st-good)' : 'rgba(255,255,255,0.2)'}`, cursor: 'pointer', padding: 0 }} />
              <input value={opt.text} onChange={e => onUpdateOption(oIdx, e.target.value)}
                placeholder={`אפשרות ${oIdx + 1}`} dir="rtl"
                style={{ flex: 1, background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 6, padding: '7px 10px', fontSize: 13, color: 'rgba(255,255,255,0.8)', outline: 'none', fontFamily: 'inherit' }} />
              {(question.options?.length || 0) > 1 && (
                <button onClick={() => onRemoveOption(oIdx)} style={{ ...iconBtn, color: 'var(--st-bad)', opacity: 0.6 }}><Trash2 size={12} /></button>
              )}
            </div>
          ))}
          <button onClick={onAddOption}
            style={{ alignSelf: 'flex-start', fontSize: 12, color: 'rgba(255,255,255,0.4)', background: 'none', border: 'none', cursor: 'pointer', padding: '4px 0', display: 'flex', alignItems: 'center', gap: 4 }}>
            <Plus size={12} /> הוסף אפשרות
          </button>
          <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.25)', margin: 0 }}>לחץ על העיגול/ריבוע הירוק לסמן תשובה נכונה</p>
        </div>
      )}
    </div>
  );
}

const iconBtn = {
  width: 26, height: 26, borderRadius: 6, background: 'rgba(255,255,255,0.05)',
  border: '1px solid rgba(255,255,255,0.08)', color: 'rgba(255,255,255,0.4)',
  cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0,
  flexShrink: 0,
};
