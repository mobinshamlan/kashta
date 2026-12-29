import type { Metadata } from "next";
import credits from "../../../public/photos/credits.json";
import { Car, CircleSlash, Cloud, CloudFog, CloudRain, ExternalLink, FileText, Layers, MapPin, MessageSquareText, Moon, Search, ShieldCheck, SunDim, Thermometer, Wind } from "lucide-react";
import { OpenOnHash } from "@/components/open-on-hash";
import { NABATI_URL, NCVC_GUIDE_AR, NCVC_GUIDE_EN, NCVC_REQUIREMENTS_URL, RECOMMENDABLE } from "@/lib/destinations";
import { getDict } from "@/lib/locale";
import { MAX_EXCERPTS, MIN_SIMILARITY } from "@/lib/rag-answer";
import { NEARBY_TIE_POINTS } from "@/lib/reasons";
import {
  BASE_WEIGHTS,
  CLOUD_LIMITS,
  DUST_LIMITS,
  GUST_LIMITS,
  PRIORITY_BOOST,
  RAIN_LIMITS,
  TEMP_BANDS,
} from "@/lib/score";
import type { Experience, Factor } from "@/lib/types";

export async function generateMetadata(): Promise<Metadata> {
  const { dict } = await getDict();
  return { title: dict.about.title, description: dict.about.lead };
}

const FACTORS: Factor[] = ["temp", "wind", "rain", "dust", "clouds", "moon"];
const FACTOR_ICON = { temp: Thermometer, wind: Wind, rain: CloudRain, dust: CloudFog, clouds: Cloud, moon: Moon } as const;
/** Rating bands from score.ts `rating()`, lowest score that earns each word. */
const BANDS = [
  { key: "excellent", from: 80 },
  { key: "good", from: 65 },
  { key: "fair", from: 50 },
  { key: "poor", from: 0 },
] as const;
/** The rules assistant's test runs, as published in the project README (rag/eval). */
const RULES_TESTS = [
  { ar: "30 سؤال قبل أي ضبط", en: "30 questions, before any tuning", got: 17, of: 30 },
  { ar: "نفس الأسئلة بعد إصلاحات عامة", en: "Same 30, after general fixes", got: 28, of: 30 },
  { ar: "نفس الأسئلة على قاعدة البيانات الحية", en: "Same 30, rerun on the live database", got: 28, of: 30 },
  { ar: "10 أسئلة جديدة ما شافها النظام قبل", en: "10 held-out questions, never tuned on", got: 8, of: 10, held: true },
] as const;

export default async function AboutPage() {
  const { locale, dict } = await getDict();
  const ar = locale === "ar";
  const sep = ar ? "، " : ", ";
  const pct = (w: number | undefined) => `${Math.round((w ?? 0) * 100)}%`;
  const weightsLabel = (mode: Experience) =>
    `${dict.experience[mode]}: ${FACTORS.filter((f) => BASE_WEIGHTS[mode][f]).map((f) => `${dict.factor[f]} ${pct(BASE_WEIGHTS[mode][f])}`).join(sep)}`;

  const limits = [
    { Icon: MapPin, text: dict.home.coverageLeadFn(RECOMMENDABLE.length) },
    {
      Icon: Car,
      text: ar
        ? "المشوار تقدير: المسافة المباشرة من مدينة الانطلاق × 1.3 على 90 كم/س. مو مسار ملاحة."
        : "Drive times are estimates: straight-line distance from your starting city × 1.3 at 90 km/h. Not a navigation route.",
    },
    { Icon: SunDim, text: dict.stars.noLight },
    {
      Icon: CircleSlash,
      text: ar
        ? "إذا نقصت بيانات عامل لليلة (مثل الغبار بعد اليوم السابع) ما نعطيها رقم، ونكتب «ناقصة»."
        : "If a factor's data is missing for a night (such as dust after day seven), we give no number and mark it “n/a”.",
    },
    {
      Icon: ShieldCheck,
      text: ar
        ? "حالة التصاريح منقولة يدويًا من دليل المركز مع تاريخ التحقق. كشتة ما تعطيك تصريح."
        : "Permit status is copied by hand from the NCVC guide with a check date. KASHTA does not issue permits.",
    },
  ];

  // The rules assistant, step by step, with the real numbers from the pipeline and its code.
  const pipeline = [
    { Icon: FileText, n: "15", text: ar ? "مصدر رسمي: أدلة المركز الوطني لتنمية الغطاء النباتي، وأنظمة أم القرى، ووزارة الصحة" : "official sources: NCVC guides, Umm Al-Qura regulations and the Ministry of Health" },
    { Icon: Layers, n: "410", text: ar ? "مقطع، كل واحد مربوط بصفحته" : "page-exact excerpts" },
    { Icon: Search, n: "1,024", text: ar ? "رقم يمثل معنى كل مقطع، فالسؤال العربي يلقى النص الإنجليزي" : "numbers capture each excerpt's meaning, so an Arabic question finds English text" },
    { Icon: MessageSquareText, n: String(MAX_EXCERPTS), text: ar ? "أقرب مقاطع فقط يقرأها Llama ويجاوب منها" : "closest excerpts are all Llama reads to answer" },
    { Icon: ShieldCheck, n: "", text: ar ? "فحص بالكود: كل مصدر لازم يكون موجود، وكل رقم لازم يكون في النص المذكور" : "Checked in code: every citation must exist, and every number must appear in the cited text" },
  ];

  return (
    <div className="frame about-page pb-16">
      <OpenOnHash />
      <header className="page-head">
        <h1 className="page-title">{dict.about.title}</h1>
        <p className="page-sub">
          {ar
            ? "التقييم يحسبه كود كشتة من أرقام التوقعات، مو الذكاء الاصطناعي."
            : "The score is calculated by KASHTA's code from forecast numbers, not by AI."}
        </p>
      </header>

      {/* The whole method in three steps, drawn from the same constants the scorer uses. */}
      <section id="how" aria-labelledby="how-h" className="about-section">
        <h2 id="how-h" className="sec-title">{ar ? "كيف نقيّم الليلة" : "How a night is rated"}</h2>
        <ol className="about-steps">
          <li className="about-step">
            <span className="about-n num" aria-hidden>1</span>
            <h3 className="about-step-title">{ar ? "نجمع التوقعات" : "We gather the forecast"}</h3>
            <ul className="about-factors" aria-label={ar ? "العوامل" : "Factors"}>
              {FACTORS.map((f) => {
                const Icon = FACTOR_ICON[f];
                return (
                  <li key={f}>
                    <Icon aria-hidden size={18} />
                    <span>{dict.factor[f]}</span>
                  </li>
                );
              })}
            </ul>
            <p className="about-note">
              {ar
                ? "لكل مكان ولسبع ليالٍ: الطقس من Open-Meteo، والغبار من CAMS، والقمر بحساب فلكي."
                : "For every place and seven nights: weather from Open-Meteo, dust from CAMS, the moon by astronomy."}
            </p>
          </li>

          <li className="about-step">
            <span className="about-n num" aria-hidden>2</span>
            <h3 className="about-step-title">{ar ? "نوزنها حسب طلعتك" : "We weigh them for your outing"}</h3>
            <div className="about-weights">
              {(["kashta", "stars"] as const).map((mode) => (
                <div key={mode} data-mode={mode} role="img" aria-label={weightsLabel(mode)}>
                  <p className="about-weights-mode" aria-hidden>{dict.experience[mode]}</p>
                  <ul aria-hidden>
                    {FACTORS.filter((f) => BASE_WEIGHTS[mode][f]).sort((a, b) => (BASE_WEIGHTS[mode][b] ?? 0) - (BASE_WEIGHTS[mode][a] ?? 0)).map((f) => (
                      <li key={f}>
                        <span className="about-w-name">{dict.factor[f]}</span>
                        <span className="about-w-track"><span style={{ width: pct(BASE_WEIGHTS[mode][f]) }} /></span>
                        <bdi className="num about-w-pct">{pct(BASE_WEIGHTS[mode][f])}</bdi>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </li>

          <li className="about-step">
            <span className="about-n num" aria-hidden>3</span>
            <h3 className="about-step-title">{ar ? "نعطيها كلمة" : "We give it a word"}</h3>
            <ul className="about-bands">
              {BANDS.map((b) => (
                <li key={b.key} data-r={b.key}>
                  <span>{dict.rating[b.key]}</span>
                  <bdi className="num">{b.from > 0 ? `${b.from}+` : ar ? "أقل من 50" : "under 50"}</bdi>
                </li>
              ))}
            </ul>
            <p className="about-note">
              {ar
                ? `نرشّح أعلى ليلة ومكان، وإذا تقاربا (${NEARBY_TIE_POINTS} نقاط) نفضّل الأقرب.`
                : `We recommend the highest night and place; within ${NEARBY_TIE_POINTS} points, the nearer one wins.`}
            </p>
          </li>
        </ol>
      </section>

      {/* The camping-rules assistant: retrieval from official documents, then checks in code. */}
      <section id="rules" aria-labelledby="rules-h" className="about-section">
        <h2 id="rules-h" className="sec-title">{ar ? "كيف يجاوب مساعد الأنظمة" : "How the rules assistant answers"}</h2>
        <p className="page-sub">
          {ar ? "يجاوب عن أنظمة التخييم من وثائق رسمية فقط، ويذكر مصدره." : "It answers camping-rule questions from official documents only, and cites them."}
        </p>
        <ol className="about-pipe">
          {pipeline.map(({ Icon, n, text }) => (
            <li key={text}>
              <span className="about-pipe-dot" aria-hidden><Icon size={16} /></span>
              <p>{n && <bdi className="num about-pipe-n">{n}</bdi>} {text}</p>
            </li>
          ))}
        </ol>
        <p className="notice small about-pipe-note">
          {ar
            ? `إذا كان أقرب مقطع بعيد عن السؤال (تشابه أقل من ${MIN_SIMILARITY}) يقول «ما أعرف» بدون ما يسأل النموذج.`
            : `If even the closest excerpt is a weak match (similarity under ${MIN_SIMILARITY}), it says it doesn't know without asking the model.`}
        </p>

        <h3 className="about-step-title mt-8">{ar ? "نتائج الاختبار" : "Test results"}</h3>
        <ul className="about-tests">
          {RULES_TESTS.map((r) => (
            <li key={r.en} data-held={"held" in r ? "true" : undefined}>
              <span className="about-test-name">{ar ? r.ar : r.en}</span>
              <span className="about-w-track" aria-hidden><span style={{ width: `${Math.round((r.got / r.of) * 100)}%` }} /></span>
              <bdi className="num about-test-score">{r.got}/{r.of}</bdi>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="limits-h" className="about-section">
        <h2 id="limits-h" className="sec-title">{ar ? "حدود لازم تعرفها" : "Limits worth knowing"}</h2>
        <ul className="about-limits">
          {limits.map(({ Icon, text }) => (
            <li key={text}>
              <Icon aria-hidden size={18} />
              <span>{text}</span>
            </li>
          ))}
        </ul>
      </section>

        <section aria-labelledby="details-h" className="about-section">
          <h2 id="details-h" className="sec-title">{ar ? "التفاصيل" : "The details"}</h2>
          <div className="mt-4">

          <details id="formula" className="disclosure">
            <summary>{ar ? "المعادلة والحدود لكل عامل" : "The formula and each factor's limits"}</summary>
            <div className="disclosure-body">
              <p className="max-w-[62ch]">
                {ar
                  ? "كل عامل يتحول إلى درجة من 0 إلى 100 بخط مستقيم بين حد «جيد» وحد «سيئ»، ثم نأخذ المتوسط الموزون. الأولوية اللي تختارها تضاعف وزن العامل "
                  : "Each factor becomes a 0–100 score along a straight line between a “good” and a “bad” limit, then we take the weighted average. A priority you choose multiplies that factor's weight by "}
                <span className="num">{PRIORITY_BOOST}</span>
                {ar
                  ? " قبل إعادة توزيع الأوزان. إذا وصل عامل لحده الخطر (هبات فوق حد تحملك، أو مطر 70% أو أكثر، أو غبار 400 ميكروغرام/م³ أو أكثر) ينحد التقييم عند 35."
                  : " before the weights are rebalanced. If a factor hits its danger limit (gusts beyond your tolerance, rain chance of 70% or more, or dust of 400 μg/m³ or more) the score is capped at 35."}
              </p>
              <div className="mt-5 overflow-x-auto">
                <table className="num w-full text-start md:min-w-[36rem]">
                  <thead>
                    <tr className="text-ink-2">
                      <th className="py-2 pe-4 text-start font-normal">{ar ? "العامل" : "Factor"}</th>
                      <th className="py-2 pe-4 text-start font-normal">{dict.experience.kashta}</th>
                      <th className="py-2 pe-4 text-start font-normal">{dict.experience.stars}</th>
                      <th className="py-2 text-start font-normal">{ar ? "القياس والحدود" : "Measure and limits"}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {FACTORS.map((f) => (
                      <tr key={f} className="align-top border-t border-line">
                        <th scope="row" className="py-3 pe-4 text-start font-medium">{dict.factor[f]}</th>
                        <td className="py-3 pe-4">{BASE_WEIGHTS.kashta[f] ? pct(BASE_WEIGHTS.kashta[f]) : "·"}</td>
                        <td className="py-3 pe-4">{BASE_WEIGHTS.stars[f] ? pct(BASE_WEIGHTS.stars[f]) : "·"}</td>
                        <td className="py-3">
                          {dict.factorHint[f]}.{" "}
                          {f === "temp" &&
                            (ar
                              ? `نطاق الراحة لحرارة المساء: بارد ${TEMP_BANDS.cool.join("–")}°، معتدل ${TEMP_BANDS.mild.join("–")}°، دافئ ${TEMP_BANDS.warm.join("–")}°. نخصم 8 نقاط لكل درجة خارج النطاق، و5 لكل درجة إحساس تحت 4° آخر الليل.`
                              : `Evening comfort band: cool ${TEMP_BANDS.cool.join("–")}°, mild ${TEMP_BANDS.mild.join("–")}°, warm ${TEMP_BANDS.warm.join("–")}°. −8 per degree outside the band, −5 per feels-like degree below 4° before dawn.`)}
                          {f === "wind" &&
                            (ar
                              ? `الهبات (كم/س): ما أبي هوا ${GUST_LIMITS.low.good}→${GUST_LIMITS.low.bad}، هوا خفيف ${GUST_LIMITS.medium.good}→${GUST_LIMITS.medium.bad}، ما يهمني ${GUST_LIMITS.high.good}→${GUST_LIMITS.high.bad}.`
                              : `Gusts (km/h): calm only ${GUST_LIMITS.low.good}→${GUST_LIMITS.low.bad}, a little is fine ${GUST_LIMITS.medium.good}→${GUST_LIMITS.medium.bad}, doesn't bother me ${GUST_LIMITS.high.good}→${GUST_LIMITS.high.bad}.`)}
                          {f === "rain" &&
                            (ar
                              ? `${RAIN_LIMITS.good}% → ${RAIN_LIMITS.bad}%، والحد الأقصى 25 إذا تجاوز المجموع 1 مم.`
                              : `${RAIN_LIMITS.good}% → ${RAIN_LIMITS.bad}%, capped at 25 if the total exceeds 1 mm.`)}
                          {f === "dust" && `${DUST_LIMITS.good} → ${DUST_LIMITS.bad} μg/m³ (CAMS).`}
                          {f === "clouds" && `${CLOUD_LIMITS.good}% → ${CLOUD_LIMITS.bad}%.`}
                          {f === "moon" &&
                            (ar
                              ? "60% لنسبة ساعات الظلام الفلكي بدون قمر، و40% لخفوت القمر. نحسبه بمكتبة SunCalc."
                              : "60% share of astronomical-dark hours without the moon, 40% moon dimness. Calculated with SunCalc.")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="small mt-4 text-ink-2">
                {ar
                  ? "الليلة تمتد من 6 مساءً إلى 5 فجرًا بتوقيت السعودية. نعتمد قياسًا فقط إذا توفر لنصف ساعات الليلة على الأقل."
                  : "A night runs from 6 pm to 5 am Saudi time. A measurement counts only if at least half the night's hours have it."}
              </p>
            </div>
          </details>

          <details id="data" className="disclosure">
            <summary>{ar ? "مصادر البيانات" : "Data sources"}</summary>
            <dl className="disclosure-body grid gap-5">
              <div>
                <dt className="font-medium">Open-Meteo Forecast API</dt>
                <dd className="mt-1 max-w-[62ch] text-ink-2">
                  {ar
                    ? "الحرارة، الإحساس الحراري، الرياح والهبات، احتمال المطر وكميته، والغيوم، لثمانية أيام. البيانات برخصة CC BY 4.0، ونخزن الردود 30 دقيقة."
                    : "Temperature, feels-like, wind and gusts, rain chance and amount, and cloud cover for eight days. Data under CC BY 4.0; responses are cached for 30 minutes."}{" "}
                  <a className="link" href="https://open-meteo.com/en/docs" target="_blank" rel="noopener">open-meteo.com</a>
                </dd>
              </div>
              <div>
                <dt className="font-medium">Open-Meteo Air Quality API (CAMS)</dt>
                <dd className="mt-1 max-w-[62ch] text-ink-2">
                  {ar
                    ? "الغبار قرب السطح من نموذج Copernicus CAMS العالمي (دقة تقارب 45 كم)، لسبعة أيام كحد أقصى، لذلك قد تكون آخر الليالي ناقصة."
                    : "Surface dust from the global Copernicus CAMS model (about 45 km resolution), up to seven days, so the last nights may be incomplete."}{" "}
                  <a className="link" href="https://open-meteo.com/en/docs/air-quality-api" target="_blank" rel="noopener">{ar ? "التوثيق" : "Documentation"}</a>
                </dd>
              </div>
              <div>
                <dt className="font-medium">{ar ? "القمر والشمس" : "Moon and sun"}</dt>
                <dd className="mt-1 max-w-[62ch] text-ink-2">
                  {ar ? "نحسب الإضاءة والشروق والغروب والظلام الفلكي محليًا بمكتبة SunCalc مفتوحة المصدر." : "Illumination, rise, set and astronomical darkness are calculated locally with the open-source SunCalc library."}
                </dd>
              </div>
              <div>
                <dt className="font-medium">{ar ? "المواقع" : "Sites"}</dt>
                <dd className="mt-1 max-w-[62ch] text-ink-2">
                  {ar
                    ? "مواقع المخيمات في المملكة وطاقتها ونقاط دخولها من دليل التخييم والكرفانات في مواقع الغطاء النباتي 2025 الصادر عن المركز الوطني لتنمية الغطاء النباتي ومكافحة التصحر."
                    : "Campsite locations, capacities and entry points across Saudi Arabia come from the NCVC Camping and Caravan Guide in Vegetation Cover Areas 2025."}
                  <span className="mt-2 flex flex-wrap gap-x-5 gap-y-1">
                    <a className="link" href={NCVC_GUIDE_AR} target="_blank" rel="noopener">{ar ? "الدليل (عربي)" : "Guide (Arabic)"}</a>
                    <a className="link" href={NCVC_GUIDE_EN} target="_blank" rel="noopener">{ar ? "الدليل (إنجليزي)" : "Guide (English)"}</a>
                    <a className="link" href={NCVC_REQUIREMENTS_URL} target="_blank" rel="noopener">{ar ? "اشتراطات التخييم" : "Camping requirements"}</a>
                  </span>
                </dd>
              </div>
            </dl>
          </details>

          <details id="permit" className="disclosure">
            <summary>{dict.home.permitTitle}</summary>
            <div className="disclosure-body">
              <p className="max-w-[62ch] text-ink-2">{dict.home.permitLead}</p>
              <p className="small mt-3 max-w-[62ch] text-ink-2">
                {ar
                  ? "ما عندنا ربط مباشر بنظام التصاريح، والحالة محدثة يدويًا بتاريخ التحقق المعروض في صفحة كل مكان."
                  : "We have no live link to the permit system; statuses are updated by hand, with the check date shown on each place page."}
              </p>
              <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2">
                <a href={NABATI_URL} target="_blank" rel="noopener" className="btn-quiet">
                  {dict.permit.apply}
                  <ExternalLink aria-hidden size={16} />
                </a>
                <a href={ar ? NCVC_GUIDE_AR : NCVC_GUIDE_EN} target="_blank" rel="noopener" className="link inline-flex min-h-11 items-center gap-1.5">
                  {dict.home.guideLink}
                  <ExternalLink aria-hidden size={14} />
                </a>
              </div>
              <p className="small mt-4 max-w-[62ch] text-ink-2">{dict.permit.disclaimer}</p>
            </div>
          </details>

          <details id="ai" className="disclosure">
            <summary>{ar ? "مساعد الطلعة: وش يسوي ووش ما يسوي" : "The trip helper: what it does and doesn't do"}</summary>
            <div className="disclosure-body max-w-[62ch]">
              <p>
                {ar
                  ? "المساعد يقرأ وصفك ويحوّله لنفس الخيارات اللي في المخطط، ويشرح المكان والليلة اللي اخترتها من أرقام التوقعات. يشتغل على نموذج Llama 4 Scout من Meta عبر Groq أو Cloudflare Workers AI أو OpenRouter."
                  : "The helper reads your description into the same choices the planner offers, and explains your chosen place and night from the forecast numbers. It runs on Meta's Llama 4 Scout through Groq, Cloudflare Workers AI or OpenRouter."}
              </p>
              <p className="mt-3 text-ink-2">
                {ar
                  ? "ما يحسب التقييم، وما يحدد حالة التصاريح، وما يختار أماكن من عنده. الخادم يرفض أي بديل مو من قائمتنا، ويحذف أي جملة فيها رقم مو موجود في التوقعات."
                  : "It never calculates the score, decides permit status, or picks places of its own. The server rejects any alternative not on our list and drops any sentence quoting a number that isn't in the forecast."}
              </p>
            </div>
          </details>

          <details id="privacy" className="disclosure">
            <summary>{dict.footer.privacy}</summary>
            <p className="disclosure-body max-w-[62ch] text-ink-2">
              {ar
                ? "ما عندنا حسابات. تفضيلاتك وطلعاتك المحفوظة وعلامات قائمة التجهيز تنحفظ في متصفحك فقط (localStorage)، ولغة الموقع في ملف تعريف ارتباط. الوصف اللي تكتبه للمساعد يُرسل لمزوّد النموذج فقط عند ضغطك الزر، فلا تكتب فيه معلومات شخصية. وإذا اخترت «موقعي»، نقرّبه لحدود كيلومتر قبل ما يطلع من جهازك، ونستخدمه لتقدير المشوار فقط بدون ما نسجله، والروابط اللي تشاركها تحمل أقرب مدينة بداله."
                : "There are no accounts. Your preferences, saved trips and checklist ticks stay in your browser (localStorage), and the site language in a cookie. What you type for the helper is sent to the model provider only when you press the button, so don't include personal information. If you choose “My location”, it is rounded to about 1 km before it leaves your device, used only to estimate drive times and never logged; links you share carry the nearest city instead."}
            </p>
          </details>

          <details id="credits" className="disclosure">
            <summary>{ar ? "الصور والرسومات" : "Photos and illustrations"}</summary>
            <div className="disclosure-body">
              <p className="max-w-[62ch] text-ink-2">
                {ar
                  ? "مشاهد الليل في الموقع رسومات توضيحية، مو صور لأماكن. الصور من ويكيميديا كومنز برخص تسمح بالاستخدام، وهي لتضاريس المنطقة وليست للمواقع نفسها إلا إذا ذُكر ذلك."
                  : "The night scenes on this site are illustrations, not pictures of places. Photographs come from Wikimedia Commons under reuse licences; they show the region's terrain, not the sites themselves unless stated."}
              </p>
              <ul className="small mt-4 flex flex-col gap-2">
                {credits.map((c) => (
                  <li key={c.file}>
                    <a className="link" href={c.page} target="_blank" rel="noopener">{c.title}</a>. {c.creator},{" "}
                    {c.licenseUrl ? <a className="link" href={c.licenseUrl} target="_blank" rel="noopener">{c.license}</a> : c.license}
                  </li>
                ))}
              </ul>
            </div>
          </details>
          </div>
        </section>

        <section id="faq" aria-labelledby="faq-h" className="about-section">
          <h2 id="faq-h" className="sec-title">{dict.home.faqTitle}</h2>
          <div className="mt-4">
            {dict.home.faq.map((f) => (
              <details key={f.q} className="disclosure">
                <summary>{f.q}</summary>
                <p className="disclosure-body max-w-[62ch] muted">{f.a}</p>
              </details>
            ))}
          </div>
        </section>
    </div>
  );
}
