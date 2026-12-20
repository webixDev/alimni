import React, { useEffect } from 'react';
import { api } from '../api.js';
import { applyBrand, shadesFrom } from '../tenant.js';

const STEPS = [
  { n: '01', t: 'سجّل وسمّي منصتك', d: 'اسم، لون، ورابط — دقيقة واحدة ومن غير أي إعداد تقني.' },
  { n: '02', t: 'حط امتحاناتك و كورساتك', d: 'ارفع المنهج والـAI يطلع الأسئلة، أو اكتبها بنفسك.' },
  { n: '03', t: 'ابعت اللينك لطلبتك', d: 'الطالب يمتحن من موبايله بدون تحميل، ودرجته تظهر له في نفس اللحظة.' }
];

export default function Landing({ onStart, onLogin }) {
  useEffect(() => {
    applyBrand('#189161');
    document.title = 'علمني — منصة المدرس اللي بيبدأ في دقايق';
  }, []);

  const demo = `${window.location.origin}/p/elnour`;

  return (
    <div className="landing">
      <header className="landing__nav">
        <span className="landing__brand">علمني <small>منتج من Webix</small></span>
        <nav className="landing__links">
          <button className="btn btn--ghost btn--small" onClick={onLogin}>دخول</button>
          <button className="btn btn--primary btn--small" onClick={onStart}>اعمل منصتك</button>
        </nav>
      </header>

      <section className="landing__hero">
        <span className="landing__kicker">منصة المدرس · امتحانات · كورسات · ملازم</span>
        <h1 className="landing__title">
          منصتك التعليمية،<br />جاهزة قبل ما تخلص فنجان القهوة
        </h1>
        <p className="landing__lead">
          علمني بيدّي كل مدرس منصته الخاصة باسمه ولونه ورابطه: امتحانات بلينك، تصحيح تلقائي،
          كورسات ودروس، ملازم، وحصص مباشرة — من غير ما تدفع لمبرمج ولا تعرف حاجة عن السيرفرات.
        </p>
        <div className="landing__cta">
          <button className="btn btn--primary" onClick={onStart}>اعمل منصتك مجانًا</button>
          <a className="btn btn--ghost" href={demo} target="_blank" rel="noreferrer">شوف منصة جاهزة (ديمو حي) ↗</a>
        </div>
        <p className="landing__note">من غير كارت. المنصة بتشتغل مسودة لحد ما تتفعّل.</p>
      </section>

      <section className="landing__who">
        <h2 className="landing__h2">لمين؟</h2>
        <div className="landing__who-grid">
          <article>
            <h3>مدرس خصوصي</h3>
            <p>عايز ينظّم طلبته ويصحّح أسرع، من غير ما يبني موقع.</p>
          </article>
          <article>
            <h3>سنتر أو أكاديمية صغيرة</h3>
            <p>عايزة منصة باسمها، بامتحانات وكورسات لعدة صفوف.</p>
          </article>
          <article>
            <h3>مدرس أونلاين</h3>
            <p>بيعتمد على اللينكات والموبايل، ومحتاج درجة الطالب تظهر له فورًا.</p>
          </article>
        </div>
      </section>

      <section className="landing__gain">
        <h2 className="landing__h2">المدرس هيكسب إيه؟</h2>
        <ul className="landing__gain-list">
          <li><strong>وقت</strong> — تصحيح الاختياري تلقائي، والمقالي بالـAI وأنت تعدّل الدرجة.</li>
          <li><strong>صورة محترمة</strong> — منصة باسمه ولونه، مش لينكات متفرقة على واتساب.</li>
          <li><strong>معرفة مستوى الفصل</strong> — تقرير يقولك مين متأخر وفي أنهي سؤال بالظبط.</li>
          <li><strong>محتوى بيتكرر</strong> — كورسات ودروس وملازم تفضل موجودة طول الترم.</li>
        </ul>
      </section>

      <section className="landing__steps">
        <h2 className="landing__h2">إزاي بتشتغل؟</h2>
        {STEPS.map((s) => (
          <div key={s.n} className="landing__step">
            <span className="landing__step-n">{s.n}</span>
            <div>
              <h3>{s.t}</h3>
              <p>{s.d}</p>
            </div>
          </div>
        ))}
      </section>

      <section className="landing__demo">
        <div>
          <h2 className="landing__h2">شوفها شغالة قبل ما تسجّل</h2>
          <p>منصة «أكاديمية النور» ديمو حي: امتحان حقيقي، كورس، إعلان، وحصة مباشرة.</p>
        </div>
        <a className="btn btn--primary" href={demo} target="_blank" rel="noreferrer">افتح الديمو ↗</a>
      </section>

      <footer className="landing__foot">
        <span>علمني — منتج من Webix</span>
        <button className="btn btn--ghost btn--small" onClick={onStart}>ابدأ دلوقتي</button>
      </footer>
    </div>
  );
}
