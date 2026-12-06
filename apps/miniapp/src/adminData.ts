export interface QueueItem {
  id: string;
  number: number;
  category: string;
  categoryAm: string;
  submitted: string;
  content: string;
  media?: 'image' | 'video';
  mediaUrl?: string;
  reports: number;
  flags: string[];
  flagsAm?: string[];
  local?: boolean;
}

export const demoQueue: QueueItem[] = [
  {
    id: 'q-29',
    number: 29,
    category: 'School',
    categoryAm: 'ትምህርት',
    submitted: '4m',
    content:
      'Our department has 41 students and one projector that works. If everyone brings 20 birr we can fix the second one before finals. Small things, but they add up.',
    reports: 0,
    flags: [],
  },
  {
    id: 'q-28',
    number: 28,
    category: 'Personal',
    categoryAm: 'የግል',
    submitted: '18m',
    content:
      'I failed two courses last semester and told my mother they were "under review". Tomorrow I go home and tell her the truth. I am not scared of the extra year — I am scared of her face when I say it.',
    reports: 2,
    flags: ['Possible family details'],
    flagsAm: ['የቤተሰብ ዝርዝር ሊሆን ይችላል'],
  },
  {
    id: 'q-27',
    number: 27,
    category: 'Love & Relationships',
    categoryAm: 'ፍቅር',
    submitted: '32m',
    content:
      'To the girl who always sits by the window in the Engineering block: I have been trying to find the courage to say hi for three semesters. If you read this and you know it is you, meet me at the library steps on Friday.',
    media: 'image',
    mediaUrl: '/stock/demo-library.jpg',
    reports: 0,
    flags: ['Names a location and time'],
    flagsAm: ['ቦታና ሰዓት ይጠቅሳል'],
  },
  {
    id: 'q-26',
    number: 26,
    category: 'Career',
    categoryAm: 'ሙያ',
    submitted: '1h',
    content:
      'I got my first internship offer yesterday and I have told nobody, because I keep thinking they will realise it was a mistake and take it back.',
    reports: 0,
    flags: [],
  },
  {
    id: 'q-25',
    number: 25,
    category: 'Friendship',
    categoryAm: 'ጓደኝነት',
    submitted: '2h',
    content:
      'Shout out to the friend who noticed I stopped coming to class and showed up at my dorm with mandazi instead of questions. I did not know how to say I needed that.',
    media: 'video',
    mediaUrl: '/stock/demo-campus-clip.mp4',
    reports: 1,
    flags: ['Review the attached clip'],
    flagsAm: ['የተያያዘውን ቪዲዮ ይመልከቱ'],
  },
];

export const rejectReasons = [
  { id: 'identifies', en: 'Identifies someone', am: 'ማንነት ይገልጻል' },
  { id: 'harmful', en: 'Harmful or abusive', am: 'ጎጂ ወይም ስድብ' },
  { id: 'spam', en: 'Spam or advertising', am: 'ስፓም ወይም ማስታወቂያ' },
  { id: 'offtopic', en: 'Off-topic', am: 'ከርዕስ ውጪ' },
  { id: 'duplicate', en: 'Duplicate submission', am: 'ተደጋጋሚ ልጥፍ' },
];

export interface ReportItem {
  id: string;
  queueId?: string;
  number: number;
  category: string;
  categoryAm: string;
  content: string;
  reason: string;
  reasonAm: string;
  submitted: string;
  count: number;
}

export const demoReports: ReportItem[] = [
  {
    id: 'r-28',
    queueId: 'q-28',
    number: 28,
    category: 'Personal',
    categoryAm: 'የግል',
    content: 'I failed two courses last semester and told my mother they were "under review". Tomorrow I go home and tell her the truth.',
    reason: 'Possible family details',
    reasonAm: 'የቤተሰብ ዝርዝር ሊሆን ይችላል',
    submitted: '18m',
    count: 2,
  },
  {
    id: 'r-25',
    queueId: 'q-25',
    number: 25,
    category: 'Friendship',
    categoryAm: 'ጓደኝነት',
    content: 'Shout out to the friend who noticed I stopped coming to class and showed up at my dorm with mandazi instead of questions.',
    reason: 'Review the attached clip',
    reasonAm: 'የተያያዘውን ቪዲዮ ይመልከቱ',
    submitted: '2h',
    count: 1,
  },
  {
    id: 'r-19',
    number: 19,
    category: 'Love & Relationships',
    categoryAm: 'ፍቅር',
    content: 'The girl from the second row of the morning lecture — if you are reading this, everyone in block B knows who you are…',
    reason: 'Identifies someone',
    reasonAm: 'አንድ ሰውን ይገልጻል',
    submitted: '4h',
    count: 5,
  },
];

export interface ActivityDay {
  day: string;
  dayAm: string;
  value: number;
  approved: number;
  rejected: number;
}

export const activity7d: ActivityDay[] = [
  { day: 'Mon', dayAm: 'ሰኞ', value: 34, approved: 28, rejected: 6 },
  { day: 'Tue', dayAm: 'ማክ', value: 52, approved: 44, rejected: 8 },
  { day: 'Wed', dayAm: 'ረቡ', value: 41, approved: 35, rejected: 6 },
  { day: 'Thu', dayAm: 'ሐሙ', value: 68, approved: 58, rejected: 10 },
  { day: 'Fri', dayAm: 'ዓር', value: 77, approved: 67, rejected: 10 },
  { day: 'Sat', dayAm: 'ቅዳ', value: 45, approved: 39, rejected: 6 },
  { day: 'Sun', dayAm: 'እሑ', value: 61, approved: 53, rejected: 8 },
];

export interface Audience {
  id: 'subscribers' | 'discussion' | 'commenters';
  en: string;
  am: string;
  count: number;
}

export const audiences: Audience[] = [
  { id: 'subscribers', en: 'All subscribers', am: 'ሁሉም ተመዝጋቢዎች', count: 4812 },
  { id: 'discussion', en: 'Discussion group', am: 'የውይይት ቡድን', count: 3120 },
  { id: 'commenters', en: 'Active commenters', am: 'ንቁ አስተያየት ሰጪዎች', count: 684 },
];

export interface BroadcastTemplate {
  id: string;
  labelEn: string;
  labelAm: string;
  textEn: string;
  textAm: string;
  pinned?: boolean;
  silent?: boolean;
}

export const broadcastTemplates: BroadcastTemplate[] = [
  {
    id: 'finals',
    labelEn: 'Finals hours',
    labelAm: 'የፈተና ሰዓት',
    textEn: 'Finals week update: DBU Secret stays open 24/7. Moderators review overnight submissions first thing at 07:00.',
    textAm: 'የፈተና ሳምንት ማሳሰቢያ፡ DBU ምስጢሮች 24/7 ክፍት ነው። በሌሊት የሚላኩ ምስጢሮች ጠዋት 1፡00 ላይ ይገመገማሉ።',
    pinned: true,
    silent: false,
  },
  {
    id: 'privacy',
    labelEn: 'Safety reminder',
    labelAm: 'የደህንነት ማሳሰቢያ',
    textEn: 'Friendly reminder: never include full names, dorm room numbers, or phone numbers in confessions. Keep campus safe and kind.',
    textAm: 'ማሳሰቢያ፡ እባክዎ ሙሉ ስም፣ የዶርም ቁጥር ወይም ስልክ ቁጥር አያካትቱ። ግቢውን ደህንነቱ የተጠበቀ ያድርጉ።',
    pinned: false,
    silent: true,
  },
  {
    id: 'digest',
    labelEn: 'Weekly wrap',
    labelAm: 'ሳምንታዊ ማጠቃለያ',
    textEn: 'Top campus stories from this week are live in the Mini App. Open @dbusecretbot to browse by topic and join the thread.',
    textAm: 'የዚህ ሳምንት ምርጥ የግቢ ታሪኮች በሚኒ አፑ ውስጥ ይገኛሉ። በርዕስ ለማንበብ @dbusecretbot ይክፈቱ።',
    pinned: false,
    silent: false,
  },
];

export interface BroadcastRecord {
  id: string;
  text: string;
  audience: Audience['id'];
  at: string;
  status: 'sent' | 'scheduled';
  pinned: boolean;
  silent: boolean;
}

export const demoBroadcasts: BroadcastRecord[] = [
  {
    id: 'b-2',
    text: 'Finals week starts Monday. The feed stays open 24/7, and so does the moderation queue — replies may be slower after 11 pm.',
    audience: 'subscribers',
    at: 'Yesterday, 18:40',
    status: 'sent',
    pinned: true,
    silent: false,
  },
  {
    id: 'b-1',
    text: 'A reminder that posting names or dorm numbers will get a confession rejected. Keep each other safe.',
    audience: 'discussion',
    at: 'Mon, 09:15',
    status: 'sent',
    pinned: false,
    silent: true,
  },
];
