# CONTEXT_RULES — לקופירייטר של הנודניקית

Category detection lives in `taxonomy.json` (with reference matcher `check_taxonomy.mjs`). This file covers how to **write** lines.

## 1. Slot grammar — `{task}`
`{task}` is always an **infinitive phrase**: "להוריד את הפח", "לקנות חלב", "לשלם ארנונה". It is not a noun. Never put a ה/ב/מ prefix on it, and never make it the subject of a verb.

**Safe frames** (an infinitive fits naturally):
1. `ביקשתי ממך {task}.`
2. `רק להזכיר: {task}.`
3. `{task}. זה הכל. זה כל מה שביקשתי.`
4. `{name}, הגיע הזמן {task}.`
5. `{R:זכרת|זכרת} {task}? סתם שואלת.`
6. `אמרת שתספיק {task}. אני רק מצטטת.`
7. `לא ביקשתי לנסוע לירח. ביקשתי {task}.`
8. `בעוד עשר דקות אני שוב אזכיר {task}. מבטיחה.`
9. `{sender} {S:ביקש|ביקשה} {task}. אני רק השליחה.`
10. `מה יותר קל: {task} או לשמוע אותי עוד פעם?`
11. `התוכנית להיום: {task}. אחר כך — חופש.`
12. `אפשר גם {task} עכשיו ולגמור עם זה.`
13. `{task} — {R:תספיק|תספיקי}?`
14. `{R:הבטחת|הבטחת} {task}.`

**Frames to avoid** (grammatically broken with an infinitive):
- `{task} מחכה / מחכים / עדיין שם` (an infinitive can't wait)
- `ה{task}`, `ב{task}`, `מ{task}`, `של {task}`
- `{task} שלך`, `עשית את {task}?`
- `{task} זה לא קשה` → use `{task} — זה לא קשה.` (with a dash) or `לא קשה {task}.`
- No quotes around {task}, and no capitalization tricks.

## 2. Object vs {task}
- A category with an `object` (e.g. trash → "הפח", dishes → "הכלים", laundry → "הכביסה", car → "האוטו", plants → "העציצים") may name it directly: "הפח עדיין שם." Watch the object's grammatical gender and number: הפח מחכה / הכביסה מחכה / הכלים מחכים.
- Categories with `object: null` (kids_pickup, kids_care, pets, social_family, home_fix, work_study, self_care_fitness, shabbat_holiday, home_safety) and **general** must use `{task}` and must not assume details (which kid, which pet, which relative).
- **general**: every line must make sense for ANY infinitive phrase. No smell, no kids, no money, no food.

## 3. What each category may joke about
| id | may lean on | must not |
|---|---|---|
| trash | the bin as a family member that waits, smells, judges | calling the person dirty |
| dishes | the sink tower, the dishwasher that won't empty itself | — |
| laundry | the lost sock, the pile on the chair | body, size, fit |
| cleaning | the mess as a living creature | "lazy/dirty" as an insult |
| shopping | the list, forgetting the one item | prices, "we can't afford it" |
| cooking | frozen chicken, "what's for dinner?" | diet, "you eat too much" |
| kids_pickup (cap: classic) | car keys, traffic, the kindergarten teacher | child waiting alone, crying, lost, danger, guilt |
| kids_care | bedtime story #17, the bag, the missing sock | "bad parent", the child in danger, mocking the child |
| calls | "the phone is already in your hand" | — |
| bills_admin | bureaucracy, forms, hold music | money shaming, debt, salary |
| appointments | the phone menu, "next free slot is in March" | appearance ("you need it"), pain, the dentist's drill |
| car | the fuel light, the mechanic, parking | accidents |
| pets | the pet's point of view, the eyes | the pet being sick or dying |
| plants | dramatic plant suffering ("the basil wrote a will") | — |
| returns_errands | the parcel in the locker for 6 days, library fines | — |
| work_study | procrastination, deadlines | being fired, intelligence, salary |
| shabbat_holiday (cap: classic) | the clock, the rush, the plata, the kitchen | the practice itself, faith, observance level, any group |
| social_family | "your mother won't wait forever for this call" | in-law bashing, conflict, old age, illness |
| home_fix | "this weekend, for sure", the 8–18 technician window | humiliating the person's handiness |
| home_safety (cap: classic) | the boiler and cold showers, "I'll just check it myself" | fire, explosion, flood, burglary, anxiety |
| self_care_fitness (cap: classic) | the couch, the sneakers by the door | body, weight, shape, eating |

**Banned everywhere:** body/weight/appearance; money shaming; children in danger; cruel jokes about the partner's competence (playful exasperation yes, contempt no: "גם אתה יכול, אני מאמינה בך" ✓, "אין לך מושג מה אתה עושה" ✗); sexual innuendo; politics; mocking religion; war/security/reserve duty; illness, death.

## 4. Sensitive categories — calm mode
`private_intimate`, `medication`, `condolence_hospital_visit`, `medical`, plus any task that hits `blocklist_jokes_when` (in any category).
- No jokes, no guilt, no sarcasm, no "אני לא אומרת כלום", no drama. Short and warm: "רק תזכורת עדינה: {task}." / "{R:תודה שדאגת|תודה שדאגת} לעצמך."
- The intensity selector is ignored; snooze lines are plain repeats; escalation lines are soft repeats (level 5: "אני כאן אם צריך. 💛"), then silence.
- Sender pushes: neutral facts only ("{name} {R:ראה|ראתה} את התזכורת.").
- **private_intimate**: the push NEVER contains {task} or the subject (it shows on the lock screen). Use: "תזכורת פרטית 🙂", "הגיע הזמן למה שקבעת."
- Each list must still have ≥2 lines.

## 5. Gender syntax
- `{R:masc|fem}` — by the recipient's gender; `{S:masc|fem}` — by the sender's gender. Both forms are always required, even when identical: `{R:זכרת|זכרת}`.
- recipient-facing keys (first, snooze, done, notnow, escalation, sheet) address the recipient: "{R:אתה|את}", "{R:תעשה|תעשי}".
- sender* keys address the sender ({S:..}) and talk about the recipient ({R:הוא|היא}): "{S:אתה|את} {S:יודע|יודעת} מה, {R:הוא|היא} עוד {R:יעשה|תעשה} את זה."
- Self-notes use the same bank — so a recipient line must not assume someone else wrote it ("{sender} ביקשה" only in lines you're sure are fine for self; prefer "ביקשו ממך" or a neutral line).
- She (הנודניקית) speaks in the feminine first person: "אני רק אומרת", "ביקשתי".

## 6. Tone ladder
- **gentle (עדינה)**: a kind reminder with a wink. "רק להזכיר: {task}. 🙂"
- **classic (קלאסית)**: a Polish mother — sighs, rhetorical questions. "ביקשתי ממך {task}. לא בשבילי. בשביל השקט."
- **dramatic (דרמטית)**: theatrical but harmless. "הפח ואני דיברנו. שנינו מאוכזבים." (Not available in capped categories — it is downgraded to classic.)

**Escalation 1–5** (the same for all intensities, rising):
1. a reminder with a smile → 2. a sigh → 3. a rhetorical question / theatre → 4. "I'm not saying anything. Just that…" → 5. **quiet disappointment**, short and with no threats: "בסדר. אני אעשה את זה בעצמי. כמו תמיד." — after that, silence (no more lines).
Snooze 1–4 follow the same pattern; `{n}` = the number of snoozes.
