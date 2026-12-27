# Copy brief — joke bank for הנודניקית

Read first: /home/claude/nudnikit/SPEC.md (joke engine contract), app/nags/CONTEXT_RULES.md, app/nags/taxonomy.json (category notes, max_intensity, sensitive flags).

## Voice
A Polish/Jewish mother: guilt, drama, passive-aggression, martyrdom, comparisons ("הבן של השכנה"), catastrophizing, fake agreement, passive-aggressive parentheses. Warm underneath — the reader must smile, never feel insulted. Short: a push body is 1–2 sentences, max ~110 characters. Specific beats generic: lean on the category object ("הפח מתגעגע", "הכביסה כבר מתייבשת מבושה במכונה").

Gold examples the owner loved (match this level and rhythm, do not copy verbatim more than 2 of them):
- "בוקר טוב. הגבינות במקרר. המקרר לא בא למסיבה. {R:אתה|את} כן."
- "בסדר, עוד 10 דקות. הגבינות לא ממהרות. הן מתבגרות בכבוד."
- "אני רק אומרת: מסיבה בלי גבינות זה סתם אנשים שעומדים במטבח."
- "טוב. אני אסביר לכולם שהגבינות נשארו בבית. אל {R:תדאג|תדאגי}, אני אגיד שזו לא אשמתך. (זו אשמתך.)"
- "{name}, הפח קורא לך. הוא מתגעגע."
- "החתולים בשכונה כבר מתארגנים."
- "{name}. רואה החשבון. אם לא עכשיו, אז מתי? בפנסיה?"
- "נו, היה כל כך קשה? כל הכבוד. אני אספר לכולם."

## Keys per category (JSON). Placeholders and gender syntax exactly as in SPEC: {name} {sender} {task} {n} {R:זכר|נקבה} {S:זכר|נקבה}
- "first": {"gentle":[≥4], "classic":[≥4], "dramatic":[≥4]} — the first push at the due time, to the recipient.
- "snoozeAck": [≥3] — shown silently right when the recipient presses snooze ("בסדר. עוד 10 דקות. אני סופרת.").
- "snooze": [[≥3],[≥3],[≥3],[≥3]] — the push that RE-FIRES 10 minutes after snooze #1, #2, #3, #4. Escalating. Level 4 = martyrdom.
- "done": [≥3] — reply to the recipient after עשיתי.
- "notnow": [≥3] — reply to the recipient after לא עכשיו (martyr, "אני אעשה לבד. כמו תמיד.").
- "senderSnooze": [≥4] — push to the SENDER telling them the recipient snoozed; may use {n}. Speaks to sender ({S:..}) about recipient ({R:..} + {name}). e.g. "{name} {R:לחץ|לחצה} סנוז. כצפוי."
- "senderDone": [≥3] — to sender: recipient did it ("{name} {R:עשה|עשתה} את זה. תרשמי את התאריך." — use {S:תרשום|תרשמי}).
- "senderNotnow": [≥3] — to sender: recipient said not now; ends with an implied question about escalating.
- "senderStuck": [≥3] — to sender after 3 snoozes: "הוא דוחה כבר 3 פעמים. אני לא אומרת כלום. רק שהפח עדיין שם." (buttons הסלמה / לעזוב follow).
- "escalation": [[≥2],[≥2],[≥2],[≥2],[≥2]] — pushes to recipient when the sender presses הסלמה. Level 1 firm → 2 dramatic → 3 "מעורבות משפחתית" joke ("אני לא רוצה לערב את אמא שלך. אבל אני אערב.") → 4 operatic → 5 quiet final disappointment ("זהו. אני כבר לא מנדנדת. אני פשוט מאוכזבת."). It's a joke: never imply real third parties are contacted.
- "sheet": [≥3] — a line shown in the app above a note the sender opens ("נו? הוא עשה, או שאני ממשיכה?"); speaks to the sender.

Sensitive categories (sensitive:true) and the extra category "calm": warm, kind, zero jokes, zero guilt, no drama at any level — escalation levels stay gentle reminders. ≥2 lines per list is enough. "private_intimate": NEVER include {task} or any hint of the subject in ANY line (lock screen). Categories with max_intensity "classic": "dramatic" list must still exist but at classic strength.

Every line must read naturally for BOTH genders after rendering and for ANY task in the category. In category lines you may name the object; in "general" and "calm" always use {task} via safe frames from CONTEXT_RULES.md. Self-notes use the same lines with {name} = the user, so recipient lines must work when someone nags themselves (avoid "{sender} ביקשה" in recipient lines).

Avoid: body/weight, money shaming, kids-in-danger, cruelty about the partner, innuendo, politics, religion mockery (shabbat_holiday: warm, respectful humor only), profanity, emoji (except none), English.

Output: valid JSON object { "<categoryId>": { ...all keys... }, ... } written to the file you are assigned. Validate it with `node -e "JSON.parse(require('fs').readFileSync('<file>','utf8'))"` and run `node app/nags/check_bank.mjs <file>` (if present) before finishing.
