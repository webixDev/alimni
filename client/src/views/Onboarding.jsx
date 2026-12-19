import React, { useState } from 'react';
import { api } from '../api.js';
import { Logo } from '../App.jsx';
import { tenantUrl, shadesFrom, contrastWithWhite } from '../tenant.js';

const PRESETS = ['#189161', '#1d4ed8', '#7c3aed', '#be123c', '#b45309', '#18160f'];
const EMOJIS = ['📘', '🧪', '📐', '🧠', '🎓', '✏️', '🔬', '📚'];

export default function Onboarding({ teacher, onDone }) {
  const [form, setForm] = useState({
    platformName: '',
    slug: '',
    tagline: '',
    brandColor: PRESETS[0],
    logoEmoji: EMOJIS[0],
    coverUrl: '',
    coverHeight: 220,
    coverPosition: 'center'
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [slugTouched, setSlugTouched] = useState(false);

  // cover: resized in the browser so a phone photo does not travel at full size
  const pickCover = (file) => {
    if (!file) return;
    const img = new Image();
    const reader = new FileReader();
    reader.onload = () => { img.src = String(reader.result); };
    img.onload = () => {
      const maxW = 1600;
      const scale = Math.min(1, maxW / img.width);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      setForm((f) => ({ ...f, coverUrl: canvas.toDataURL('image/jpeg', 0.82) }));
    };
    reader.readAsDataURL(file);
  };

  const suggestSlug = (value) => {
    const base = String(value || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-');
    return base || `teacher-${Math.random().toString(36).slice(2, 6)}`;
  };

  const set = (key) => (e) => {
    const value = e.target.value;
    setForm((f) => {
      const next = { ...f, [key]: value };
      if (key === 'platformName' && !slugTouched) next.slug = suggestSlug(value);
      return next;
    });
  };

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const { teacher: updated } = await api.onboarding({
        platformName: form.platformName,
        slug: form.slug,
        tagline: form.tagline,
        brandColor: form.brandColor,
        logoEmoji: form.logoEmoji,
        coverUrl: form.coverUrl || undefined,
        coverSettings: { height: form.coverHeight, position: form.coverPosition }
      });
      onDone(updated);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="onboarding">
      <form className="onboarding__card" onSubmit={submit}>
        <Logo />
        <h1>اعمل منصتك</h1>
        <p className="muted">اسم المنصة واللون والرابط — ده اللي طلبتك هيشوفوه.</p>

        <label className="field">
          <span>اسم المنصة</span>
          <input value={form.platformName} onChange={set('platformName')} placeholder="مثال: أكاديمية النور" required />
        </label>

        <label className="field">
          <span>رابط المنصة</span>
          <div className="slug-row">
            <input
              value={form.slug}
              onChange={(e) => { setSlugTouched(true); setForm((f) => ({ ...f, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') })); }}
              placeholder="elnour"
              dir="ltr"
              required
            />
            <span className="slug-suffix" dir="ltr">.{'alimni.webix-tech.com'}</span>
          </div>
          <small className="muted">حروف إنجليزي وأرقام وشرطة، من 3 لـ 30 حرف.</small>
        </label>

        <label className="field">
          <span>جملة قصيرة (اختياري)</span>
          <input value={form.tagline} onChange={set('tagline')} placeholder="مثال: شرح أحياء 3 ثانوي بطريقة سهلة" />
        </label>

        <div className="field">
          <span>لون المنصة</span>
          <div className="colorpick">
            <input
              type="color"
              className="colorpick__native"
              value={form.brandColor}
              onChange={(e) => setForm((f) => ({ ...f, brandColor: e.target.value }))}
              aria-label="اختار لون"
            />
            <input
              className="input colorpick__hex"
              dir="ltr"
              value={form.brandColor}
              onChange={(e) => {
                const v = e.target.value.trim();
                setForm((f) => ({ ...f, brandColor: /^#[0-9a-f]{0,6}$/i.test(v) ? v : f.brandColor }));
              }}
              placeholder="#189161"
              maxLength={7}
            />
            <div className="swatches">
              {PRESETS.map((c) => (
                <button
                  type="button"
                  key={c}
                  className={form.brandColor.toLowerCase() === c ? 'swatch swatch--on' : 'swatch'}
                  style={{ background: c }}
                  onClick={() => setForm((f) => ({ ...f, brandColor: c }))}
                  aria-label={c}
                />
              ))}
            </div>
          </div>

          {/^#[0-9a-f]{6}$/i.test(form.brandColor) && (
            <>
              <div className="ramp" aria-hidden="true">
                {Object.entries(shadesFrom(form.brandColor)).map(([step, value]) => (
                  <span key={step} style={{ background: value }} title={step} />
                ))}
              </div>
              <div className="brandpreview" style={{ background: form.brandColor }}>
                <span className="brandpreview__name">{form.platformName || 'اسم منصتك'}</span>
                <span className="brandpreview__btn">ابدأ الامتحان</span>
              </div>
              {contrastWithWhite(form.brandColor) < 4.5 && (
                <p className="colorwarn">
                  اللون ده فاتح — النص الأبيض عليه مش هيبان كفاية (تباين {contrastWithWhite(form.brandColor)}:1، والمطلوب 4.5:1).
                  جرّب درجة أغمق زي <bdi dir="ltr">{shadesFrom(form.brandColor)[600]}</bdi>. تحذير مش منع — القرار قرارك.
                </p>
              )}
            </>
          )}
        </div>

        <div className="field">
          <span>كوفر المنصة (اختياري)</span>
          <div className="cover">
            <div
              className="cover__preview"
              style={{
                height: `${form.coverHeight}px`,
                background: form.coverUrl
                  ? `linear-gradient(rgba(0,0,0,.18), rgba(0,0,0,.18)), url(${form.coverUrl}) ${form.coverPosition}/cover no-repeat`
                  : `linear-gradient(135deg, ${form.brandColor}, ${shadesFrom(form.brandColor)[700]})`
              }}
            >
              <span className="cover__label">{form.platformName || 'اسم منصتك'}</span>
            </div>
            <div className="cover__controls">
              <label className="btn btn--small btn--ghost cover__pick">
                ارفع صورة
                <input type="file" accept="image/*" onChange={(e) => pickCover(e.target.files?.[0])} hidden />
              </label>
              {form.coverUrl && (
                <button type="button" className="btn btn--small btn--ghost" onClick={() => setForm((f) => ({ ...f, coverUrl: '' }))}>
                  شيل الصورة
                </button>
              )}
              <label className="cover__row">
                <span className="muted small">الارتفاع {form.coverHeight}px</span>
                <input
                  type="range" min="120" max="420" step="10" value={form.coverHeight}
                  onChange={(e) => setForm((f) => ({ ...f, coverHeight: Number(e.target.value) }))}
                />
              </label>
              <label className="cover__row">
                <span className="muted small">مكان الصورة</span>
                <select className="input" value={form.coverPosition} onChange={(e) => setForm((f) => ({ ...f, coverPosition: e.target.value }))}>
                  <option value="center">وسط</option>
                  <option value="top">فوق</option>
                  <option value="bottom">تحت</option>
                </select>
              </label>
            </div>
          </div>
        </div>

        <div className="field">
          <span>الشعار</span>
          <div className="swatches">
            {EMOJIS.map((e) => (
              <button
                type="button"
                key={e}
                className={form.logoEmoji === e ? 'emoji emoji--on' : 'emoji'}
                onClick={() => setForm((f) => ({ ...f, logoEmoji: e }))}
              >
                {e}
              </button>
            ))}
          </div>
        </div>

        {error && <p className="error">{error}</p>}
        <button className="btn btn--primary btn--block" disabled={busy}>
          {busy ? 'بنجهز…' : 'أنشئ منصتي'}
        </button>
        <p className="muted small" dir="ltr">{form.slug ? tenantUrl(form.slug) : ''}</p>
      </form>
    </div>
  );
}
