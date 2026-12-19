export type ReactionKind = 'like' | 'love' | 'dislike' | 'haha' | 'sad' | 'cry' | 'vomit' | 'middle' | 'angry' | 'wow' | 'clap' | 'fire';

export type Reactions = Record<ReactionKind, number>;

export interface CommentMedia {
  kind: 'photo' | 'voice';
  url: string;
  duration?: number;
}

export interface CommentItem {
  id: string;
  content: string;
  authorAlias?: string;
  createdAt: string;
  mine?: boolean;
  /** Created locally on this device (editable/deletable). */
  isLocal?: boolean;
  /** Upvote/helpful count. */
  likes?: number;
  /** Downvote/disagree count. */
  dislikes?: number;
  /** Whether the viewer liked it (from the server; device-only likes are kept apart). */
  liked?: boolean;
  /** Whether the viewer disliked it (from the server; device-only dislikes are kept apart). */
  disliked?: boolean;
  /** Display name of the comment this replies to (flat thread, one level deep). */
  replyTo?: string;
  /** Id of the thread's top-level comment when this is a reply. */
  parentId?: string;
  /** Id of the exact comment this answers (the top-level comment, or a reply in its thread). */
  replyToId?: string;
  /** Written by the anonymous confessor who posted the confession. */
  asConfessor?: boolean;
  /** A photo or voice note attached to the reply. */
  media?: CommentMedia;
}

export interface Confession {
  id: string;
  number: number;
  content: string;
  authorAlias?: string;
  authorGender?: 'male' | 'female' | null;
  category: string;
  categoryAm: string;
  createdAt: string;
  reactions: Reactions;
  comments: number;
  media?: { type: 'image' | 'video'; url: string };
  mature?: boolean;
}

export interface Category {
  slug: string;
  en: string;
  am: string;
  emoji: string;
  mature?: boolean;
}

export const categories: Category[] = [
  { slug: 'crush', en: 'Crush', am: 'የልብ ስሜት', emoji: '💘' },
  { slug: 'love-relationships', en: 'Love & Relationships', am: 'ፍቅር', emoji: '💌' },
  { slug: 'sex', en: 'Love & Sex · 18+', am: 'ፍቅርና ጾታ · 18+', emoji: '🔥', mature: true },
  { slug: 'friendship', en: 'Friendship', am: 'ጓደኝነት', emoji: '🤝' },
  { slug: 'school', en: 'School', am: 'ትምህርት', emoji: '📚' },
  { slug: 'career', en: 'Career', am: 'ሙያ', emoji: '💼' },
  { slug: 'personal', en: 'Personal', am: 'የግል', emoji: '🌱' },
  { slug: 'family', en: 'Family', am: 'ቤተሰብ', emoji: '🏠' },
  { slug: 'money', en: 'Money', am: 'ገንዘብ', emoji: '💸' },
  { slug: 'faith', en: 'Faith', am: 'እምነት', emoji: '🕊️' },
  { slug: 'funny', en: 'Funny', am: 'አስቂኝ', emoji: '😂' },
  { slug: 'other', en: 'Other', am: 'ሌላ', emoji: '🗂️' },
];

export const categoryBySlug = (slug: string) => categories.find((c) => c.slug === slug);

export const categoryOf = (post: Pick<Confession, 'category' | 'categoryAm'>) =>
  categories.find((c) => c.en === post.category || c.am === post.categoryAm) ?? categoryBySlug('other');

export const isMature = (post: Pick<Confession, 'category' | 'categoryAm' | 'mature'>) =>
  post.mature === true || categoryOf(post)?.mature === true;

/** Shown only when the API is unreachable, always labelled as demo. */
export const demoFeed: Confession[] = [
  {
    id: 'demo-long-3',
    number: 24,
    authorGender: 'male',
    content:
      'For three years we have caught the same 6:50 AM bajaj near Kebele 04 without ever exchanging more than "Morning" and handing coins toward the driver.\n\nIn first year I noticed you only because you always carried a faded blue notebook and insisted on sitting by the side window even when the Debre Birhan wind felt like ice. In second year we got caught outside the main gate during a sudden July downpour. You held your umbrella out just enough to cover half my shoulder without saying a word, and both of us pretended the rain wasn’t soaking our shoes.\n\nLast week, walking back from rehearsal for senior project defenses, you dropped your folder near the eucalyptus trees. When I picked it up and handed it back, you laughed and said, "You have been saving me since freshman year." My brain completely froze. All I managed to say was "No problem" and walk faster toward the library like I had somewhere urgent to be.\n\nGraduation clearance starts in three weeks. I keep writing out a message in my notes app and deleting it before I send anything. If you read DBU Secret and remember a rainy Tuesday by the gate with one broken umbrella — wait five extra minutes at the Kebele corner tomorrow. I promise I will finally learn your name before we both leave this town.',
    category: 'Love & Relationships',
    categoryAm: 'ፍቅር',
    createdAt: 'now',
    reactions: { like: 412, love: 186, dislike: 3, haha: 14, sad: 29, cry: 11, vomit: 1, middle: 1, angry: 5, wow: 11, clap: 3, fire: 2 },
    comments: 4,
  },
  {
    id: 'demo-long-4',
    number: 23,
    authorGender: 'female',
    content:
      'በየወሩ ከቤት የሚላክልኝ የኪስ ገንዘብ ትንሽ ቢሆንም፣ ታናሽ እህቴ የ12ኛ ክፍል ብሔራዊ ፈተና ልትወስድ ስትዘጋጅ ግማሹን ወደ እሷ መላክ ጀመርኩ። ለእናቴ ምንም አልተናገርኩም፤ እህቴም በልዩ ጥናት መጽሐፍት እንዳታጣ ብዬ ብቻ ነበር።\n\nበግቢ ውስጥ ግን ቀናቱ ቀላል አልነበሩም። ጓደኞቼ ማታ ወደ ካፍቴሪያ ወይም ሻይ ቤት ሲጠሩኝ "ዛሬ ጾም ነኝ" ወይም "ቀድሜ በልቻለሁ" እያልኩ ብዙ ምሽቶችን በዳቦና በውሃ አሳልፌያለሁ። አንዳንድ ቀን ደግሞ የዶርም ክፍላችን ውስጥ መብራት ሲጠፋ በስልኬ ብርሃን እያነበብኩ ሆዴ ሲጮህ በዝምታ እስቅ ነበር።\n\nዛሬ ጠዋት እህቴ ደውላ የፈተናዋን ውጤት ስትነግረኝ በደስታ ድምጿ ተሰበረ። "ወንድሜ አንተ ባትረዳኝ ኖሮ እዚህ አልደርስም ነበር" ስትለኝ፣ ከግቢው የአትክልት ስፍራ ጀርባ ቆሜ ለአምስት ደቂቃ ያህል በዝምታ አለቀስኩ። ለማንም ያልተናገርኩት ድካሜ ሁሉ በአንድ ደቂቃ ውስጥ ዋጋ ያገኘ መሰለኝ።\n\nአንዳንድ ጊዜ እዚህ ግቢ ውስጥ እያንዳንዳችን ከፈተናና ከውጤት ውጪ የምንሸከመው ሌላ ጸጥ ያለ ኃላፊነት አለ። ዛሬ ግን ለመጀመሪያ ጊዜ ድካሜ ሳይሆን ኩራቴ በልጦብኛል።',
    category: 'Family',
    categoryAm: 'ቤተሰብ',
    createdAt: '4m',
    reactions: { like: 528, love: 245, dislike: 1, haha: 4, sad: 94, cry: 63, vomit: 0, middle: 6, angry: 3, wow: 9, clap: 1, fire: 4 },
    comments: 3,
  },
  {
    id: 'demo-long-5',
    number: 22,
    content:
      'In my second year I walked into the Registrar building with shaking hands and asked to transfer out of the department my whole extended family bragged about at holidays.\n\nFor eighteen months I sat in morning lectures feeling like an actor who had wandered onto the wrong stage. Everyone around me seemed energized by formulas I had to memorize three times just to pass midterms. Every time I thought about switching to Computer Science, I pictured my uncle asking "So what exactly will you become?" at Meskel.\n\nThe hardest week wasn’t telling my parents — it was the first month in the new department, starting from scratch with freshmen two years younger than me while my old classmates were already talking about internships. I sat in the back row with a borrowed laptop whose battery died after twenty minutes, convinced I had ruined my timeline forever.\n\nTwo years later, yesterday afternoon our team presented our final-year software prototype and got invited to demo it at the regional innovation fair. My old classmate from Block 7 happened to walk past the hall, stopped to watch, and texted me afterward: "You look like yourself again." I didn’t realize how much energy it takes to pretend you belong somewhere you don’t.\n\nIf you are sitting in the wrong lecture hall this semester terrified of starting over: losing one year to find the right room is cheaper than spending forty years pretending.',
    category: 'School',
    categoryAm: 'ትምህርት',
    createdAt: '9m',
    reactions: { like: 641, love: 172, dislike: 4, haha: 7, sad: 48, cry: 19, vomit: 1, middle: 7, angry: 1, wow: 7, clap: 4, fire: 6 },
    comments: 3,
  },
  {
    id: 'demo-long-6',
    number: 21,
    content:
      'Four strangers got assigned to the same room in Block 14 during freshman registration, and on the first night none of us spoke more than five words while unpacking.\n\nFour years later, we have one worn-out kettle with a taped handle, three mismatched spoons nobody claims, and an entire calendar of inside jokes that would take an hour to explain to anyone outside our door. During sophomore finals, when the power went out across the whole block at 11 PM, we pushed two beds together under one rechargeable lamp and read aloud from each other’s notebooks until 4 AM — even though two of us were in completely different colleges.\n\nLast night we started packing boxes because clearance ends next Friday. Everybody kept making jokes about how much quieter life will be without someone playing music in the shower or borrowing chargers without asking. Nobody said the quiet part out loud: that after next week, the four of us might never live in the same city again.\n\nTo my roommates — if you somehow see this before Friday, thank you for turning a cold concrete room into the only home I wanted to come back to.',
    category: 'Friendship',
    categoryAm: 'ጓደኝነት',
    createdAt: '15m',
    reactions: { like: 489, love: 214, dislike: 2, haha: 23, sad: 112, cry: 37, vomit: 0, middle: 3, angry: 6, wow: 5, clap: 2, fire: 0 },
    comments: 2,
  },
  {
    id: 'demo-long-7',
    number: 20,
    content:
      'ይህን ሴሚስተር ጭንቀት ሲበዛብኝ ከጠዋቱ 11፡30 ላይ ከዶርም እወጣና ከግቢው ጀርባ ባለው ጸጥ ያለ ኮረብታ ላይ ለብቻዬ እራመዳለሁ።\n\nደብረ ብርሃን በጠዋት ብርድ ቢኖራትም ጭጋጉ ቀስ ብሎ ሲነሳ እና ከሩቅ የጸሎት ድምፅ ሲሰማ ውስጤ ያለው ጫጫታ ዝም ይላል። ለወራት ያህል "እግዚአብሔር ሆይ ለምን ሁሉም ነገር በአንዴ ከበደ?" ብዬ ስጠይቅ ነበር፤ መልስ የማላገኝ ይመስለኝ ነበር። አሁን ግን የተረዳሁት ነገር ቢኖር መልሱ ሁልጊዜ በድምፅ አይመጣም — አንዳንዴ የሚመጣው ለቀጣዩ ቀን ትንሽ ጽናት በመስጠት ነው።\n\nይህን የምጽፈው በእምነት ውስጥ ጥርጣሬ ወይም ድካም ሲሰማው ብቻውን እንደሆነ ለሚያስብ ማንኛውም ተማሪ ነው። ጠዋት ላይ ከባድ ቢመስልም ቀስ በቀስ ይነጋል።',
    category: 'Faith',
    categoryAm: 'እምነት',
    createdAt: '22m',
    reactions: { like: 376, love: 138, dislike: 5, haha: 2, sad: 41, cry: 24, vomit: 1, middle: 4, angry: 4, wow: 3, clap: 0, fire: 2 },
    comments: 2,
  },
  {
    id: 'demo-long-8',
    number: 19,
    content:
      'Since graduation is almost here, here is an honest letter to every first-year student feeling lost in their first month on campus.\n\nNobody tells you that the loudest people in week one are usually just as nervous as the quiet ones. You do not need to have your career mapped out before semester two, and getting a bad grade on your first quiz does not mean you do not belong here.\n\nThree things actually changed my four years at DBU:\n1) Going to office hours once when I failed a lab instead of hiding in my dorm out of embarrassment. That twenty-minute talk saved my entire semester.\n2) Joining one small club workshop even though I knew nobody in the room. Every real opportunity I found after year two came from someone I met at that table.\n3) Stopping the habit of comparing my path at the canteen with people who have completely different lives and responsibilities.\n\nTake care of your sleep, check on your quiet friends, and ask for help early. Four years look endless in freshman October, and then suddenly you are carrying your suitcase down the main road wondering where they went.',
    category: 'Career',
    categoryAm: 'ሙያ',
    createdAt: '35m',
    reactions: { like: 719, love: 194, dislike: 3, haha: 9, sad: 57, cry: 18, vomit: 0, middle: 0, angry: 2, wow: 1, clap: 3, fire: 4 },
    comments: 3,
  },
  {
    id: 'demo-long-1',
    number: 18,
    content:
      'Last night the library guard turned the lights off twice and I still did not move. I had four pages of notes, one half-finished essay, and a message from home asking whether I had eaten. I said yes. I had not. Somewhere around midnight a girl at the next table slid a packet of biscuits across without looking up, the way you feed a stray cat you have decided to befriend but not discuss. We never spoke. She packed up at two and left a note under my laptop: "Sleep is part of the degree." I want to say I went home after that. I finished the essay at four, fell asleep on it, and woke up with a keyboard print on my cheek. But I have been thinking about that note all week. I do not know her name, I will probably never thank her, and still it is the kindest thing anyone has done for me this semester. So this is my confession: I am not surviving university because I am strong. I am surviving because strangers keep quietly deciding to be kind, and I keep quietly accepting it.',
    category: 'School',
    categoryAm: 'ትምህርት',
    createdAt: '1m',
    reactions: { like: 268, love: 115, dislike: 4, haha: 19, sad: 88, cry: 7, vomit: 2, middle: 8, angry: 0, wow: 12, clap: 1, fire: 6 },
    comments: 3,
  },
  {
    id: 'demo-long-2',
    number: 17,
    content:
      'ወደ ቤት ስደውል ሁልጊዜ ድምፄን አስተካክላለሁ። እናቴ እንደምትጠይቀኝ "እንዴት ነህ?" ስትል ሁልጊዜ "ደህና ነኝ" እላለሁ። እውነቱ ግን ይህ ሳምንት በጣም ከባድ ነበር። አንድ ፈተና ጠፋብኝ፣ የቡድን ስራችን ተበታተነ፣ እና ለሁለት ቀናት ከአልጋዬ ላይ ሳልወጣ ብቻ ተኛሁ። ጓደኞቼ "ምን ሆነህ?" ሲሉኝ "ደክሜኛል" እላለሁ፣ ነገር ግን ደክሞኝ አይደለም። ብቻ ተስፋ ቆርጬ ነበር። ለምን እንደሆነ አላውቅም። ሁሉም ሰው እየተጣደፈ ይመስላል፣ እኔ ደግሞ በቦታዬ ቆሜ አያለሁ። ይህን ለማንም አልኩትም። ዛሬ ግን ለመጀመሪያ ጊዜ እውነቱን ልጽፍ ወሰንኩ። ምናልባት የሚያነበው አንተም ሳታውቅ ተመሳሳይ ነገር እያለፈብህ ሊሆን ይችላል። አንድ ሰው ቢያውቅ ብቻ ቀላል ይሆናል ብዬ አላምንም፣ ግን መጻፉ ትንሽ አቃለለኝ።',
    category: 'Personal',
    categoryAm: 'የግል',
    createdAt: '3m',
    reactions: { like: 143, love: 64, dislike: 2, haha: 3, sad: 96, cry: 4, vomit: 1, middle: 4, angry: 5, wow: 10, clap: 4, fire: 0 },
    comments: 2,
  },
  {
    id: 'demo-photo-4',
    number: 16,
    content:
      'Recorded the walk between classes today. Somebody was playing music near the big tree, three people were late, one was running with a projector cable. This is the whole university in seven seconds.',
    category: 'Friendship',
    categoryAm: 'ጓደኝነት',
    createdAt: '2m',
    reactions: { like: 349, love: 92, dislike: 2, haha: 41, sad: 4, cry: 2, vomit: 1, middle: 7, angry: 3, wow: 8, clap: 2, fire: 2 },
    comments: 2,
    media: { type: 'video', url: '/stock/demo-campus-clip.mp4' },
  },
  {
    id: 'demo-photo-1',
    number: 15,
    content:
      'Three hours in the library and I read one page, wrote half a sentence and had the best nap of my life. The silence in here is either peace or a warning. It is always both.',
    category: 'School',
    categoryAm: 'ትምህርት',
    createdAt: '5m',
    reactions: { like: 187, love: 38, dislike: 3, haha: 54, sad: 6, cry: 3, vomit: 2, middle: 8, angry: 1, wow: 6, clap: 0, fire: 4 },
    comments: 2,
    media: { type: 'image', url: '/stock/demo-library.jpg' },
  },
  {
    id: 'demo-photo-2',
    number: 14,
    content:
      'Canteen at 12:05. Front of the line: a normal Tuesday. Back of the line: a different semester. I have attached evidence so you believe me.',
    category: 'Funny',
    categoryAm: 'አስቂኝ',
    createdAt: '26m',
    reactions: { like: 431, love: 52, dislike: 4, haha: 209, sad: 5, cry: 11, vomit: 6, middle: 3, angry: 6, wow: 4, clap: 3, fire: 6 },
    comments: 3,
    media: { type: 'image', url: '/stock/demo-canteen.jpg' },
  },
  {
    id: 'demo-photo-3',
    number: 13,
    content:
      'We met on the first day as three strangers who got put in the same group project. Last week we walked home at midnight still arguing about one slide. Nobody warned me that this is the part I would remember.',
    category: 'Friendship',
    categoryAm: 'ጓደኝነት',
    createdAt: '1h',
    reactions: { like: 612, love: 230, dislike: 5, haha: 18, sad: 34, cry: 6, vomit: 1, middle: 7, angry: 4, wow: 2, clap: 1, fire: 0 },
    comments: 2,
    media: { type: 'image', url: '/stock/demo-campus.jpg' },
  },
  {
    id: 'demo-1',
    number: 12,
    content:
      "To the girl who always sits by the window in the Engineering block — I've been trying to find the courage to say hi for three semesters. This is the closest I've gotten. You probably won't know it's you, but if you do… hi.",
    category: 'Love & Relationships',
    categoryAm: 'ፍቅር',
    createdAt: '12m',
    reactions: { like: 298, love: 164, dislike: 7, haha: 16, sad: 21, cry: 4, vomit: 2, middle: 8, angry: 2, wow: 0, clap: 4, fire: 2 },
    comments: 3,
  },
  {
    id: 'demo-2',
    number: 11,
    content:
      'The library closes at 10 but the guard lets us stay until 10:30 if we all pretend not to notice each other. Shout out to that man. He is carrying this whole campus.',
    category: 'Funny',
    categoryAm: 'አስቂኝ',
    createdAt: '48m',
    reactions: { like: 742, love: 118, dislike: 5, haha: 168, sad: 3, cry: 3, vomit: 1, middle: 4, angry: 0, wow: 11, clap: 2, fire: 4 },
    comments: 2,
  },
  {
    id: 'demo-3',
    number: 10,
    content:
      "I failed two courses last semester and told my mother they were 'under review'. Tomorrow I go home and tell her the truth. I'm not scared of the extra year. I'm scared of her face when I say it.",
    category: 'Personal',
    categoryAm: 'የግል',
    createdAt: '2h',
    reactions: { like: 402, love: 109, dislike: 8, haha: 5, sad: 189, cry: 9, vomit: 3, middle: 3, angry: 5, wow: 9, clap: 0, fire: 6 },
    comments: 2,
  },
  {
    id: 'demo-4',
    number: 9,
    content:
      'Our department has 41 students and one projector that works. If everyone brings 20 birr we can fix the second one before finals. Small things, but they add up.',
    category: 'School',
    categoryAm: 'ትምህርት',
    createdAt: '4h',
    reactions: { like: 215, love: 49, dislike: 6, haha: 8, sad: 4, cry: 2, vomit: 2, middle: 8, angry: 3, wow: 7, clap: 3, fire: 0 },
    comments: 1,
  },
  {
    id: 'demo-5',
    number: 8,
    content:
      "I got my first internship offer yesterday. I haven't told anyone yet because I keep thinking they'll realise it was a mistake and take it back. If you know me — say nothing, just smile at me on Monday.",
    category: 'Career',
    categoryAm: 'ሙያ',
    createdAt: '7h',
    reactions: { like: 470, love: 141, dislike: 5, haha: 9, sad: 28, cry: 5, vomit: 1, middle: 4, angry: 1, wow: 5, clap: 1, fire: 2 },
    comments: 2,
  },
  {
    id: 'demo-6',
    number: 7,
    content:
      'Why do we line up for the canteen like it’s a graduation ceremony? The people at the front are having a completely different day from the people at the back. Walk with me on this.',
    category: 'Funny',
    categoryAm: 'አስቂኝ',
    createdAt: '11h',
    reactions: { like: 198, love: 27, dislike: 5, haha: 66, sad: 2, cry: 3, vomit: 4, middle: 1, angry: 6, wow: 3, clap: 4, fire: 4 },
    comments: 2,
  },
  {
    id: 'demo-7',
    number: 6,
    content:
      'Shout out to the friend who noticed I stopped coming to class and showed up at my dorm with mandazi instead of questions. I didn’t know how to say I needed that. So I’m saying it here.',
    category: 'Friendship',
    categoryAm: 'ጓደኝነት',
    createdAt: '1d',
    reactions: { like: 703, love: 312, dislike: 9, haha: 12, sad: 62, cry: 8, vomit: 1, middle: 1, angry: 4, wow: 1, clap: 2, fire: 6 },
    comments: 1,
  },
  {
    id: 'demo-8',
    number: 5,
    content:
      'Three years here and I still don’t know what I want to do after graduation. Everyone talks like they have a plan. If you’re pretending too, this is your sign that you’re not the only one.',
    category: 'Career',
    categoryAm: 'ሙያ',
    createdAt: '1d',
    reactions: { like: 851, love: 205, dislike: 15, haha: 27, sad: 201, cry: 14, vomit: 5, middle: 5, angry: 2, wow: 12, clap: 0, fire: 0 },
    comments: 2,
  },
  {
    id: 'demo-crush-1',
    number: 4,
    content:
      'You hold the door for everyone but you only smile at me. I have decided that means something. I will not be taking questions at this time.',
    category: 'Crush',
    categoryAm: 'የልብ ስሜት',
    createdAt: '2d',
    reactions: { like: 512, love: 278, dislike: 6, haha: 74, sad: 9, cry: 5, vomit: 2, middle: 5, angry: 0, wow: 10, clap: 3, fire: 2 },
    comments: 4,
  },
  {
    id: 'demo-sex-1',
    number: 3,
    content:
      'Nobody tells you how awkward the first time is. We laughed more than anything else and honestly that made it better. If you are nervous, that is normal — talk to each other first.',
    category: 'Love & Sex · 18+',
    categoryAm: 'ፍቅርና ጾታ · 18+',
    createdAt: '2d',
    reactions: { like: 688, love: 153, dislike: 22, haha: 41, sad: 12, cry: 7, vomit: 14, middle: 2, angry: 5, wow: 8, clap: 1, fire: 4 },
    comments: 6,
    mature: true,
  },
  {
    id: 'demo-money-1',
    number: 2,
    content:
      'My roommate survives on 900 birr a month and still splits bread with me when I am broke. Wealth is not what is in the account.',
    category: 'Money',
    categoryAm: 'ገንዘብ',
    createdAt: '3d',
    reactions: { like: 397, love: 121, dislike: 3, haha: 8, sad: 33, cry: 3, vomit: 1, middle: 4, angry: 3, wow: 6, clap: 4, fire: 6 },
    comments: 2,
  },
  {
    id: 'demo-family-1',
    number: 1,
    content:
      'First in my family to reach university, and every phone call home sounds like a performance review. I love them. I just wish they could ask how I am before asking about my marks.',
    category: 'Family',
    categoryAm: 'ቤተሰብ',
    createdAt: '3d',
    reactions: { like: 934, love: 389, dislike: 5, haha: 6, sad: 288, cry: 16, vomit: 2, middle: 5, angry: 1, wow: 4, clap: 2, fire: 0 },
    comments: 5,
  },
];

/** Demo threads, used only alongside the demo feed. */
export const demoComments: Record<string, CommentItem[]> = {
  'demo-long-3': [
    { id: 'cl3-1', content: 'If you don’t talk to her tomorrow morning the whole Kebele 04 bajaj queue will be disappointed.', createdAt: 'just now', likes: 38 },
    { id: 'cl3-2', content: 'Wait five minutes by the corner and actually say your name this time!', createdAt: 'just now', likes: 24 },
    { id: 'cl3-3', content: 'ነገ ጠዋት በ12፡50 እዚያው ጠብቅ — ሁላችንም ውጤቱን እንጠብቃለን።', createdAt: 'just now', likes: 19 },
    { id: 'cl3-4', content: 'Update us after graduation rehearsal please.', createdAt: 'just now', likes: 11, parentId: 'cl3-1', replyTo: 'Anonymous 1' },
  ],
  'demo-long-4': [
    { id: 'cl4-1', content: 'እግዚአብሔር ይባርክህ ወንድሜ — ይህ የእውነት ትልቅ መስዋዕትነት ነው።', createdAt: '2m', likes: 54 },
    { id: 'cl4-2', content: 'ለእህትህ እንኳን ደስ ያላት! የአንተ ድካም መና አልቀረም።', createdAt: '1m', likes: 31 },
    { id: 'cl4-3', content: 'Reading this from my dorm and tearing up. Proud of both of you.', createdAt: 'just now', likes: 27 },
  ],
  'demo-long-5': [
    { id: 'cl5-1', content: '"Losing one year to find the right room is cheaper than spending forty years pretending." Writing this in my notebook.', createdAt: '6m', likes: 62 },
    { id: 'cl5-2', content: 'I needed to read this exact paragraph today before midterm registration closes.', createdAt: '4m', likes: 29 },
    { id: 'cl5-3', content: 'ትክክለኛ ውሳኔ ወስነሃል። እንኳን ለዚህ አበቃህ!', createdAt: '2m', likes: 18 },
  ],
  'demo-long-6': [
    { id: 'cl6-1', content: 'Block 14 during power cuts builds lifelong friendships. Do not let the group chat go silent after clearance.', createdAt: '11m', likes: 43 },
    { id: 'cl6-2', content: 'The taped kettle with three mismatched spoons is every dorm room in campus history.', createdAt: '7m', likes: 25 },
  ],
  'demo-long-7': [
    { id: 'cl7-1', content: 'የጠዋቱ የደብረ ብርሃን ብርድና ጸጥታ እውነትም አእምሮን ያሳርፋል። በርታ።', createdAt: '15m', likes: 33 },
    { id: 'cl7-2', content: 'Thank you for sharing this calmly. Needed the reminder today.', createdAt: '9m', likes: 16 },
  ],
  'demo-long-8': [
    { id: 'cl8-1', content: 'Office hours after failing a lab really does change everything. Wish I learned that in year one.', createdAt: '24m', likes: 49 },
    { id: 'cl8-2', content: 'Bookmarking this for my younger cousin joining next October.', createdAt: '18m', likes: 22 },
    { id: 'cl8-3', content: 'ለአንደኛ ዓመት ተማሪዎች ከሁሉ የተሻለ ምክር ነው።', createdAt: '12m', likes: 19 },
  ],
  'demo-long-1': [
    { id: 'cl1-1', content: 'The biscuit girl is the real hero of this university.', createdAt: '1m', likes: 19 },
    { id: 'cl1-2', content: 'Sleep is part of the degree. I needed that note too.', createdAt: 'just now', likes: 34 },
    { id: 'cl1-3', content: 'Strangers keeping us alive quietly — that is the whole campus.', createdAt: 'just now', likes: 12, parentId: 'cl1-1', replyTo: 'Anonymous 1' },
  ],
  'demo-long-2': [
    { id: 'cl2-1', content: 'እኔም ተመሳሳይ ነገር አለብኝ። መጻፍህ አቃለለኝ።', createdAt: '2m', likes: 22 },
    { id: 'cl2-2', content: '“ደህና ነኝ” ማለት በጣም የሚከብድ ቃል ሆኗል።', createdAt: 'just now', likes: 14 },
  ],
  'demo-photo-4': [
    { id: 'cp4-1', content: 'The projector cable run is the most accurate thing ever posted here.', createdAt: '1m', likes: 27 },
    { id: 'cp4-2', content: 'ሰላም ያለው ግቢ ግን አሁንም ይመቻል።', createdAt: '30s', likes: 9 },
  ],
  'demo-photo-1': [
    { id: 'cp1-1', content: 'The nap is the only part of the session that counts. Everyone knows this.', createdAt: '4m', likes: 31 },
    { id: 'cp1-2', content: 'ቤተ መጻሕፍቱ ላይ ያደረግኩት ብቸኛው ነገር መተኛት ነው።', createdAt: '2m', likes: 15 },
  ],
  'demo-photo-2': [
    { id: 'cp2-1', content: 'The photo does not capture how long that line actually was.', createdAt: '22m', likes: 18 },
    { id: 'cp2-2', content: 'Front of the line is a myth. Nobody has ever reached it.', createdAt: '18m', likes: 46 },
    { id: 'cp2-3', content: 'Frame this. Campus heritage.', createdAt: '11m', likes: 21 },
  ],
  'demo-photo-3': [
    { id: 'cp3-1', content: 'Group projects give you friends you would never have chosen, and somehow that works.', createdAt: '50m', likes: 29 },
    { id: 'cp3-2', content: 'Midnight arguments over one slide is the real graduation requirement.', createdAt: '36m', likes: 41 },
  ],
  'demo-1': [
    { id: 'c1-1', content: 'The window seat is taken, but the courage is all yours. Go say hi.', createdAt: '9m', likes: 24 },
    { id: 'c1-2', content: 'Three semesters is long enough. Monday. Do it.', createdAt: '6m', likes: 39 },
    { id: 'c1-3', content: 'ይህን ብቻ ነው የምናገረው — ሂድ።', createdAt: '3m', likes: 16 },
  ],
  'demo-2': [
    { id: 'c2-1', content: 'That guard deserves an honorary degree.', createdAt: '40m', likes: 58 },
    { id: 'c2-2', content: 'We all silently agreed. Best unspoken contract on campus.', createdAt: '31m', likes: 23 },
  ],
  'demo-3': [
    { id: 'c3-1', content: 'Telling the truth is the hard part. You are already braver than most.', createdAt: '1h', likes: 44 },
    { id: 'c3-2', content: 'She will be upset and then she will still be your mother. Go.', createdAt: '1h', likes: 63 },
  ],
  'demo-4': [
    { id: 'c4-1', content: 'Count me in for 20 birr. Who is collecting?', createdAt: '3h', likes: 17 },
  ],
  'demo-5': [
    { id: 'c5-1', content: 'You earned it. Impostor feelings are not evidence.', createdAt: '6h', likes: 52 },
    { id: 'c5-2', content: 'Smiling at you on Monday. Taking this seriously.', createdAt: '5h', likes: 28 },
  ],
  'demo-6': [
    { id: 'c6-1', content: 'Front of the line thinks this is a normal Tuesday.', createdAt: '9h', likes: 19 },
    { id: 'c6-2', content: 'The canteen has two speeds: wait and wait longer.', createdAt: '8h', likes: 33 },
  ],
  'demo-7': [
    { id: 'c7-1', content: 'Mandazi over questions. That friend knew exactly what to do.', createdAt: '20h', likes: 47 },
  ],
  'demo-8': [
    { id: 'c8-1', content: 'Nobody has a plan. Some people are just better at sounding like they do.', createdAt: '1d', likes: 71 },
    { id: 'c8-2', content: 'Needed this today. Thank you for posting it.', createdAt: '1d', likes: 25 },
  ],
};

export const reactionMeta: { kind: ReactionKind; en: string; am: string }[] = [
  { kind: 'like', en: 'Like', am: 'ወደድኩት' },
  { kind: 'love', en: 'Love', am: 'በጣም ወደድኩት' },
  { kind: 'dislike', en: 'Dislike', am: 'አልወደድኩትም' },
  { kind: 'haha', en: 'Haha', am: 'አስቂኝ' },
  { kind: 'sad', en: 'Sad', am: 'አሳዘነኝ' },
  { kind: 'cry', en: 'Cry', am: 'አለቀስኩ' },
  { kind: 'vomit', en: 'Vomit', am: 'ያስጠላል' },
  { kind: 'middle', en: 'Middle finger', am: 'ያናድዳል' },
  { kind: 'angry', en: 'Angry', am: 'ተናደድኩ' },
  { kind: 'wow', en: 'Wow', am: 'አስደነቀኝ' },
  { kind: 'clap', en: 'Clap', am: 'አጨበጨብኩ' },
  { kind: 'fire', en: 'Fire', am: 'እሳት ነው' },
];

export function emptyReactions(): Reactions {
  return { like: 0, love: 0, dislike: 0, haha: 0, sad: 0, cry: 0, vomit: 0, middle: 0, angry: 0, wow: 0, clap: 0, fire: 0 };
}
