import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';
dotenv.config();

const supabase = createClient(
  process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

// ── Module mapping (classroom ID → module key + title) ───────────
const MODULE_MAP = {
  '7ef3c007': { key: 'level-0', title: 'ברוכים הבאים',   sort_order: 0 },
  '71a29e47': { key: 'level-1', title: 'החזון',           sort_order: 1 },
  'c0983e8c': { key: 'level-2', title: 'המודל',           sort_order: 2 },
  'bc7b44a7': { key: 'level-3', title: 'לספק',            sort_order: 3 },
  '4e72083b': { key: 'sprint',  title: 'ספרינט 10K',      sort_order: 4 },
  '9a477801': { key: 'level-4', title: 'לבלוט',           sort_order: 5 },
  'afaa275a': { key: 'level-5', title: 'להוביל',          sort_order: 6 },
  'af42a899': { key: 'level-6', title: 'לשלוט',           sort_order: 7 },
  '220f27e3': { key: 'level-7', title: 'AI & Systems',    sort_order: 8 },
};

// ── Raw lessons extracted from Skool ────────────────────────────
const RAW_LESSONS = [
  { title: "Creative Expert™ ברוכים הבאים לצוות הטיסה של 👋", url: "https://www.skool.com/creative-expert-20-4282/classroom/7ef3c007?md=3011d56e9991485d918843a48d895992" },
  { title: "חוקי הקוקפיט: איך התוכנית עובדת 👨‍✈️", url: "https://www.skool.com/creative-expert-20-4282/classroom/7ef3c007?md=1531ae540e7e470689342688daa2f512" },
  { title: "השלבים בתוכנית 🏅", url: "https://www.skool.com/creative-expert-20-4282/classroom/7ef3c007?md=f3c78731d4824ce7926ccf78b0d43695" },
  { title: "™הערכים של המומחים היצירתיים 🤝", url: "https://www.skool.com/creative-expert-20-4282/classroom/7ef3c007?md=996af0b37eb543f8a33ab661f8bb3179" },
  { title: "נצחונות שבועיים + מעקב חודשי", url: "https://www.skool.com/creative-expert-20-4282/classroom/7ef3c007?md=25c061f190cc4ec196fedc0bdc5c502a" },
  { title: "כסף אוהב מומנטום #צ׳ה-צ׳ינג 💰", url: "https://www.skool.com/creative-expert-20-4282/classroom/7ef3c007?md=863b69047a3a4654955ffa77676f1e6a" },
  { title: "מחזורי משימה רבעוניים 📆", url: "https://www.skool.com/creative-expert-20-4282/classroom/7ef3c007?md=0d3c7fd8866149e5828334d3e9bab3a4" },
  { title: "״שעות העבודה״ שלנו בקוקפיט ⏰", url: "https://www.skool.com/creative-expert-20-4282/classroom/7ef3c007?md=7e73319b908948899b6c5483b3535585" },
  { title: "מאגר ספרים לקריאה 📚", url: "https://www.skool.com/creative-expert-20-4282/classroom/7ef3c007?md=7223d0a35e0043a68c37dec97557f5d0" },
  { title: "מפת דרכים Creative Expert ⛳", url: "https://www.skool.com/creative-expert-20-4282/classroom/7ef3c007?md=94521d0f447d4a2ea130b31357cc99c8" },
  { title: "הסטנדרט היומי והלא מתפשר ‼️", url: "https://www.skool.com/creative-expert-20-4282/classroom/7ef3c007?md=94dccd0126934d8790cdcc17a8930aba" },
  { title: "Slack + Skool - איך להשתמש? 🔦", url: "https://www.skool.com/creative-expert-20-4282/classroom/7ef3c007?md=a31daa10c68745adad2b6a6fac757f03" },
  { title: "מערכת הניהול האישית שלכם 📊", url: "https://www.skool.com/creative-expert-20-4282/classroom/7ef3c007?md=95e143844b8843e0aa390a25be17b788" },
  { title: "מעקב הכנסות/הוצאות (אופציונלי) 📈", url: "https://www.skool.com/creative-expert-20-4282/classroom/7ef3c007?md=6adca1b502214a15a194d31abc83ddf0" },
  { title: "☑️ לפני שאתם עוזבים... הצ׳קליסט", url: "https://www.skool.com/creative-expert-20-4282/classroom/7ef3c007?md=a8a329cfad7c4a978f58ea8e2c8ebdee" },
  { title: "הוכחת יכולות שלב 0 - C.F ⚪", url: "https://www.skool.com/creative-expert-20-4282/classroom/7ef3c007?md=b99ebf51ca8e4e03a5a9ef44221fcf37" },
  { title: "🔴 ברוכים הבאים לשלב 1️⃣ - החזון", url: "https://www.skool.com/creative-expert-20-4282/classroom/71a29e47?md=2c544f3b12ec4aa2b31712cf67e5a985" },
  { title: "1. אתם אלה שיוצרים את המציאות שלכם", url: "https://www.skool.com/creative-expert-20-4282/classroom/71a29e47?md=f6602f0bdcb7460283189c4ee7c58019" },
  { title: "2. ארגז הכלים לגרסא 2.0 שלכם", url: "https://www.skool.com/creative-expert-20-4282/classroom/71a29e47?md=7e52a5b6ba0c4a3299eea7e19de2332a" },
  { title: "3. החזון העתידי שלכם", url: "https://www.skool.com/creative-expert-20-4282/classroom/71a29e47?md=3a0cddba96ea4cf0baedd164eadd04b1" },
  { title: "4. עיצוב הזהות החדשה שלכם", url: "https://www.skool.com/creative-expert-20-4282/classroom/71a29e47?md=31d70625909e444b93e498e03deec301" },
  { title: "5. מספר החופש™ שלכם", url: "https://www.skool.com/creative-expert-20-4282/classroom/71a29e47?md=0fe93c5a96d64fc4a94e0fcb0f7a6047" },
  { title: "6. ™חיוביות קיצונית", url: "https://www.skool.com/creative-expert-20-4282/classroom/71a29e47?md=c22d29a1a57246e5bc73781bbd4109bc" },
  { title: "7. עיצוב השבוע המושלם", url: "https://www.skool.com/creative-expert-20-4282/classroom/71a29e47?md=055e0c8a6220480cb9279ed66756b7ba" },
  { title: "8. תגדירו מטרה... וצאו לדרך!", url: "https://www.skool.com/creative-expert-20-4282/classroom/71a29e47?md=6771e60c6d1e40e1911138814f9b9b5c" },
  { title: "הערה חשובה 📚", url: "https://www.skool.com/creative-expert-20-4282/classroom/71a29e47?md=cbc16865e14d4e9d947ab925ddc1378c" },
  { title: "1. The Millionaire Master Plan", url: "https://www.skool.com/creative-expert-20-4282/classroom/71a29e47?md=126f3dcdd52d4ed786405f2fa35c9694" },
  { title: "2. The Mountain Is You (גרסה בעברית)", url: "https://www.skool.com/creative-expert-20-4282/classroom/71a29e47?md=3af25a804a7d44bc83ab4885dc4a7eee" },
  { title: "3. Dollars Flow To Me Easily", url: "https://www.skool.com/creative-expert-20-4282/classroom/71a29e47?md=6649ebc3955746aaa1a8d3f277b07119" },
  { title: "4. (אופציונלי) הסוד", url: "https://www.skool.com/creative-expert-20-4282/classroom/71a29e47?md=9721308b82a44e349cd849b6bdadcda2" },
  { title: "📺 הערה חשובה", url: "https://www.skool.com/creative-expert-20-4282/classroom/71a29e47?md=e0eacf6b91d4463da819b1ab466f6bba" },
  { title: "1. איך לדבר לעצמנו כדי למשוך הצלחה", url: "https://www.skool.com/creative-expert-20-4282/classroom/71a29e47?md=6bfb12a1990c4106b359098ae2ea8698" },
  { title: "2. 19 עקרונות לפיתוח עצמי של מליונרים", url: "https://www.skool.com/creative-expert-20-4282/classroom/71a29e47?md=5f40b1fed9f04a9e8006f11f4256ced1" },
  { title: "3. צפו בזה כל בוקר כדי למשוך שפע", url: "https://www.skool.com/creative-expert-20-4282/classroom/71a29e47?md=4385d68a24c24c4286ff0f14e5af4557" },
  { title: "4. איך לתכנת את המוח שלנו להצלחה", url: "https://www.skool.com/creative-expert-20-4282/classroom/71a29e47?md=d393015f44ea4fe2bf2b6858243915f3" },
  { title: "☑️ לפני שאתם עוזבים... הצ׳קליסט", url: "https://www.skool.com/creative-expert-20-4282/classroom/71a29e47?md=bfb22ae7bf5d4c76881da23da90439c9" },
  { title: "הוכחת יכולות שלב 1 - C.F 🔴", url: "https://www.skool.com/creative-expert-20-4282/classroom/71a29e47?md=d8cf3410435e43fc9eca083c17e37390" },
  { title: "🟠 ברוכים הבאים לשלב 2️⃣ - המודל", url: "https://www.skool.com/creative-expert-20-4282/classroom/c0983e8c?md=b7493f1bc2bd4c40b565ca08c6ce1b7e" },
  { title: "1. הגדרת מושגים", url: "https://www.skool.com/creative-expert-20-4282/classroom/c0983e8c?md=cb77ab4586bf48ce978434611bb8a6e9" },
  { title: "2. העסק שלכם - החוקים שלכם", url: "https://www.skool.com/creative-expert-20-4282/classroom/c0983e8c?md=c4387fe7cb8d4bcfb6badd3a01f6bfb3" },
  { title: "3. איך לשחק את המשחק - ולנצח", url: "https://www.skool.com/creative-expert-20-4282/classroom/c0983e8c?md=ad8be4514b8840d981467872e71bccd9" },
  { title: "4. כמה רציני אתם משחקים את המשחק?", url: "https://www.skool.com/creative-expert-20-4282/classroom/c0983e8c?md=cb19ba108f4347f9ba95615807e860ec" },
  { title: "6. מנוע המומחיות™ - מפת הדרכים", url: "https://www.skool.com/creative-expert-20-4282/classroom/c0983e8c?md=4a08f22fea104e8e89b8f25111a1129b" },
  { title: "7. מנוע המומחיות בפעולה - איך זה עובד?", url: "https://www.skool.com/creative-expert-20-4282/classroom/c0983e8c?md=0b3cd1f0a2c64333b79b8608a7414bff" },
  { title: "8. ״הדבר האחד״ הבא שלכם", url: "https://www.skool.com/creative-expert-20-4282/classroom/c0983e8c?md=26a99e0052bd4774be7b08cb9a1be25c" },
  { title: "9. מלכודת הגדילה + בניית מומנטום", url: "https://www.skool.com/creative-expert-20-4282/classroom/c0983e8c?md=db44f1f6a7d144b0b1b542128e44e960" },
  { title: "10. ה״סטאפ״ שלכם", url: "https://www.skool.com/creative-expert-20-4282/classroom/c0983e8c?md=3c5fe3d09a8e47718f46db0ef0241e0f" },
  { title: "1. Expert Secrets", url: "https://www.skool.com/creative-expert-20-4282/classroom/c0983e8c?md=c28095c30a7e4634af2e3a855bfa0cc0" },
  { title: "2. Steal Like An Artist", url: "https://www.skool.com/creative-expert-20-4282/classroom/c0983e8c?md=5d3c98edcc1f45fab09030dacb99b08f" },
  { title: "☑️ לפני שאתם עוזבים... הצ׳קליסט", url: "https://www.skool.com/creative-expert-20-4282/classroom/c0983e8c?md=a3794cbf2b3e40a3aeb21ae7793d2d7d" },
  { title: "הוכחת יכולות שלב 2 - C.F 🟠", url: "https://www.skool.com/creative-expert-20-4282/classroom/c0983e8c?md=9bc0a65f376f43fea90cce37e155fbeb" },
  { title: "🟡 ברוכים הבאים לשלב 3️⃣ - לספק", url: "https://www.skool.com/creative-expert-20-4282/classroom/bc7b44a7?md=280b78332edf4c4ba16baf694255568d" },
  { title: "1. המסע שלי + המלצות", url: "https://www.skool.com/creative-expert-20-4282/classroom/bc7b44a7?md=4bc8fac6b8f448cf8d25129763a699b0" },
  { title: "2. ™️מבוא - הצעה מבוססת תוצאה", url: "https://www.skool.com/creative-expert-20-4282/classroom/bc7b44a7?md=1b1d102a45ac44b7b5bb3cc46fb6ff30" },
  { title: "3. הלקוח החלומי העתידי", url: "https://www.skool.com/creative-expert-20-4282/classroom/bc7b44a7?md=6d9c1f017a0140bca179adc8c8c5256e" },
  { title: "4. הנישה האולטימטיבית", url: "https://www.skool.com/creative-expert-20-4282/classroom/bc7b44a7?md=ed25807843b04762aa891c4907b10620" },
  { title: "5. לדבר בשפה שלהם", url: "https://www.skool.com/creative-expert-20-4282/classroom/bc7b44a7?md=4dbdb13176e34cc1b22a05e20331f526" },
  { title: "6. ™️המודל הויזואלי", url: "https://www.skool.com/creative-expert-20-4282/classroom/bc7b44a7?md=6e2bc8fc5d3a49ee97a6ef400370dff8" },
  { title: "7. איך לאסוף הוכחות", url: "https://www.skool.com/creative-expert-20-4282/classroom/bc7b44a7?md=a8588d0dacf74354aa4af998ab278dd0" },
  { title: "(Draft) 8. מיתוג ההצעה ויצירת שיטות", url: "https://www.skool.com/creative-expert-20-4282/classroom/bc7b44a7?md=bbf4590d2875411abd02aa03fcabf9de" },
  { title: "1. תמחור ההצעה + גביית תשלום", url: "https://www.skool.com/creative-expert-20-4282/classroom/bc7b44a7?md=d4502a06000142a7991400c12b6f24d5" },
  { title: "2. אריזת ההצעה: מבנה ״היהלום״", url: "https://www.skool.com/creative-expert-20-4282/classroom/bc7b44a7?md=6cabc4031dfa4744b7c09c5a565e5e67" },
  { title: "3. בניית מפת דרכים", url: "https://www.skool.com/creative-expert-20-4282/classroom/bc7b44a7?md=783c4ebf67254f3ea9e2744da59dd210" },
  { title: "4. 01 מסמך ההצעה: גרסה", url: "https://www.skool.com/creative-expert-20-4282/classroom/bc7b44a7?md=51d370cf3f5d4f54b221eceb706703a8" },
  { title: "(Draft) 5. איך להשיק ולמכור את ההצעה", url: "https://www.skool.com/creative-expert-20-4282/classroom/bc7b44a7?md=5ee47ba739ea4b8c8e0bfeffc6f3f184" },
  { title: "5. Off-Boarding + המשכיות", url: "https://www.skool.com/creative-expert-20-4282/classroom/bc7b44a7?md=28a083d3704e4fdea1aa1fe7718dcb9e" },
  { title: "1. World-Class™️ - יצירת חווית לקוח", url: "https://www.skool.com/creative-expert-20-4282/classroom/bc7b44a7?md=4dea63786e614015a6991a7a6eebc817" },
  { title: "2. Onboarding תהליך קליטת לקוח", url: "https://www.skool.com/creative-expert-20-4282/classroom/bc7b44a7?md=523d1d06bb1948e0abcc9ae2b8b7fae7" },
  { title: "3. (בקרוב) Like A Boss איך להוביל פגישות", url: "https://www.skool.com/creative-expert-20-4282/classroom/bc7b44a7?md=4c125535dae94d95883fb74fe43bd4df" },
  { title: "100M$ Offer - Alex Hormozi", url: "https://www.skool.com/creative-expert-20-4282/classroom/bc7b44a7?md=6a0543a1abf34036a60d141159bb448c" },
  { title: "The Business Of Expertise by David C. Baker", url: "https://www.skool.com/creative-expert-20-4282/classroom/bc7b44a7?md=fed00535342e4a3f891b5fa8e40e2962" },
  { title: "🟡 3 הוכחת יכולות שלב - C.F", url: "https://www.skool.com/creative-expert-20-4282/classroom/bc7b44a7?md=e4c3a8cb3f914e4a830ad20b5153f10f" },
  { title: "ברוכים הבאים לספרינט הכסף! 💸", url: "https://www.skool.com/creative-expert-20-4282/classroom/4e72083b?md=ab19874e66424d1aa6c6db023721ad53" },
  { title: "⚡️ איך מתחילים: ספרינט ₪10,000", url: "https://www.skool.com/creative-expert-20-4282/classroom/4e72083b?md=daac6ceff3524549a0c1be34b866ff06" },
  { title: "תפריט הכסף™️ 💰 (המשחקים לספרינט)", url: "https://www.skool.com/creative-expert-20-4282/classroom/4e72083b?md=5108640462cb47c8b80d3add0598164f" },
  { title: "🫵 בחרו את המהלכים שלכם", url: "https://www.skool.com/creative-expert-20-4282/classroom/4e72083b?md=0f05e47d392d49859142eea2604f5f8a" },
  { title: "💬 ™️בליץ הודעות", url: "https://www.skool.com/creative-expert-20-4282/classroom/4e72083b?md=2f7139377adb4a938f8ff78b6e0a0b49" },
  { title: "🔥 ™️הרשימה החמה", url: "https://www.skool.com/creative-expert-20-4282/classroom/4e72083b?md=0dcf6b55f6c049df88e483107e1c940a" },
  { title: "⚡️ ™️48 פלאש", url: "https://www.skool.com/creative-expert-20-4282/classroom/4e72083b?md=107921bc4fb240aca9443bd137eacf3b" },
  { title: "💭 הזמנה ללקוח חלומי", url: "https://www.skool.com/creative-expert-20-4282/classroom/4e72083b?md=cd33bf4d5580481597920b7afffa44d0" },
  { title: "🚀 ™️השקת ״קבוצת ניסוי״", url: "https://www.skool.com/creative-expert-20-4282/classroom/4e72083b?md=697156c42edf431682527c82cf6733c3" },
  { title: "🎥 ™️הצעת ״מאחורי הקלעים״", url: "https://www.skool.com/creative-expert-20-4282/classroom/4e72083b?md=87308b2c2e684677ae3eebdb4b1ea3b8" },
  { title: "🔄 ™️הקאמבק הגדול", url: "https://www.skool.com/creative-expert-20-4282/classroom/4e72083b?md=9539ce2c7b2a414bbc6f53db269c49e0" },
  { title: "♻️ הצעת המשך", url: "https://www.skool.com/creative-expert-20-4282/classroom/4e72083b?md=af4a3b936bae4ce187eb07294c306c77" },
  { title: "🎯 ™️נסה את מזלך", url: "https://www.skool.com/creative-expert-20-4282/classroom/4e72083b?md=7366b055e8c34dc3a2b1028ed0ea8622" },
  { title: "הוכחת יכולות שלב הספרינט - C.F 💰", url: "https://www.skool.com/creative-expert-20-4282/classroom/4e72083b?md=e931b0c5121e482e9a669db518662cb5" },
  { title: "ברוכים הבאים לשלב 4️⃣ - לבלוט 🟢", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=37603e5266274d89bb9ff6e31cfa3fc5" },
  { title: "🔬 Creative Content Lab™ - מערכת תוכן", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=e0ad63f3c1b84ab798d9fde5bcde50b9" },
  { title: "?באיזה פלטפורמה לבחור", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=15689b83036341f092a767b6612d4a41" },
  { title: "בחירת פורמטים ליצירת תוכן", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=e938a2b2ae8d4fe597af222d8ace1dc3" },
  { title: "אופטימיזציה לפרופיל", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=e859d6b65ddc4c578523b839fb345db8" },
  { title: "!מתחייבים, ויוצאים לדרך", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=68388119e9e44ef8bf201ae1bc565bfc" },
  { title: "Creative Expert™️ - הסטנדרטים של", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=a481349975334c1e9a139b3dd9f45ee2" },
  { title: "המטרה של תוכן ממגנט", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=3c823109240440bda878e8538ff7d1e2" },
  { title: "״הרעיונות הגדולים״ שלכם", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=ae01cbeb06ec4f9b8194182c64fc0d8b" },
  { title: "מציאת נושאים לתוכן", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=b3f57316f9474046a4a793de54bb33d0" },
  { title: "לא מייצרים תוכן, מחלצים אותו", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=f40216dc8c2b4630b60239a91807ea95" },
  { title: "המרכיבים ליצירת פיסת תוכן ״ממגנטת״", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=03a1f1764f0940c29cda7029a17f52fa" },
  { title: "(Draft) הלו״ז השבוע - תכנון תוכן לשבוע", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=1ad109efbc104b37ab439cd6dff797ac" },
  { title: "™הסדנה המלאה: המבנה לתוכן ממגנט", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=10cb3d23e34e4eacb43f704364e5a7a1" },
  { title: "™️מודל האישיות המושכת", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=9a0f6e3981c24a20aa1652a4f27a6b8d" },
  { title: "הפורמולה לתוכן קצר (צ׳קליסט)", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=655fd74d2669469c80630a3eb9be87b6" },
  { title: "איך ״לגנוב״ ולגדול", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=602bf2bff70a41daac13ed60fd7d2e23" },
  { title: "(Draft) התהליך שלי ליצירת תוכן", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=6faf2bfd7deb481692ed773aff29e31d" },
  { title: "טקטיקות ללידים מ-״חם״ ל-״קר״", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=64f987d9e0b04688bb73f11a4c5db3fb" },
  { title: "אסטרטגיית סטורי", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=0d22a15117564e8891e44b6e08dddf11" },
  { title: "מוצר ״רפאים״ (מגנט)", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=f4ce67a9ca5f4e858502469b50c33689" },
  { title: "אוטומציות ManyChat (בקרוב)", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=f24a27ac6538438989c69c5171e31bc5" },
  { title: "Building A Story Brand by Donald Miller", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=3640227e37f44dc998b6dad8474a4291" },
  { title: "$100m Leads by Alex Hormozi", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=71ed62cc885641c1ab4efa657e35f4b9" },
  { title: "This Is Marketing By Seth Godin", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=bc1d2cf17eea45aa8bb4711eaa5b7cfa" },
  { title: "🟢 4 הוכחת יכולות שלב - C.F", url: "https://www.skool.com/creative-expert-20-4282/classroom/9a477801?md=aa5a66bee2604cb9a41e64b26acc78e7" },
  { title: "🔵 ברוכים הבאים לשלב 5 - להוביל", url: "https://www.skool.com/creative-expert-20-4282/classroom/afaa275a?md=83f6965c50164ed1bcfa1d6838e72daa" },
  { title: "1. ™תהליך המכירה המלא - אבחון ממוקד", url: "https://www.skool.com/creative-expert-20-4282/classroom/afaa275a?md=337a56abc2ed4bf5af835127309a20c3" },
  { title: "2. מהודעות לסגירה - חלק 1: אסטרטגיה", url: "https://www.skool.com/creative-expert-20-4282/classroom/afaa275a?md=c03267fe45304f018962e9f63a560311" },
  { title: "3. מהודעות לסגירה - חלק 2: טקטיקה", url: "https://www.skool.com/creative-expert-20-4282/classroom/afaa275a?md=ebe1e7222df0424b8276dd86ed639690" },
  { title: "4. הגדרת חשבון לקביעת פגישות Calendly", url: "https://www.skool.com/creative-expert-20-4282/classroom/afaa275a?md=97e5b9de20c9459a9e151241ff5b607e" },
  { title: "5. המבנה לשיחת התאמה ראשונית (20 דק׳)", url: "https://www.skool.com/creative-expert-20-4282/classroom/afaa275a?md=702732b6da6e483ea9fc2c637cbb5ec2" },
  { title: "6. שיחת אבחון - התסריט לניהול שיחה", url: "https://www.skool.com/creative-expert-20-4282/classroom/afaa275a?md=dfaa1567694e4ad19e2fddf97c901c00" },
  { title: "1. יצירת ״תיק פרויקט אסטרטגי״ (לא תיק עבודות)", url: "https://www.skool.com/creative-expert-20-4282/classroom/afaa275a?md=a11280cdf5534be7b5d4bc13c3b89735" },
  { title: "2. הפלייבוק המלא ליצירת ״נכס המרה״ VSL", url: "https://www.skool.com/creative-expert-20-4282/classroom/afaa275a?md=be63d60f95ef4ac1b932537f8b66175d" },
  { title: "New page", url: "https://www.skool.com/creative-expert-20-4282/classroom/af42a899?md=9a6fda3888fc4a0b94d7c11dc074f151" },
  { title: "New page", url: "https://www.skool.com/creative-expert-20-4282/classroom/220f27e3?md=fdb1da84720b485ea5dafe80c8047ca4" },
];

// ── Parse classroom ID from URL ──────────────────────────────────
function getClassroomId(url) {
  const match = url.match(/classroom\/([a-f0-9]+)/);
  return match ? match[1] : null;
}

// ── Main import ──────────────────────────────────────────────────
async function run(dryRun = false) {
  console.log(dryRun ? '🔍 DRY RUN\n' : '🚀 Importing...\n');

  // Group lessons by module
  const moduleGroups = {};
  RAW_LESSONS.forEach((lesson, i) => {
    const classroomId = getClassroomId(lesson.url);
    if (!classroomId || !MODULE_MAP[classroomId]) return;
    if (!moduleGroups[classroomId]) moduleGroups[classroomId] = [];
    moduleGroups[classroomId].push({ ...lesson, sort_order: i });
  });

  // Upsert modules
  const modules = Object.entries(MODULE_MAP).map(([, m]) => m);
  console.log(`Modules: ${modules.length}`);
  if (!dryRun) {
    const { error } = await supabase.from('training_modules').upsert(modules, { onConflict: 'key' });
    if (error) { console.error('modules upsert error:', error); process.exit(1); }
  }

  // Upsert lessons per module
  let totalLessons = 0;
  for (const [classroomId, lessons] of Object.entries(moduleGroups)) {
    const module = MODULE_MAP[classroomId];
    console.log(`  ${module.title}: ${lessons.length} שיעורים`);

    const rows = lessons.map((l, i) => ({
      module_key: module.key,
      title: l.title,
      sort_order: i,
      skool_url: l.url,
      loom_url: null,
      content_md: null,
    }));

    if (!dryRun) {
      const { error } = await supabase.from('training_lessons')
        .upsert(rows, { onConflict: 'module_key,title' });
      if (error) { console.error(`lessons upsert error (${module.key}):`, error); }
    }
    totalLessons += lessons.length;
  }

  console.log(`\n✅ ${modules.length} מודולים, ${totalLessons} שיעורים`);
}

const isDryRun = process.argv.includes('--dry-run');
run(isDryRun);
