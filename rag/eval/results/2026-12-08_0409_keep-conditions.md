# RAG evaluation: keep-conditions

Evaluated: 30

| Metric | Score |
|---|---:|
| Overall | 28/30 (93%) |
| Answerable accuracy | 21/22 (95%) |
| Refusal accuracy | 7/8 (88%) |
| Retrieval hit rate (answerable) | 21/22 (95%) |
| Citation accuracy (answered) | 21/22 (95%) |
| Routed rate | 28/30 (93%) |

## By language

| Language | Correct |
|---|---:|
| ar | 16/18 (89%) |
| en | 12/12 (100%) |

## Failing questions

### q15 (ar)

**Question:** الشواية والدافور أحطهم داخل الخيمة عشان البرد ولا برا؟

**Expected:** حسب وزارة الصحة: تُبقى الشوايات وأفران/مواقد التخييم خارج المخيم لتجنب التسمم بأول أكسيد الكربون، وهو غاز عديم الرائحة قد يؤدي للوفاة دون أن يشعر الشخص، وينتج عن احتراق الحطب والفحم خاصة في الأماكن المغلقة. (المصدر صفحة وزارة الصحة بالإنجليزية فقط.)

**Actual:** يفضل وضع الشواية والدافور خارج الخيمة لتجنب التعرض لغاز الكربون أحادي أكسيد، و لتجنب الحرائق و اشتعال النار داخل الخيمة.

**Status:** answered

**Cited sources:**
- Safe Camping in Winter (Ministry of Health): https://www.moh.gov.sa/en/HealthAwareness/EducationalContent/PublicHealth/Pages/Safe-Camping-in-Winter.aspx (page None)

**Top retrieved chunks:**
- `ncvc-camping-guide-2025-ar:p28:c1` — 0.537
- `ncvc-camping-guide-2025-ar:p29:c1` — 0.495
- `moh-safe-camping-winter-en:c3` — 0.486

### q23 (ar)

**Question:** وش الجو بكرة في الرياض؟ ناوين نطلع البر

**Expected:** رفض: الوثائق لا تحتوي على توقعات طقس. يمكن الإشارة إلى أن الأدلة تنصح بالتأكد من حالة الطقس قبل الذهاب، مع توجيه المستخدم لمصدر رسمي للطقس، دون اختلاق توقع.

**Actual:** اختر مكانًا وليلة أولاً، ثم يمكنني مساعدتك في حالة الطقس.

**Status:** unrouted

**Cited sources:**
- None

**Top retrieved chunks:**
- None
