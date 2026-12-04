import { useEffect, useMemo, useState } from 'react';
import type { Audience, BroadcastRecord, QueueItem, ReportItem } from '../adminData';
import {
  activity7d,
  audiences,
  broadcastTemplates,
  demoBroadcasts,
  demoQueue,
  demoReports,
  rejectReasons,
} from '../adminData';
import { confessionAuthorPersona } from '../avatar';
import { categories, categoryBySlug } from '../data';
import {
  HERO_PRESETS,
  readHeroConfig,
  resetHeroConfig,
  writeHeroConfig,
  type HeroConfig,
  type HeroCopy,
  type HeroPreset,
} from '../heroConfig';
import { DEFAULT_PROGRAM, readProgram, readReferral, writeProgram, type ReferralProgram } from '../referral';
import {
  hideConfessionId,
  readJson,
  readOwnConfessions,
  readUserReports,
  unhideConfessionId,
  updateOwnConfession,
  writeJson,
} from '../storage';
import { haptic, useTelegramBack } from '../telegram';
import {
  IconBell,
  IconCamera,
  IconCheck,
  IconChevron,
  IconClose,
  IconCopy,
  IconGlobe,
  IconLock,
  IconPencil,
  IconPlay,
  IconReply,
  IconSearch,
  IconSend,
  IconShield,
  IconSparkle,
  IconTrash,
  IconTrend,
} from './Icons';
import { UserAvatar } from './UserAvatar';

type Lang = 'en' | 'am';
type Section = 'overview' | 'queue' | 'reports' | 'broadcast' | 'hero' | 'referral';
type Filter = 'queue' | 'reported' | 'decided';
type DecidedFilter = 'all' | 'approved' | 'rejected';
type ReportsFilter = 'open' | 'resolved';
type Decision = 'approved' | 'rejected';

interface Props {
  lang: Lang;
  onClose: () => void;
  onToast: (message: string) => void;
  onFeedChange?: () => void;
}

interface DecisionRecord {
  id: string;
  decision: Decision;
  reason?: string;
  note?: string;
  at: string;
}

interface ResolvedReportRecord {
  id: string;
  action: 'dismissed' | 'removed';
  at: string;
}

const MAX_BROADCAST = 4096;
const DECISIONS_KEY = 'moderation-decisions';
const REPORTS_KEY = 'reports-resolved-v2';
const BROADCASTS_KEY = 'admin-broadcasts';
const CAT_OVERRIDES_KEY = 'admin-cat-overrides';

const t = {
  en: {
    title: 'Moderation',
    sub: 'DBU Secret · Staff Console',
    back: 'Back',
    roleBadge: 'Staff',
    sections: {
      overview: 'Overview',
      queue: 'Queue',
      reports: 'Reports',
      broadcast: 'Broadcast',
      hero: 'Hero',
      referral: 'Invites',
    },
    hero: {
      title: 'Hero banner',
      hint: 'Customize the top welcome section, headline, CTA button, stats bar, and starter prompts shown on the feed.',
      visibleLabel: 'Show hero banner on feed',
      shown: 'Visible',
      hidden: 'Hidden',
      showStats: 'Live counters strip (Confessions · Replies · Boards)',
      showPrompts: 'Quick starter prompt chips under the banner',
      presetsLabel: 'Quick presets',
      presetToast: (name: string) => `${name} preset loaded — tap Save to publish`,
      editLang: 'Editing language',
      previewLabel: 'Live feed preview',
      eyebrow: 'Top badge line',
      headline: 'Headline',
      emphasis: 'Italic subtitle',
      body: 'Description copy',
      cta: 'Button label',
      assure: 'Reassurance note',
      promptsLabel: 'Quick starter prompts',
      topicLabel: 'Board',
      save: 'Save hero section',
      saved: 'Hero section updated on feed',
      reset: 'Reset to defaults',
      resetToast: 'Hero defaults restored',
      overviewCta: 'Manage hero banner',
      overviewHidden: 'Hero banner is currently hidden on the feed.',
    },
    referral: {
      title: 'Referral programme',
      hint: 'Opens or pauses the Invite friends screen for everyone on this build.',
      open: 'Open',
      paused: 'Paused',
      toggle: 'Invite programme',
      toggleHelp:
        'When paused, users keep their codes and points but cannot share, confirm friends or claim rewards.',
      points: 'Points per confirmed friend',
      bonus: 'Join bonus',
      share: 'Points per share',
      rewardAt: 'Friends needed for the reward',
      rewardName: 'Reward',
      save: 'Save settings',
      saved: 'Referral settings saved',
      reset: 'Reset to defaults',
      resetToast: 'Referral defaults restored',
      device: 'This device',
      statPoints: 'points',
      statFriends: 'friends',
      statShares: 'shares',
      presetsLabel: 'Quick presets',
      presets: {
        standard: 'Standard',
        boosted: 'Double weekend',
        strict: 'Strict',
      },
      presetToast: (name: string) => `${name} preset applied — tap Save to commit`,
      previewAt: (n: number) => `Reward unlocks at ${n} confirmed friends`,
    },
    pending: 'Pending',
    approved: 'Approved',
    reported: 'Reports',
    subscribers: 'Subscribers',
    approvalRate: 'Approval rate',
    medianWait: 'Median wait',
    slaTarget: 'SLA target',
    reason: 'Rejection reason',
    reasonSub: (label: string) => `For ${label} · choose a reason or add a note`,
    customNoteLabel: 'Moderator note (optional)',
    customNotePlaceholder: 'Add context for the audit log or revision tip…',
    rejectCustom: 'Reject with note',
    cancel: 'Cancel',
    undo: 'Undo',
    revert: 'Revert',
    undid: 'Decision reverted to queue',
    flagged: 'Flagged',
    thisDevice: 'Local preview',
    reportsLabel: (n: number) => `${n} report${n === 1 ? '' : 's'}`,
    media: { image: 'Photo attached', video: 'Video attached' },
    showMedia: 'Inspect media',
    hideMedia: 'Hide media',
    readMore: 'Read full post',
    showLess: 'Show less',
    categoryLabel: 'Topic',
    categoryChanged: (num: string, name: string) => `${num} moved to ${name}`,
    search: 'Search text, number or topic',
    clearSearch: 'Clear search',
    allCats: 'All topics',
    sortOldest: 'Oldest',
    sortReported: 'Reports',
    selectAll: 'Select all',
    selectedCount: (n: number) => `${n} selected`,
    approveSelected: (n: number) => `Approve (${n})`,
    rejectSelected: (n: number) => `Reject (${n})`,
    clearSelection: 'Clear',
    noMatch: 'No confessions match',
    noMatchHint: 'Try another search or clear the filters.',
    clearFilters: 'Clear filters',
    oldestWaiting: (v: string) => `Oldest waiting ${v} · SLA target < 1h`,
    bulkToast: (n: number) => `${n} confessions approved`,
    bulkRejectToast: (n: number) => `${n} confessions rejected`,
    selectItem: (num: string) => `Select ${num}`,
    queue: 'Queue',
    decided: 'Reviewed',
    decidedFilters: { all: 'All', approved: 'Approved', rejected: 'Rejected' },
    empty: 'Queue is clear',
    emptyHint: 'New confessions will appear here for review.',
    emptyDecided: 'Nothing reviewed yet',
    emptyDecidedHint: 'Approved and rejected posts will be listed here.',
    approve: 'Approve',
    reject: 'Reject',
    approvedBadge: 'Approved',
    rejectedBadge: 'Rejected',
    approvedToast: (n: string) => `${n} approved and queued`,
    rejectedToast: (n: string) => `${n} rejected`,
    // overview
    weekTitle: 'Submissions this week',
    weekSub: 'Tap a day bar to inspect breakdown',
    dayBreakdown: (day: string, total: number, app: number, rej: number) =>
      `${day}: ${total} total · ${app} approved · ${rej} rejected`,
    categoryMixTitle: 'Topic distribution',
    categoryMixSub: 'Queue & active topics',
    attention: 'Needs attention',
    attentionEmpty: 'Nothing flagged right now',
    attentionHint: 'Open reports waiting for staff action',
    reviewAllReports: 'Open reports',
    lastBroadcast: 'Latest broadcast',
    noBroadcast: 'No broadcasts yet',
    openBroadcast: 'Open broadcast studio',
    // reports
    reportsTitle: 'Community reports',
    reportsSub: 'Grouped by confession · take action or dismiss',
    reportsTabs: { open: 'Open', resolved: 'Resolved' },
    noReports: 'No open reports',
    noReportsHint: 'Everything reported has been reviewed.',
    noResolvedReports: 'No resolved reports yet',
    noResolvedHint: 'Dismissed or removed reports appear here.',
    dismiss: 'Dismiss',
    remove: 'Remove post',
    reopen: 'Reopen',
    reopenedToast: 'Report reopened',
    dismissToast: 'Report dismissed',
    removeToast: 'Post removed and report closed',
    statusDismissed: 'Dismissed',
    statusRemoved: 'Removed',
    // broadcast
    broadcastTitle: 'Broadcast studio',
    broadcastSub: 'Post directly to @dbusecretbot & channel',
    templatesLabel: 'Quick templates',
    templateApplied: 'Template loaded into draft',
    message: 'Announcement',
    placeholder: 'Write an announcement for DBU students…',
    audience: 'Target audience',
    options: 'Delivery',
    silent: 'Send silently',
    silentHint: 'Subscribers get no notification sound',
    pin: 'Pin in channel',
    pinHint: 'Keeps announcement at top of channel',
    preview: 'Live Telegram preview',
    channelName: 'DBU Secret',
    channelHandle: '@dbusecretbot',
    sendNow: 'Send now',
    schedule: 'Schedule',
    scheduleHint: 'Optional publish time',
    confirmTitle: 'Send this broadcast?',
    confirmBody: (n: string, count: string) => `This post will reach ${count} ${n}.`,
    confirmSend: 'Publish broadcast',
    cancelSend: 'Cancel',
    sentToast: 'Broadcast published',
    scheduledToast: 'Broadcast scheduled',
    emptyMessage: 'Write a message first',
    history: 'Broadcast history',
    noHistory: 'No broadcasts yet',
    statusSent: 'Sent',
    statusScheduled: 'Scheduled',
    reuseBroadcast: 'Reuse',
    reusedToast: 'Loaded into composer',
    cancelScheduled: 'Cancel',
    deleteBroadcast: 'Delete',
    removedBroadcastToast: 'Broadcast removed from history',
    recipientsLabel: (n: string) => `${n} recipients`,
    pinnedTag: 'pinned',
    silentTag: 'silent',
  },
  am: {
    title: 'ግምገማና አስተዳደር',
    sub: 'DBU ምስጢሮች · የሠራተኞች ፓነል',
    back: 'ተመለስ',
    roleBadge: 'አስተዳዳሪ',
    sections: {
      overview: 'አጠቃላይ',
      queue: 'ወረፋ',
      reports: 'ቅሬታዎች',
      broadcast: 'ስርጭት',
      hero: 'መግቢያ',
      referral: 'ግብዣዎች',
    },
    hero: {
      title: 'የመግቢያ ክፍል',
      hint: 'በዜናው አናት ላይ የሚታየውን ርዕስ፣ መግለጫ፣ ቁልፍ፣ ቁጥሮችና መነሻ ሀሳቦችን ያስተዳድሩ።',
      visibleLabel: 'መግቢያውን በዜናው ላይ አሳይ',
      shown: 'ይታያል',
      hidden: 'ተደብቋል',
      showStats: 'የቀጥታ ቁጥሮች መስመር (ማሳወቂያዎች · ምላሾች · ምድቦች)',
      showPrompts: 'ከመግቢያው በታች ያሉ ፈጣን መነሻ ሀሳቦች',
      presetsLabel: 'ፈጣን ምርጫዎች',
      presetToast: (name: string) => `${name} ተመርጧል — ለማስቀመጥ አስቀምጥን ይንኩ`,
      editLang: 'የአርትዖት ቋንቋ',
      previewLabel: 'የቀጥታ ቅድመ እይታ',
      eyebrow: 'የላይኛው መለያ',
      headline: 'ዋና ርዕስ',
      emphasis: 'ተጨማሪ ንዑስ ርዕስ',
      body: 'መግለጫ ጽሑፍ',
      cta: 'የቁልፍ ጽሑፍ',
      assure: 'የማረጋገጫ መስመር',
      promptsLabel: 'ፈጣን መነሻ ሀሳቦች',
      topicLabel: 'ምድብ',
      save: 'መግቢያውን አስቀምጥ',
      saved: 'የመግቢያ ክፍሉ ተዘምኗል',
      reset: 'ወደ ነባሪ መልስ',
      resetToast: 'ነባሪ የመግቢያ ጽሑፍ ተመልሷል',
      overviewCta: 'መግቢያውን አስተዳድር',
      overviewHidden: 'የመግቢያ ክፍሉ አሁን ተደብቋል።',
    },
    referral: {
      title: 'የግብዣ ፕሮግራም',
      hint: 'በዚህ ግንባታ ላይ ላሉ ሁሉም ሰዎች የግብዣ ገጹን ይከፍታል ወይም ያቆማል።',
      open: 'ክፍት',
      paused: 'ተቆሟል',
      toggle: 'የግብዣ ፕሮግራም',
      toggleHelp:
        'ሲቆም፣ ተጠቃሚዎች ኮዳቸውንና ነጥቦቻቸውን ይይዛሉ ግን ማጋራት፣ ጓደኛ ማረጋገጥ ወይም ሽልማት መውሰድ አይችሉም።',
      points: 'ለእያንዳንዱ የተረጋገጠ ጓደኛ ነጥብ',
      bonus: 'የመቀላቀል ጉርሻ',
      share: 'ለእያንዳንዱ ግንዛቤ ነጥብ',
      rewardAt: 'ለሽልማቱ የሚያስፈልጉ ጓደኞች',
      rewardName: 'ሽልማት',
      save: 'ቅንብሮችን አስቀምጥ',
      saved: 'የግብዣ ቅንብሮች ተቀምጠዋል',
      reset: 'ወደ ነባሪ መልስ',
      resetToast: 'የግብዣ ነባሪዎች ተመልሰዋል',
      device: 'ይህ መሣሪያ',
      statPoints: 'ነጥብ',
      statFriends: 'ጓደኞች',
      statShares: 'ግንዛቤዎች',
      presetsLabel: 'ፈጣን ምርጫዎች',
      presets: {
        standard: 'መደበኛ',
        boosted: 'ድርብ ሳምንት',
        strict: 'ጥብቅ',
      },
      presetToast: (name: string) => `${name} ተመርጧል — ለማስቀመጥ አስቀምጥን ይንኩ`,
      previewAt: (n: number) => `ሽልማቱ በ${n} የተረጋገጡ ጓደኞች ይከፈታል`,
    },
    pending: 'በመጠባበቅ',
    approved: 'የጸደቀ',
    reported: 'ቅሬታዎች',
    subscribers: 'ተመዝጋቢዎች',
    approvalRate: 'የማጽደቅ መጠን',
    medianWait: 'አማካይ ቆይታ',
    slaTarget: 'ዒላማ',
    reason: 'የውድቅ ምክንያት',
    reasonSub: (label: string) => `ለ${label} · ምክንያት ይምረጡ ወይም ማስታወሻ ያክሉ`,
    customNoteLabel: 'የአስተዳዳሪ ማስታወሻ (አማራጭ)',
    customNotePlaceholder: 'ለመዝገብ ወይም ለማስተካከያ አጭር ማብራሪያ ይጻፉ…',
    rejectCustom: 'ከማስታወሻ ጋር አትስማማ',
    cancel: 'ሰርዝ',
    undo: 'መልስ',
    revert: 'ወደ ወረፋ መልስ',
    undid: 'ውሳኔው ወደ ወረፋ ተመልሷል',
    flagged: 'ምልክት የተደረገበት',
    thisDevice: 'የዚህ መሣሪያ',
    reportsLabel: (n: number) => `${n} ቅሬታ`,
    media: { image: 'ፎቶ ተያይዟል', video: 'ቪዲዮ ተያይዟል' },
    showMedia: 'ሚዲያውን ተመልከት',
    hideMedia: 'ሚዲያውን ደብቅ',
    readMore: 'ሙሉውን አንብብ',
    showLess: 'አሳንስ',
    categoryLabel: 'ምድብ',
    categoryChanged: (num: string, name: string) => `${num} ወደ ${name} ተቀይሯል`,
    search: 'ጽሑፍ፣ ቁጥር ወይም ምድብ ይፈልጉ',
    clearSearch: 'ፍለጋውን አጽዳ',
    allCats: 'ሁሉም ምድቦች',
    sortOldest: 'በቆይታ',
    sortReported: 'ቅሬታዎች',
    selectAll: 'ሁሉንም ምረጥ',
    selectedCount: (n: number) => `${n} ተመርጠዋል`,
    approveSelected: (n: number) => `አጽድቅ (${n})`,
    rejectSelected: (n: number) => `አትስማማ (${n})`,
    clearSelection: 'አጽዳ',
    noMatch: 'የሚመሳሰል ልጥፍ የለም',
    noMatchHint: 'ሌላ ፍለጋ ይሞክሩ ወይም ማጣሪያዎቹን ያጽዱ።',
    clearFilters: 'ማጣሪያዎችን አጽዳ',
    oldestWaiting: (v: string) => `በቅድሚያ የቆየው ${v} · ዒላማ < 1 ሰዓት`,
    bulkToast: (n: number) => `${n} ኑዛዜዎች ጸድቀዋል`,
    bulkRejectToast: (n: number) => `${n} ኑዛዜዎች ውድቅ ተደርገዋል`,
    selectItem: (num: string) => `${num} ምረጥ`,
    queue: 'ወረፋ',
    decided: 'የተገመገመ',
    decidedFilters: { all: 'ሁሉም', approved: 'የጸደቁ', rejected: 'ያልጸደቁ' },
    empty: 'ወረፋው ጸድቷል',
    emptyHint: 'አዲስ ኑዛዜዎች ለግምገማ እዚህ ይታያሉ።',
    emptyDecided: 'እስካሁን አልተገመገመም',
    emptyDecidedHint: 'የጸደቁና ያልጸደቁ ልጥፎች እዚህ ይዘረዘራሉ።',
    approve: 'አጽድቅ',
    reject: 'አትስማማ',
    approvedBadge: 'ጸድቋል',
    rejectedBadge: 'ተነግዷል',
    approvedToast: (n: string) => `${n} ጸድቆ ለህትመት ተዘጋጅቷል`,
    rejectedToast: (n: string) => `${n} ውድቅ ተደርጓል`,
    weekTitle: 'የዚህ ሳምንት ኑዛዜዎች',
    weekSub: 'ዝርዝሩን ለማየት ቀን ይንኩ',
    dayBreakdown: (day: string, total: number, app: number, rej: number) =>
      `${day}፡ ጠቅላላ ${total} · ${app} የጸደቀ · ${rej} ያልጸደቀ`,
    categoryMixTitle: 'የምድቦች ስርጭት',
    categoryMixSub: 'በወረፋ ውስጥ ያሉ ርዕሶች',
    attention: 'ትኩረት ይፈልጋል',
    attentionEmpty: 'አሁን ምንም ክፍት ቅሬታ የለም',
    attentionHint: 'የአስተዳዳሪ እርምጃ የሚጠብቁ ቅሬታዎች',
    reviewAllReports: 'ቅሬታዎችን ክፈት',
    lastBroadcast: 'የመጨረሻ ስርጭት',
    noBroadcast: 'እስካሁን ስርጭት የለም',
    openBroadcast: 'የስርጭት ክፍል ክፈት',
    reportsTitle: 'የማህበረሰብ ቅሬታዎች',
    reportsSub: 'በልጥፍ ተመድበዋል · እርምጃ ይውሰዱ',
    reportsTabs: { open: 'ክፍት', resolved: 'የተዘጉ' },
    noReports: 'ክፍት ቅሬታ የለም',
    noReportsHint: 'ሁሉም ቅሬታዎች ተገምግመዋል።',
    noResolvedReports: 'የተዘጋ ቅሬታ የለም',
    noResolvedHint: 'ውድቅ የተደረጉ ወይም የተወገዱ ልጥፎች እዚህ ይታያሉ።',
    dismiss: 'ውድቅ አድርግ',
    remove: 'ልጥፉን አስወግድ',
    reopen: 'እንደገና ክፈት',
    reopenedToast: 'ቅሬታው እንደገና ተከፍቷል',
    dismissToast: 'ቅሬታው ተዘግቷል',
    removeToast: 'ልጥፉ ተወግዶ ቅሬታው ተዘግቷል',
    statusDismissed: 'ተዘግቷል',
    statusRemoved: 'ተወግዷል',
    broadcastTitle: 'የስርጭት ክፍል',
    broadcastSub: 'በቀጥታ ወደ @dbusecretbot እና ቻናል ይላኩ',
    templatesLabel: 'ፈጣን ቅጾች',
    templateApplied: 'ቅጹ ወደ መጻፊያው ገብቷል',
    message: 'ማስታወቂያ',
    placeholder: 'ለDBU ተማሪዎች ማስታወቂያ ይጻፉ…',
    audience: 'ተቀባዮች',
    options: 'አሰራር',
    silent: 'በዝምታ ላክ',
    silentHint: 'ተቀባዮች የድምጽ ማንቂያ አይሰሙም',
    pin: 'በቻናሉ ላይ ሰካ',
    pinHint: 'ማስታወቂያውን በላይኛው ላይ ያቆያል',
    preview: 'የቴሌግራም ቅድመ እይታ',
    channelName: 'DBU Secret',
    channelHandle: '@dbusecretbot',
    sendNow: 'አሁን ላክ',
    schedule: 'መርሐ ግብር',
    scheduleHint: 'የሚታተምበት ሰዓት (አማራጭ)',
    confirmTitle: 'ይህን ስርጭት ይላክ?',
    confirmBody: (n: string, count: string) => `ይህ መልእክት ለ${count} ${n} ይደርሳል።`,
    confirmSend: 'ስርጭቱን ላክ',
    cancelSend: 'ሰርዝ',
    sentToast: 'ስርጭቱ ተልኳል',
    scheduledToast: 'ስርጭቱ ተይዟል',
    emptyMessage: 'መጀመሪያ መልእክት ይጻፉ',
    history: 'የስርጭት ታሪክ',
    noHistory: 'እስካሁን ስርጭት የለም',
    statusSent: 'ተልኳል',
    statusScheduled: 'ተይዟል',
    reuseBroadcast: 'እንደገና ተጠቀም',
    reusedToast: 'ወደ መጻፊያው ተመልሷል',
    cancelScheduled: 'ሰርዝ',
    deleteBroadcast: 'አጥፋ',
    removedBroadcastToast: 'ስርጭቱ ከታሪክ ተወግዷል',
    recipientsLabel: (n: string) => `${n} ተቀባዮች`,
    pinnedTag: 'የተሰካ',
    silentTag: 'ዝምታ',
  },
};

function nowLabel() {
  const d = new Date();
  return `${d.toLocaleString('en-GB', { weekday: 'short' })}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}

function relativeAge(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms) || ms < 60_000) return '1m';
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  return `${hours}h`;
}

function formatDecisionAt(iso: string, lang: Lang): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString(lang === 'am' ? 'am-ET' : 'en-GB', { hour: '2-digit', minute: '2-digit' });
}

export function Admin({ lang, onClose, onToast, onFeedChange }: Props) {
  const copy = t[lang];
  const [section, setSection] = useState<Section>('overview');
  const [decisions, setDecisions] = useState<DecisionRecord[]>(() =>
    readJson<DecisionRecord[]>(DECISIONS_KEY, []),
  );
  const [catOverrides, setCatOverrides] = useState<Record<string, string>>(() =>
    readJson<Record<string, string>>(CAT_OVERRIDES_KEY, {}),
  );
  const [ownNonce, setOwnNonce] = useState(0);
  const [filter, setFilter] = useState<Filter>('queue');
  const [decidedFilter, setDecidedFilter] = useState<DecidedFilter>('all');
  const [reportsFilter, setReportsFilter] = useState<ReportsFilter>('open');
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState('all');
  const [sort, setSort] = useState<'oldest' | 'reported'>('oldest');
  const [selected, setSelected] = useState<string[]>([]);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<QueueItem[] | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [last, setLast] = useState<DecisionRecord | null>(null);
  const [expandedText, setExpandedText] = useState<Record<string, boolean>>({});
  const [expandedMedia, setExpandedMedia] = useState<Record<string, boolean>>({});
  const [selectedDay, setSelectedDay] = useState<number>(4);

  const [resolvedReports, setResolvedReports] = useState<ResolvedReportRecord[]>(() =>
    readJson<ResolvedReportRecord[]>(REPORTS_KEY, []),
  );
  const [broadcasts, setBroadcasts] = useState<BroadcastRecord[]>(() =>
    readJson<BroadcastRecord[]>(BROADCASTS_KEY, demoBroadcasts),
  );
  const [program, setProgram] = useState<ReferralProgram>(() => readProgram());
  const [programDraft, setProgramDraft] = useState(() => {
    const p = readProgram();
    return {
      pointsPerReferral: String(p.pointsPerReferral),
      joinBonus: String(p.joinBonus),
      sharePoints: String(p.sharePoints),
      rewardAt: String(p.rewardAt),
    };
  });
  const [userReferral, setUserReferral] = useState(() => readReferral());
  const [text, setText] = useState('');
  const [audience, setAudience] = useState<BroadcastRecord['audience']>('subscribers');
  const [silent, setSilent] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [scheduleAt, setScheduleAt] = useState('');
  const [heroDraft, setHeroDraft] = useState<HeroConfig>(() => readHeroConfig());
  const [heroLang, setHeroLang] = useState<Lang>(lang);

  useTelegramBack(true, () => {
    if (rejectTarget) {
      setRejectTarget(null);
      setRejectNote('');
    } else if (confirming) {
      setConfirming(false);
    } else {
      onClose();
    }
  });

  useEffect(() => {
    writeJson(DECISIONS_KEY, decisions);
  }, [decisions]);

  useEffect(() => {
    writeJson(CAT_OVERRIDES_KEY, catOverrides);
  }, [catOverrides]);

  useEffect(() => {
    writeJson(REPORTS_KEY, resolvedReports);
  }, [resolvedReports]);

  useEffect(() => {
    writeJson(BROADCASTS_KEY, broadcasts);
  }, [broadcasts]);

  // Combine user-submitted preview confessions with demoQueue so moderators can review live local posts too.
  const combinedQueue = useMemo(() => {
    const baseNumber = Math.max(0, ...demoQueue.map((item) => item.number));
    const own = readOwnConfessions().map((entry, idx, list): QueueItem => {
      const catMeta = categoryBySlug(entry.categorySlug ?? '');
      return {
        id: entry.id,
        number: entry.number > 0 ? entry.number : baseNumber + (list.length - idx),
        category: catMeta?.en ?? entry.category,
        categoryAm: catMeta?.am ?? entry.categoryAm,
        submitted: relativeAge(entry.createdAt),
        content: entry.content,
        media: entry.media?.type,
        mediaUrl: entry.media?.url,
        reports: 0,
        flags: ['This device'],
        flagsAm: ['የዚህ መሣሪያ'],
        local: true,
      };
    });
    const base = [...own, ...demoQueue];
    return base.map((item) => {
      const slug = catOverrides[item.id];
      if (!slug) return item;
      const meta = categoryBySlug(slug);
      if (!meta) return item;
      return { ...item, category: meta.en, categoryAm: meta.am };
    });
  }, [catOverrides, ownNonce]);

  const decidedIds = useMemo(() => new Set(decisions.map((d) => d.id)), [decisions]);
  const pending = useMemo(
    () => combinedQueue.filter((item) => !decidedIds.has(item.id)),
    [combinedQueue, decidedIds],
  );
  const reported = useMemo(() => pending.filter((item) => item.reports > 0), [pending]);
  const scoped = filter === 'reported' ? reported : pending;

  const ageMinutes = (label: string) => {
    const match = /^(\d+)([mh])$/.exec(label);
    if (!match) return Number.MAX_SAFE_INTEGER;
    return Number(match[1]) * (match[2] === 'h' ? 60 : 1);
  };

  const needle = query.trim().toLowerCase();
  const visible = useMemo(
    () =>
      scoped
        .filter((item) => cat === 'all' || item.category === cat)
        .filter((item) => {
          if (!needle) return true;
          const num = String(item.number).padStart(4, '0');
          return (
            item.content.toLowerCase().includes(needle) ||
            item.category.toLowerCase().includes(needle) ||
            item.categoryAm.includes(needle) ||
            num.includes(needle) ||
            confessionAuthorPersona(item.id).name.toLowerCase().includes(needle)
          );
        })
        .sort((a, b) =>
          sort === 'reported'
            ? b.reports - a.reports || ageMinutes(b.submitted) - ageMinutes(a.submitted)
            : ageMinutes(b.submitted) - ageMinutes(a.submitted),
        ),
    [scoped, cat, needle, sort],
  );

  const cats = useMemo(
    () => Array.from(new Set(combinedQueue.map((item) => item.category))),
    [combinedQueue],
  );
  const oldest = pending.reduce<QueueItem | null>(
    (best, item) => (!best || ageMinutes(item.submitted) > ageMinutes(best.submitted) ? item : best),
    null,
  );
  const allSelected = visible.length > 0 && visible.every((item) => selected.includes(item.id));
  const filtersOn = Boolean(needle) || cat !== 'all';

  const clearFilters = () => {
    setQuery('');
    setCat('all');
  };

  const reviewed = useMemo(
    () =>
      decisions
        .map((record) => ({ record, item: combinedQueue.find((q) => q.id === record.id) }))
        .filter((entry): entry is { record: DecisionRecord; item: QueueItem } => Boolean(entry.item))
        .filter((entry) => decidedFilter === 'all' || entry.record.decision === decidedFilter),
    [decisions, combinedQueue, decidedFilter],
  );

  const approvedCount = decisions.filter((d) => d.decision === 'approved').length;
  const approvalRate = useMemo(() => {
    if (decisions.length === 0) return 86;
    return Math.round((approvedCount / decisions.length) * 100);
  }, [approvedCount, decisions.length]);

  type AdminReport = ReportItem & { confessionId?: string; note?: string };

  const allReports = useMemo<AdminReport[]>(() => {
    const userSubmitted: AdminReport[] = readUserReports().map((r) => ({
      id: r.id,
      confessionId: r.confessionId,
      queueId: combinedQueue.find((q) => q.id === r.confessionId)?.id,
      number: r.number,
      category: r.category,
      categoryAm: r.categoryAm,
      content: r.content,
      reason: r.reasonEn,
      reasonAm: r.reasonAm,
      submitted: relativeAge(r.createdAt),
      count: 1,
      note: r.note,
    }));
    return [...userSubmitted, ...demoReports];
  }, [combinedQueue]);

  const resolvedMap = useMemo(
    () => new Map(resolvedReports.map((r) => [r.id, r])),
    [resolvedReports],
  );
  const openReports = allReports.filter((report) => !resolvedMap.has(report.id));
  const closedReports = allReports
    .map((report) => ({ report, resolution: resolvedMap.get(report.id) }))
    .filter((entry): entry is { report: AdminReport; resolution: ResolvedReportRecord } =>
      Boolean(entry.resolution),
    );

  const weekTotal = activity7d.reduce((sum, day) => sum + day.value, 0);
  const weekMax = Math.max(...activity7d.map((day) => day.value));
  const activeDay = activity7d[selectedDay] ?? activity7d[activity7d.length - 1]!;
  const activeAudience = (audiences.find((a) => a.id === audience) ?? audiences[0]) as Audience;

  const categoryStats = useMemo(() => {
    const counts = new Map<string, { en: string; am: string; count: number }>();
    for (const item of combinedQueue) {
      const prev = counts.get(item.category);
      counts.set(item.category, {
        en: item.category,
        am: item.categoryAm,
        count: (prev?.count ?? 0) + 1,
      });
    }
    return Array.from(counts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [combinedQueue]);
  const categoryMax = Math.max(1, ...categoryStats.map((c) => c.count));

  const decide = (item: QueueItem, decision: Decision, reason?: string, note?: string) => {
    const cleanNote = note?.trim() || undefined;
    const record: DecisionRecord = {
      id: item.id,
      decision,
      reason,
      note: cleanNote,
      at: new Date().toISOString(),
    };
    setDecisions((current) => [record, ...current.filter((d) => d.id !== item.id)]);
    setLast(record);
    setRejectTarget(null);
    setRejectNote('');
    setSelected((prev) => prev.filter((id) => id !== item.id));
    if (item.local) {
      updateOwnConfession(item.id, {
        status: decision === 'approved' ? 'published' : 'rejected',
      });
      setOwnNonce((n) => n + 1);
      onFeedChange?.();
    }
    haptic(decision === 'approved' ? 'success' : 'tap');
    const label = `#${String(item.number).padStart(4, '0')}`;
    onToast(decision === 'approved' ? copy.approvedToast(label) : copy.rejectedToast(label));
  };

  const decideMany = (items: QueueItem[], decision: Decision, reason?: string, note?: string) => {
    if (items.length === 0) return;
    const at = new Date().toISOString();
    const cleanNote = note?.trim() || undefined;
    const itemIds = new Set(items.map((item) => item.id));
    setDecisions((current) => [
      ...items.map((item) => ({
        id: item.id,
        decision,
        reason,
        note: cleanNote,
        at,
      })),
      ...current.filter((d) => !itemIds.has(d.id)),
    ]);
    let touchedLocal = false;
    for (const item of items) {
      if (item.local) {
        updateOwnConfession(item.id, {
          status: decision === 'approved' ? 'published' : 'rejected',
        });
        touchedLocal = true;
      }
    }
    if (touchedLocal) {
      setOwnNonce((n) => n + 1);
      onFeedChange?.();
    }
    setSelected([]);
    setFocusId(null);
    setRejectTarget(null);
    setRejectNote('');
    setLast(null);
    haptic(decision === 'approved' ? 'success' : 'tap');
    onToast(
      decision === 'approved' ? copy.bulkToast(items.length) : copy.bulkRejectToast(items.length),
    );
  };

  const revertDecision = (id: string) => {
    const item = combinedQueue.find((q) => q.id === id);
    setDecisions((current) => current.filter((record) => record.id !== id));
    if (last?.id === id) setLast(null);
    if (item?.local) {
      updateOwnConfession(id, { status: 'pending' });
      setOwnNonce((n) => n + 1);
      onFeedChange?.();
    }
    haptic('tap');
    onToast(copy.undid);
  };

  const changeCategory = (item: QueueItem, nextSlug: string) => {
    const meta = categoryBySlug(nextSlug);
    if (!meta) return;
    setCatOverrides((prev) => ({ ...prev, [item.id]: meta.slug }));
    if (item.local) {
      updateOwnConfession(item.id, {
        category: meta.en,
        categoryAm: meta.am,
        categorySlug: meta.slug,
      });
      setOwnNonce((n) => n + 1);
      onFeedChange?.();
    }
    haptic('tap');
    const num = `#${String(item.number).padStart(4, '0')}`;
    onToast(copy.categoryChanged(num, lang === 'am' ? meta.am : meta.en));
  };

  const toggleSelected = (id: string) => {
    haptic('tap');
    setSelected((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  };

  // Silent desktop keyboard shortcuts (J/K move, A approve, R reject) without cluttering mobile touch UI.
  useEffect(() => {
    if (section !== 'queue' || rejectTarget || filter === 'decided') return;
    const onKey = (event: KeyboardEvent) => {
      const el = event.target as HTMLElement | null;
      if (
        el &&
        (el.tagName === 'INPUT' ||
          el.tagName === 'TEXTAREA' ||
          el.tagName === 'SELECT' ||
          el.isContentEditable)
      ) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey || visible.length === 0) return;
      const index = visible.findIndex((item) => item.id === focusId);
      const key = event.key.toLowerCase();
      const at = index >= 0 ? index : 0;
      if (key === 'j' || key === 'arrowdown') {
        event.preventDefault();
        setFocusId(visible[Math.min(at + 1, visible.length - 1)]!.id);
      } else if (key === 'k' || key === 'arrowup') {
        event.preventDefault();
        setFocusId(visible[Math.max(at - 1, 0)]!.id);
      } else if (key === 'a') {
        const target = visible[at];
        if (!target) return;
        event.preventDefault();
        decide(target, 'approved');
      } else if (key === 'r') {
        const target = visible[at];
        if (!target) return;
        event.preventDefault();
        haptic('tap');
        setRejectTarget([target]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [section, rejectTarget, filter, visible, focusId, copy]);

  useEffect(() => {
    if (!focusId) return;
    document.querySelector(`[data-queue-id="${focusId}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [focusId]);

  const resolveReport = (report: AdminReport, remove: boolean) => {
    const entry: ResolvedReportRecord = {
      id: report.id,
      action: remove ? 'removed' : 'dismissed',
      at: new Date().toISOString(),
    };
    setResolvedReports((current) => [entry, ...current.filter((r) => r.id !== report.id)]);
    const targetId = report.queueId ?? report.confessionId;
    if (remove && targetId) {
      hideConfessionId(targetId);
      const qItem = combinedQueue.find((q) => q.id === targetId);
      if (qItem && !decidedIds.has(qItem.id)) {
        setDecisions((current) => [
          {
            id: qItem.id,
            decision: 'rejected',
            reason: 'harmful',
            note: report.reason,
            at: new Date().toISOString(),
          },
          ...current,
        ]);
        if (qItem.local) {
          updateOwnConfession(qItem.id, { status: 'rejected' });
          setOwnNonce((n) => n + 1);
        }
      }
      onFeedChange?.();
    }
    haptic(remove ? 'success' : 'tap');
    onToast(remove ? copy.removeToast : copy.dismissToast);
  };

  const reopenReport = (id: string) => {
    const existing = allReports.find((r) => r.id === id);
    const targetId = existing?.queueId ?? existing?.confessionId;
    setResolvedReports((current) => current.filter((r) => r.id !== id));
    if (targetId) {
      unhideConfessionId(targetId);
      onFeedChange?.();
    }
    haptic('tap');
    onToast(copy.reopenedToast);
  };

  const publish = (scheduled: boolean) => {
    const value = text.trim();
    if (!value) {
      onToast(copy.emptyMessage);
      haptic('error');
      return;
    }
    const record: BroadcastRecord = {
      id: `b-${Date.now()}`,
      text: value,
      audience,
      at:
        scheduled && scheduleAt
          ? `${new Date(scheduleAt).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}`
          : nowLabel(),
      status: scheduled ? 'scheduled' : 'sent',
      pinned,
      silent,
    };
    setBroadcasts((current) => [record, ...current]);
    setText('');
    setScheduleAt('');
    setConfirming(false);
    haptic('success');
    onToast(scheduled ? copy.scheduledToast : copy.sentToast);
  };

  const reasonLabel = (id?: string) => {
    if (!id) return undefined;
    const found = rejectReasons.find((r) => r.id === id);
    return found ? (lang === 'am' ? found.am : found.en) : id;
  };

  const queueCard = (item: QueueItem) => {
    const num = `#${String(item.number).padStart(4, '0')}`;
    const isSelected = selected.includes(item.id);
    const persona = confessionAuthorPersona(item.id);
    const currentCat = categories.find((c) => c.en === item.category) ?? categoryBySlug('other')!;
    const isLong = item.content.length > 210;
    const textExpanded = Boolean(expandedText[item.id]);
    const mediaExpanded = Boolean(expandedMedia[item.id]);
    const stale = ageMinutes(item.submitted) >= 60;

    return (
      <article
        className="mod-card"
        key={item.id}
        data-queue-id={item.id}
        data-flagged={item.reports > 0 || (item.flags.length > 0 && !item.local)}
        data-selected={isSelected}
        data-focused={focusId === item.id}
        onClick={(event) => {
          if (!(event.target as HTMLElement).closest('button, input, select, a, label')) {
            setFocusId(item.id);
          }
        }}
      >
        <div className="mod-card-top">
          <input
            type="checkbox"
            className="mod-check"
            checked={isSelected}
            onChange={() => toggleSelected(item.id)}
            aria-label={copy.selectItem(num)}
          />
          <UserAvatar look={persona.look} size="xs" />
          <div className="mod-author-meta">
            <span className="mod-author-name">{persona.name}</span>
            <span className="mod-author-sub">
              {num} · <span data-stale={stale || undefined}>{item.submitted}</span>
            </span>
          </div>
          <label className="mod-cat-wrap">
            <span className="sr-only">{copy.categoryLabel}</span>
            <select
              className="mod-cat-select"
              value={currentCat.slug}
              onChange={(event) => changeCategory(item, event.target.value)}
              aria-label={`${copy.categoryLabel} ${num}`}
            >
              {categories.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.emoji} {lang === 'am' ? c.am : c.en}
                </option>
              ))}
            </select>
          </label>
        </div>

        <p className="mod-text" data-expanded={textExpanded || undefined}>
          {item.content}
        </p>

        {isLong && (
          <button
            type="button"
            className="mod-expand-btn"
            onClick={() =>
              setExpandedText((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
            }
          >
            {textExpanded ? copy.showLess : copy.readMore}
          </button>
        )}

        {item.media && (
          <div className="mod-media-block">
            <div className="mod-media-bar">
              <span className="mod-media">
                {item.media === 'image' ? (
                  <IconCamera width={13} height={13} />
                ) : (
                  <IconPlay width={13} height={13} />
                )}
                {copy.media[item.media]}
              </span>
              {item.mediaUrl && (
                <button
                  type="button"
                  className="mod-media-toggle"
                  onClick={() => {
                    haptic('tap');
                    setExpandedMedia((prev) => ({ ...prev, [item.id]: !prev[item.id] }));
                  }}
                >
                  {mediaExpanded ? copy.hideMedia : copy.showMedia}
                </button>
              )}
            </div>
            {mediaExpanded && item.mediaUrl && (
              <div className="mod-media-preview">
                {item.media === 'image' ? (
                  <img src={item.mediaUrl} alt="" loading="lazy" />
                ) : (
                  <video src={item.mediaUrl} controls playsInline preload="metadata" />
                )}
              </div>
            )}
          </div>
        )}

        {(item.flags.length > 0 || item.reports > 0) && (
          <div className="mod-flags">
            {item.reports > 0 && (
              <span className="mod-flag mod-flag-warn">
                <IconShield width={12} height={12} /> {copy.reportsLabel(item.reports)}
              </span>
            )}
            {(lang === 'am' && item.flagsAm ? item.flagsAm : item.flags).map((flag) => (
              <span
                className={`mod-flag${item.local ? ' mod-flag-local' : ''}`}
                key={flag}
              >
                {flag}
              </span>
            ))}
          </div>
        )}

        <div className="mod-actions">
          <button
            type="button"
            className="mod-btn mod-btn-reject"
            onClick={() => {
              haptic('tap');
              setRejectTarget([item]);
            }}
          >
            {copy.reject}
          </button>
          <button
            type="button"
            className="mod-btn mod-btn-approve"
            onClick={() => decide(item, 'approved')}
          >
            <IconCheck width={15} height={15} /> {copy.approve}
          </button>
        </div>
      </article>
    );
  };

  const overview = (
    <>
      <div className="admin-stats admin-stats-4">
        <button
          type="button"
          className="admin-stat admin-stat-btn"
          onClick={() => {
            haptic('tap');
            setSection('queue');
            setFilter('queue');
          }}
        >
          <b>{pending.length}</b>
          <span>{copy.pending}</span>
        </button>
        <button
          type="button"
          className="admin-stat admin-stat-btn"
          onClick={() => {
            haptic('tap');
            setSection('queue');
            setFilter('decided');
            setDecidedFilter('approved');
          }}
        >
          <b>{approvedCount}</b>
          <span>{copy.approved}</span>
        </button>
        <button
          type="button"
          className="admin-stat admin-stat-btn"
          data-warn={openReports.length > 0}
          onClick={() => {
            haptic('tap');
            setSection('reports');
            setReportsFilter('open');
          }}
        >
          <b>{openReports.length}</b>
          <span>{copy.reported}</span>
        </button>
        <button
          type="button"
          className="admin-stat admin-stat-btn"
          onClick={() => {
            haptic('tap');
            setSection('broadcast');
          }}
        >
          <b>{audiences[0]?.count.toLocaleString() ?? '0'}</b>
          <span>{copy.subscribers}</span>
        </button>
      </div>

      <div className="admin-health-strip">
        <div>
          <span>{copy.approvalRate}</span>
          <b>{approvalRate}%</b>
        </div>
        <div>
          <span>{copy.medianWait}</span>
          <b>18m</b>
        </div>
        <div>
          <span>{copy.slaTarget}</span>
          <b>&lt; 1h</b>
        </div>
      </div>

      <section className="admin-card">
        <div className="admin-card-head">
          <div>
            <h2>{copy.weekTitle}</h2>
            <span>{copy.weekSub}</span>
          </div>
          <span className="admin-card-value">{weekTotal}</span>
        </div>
        <div className="admin-chart" role="group" aria-label={`${copy.weekTitle}: ${weekTotal}`}>
          {activity7d.map((day, index) => (
            <button
              type="button"
              className="admin-bar-col"
              key={day.day}
              aria-pressed={selectedDay === index}
              onClick={() => {
                haptic('tap');
                setSelectedDay(index);
              }}
            >
              <span className="admin-bar-num">{day.value}</span>
              <div className="admin-bar-track">
                <div
                  className="admin-bar"
                  style={{ height: `${Math.round((day.value / weekMax) * 100)}%` }}
                />
              </div>
              <span>{lang === 'am' ? day.dayAm : day.day}</span>
            </button>
          ))}
        </div>
        <p className="admin-day-readout">
          {copy.dayBreakdown(
            lang === 'am' ? activeDay.dayAm : activeDay.day,
            activeDay.value,
            activeDay.approved,
            activeDay.rejected,
          )}
        </p>
      </section>

      <section className="admin-card">
        <div className="admin-card-head">
          <div>
            <h2>{copy.categoryMixTitle}</h2>
            <span>{copy.categoryMixSub}</span>
          </div>
          <IconTrend width={16} height={16} />
        </div>
        <div className="admin-cat-mix">
          {categoryStats.map((entry) => (
            <button
              type="button"
              className="admin-cat-row"
              key={entry.en}
              onClick={() => {
                haptic('tap');
                setCat(entry.en);
                setFilter('queue');
                setSection('queue');
              }}
            >
              <span className="admin-cat-name">{lang === 'am' ? entry.am : entry.en}</span>
              <span className="admin-cat-bar">
                <i style={{ width: `${Math.round((entry.count / categoryMax) * 100)}%` }} />
              </span>
              <b className="admin-cat-count">{entry.count}</b>
            </button>
          ))}
        </div>
      </section>

      <section className="admin-card">
        <div className="admin-card-head">
          <div>
            <h2>{copy.attention}</h2>
            <span>{openReports.length ? copy.attentionHint : copy.attentionEmpty}</span>
          </div>
          <IconShield width={16} height={16} />
        </div>
        <div className="admin-list">
          {openReports.slice(0, 3).map((report) => (
            <button
              type="button"
              className="admin-list-row"
              key={report.id}
              onClick={() => {
                haptic('tap');
                setReportsFilter('open');
                setSection('reports');
              }}
            >
              <span className="num-badge">#{String(report.number).padStart(4, '0')}</span>
              <span className="admin-list-text">{report.content}</span>
              <span className="admin-list-meta">{copy.reportsLabel(report.count)}</span>
              <IconChevron width={14} height={14} />
            </button>
          ))}
          {openReports.length === 0 && <p className="admin-note">{copy.attentionEmpty}</p>}
        </div>
        {openReports.length > 0 && (
          <button
            type="button"
            className="admin-cta admin-cta-ghost"
            style={{ marginTop: 10 }}
            onClick={() => {
              haptic('tap');
              setReportsFilter('open');
              setSection('reports');
            }}
          >
            {copy.reviewAllReports} ({openReports.length})
          </button>
        )}
      </section>

      <section className="admin-card">
        <div className="admin-card-head">
          <div>
            <h2>{copy.lastBroadcast}</h2>
            <span>{broadcasts[0]?.at ?? copy.noBroadcast}</span>
          </div>
          <IconBell width={16} height={16} />
        </div>
        {broadcasts[0] ? (
          <p className="admin-quote">“{broadcasts[0].text}”</p>
        ) : (
          <p className="admin-note">{copy.noBroadcast}</p>
        )}
        <button
          type="button"
          className="admin-cta"
          onClick={() => {
            haptic('tap');
            setSection('broadcast');
          }}
        >
          <IconSend width={15} height={15} /> {copy.openBroadcast}
        </button>
      </section>

      <section className="admin-card">
        <div className="admin-card-head">
          <div>
            <h2>{copy.hero.title}</h2>
            <span>{heroDraft.visible ? copy.hero.shown : copy.hero.hidden}</span>
          </div>
          <IconPencil width={16} height={16} />
        </div>
        {heroDraft.visible ? (
          <p className="admin-quote">
            “{heroDraft[lang].headline} {heroDraft[lang].emphasis}”
          </p>
        ) : (
          <p className="admin-note">{copy.hero.overviewHidden}</p>
        )}
        <button
          type="button"
          className="admin-cta admin-cta-ghost"
          onClick={() => {
            haptic('tap');
            setHeroLang(lang);
            setSection('hero');
          }}
        >
          <IconPencil width={15} height={15} /> {copy.hero.overviewCta}
        </button>
      </section>
    </>
  );

  const selectedItems = visible.filter((item) => selected.includes(item.id));

  const queueSection = (
    <>
      <div className="admin-stats">
        <div className="admin-stat">
          <b>{pending.length}</b>
          <span>{copy.pending}</span>
        </div>
        <div className="admin-stat">
          <b>{approvedCount}</b>
          <span>{copy.approved}</span>
        </div>
        <div className="admin-stat" data-warn={reported.length > 0}>
          <b>{reported.length}</b>
          <span>{copy.reported}</span>
        </div>
      </div>

      <p className="admin-sla" data-stale={oldest ? ageMinutes(oldest.submitted) > 60 : false}>
        {copy.oldestWaiting(oldest ? oldest.submitted : '—')}
      </p>

      <div className="admin-seg" role="tablist" aria-label={copy.queue}>
        {(['queue', 'reported', 'decided'] as Filter[]).map((key) => (
          <button
            type="button"
            key={key}
            role="tab"
            aria-selected={filter === key}
            className="admin-seg-btn"
            onClick={() => {
              haptic('tap');
              setFilter(key);
              setSelected([]);
            }}
          >
            {key === 'queue' ? copy.queue : key === 'reported' ? copy.reported : copy.decided}
            <span className="admin-seg-count">
              {key === 'queue' ? pending.length : key === 'reported' ? reported.length : decisions.length}
            </span>
          </button>
        ))}
      </div>

      {filter !== 'decided' ? (
        <>
          <div className="mod-toolbar">
            <div className="mod-search">
              <IconSearch width={15} height={15} />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={copy.search}
                aria-label={copy.search}
              />
              {query && (
                <button
                  type="button"
                  className="mod-search-clear"
                  onClick={() => setQuery('')}
                  aria-label={copy.clearSearch}
                >
                  <IconClose width={13} height={13} />
                </button>
              )}
            </div>
            <div className="mod-filters">
              <select
                value={cat}
                onChange={(event) => setCat(event.target.value)}
                aria-label={copy.allCats}
              >
                <option value="all">{copy.allCats}</option>
                {cats.map((name) => {
                  const meta = categories.find((c) => c.en === name);
                  return (
                    <option key={name} value={name}>
                      {lang === 'am' && meta ? meta.am : name}
                    </option>
                  );
                })}
              </select>
              <div
                className="mod-sort"
                role="group"
                aria-label={sort === 'oldest' ? copy.sortOldest : copy.sortReported}
              >
                <button
                  type="button"
                  aria-pressed={sort === 'oldest'}
                  onClick={() => {
                    haptic('tap');
                    setSort('oldest');
                  }}
                >
                  {copy.sortOldest}
                </button>
                <button
                  type="button"
                  aria-pressed={sort === 'reported'}
                  onClick={() => {
                    haptic('tap');
                    setSort('reported');
                  }}
                >
                  {copy.sortReported}
                </button>
              </div>
              <button
                type="button"
                className="mod-selectall"
                onClick={() => {
                  haptic('tap');
                  setSelected(allSelected ? [] : visible.map((item) => item.id));
                }}
                aria-pressed={allSelected}
                disabled={visible.length === 0}
              >
                {allSelected ? copy.clearSelection : copy.selectAll}
              </button>
            </div>
          </div>

          {selectedItems.length > 0 && (
            <div className="mod-bulk" role="status">
              <span>{copy.selectedCount(selectedItems.length)}</span>
              <button type="button" className="mod-bulk-clear" onClick={() => setSelected([])}>
                {copy.clearSelection}
              </button>
              <button
                type="button"
                className="mod-btn mod-btn-reject"
                onClick={() => {
                  haptic('tap');
                  setRejectTarget(selectedItems);
                }}
              >
                {copy.rejectSelected(selectedItems.length)}
              </button>
              <button
                type="button"
                className="mod-btn mod-btn-approve"
                onClick={() => decideMany(selectedItems, 'approved')}
              >
                <IconCheck width={14} height={14} /> {copy.approveSelected(selectedItems.length)}
              </button>
            </div>
          )}

          {visible.length === 0 && scoped.length > 0 && (
            <div className="admin-empty">
              {filtersOn ? (
                <>
                  <span className="admin-empty-mark">
                    <IconSearch width={17} height={17} />
                  </span>
                  <strong>{copy.noMatch}</strong>
                  <p>{copy.noMatchHint}</p>
                  <button type="button" className="admin-empty-action" onClick={clearFilters}>
                    {copy.clearFilters}
                  </button>
                </>
              ) : (
                <>
                  <span className="admin-empty-mark">
                    <IconCheck width={18} height={18} />
                  </span>
                  <strong>{copy.empty}</strong>
                  <p>{copy.emptyHint}</p>
                </>
              )}
            </div>
          )}

          {visible.length === 0 && scoped.length === 0 && (
            <div className="admin-empty">
              <span className="admin-empty-mark">
                <IconCheck width={18} height={18} />
              </span>
              <strong>{copy.empty}</strong>
              <p>{copy.emptyHint}</p>
            </div>
          )}

          {visible.map(queueCard)}
        </>
      ) : (
        <>
          <div className="admin-subfilter" role="tablist">
            {(['all', 'approved', 'rejected'] as DecidedFilter[]).map((key) => (
              <button
                type="button"
                key={key}
                role="tab"
                aria-selected={decidedFilter === key}
                className="admin-subfilter-btn"
                onClick={() => {
                  haptic('tap');
                  setDecidedFilter(key);
                }}
              >
                {copy.decidedFilters[key]}
              </button>
            ))}
          </div>

          {reviewed.length === 0 && (
            <div className="admin-empty">
              <span className="admin-empty-mark">
                <IconTrend width={17} height={17} />
              </span>
              <strong>{copy.emptyDecided}</strong>
              <p>{copy.emptyDecidedHint}</p>
            </div>
          )}

          {reviewed.map(({ record, item }) => {
            const persona = confessionAuthorPersona(item.id);
            const rLabel = reasonLabel(record.reason);
            return (
              <div className="mod-decided" key={record.id}>
                <div className="mod-decided-head">
                  <span className={`mod-outcome mod-outcome-${record.decision}`}>
                    {record.decision === 'approved' ? copy.approvedBadge : copy.rejectedBadge}
                  </span>
                  <UserAvatar look={persona.look} size="xs" />
                  <span className="mod-decided-num">
                    #{String(item.number).padStart(4, '0')} · {persona.name}
                  </span>
                  <span className="mod-time">{formatDecisionAt(record.at, lang)}</span>
                </div>
                <p className="mod-decided-body">{item.content}</p>
                {(rLabel || record.note) && (
                  <p className="mod-decided-reason">
                    {rLabel}
                    {rLabel && record.note ? ' · ' : ''}
                    {record.note}
                  </p>
                )}
                <div className="mod-decided-foot">
                  <span className="mod-decided-cat">
                    {lang === 'am' ? item.categoryAm : item.category}
                  </span>
                  <button
                    type="button"
                    className="mod-revert-btn"
                    onClick={() => revertDecision(record.id)}
                  >
                    <IconReply width={13} height={13} /> {copy.revert}
                  </button>
                </div>
              </div>
            );
          })}
        </>
      )}
    </>
  );

  const reportsSection = (
    <>
      <div className="admin-seg" role="tablist" aria-label={copy.reportsTitle}>
        {(['open', 'resolved'] as ReportsFilter[]).map((key) => (
          <button
            type="button"
            key={key}
            role="tab"
            aria-selected={reportsFilter === key}
            className="admin-seg-btn"
            onClick={() => {
              haptic('tap');
              setReportsFilter(key);
            }}
          >
            {copy.reportsTabs[key]}
            <span className="admin-seg-count">
              {key === 'open' ? openReports.length : closedReports.length}
            </span>
          </button>
        ))}
      </div>

      <section className="admin-card">
        <div className="admin-card-head">
          <div>
            <h2>{copy.reportsTitle}</h2>
            <span>{copy.reportsSub}</span>
          </div>
          <span className="admin-card-value">
            {reportsFilter === 'open' ? openReports.length : closedReports.length}
          </span>
        </div>

        <div className="admin-list">
          {reportsFilter === 'open' &&
            openReports.map((report) => (
              <div className="report-row" key={report.id}>
                <div className="report-top">
                  <span className="num-badge">#{String(report.number).padStart(4, '0')}</span>
                  <span className="report-reason">
                    {lang === 'am' ? report.reasonAm : report.reason}
                  </span>
                  <span className="mod-time">{report.submitted}</span>
                </div>
                <p className="report-text">{report.content}</p>
                {report.note && <p className="report-note">“{report.note}”</p>}
                <div className="report-meta">
                  <span>{copy.reportsLabel(report.count)}</span>
                  <span>·</span>
                  <span>{lang === 'am' ? report.categoryAm : report.category}</span>
                </div>
                <div className="report-actions">
                  <button
                    type="button"
                    className="mod-btn mod-btn-reject"
                    onClick={() => resolveReport(report, false)}
                  >
                    {copy.dismiss}
                  </button>
                  <button
                    type="button"
                    className="mod-btn mod-btn-approve"
                    onClick={() => resolveReport(report, true)}
                  >
                    <IconClose width={14} height={14} /> {copy.remove}
                  </button>
                </div>
              </div>
            ))}

          {reportsFilter === 'open' && openReports.length === 0 && (
            <div className="admin-empty">
              <span className="admin-empty-mark">
                <IconCheck width={18} height={18} />
              </span>
              <strong>{copy.noReports}</strong>
              <p>{copy.noReportsHint}</p>
            </div>
          )}

          {reportsFilter === 'resolved' &&
            closedReports.map(({ report, resolution }) => (
              <div className="report-row" key={report.id}>
                <div className="report-top">
                  <span className="num-badge">#{String(report.number).padStart(4, '0')}</span>
                  <span
                    className={`mod-outcome ${
                      resolution.action === 'dismissed'
                        ? 'mod-outcome-approved'
                        : 'mod-outcome-rejected'
                    }`}
                  >
                    {resolution.action === 'dismissed' ? copy.statusDismissed : copy.statusRemoved}
                  </span>
                  <span className="mod-time">{formatDecisionAt(resolution.at, lang)}</span>
                </div>
                <p className="report-text">{report.content}</p>
                <div className="report-actions">
                  <button
                    type="button"
                    className="mod-btn mod-btn-reject"
                    onClick={() => reopenReport(report.id)}
                  >
                    <IconReply width={14} height={14} /> {copy.reopen}
                  </button>
                </div>
              </div>
            ))}

          {reportsFilter === 'resolved' && closedReports.length === 0 && (
            <div className="admin-empty">
              <span className="admin-empty-mark">
                <IconShield width={18} height={18} />
              </span>
              <strong>{copy.noResolvedReports}</strong>
              <p>{copy.noResolvedHint}</p>
            </div>
          )}
        </div>
      </section>
    </>
  );

  const broadcastSection = (
    <>
      <section className="admin-card">
        <div className="admin-card-head">
          <div>
            <h2>{copy.broadcastTitle}</h2>
            <span>{copy.broadcastSub}</span>
          </div>
          <IconSend width={16} height={16} />
        </div>

        <div className="admin-field">
          <span className="admin-field-label">{copy.templatesLabel}</span>
          <div className="admin-chips">
            {broadcastTemplates.map((tpl) => (
              <button
                type="button"
                key={tpl.id}
                className="admin-chip"
                onClick={() => {
                  haptic('tap');
                  setText(lang === 'am' ? tpl.textAm : tpl.textEn);
                  setPinned(Boolean(tpl.pinned));
                  setSilent(Boolean(tpl.silent));
                  onToast(copy.templateApplied);
                }}
              >
                {lang === 'am' ? tpl.labelAm : tpl.labelEn}
              </button>
            ))}
          </div>
        </div>

        <label className="admin-field">
          <span className="admin-field-label">{copy.message}</span>
          <textarea
            className="admin-textarea"
            rows={4}
            maxLength={MAX_BROADCAST}
            value={text}
            placeholder={copy.placeholder}
            onChange={(event) => setText(event.target.value)}
            aria-label={copy.message}
          />
          <span className="admin-counter">
            {text.length} / {MAX_BROADCAST}
          </span>
        </label>

        <div className="admin-field">
          <span className="admin-field-label">{copy.audience}</span>
          <div className="admin-chips">
            {audiences.map((option) => (
              <button
                type="button"
                key={option.id}
                className="admin-chip"
                aria-pressed={audience === option.id}
                onClick={() => {
                  haptic('tap');
                  setAudience(option.id);
                }}
              >
                {lang === 'am' ? option.am : option.en}
                <i>{option.count.toLocaleString()}</i>
              </button>
            ))}
          </div>
        </div>

        <div className="admin-field">
          <span className="admin-field-label">{copy.options}</span>
          <button
            type="button"
            className="admin-toggle"
            aria-pressed={silent}
            onClick={() => {
              haptic('tap');
              setSilent((v) => !v);
            }}
          >
            <IconBell width={15} height={15} />
            <span>
              <b>{copy.silent}</b>
              <small>{copy.silentHint}</small>
            </span>
            <i aria-hidden="true" />
          </button>
          <button
            type="button"
            className="admin-toggle"
            aria-pressed={pinned}
            onClick={() => {
              haptic('tap');
              setPinned((v) => !v);
            }}
          >
            <IconLock width={15} height={15} />
            <span>
              <b>{copy.pin}</b>
              <small>{copy.pinHint}</small>
            </span>
            <i aria-hidden="true" />
          </button>
        </div>

        {(text.trim() || silent || pinned) && (
          <div className="admin-preview" aria-label={copy.preview}>
            <span className="admin-field-label">{copy.preview}</span>
            <div className="preview-post">
              <div className="preview-head">
                <span className="preview-avatar preview-avatar-img">
                  <img src="/dbu-secret-logo.png" alt="" width={34} height={34} referrerPolicy="no-referrer" />
                </span>
                <div>
                  <b>{copy.channelName}</b>
                  <small>
                    {copy.channelHandle} · {activeAudience.count.toLocaleString()}
                  </small>
                </div>
                {pinned && <span className="preview-pin">{copy.pinnedTag}</span>}
                {silent && <span className="preview-pin">{copy.silentTag}</span>}
              </div>
              <p>{text.trim() || copy.placeholder}</p>
            </div>
          </div>
        )}

        <div className="admin-field">
          <span className="admin-field-label">{copy.scheduleHint}</span>
          <input
            className="admin-input"
            type="datetime-local"
            value={scheduleAt}
            aria-label={copy.scheduleHint}
            onChange={(event) => setScheduleAt(event.target.value)}
          />
        </div>

        <div className="admin-actions-row">
          <button
            type="button"
            className="admin-cta admin-cta-ghost"
            onClick={() => {
              if (!text.trim()) {
                onToast(copy.emptyMessage);
                haptic('error');
                return;
              }
              publish(true);
            }}
          >
            {copy.schedule}
          </button>
          <button
            type="button"
            className="admin-cta"
            disabled={!text.trim()}
            onClick={() => {
              haptic('tap');
              if (text.trim()) setConfirming(true);
            }}
          >
            <IconSend width={15} height={15} /> {copy.sendNow}
          </button>
        </div>
      </section>

      <section className="admin-card">
        <div className="admin-card-head">
          <div>
            <h2>{copy.history}</h2>
            <span>{broadcasts.length}</span>
          </div>
          <IconTrend width={16} height={16} />
        </div>
        <div className="admin-list">
          {broadcasts.map((record) => {
            const count = audiences.find((a) => a.id === record.audience)?.count.toLocaleString() ?? '0';
            return (
              <div className="broadcast-row" key={record.id}>
                <span className={`broadcast-status broadcast-${record.status}`}>
                  {record.status === 'sent' ? copy.statusSent : copy.statusScheduled}
                </span>
                <div className="broadcast-body">
                  <p>{record.text}</p>
                  <small>
                    {record.at} · {copy.recipientsLabel(count)}
                    {record.pinned ? ` · ${copy.pinnedTag}` : ''}
                    {record.silent ? ` · ${copy.silentTag}` : ''}
                  </small>
                  <div className="broadcast-row-actions">
                    <button
                      type="button"
                      onClick={() => {
                        haptic('tap');
                        setText(record.text);
                        setAudience(record.audience);
                        setPinned(record.pinned);
                        setSilent(record.silent);
                        onToast(copy.reusedToast);
                      }}
                    >
                      <IconCopy width={12} height={12} /> {copy.reuseBroadcast}
                    </button>
                    <button
                      type="button"
                      className="is-danger"
                      onClick={() => {
                        haptic('tap');
                        setBroadcasts((prev) => prev.filter((b) => b.id !== record.id));
                        onToast(copy.removedBroadcastToast);
                      }}
                    >
                      <IconTrash width={12} height={12} />{' '}
                      {record.status === 'scheduled' ? copy.cancelScheduled : copy.deleteBroadcast}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
          {broadcasts.length === 0 && <p className="admin-note">{copy.noHistory}</p>}
        </div>
      </section>
    </>
  );

  const saveProgram = () => {
    const next = writeProgram({
      pointsPerReferral: Number(programDraft.pointsPerReferral) || 0,
      joinBonus: Number(programDraft.joinBonus) || 0,
      sharePoints: Number(programDraft.sharePoints) || 0,
      rewardAt: Number(programDraft.rewardAt) || 1,
    });
    setProgram(next);
    setUserReferral(readReferral());
    haptic('success');
    onToast(copy.referral.saved);
  };

  const syncDraft = (next: ReferralProgram) => {
    setProgramDraft({
      pointsPerReferral: String(next.pointsPerReferral),
      joinBonus: String(next.joinBonus),
      sharePoints: String(next.sharePoints),
      rewardAt: String(next.rewardAt),
    });
  };

  const applyReferralPreset = (
    name: string,
    values: Pick<ReferralProgram, 'pointsPerReferral' | 'joinBonus' | 'sharePoints' | 'rewardAt'>,
  ) => {
    haptic('tap');
    setProgramDraft({
      pointsPerReferral: String(values.pointsPerReferral),
      joinBonus: String(values.joinBonus),
      sharePoints: String(values.sharePoints),
      rewardAt: String(values.rewardAt),
    });
    onToast(copy.referral.presetToast(name));
  };

  const referralSection = (
    <section className="admin-ref">
      <div className="admin-ref-head">
        <div>
          <h2>{copy.referral.title}</h2>
          <p className="admin-note">{copy.referral.hint}</p>
        </div>
        <button
          type="button"
          className={`admin-switch${program.enabled ? ' is-on' : ''}`}
          role="switch"
          aria-checked={program.enabled}
          aria-label={copy.referral.toggle}
          onClick={() => {
            haptic('tap');
            const next = writeProgram({ enabled: !program.enabled });
            setProgram(next);
            setUserReferral(readReferral());
            onToast(
              `${copy.referral.toggle}: ${next.enabled ? copy.referral.open : copy.referral.paused}`,
            );
          }}
        >
          <span className="admin-switch-thumb" aria-hidden="true" />
          <span className="admin-switch-label">
            {program.enabled ? copy.referral.open : copy.referral.paused}
          </span>
        </button>
      </div>
      <p className="admin-note">{copy.referral.toggleHelp}</p>

      <div className="admin-ref-stats">
        <div>
          <b>{userReferral.points}</b>
          <span>{copy.referral.statPoints}</span>
        </div>
        <div>
          <b>{userReferral.confirmed.length}</b>
          <span>{copy.referral.statFriends}</span>
        </div>
        <div>
          <b>{userReferral.shares}</b>
          <span>{copy.referral.statShares}</span>
        </div>
      </div>
      <p className="admin-note admin-ref-device">
        {copy.referral.device} · {userReferral.code}
      </p>

      <div className="admin-ref-presets">
        <span className="admin-field-label">{copy.referral.presetsLabel}</span>
        <div className="admin-chips">
          <button
            type="button"
            className="admin-chip"
            onClick={() =>
              applyReferralPreset(copy.referral.presets.standard, {
                pointsPerReferral: DEFAULT_PROGRAM.pointsPerReferral,
                joinBonus: DEFAULT_PROGRAM.joinBonus,
                sharePoints: DEFAULT_PROGRAM.sharePoints,
                rewardAt: DEFAULT_PROGRAM.rewardAt,
              })
            }
          >
            {copy.referral.presets.standard}
          </button>
          <button
            type="button"
            className="admin-chip"
            onClick={() =>
              applyReferralPreset(copy.referral.presets.boosted, {
                pointsPerReferral: DEFAULT_PROGRAM.pointsPerReferral * 2,
                joinBonus: DEFAULT_PROGRAM.joinBonus * 2,
                sharePoints: DEFAULT_PROGRAM.sharePoints * 2,
                rewardAt: Math.max(2, DEFAULT_PROGRAM.rewardAt - 1),
              })
            }
          >
            {copy.referral.presets.boosted}
          </button>
          <button
            type="button"
            className="admin-chip"
            onClick={() =>
              applyReferralPreset(copy.referral.presets.strict, {
                pointsPerReferral: 25,
                joinBonus: 10,
                sharePoints: 5,
                rewardAt: 5,
              })
            }
          >
            {copy.referral.presets.strict}
          </button>
        </div>
      </div>

      <form
        className="admin-ref-form"
        onSubmit={(event) => {
          event.preventDefault();
          saveProgram();
        }}
      >
        {(
          [
            ['pointsPerReferral', copy.referral.points],
            ['joinBonus', copy.referral.bonus],
            ['sharePoints', copy.referral.share],
            ['rewardAt', copy.referral.rewardAt],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="admin-ref-field">
            <span>{label}</span>
            <input
              inputMode="numeric"
              pattern="[0-9]*"
              value={programDraft[key]}
              onChange={(event) =>
                setProgramDraft({ ...programDraft, [key]: event.target.value.replace(/[^0-9]/g, '') })
              }
            />
          </label>
        ))}
        <div className="admin-ref-reward">
          <span>{copy.referral.rewardName}</span>
          <strong>{lang === 'am' ? program.rewardAm : program.rewardEn}</strong>
        </div>
        <div className="admin-ref-actions">
          <button type="submit" className="admin-ref-save">
            {copy.referral.save}
          </button>
          <button
            type="button"
            className="admin-ref-reset"
            onClick={() => {
              const next = writeProgram(DEFAULT_PROGRAM);
              setProgram(next);
              syncDraft(next);
              setUserReferral(readReferral());
              haptic('tap');
              onToast(copy.referral.resetToast);
            }}
          >
            {copy.referral.reset}
          </button>
        </div>
      </form>
      <p className="admin-note">
        {copy.referral.previewAt(Number(programDraft.rewardAt) || program.rewardAt)}
      </p>
    </section>
  );

  const updateHeroField = (field: keyof HeroCopy, value: string) => {
    setHeroDraft((prev) => ({
      ...prev,
      [heroLang]: {
        ...prev[heroLang],
        [field]: value,
      },
    }));
  };

  const applyHeroPreset = (preset: HeroPreset) => {
    haptic('tap');
    setHeroDraft((prev) => ({
      ...prev,
      en: { ...preset.en },
      am: { ...preset.am },
    }));
    onToast(copy.hero.presetToast(lang === 'am' ? preset.labelAm : preset.labelEn));
  };

  const toggleHeroFlag = (key: 'visible' | 'showStats' | 'showPrompts') => {
    haptic('tap');
    setHeroDraft((prev) => {
      const next = writeHeroConfig({ ...prev, [key]: !prev[key] });
      onFeedChange?.();
      return next;
    });
  };

  const saveHero = () => {
    const saved = writeHeroConfig(heroDraft);
    setHeroDraft(saved);
    onFeedChange?.();
    haptic('success');
    onToast(copy.hero.saved);
  };

  const heroSection = (
    <section className="admin-ref admin-hero">
      <div className="admin-ref-head">
        <div>
          <h2>{copy.hero.title}</h2>
          <p className="admin-note">{copy.hero.hint}</p>
        </div>
        <button
          type="button"
          className={`admin-switch${heroDraft.visible ? ' is-on' : ''}`}
          role="switch"
          aria-checked={heroDraft.visible}
          aria-label={copy.hero.visibleLabel}
          onClick={() => toggleHeroFlag('visible')}
        >
          <span className="admin-switch-thumb" aria-hidden="true" />
          <span className="admin-switch-label">
            {heroDraft.visible ? copy.hero.shown : copy.hero.hidden}
          </span>
        </button>
      </div>

      <div className="admin-hero-toggles">
        <button
          type="button"
          className="admin-toggle-row"
          role="switch"
          aria-checked={heroDraft.showStats}
          onClick={() => toggleHeroFlag('showStats')}
        >
          <span>{copy.hero.showStats}</span>
          <span className={`admin-pill-dot${heroDraft.showStats ? ' is-on' : ''}`} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="admin-toggle-row"
          role="switch"
          aria-checked={heroDraft.showPrompts}
          onClick={() => toggleHeroFlag('showPrompts')}
        >
          <span>{copy.hero.showPrompts}</span>
          <span className={`admin-pill-dot${heroDraft.showPrompts ? ' is-on' : ''}`} aria-hidden="true" />
        </button>
      </div>

      <div className="admin-card admin-hero-preview-card" data-hidden={!heroDraft.visible || undefined}>
        <div className="admin-card-head">
          <div>
            <h2>{copy.hero.previewLabel}</h2>
            <span>{heroLang === 'am' ? 'አማርኛ' : 'English'}</span>
          </div>
          <div className="admin-seg admin-seg-mini" role="tablist" aria-label={copy.hero.editLang}>
            {(['en', 'am'] as Lang[]).map((code) => (
              <button
                type="button"
                key={code}
                role="tab"
                aria-selected={heroLang === code}
                className="admin-seg-btn"
                onClick={() => {
                  haptic('tap');
                  setHeroLang(code);
                }}
              >
                {code === 'en' ? 'EN' : 'አማ'}
              </button>
            ))}
          </div>
        </div>
        <div className="admin-hero-preview">
          <div className="admin-hero-preview-top">
            <img src="/dbu-secret-logo.png" alt="" width={24} height={24} referrerPolicy="no-referrer" />
            <span>{heroDraft[heroLang].eyebrow || '—'}</span>
          </div>
          <h3>
            {heroDraft[heroLang].headline || '—'}
            <em>{heroDraft[heroLang].emphasis || '—'}</em>
          </h3>
          <p>{heroDraft[heroLang].body || '—'}</p>
          <div className="admin-hero-preview-foot">
            <span className="admin-hero-preview-cta">{heroDraft[heroLang].cta || '—'}</span>
            <small>{heroDraft[heroLang].assure}</small>
          </div>
        </div>
      </div>

      <div className="admin-ref-presets">
        <span className="admin-field-label">{copy.hero.presetsLabel}</span>
        <div className="admin-chips">
          {HERO_PRESETS.map((preset) => (
            <button
              type="button"
              key={preset.id}
              className="admin-chip"
              onClick={() => applyHeroPreset(preset)}
            >
              {lang === 'am' ? preset.labelAm : preset.labelEn}
            </button>
          ))}
        </div>
      </div>

      <form
        className="admin-hero-form"
        onSubmit={(event) => {
          event.preventDefault();
          saveHero();
        }}
      >
        <label className="admin-hero-field">
          <span>{copy.hero.eyebrow}</span>
          <input
            type="text"
            maxLength={80}
            value={heroDraft[heroLang].eyebrow}
            onChange={(e) => updateHeroField('eyebrow', e.target.value)}
          />
        </label>
        <div className="admin-hero-row2">
          <label className="admin-hero-field">
            <span>{copy.hero.headline}</span>
            <input
              type="text"
              maxLength={48}
              value={heroDraft[heroLang].headline}
              onChange={(e) => updateHeroField('headline', e.target.value)}
            />
          </label>
          <label className="admin-hero-field">
            <span>{copy.hero.emphasis}</span>
            <input
              type="text"
              maxLength={64}
              value={heroDraft[heroLang].emphasis}
              onChange={(e) => updateHeroField('emphasis', e.target.value)}
            />
          </label>
        </div>
        <label className="admin-hero-field">
          <span>{copy.hero.body}</span>
          <textarea
            rows={2}
            maxLength={220}
            value={heroDraft[heroLang].body}
            onChange={(e) => updateHeroField('body', e.target.value)}
          />
        </label>
        <div className="admin-hero-row2">
          <label className="admin-hero-field">
            <span>{copy.hero.cta}</span>
            <input
              type="text"
              maxLength={40}
              value={heroDraft[heroLang].cta}
              onChange={(e) => updateHeroField('cta', e.target.value)}
            />
          </label>
          <label className="admin-hero-field">
            <span>{copy.hero.assure}</span>
            <input
              type="text"
              maxLength={80}
              value={heroDraft[heroLang].assure}
              onChange={(e) => updateHeroField('assure', e.target.value)}
            />
          </label>
        </div>

        <div className="admin-hero-prompts">
          <span className="admin-field-label">{copy.hero.promptsLabel}</span>
          {heroDraft.prompts.map((prompt, idx) => (
            <div className="admin-hero-prompt-row" key={idx}>
              <select
                aria-label={`${copy.hero.topicLabel} ${idx + 1}`}
                value={prompt.slug}
                onChange={(e) => {
                  const slug = e.target.value;
                  setHeroDraft((prev) => ({
                    ...prev,
                    prompts: prev.prompts.map((item, i) => (i === idx ? { ...item, slug } : item)),
                  }));
                }}
              >
                {categories.map((catMeta) => (
                  <option key={catMeta.slug} value={catMeta.slug}>
                    {lang === 'am' ? catMeta.am : catMeta.en}
                  </option>
                ))}
              </select>
              <input
                type="text"
                maxLength={56}
                value={heroLang === 'am' ? prompt.am : prompt.en}
                onChange={(e) => {
                  const val = e.target.value;
                  setHeroDraft((prev) => ({
                    ...prev,
                    prompts: prev.prompts.map((item, i) =>
                      i === idx ? { ...item, [heroLang]: val } : item,
                    ),
                  }));
                }}
              />
            </div>
          ))}
        </div>

        <div className="admin-ref-actions">
          <button type="submit" className="admin-ref-save">
            {copy.hero.save}
          </button>
          <button
            type="button"
            className="admin-ref-reset"
            onClick={() => {
              const next = resetHeroConfig();
              setHeroDraft(next);
              onFeedChange?.();
              haptic('tap');
              onToast(copy.hero.resetToast);
            }}
          >
            {copy.hero.reset}
          </button>
        </div>
      </form>
    </section>
  );

  const rejectHeaderTarget =
    rejectTarget && rejectTarget.length === 1
      ? `#${String(rejectTarget[0]!.number).padStart(4, '0')}`
      : rejectTarget
        ? copy.selectedCount(rejectTarget.length)
        : '';

  return (
    <div className="admin-panel" role="dialog" aria-modal="true" aria-label={copy.title}>
      <header className="admin-head">
        <button type="button" className="icon-btn" onClick={onClose} aria-label={copy.back}>
          <IconChevron width={18} height={18} style={{ transform: 'rotate(180deg)' }} />
        </button>
        <div className="admin-head-text">
          <h1>{copy.title}</h1>
          <span>{copy.sub}</span>
        </div>
        <span className="admin-role">{copy.roleBadge}</span>
      </header>

      <nav className="admin-nav" aria-label={copy.title}>
        {(['overview', 'queue', 'reports', 'broadcast', 'hero', 'referral'] as Section[]).map((key) => (
          <button
            type="button"
            key={key}
            className="admin-nav-btn"
            aria-current={section === key}
            onClick={() => {
              haptic('tap');
              setSection(key);
            }}
          >
            {key === 'overview' && <IconTrend width={15} height={15} />}
            {key === 'queue' && <IconShield width={15} height={15} />}
            {key === 'reports' && <IconGlobe width={15} height={15} />}
            {key === 'broadcast' && <IconSend width={15} height={15} />}
            {key === 'hero' && <IconPencil width={15} height={15} />}
            {key === 'referral' && <IconSparkle width={15} height={15} />}
            {copy.sections[key]}
            {key === 'queue' && pending.length > 0 && <i>{pending.length}</i>}
            {key === 'reports' && openReports.length > 0 && <i>{openReports.length}</i>}
          </button>
        ))}
      </nav>

      <div className="admin-body">
        {section === 'overview' && overview}
        {section === 'queue' && queueSection}
        {section === 'reports' && reportsSection}
        {section === 'broadcast' && broadcastSection}
        {section === 'hero' && heroSection}
        {section === 'referral' && referralSection}
      </div>

      {last && section === 'queue' && (
        <div className="admin-undo" role="status">
          <span>{lang === 'am' ? 'ውሳኔ ተመዝግቧል' : 'Decision saved'}</span>
          <button type="button" onClick={() => revertDecision(last.id)}>
            {copy.undo}
          </button>
        </div>
      )}

      {rejectTarget && (
        <div className="reject-sheet" role="dialog" aria-modal="true" aria-label={copy.reason}>
          <div className="reject-card">
            <div className="reject-head">
              <strong>{copy.reason}</strong>
              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  setRejectTarget(null);
                  setRejectNote('');
                }}
                aria-label={copy.cancel}
              >
                <IconClose width={16} height={16} />
              </button>
            </div>
            <p className="reject-ref">{copy.reasonSub(rejectHeaderTarget)}</p>
            <label className="reject-note-field">
              <span>{copy.customNoteLabel}</span>
              <textarea
                rows={2}
                maxLength={240}
                value={rejectNote}
                placeholder={copy.customNotePlaceholder}
                onChange={(event) => setRejectNote(event.target.value)}
              />
            </label>
            <div className="reject-options">
              {rejectReasons.map((reason) => (
                <button
                  type="button"
                  key={reason.id}
                  className="reject-option"
                  onClick={() => {
                    if (rejectTarget.length === 1) {
                      decide(rejectTarget[0]!, 'rejected', reason.id, rejectNote);
                    } else {
                      decideMany(rejectTarget, 'rejected', reason.id, rejectNote);
                    }
                  }}
                >
                  {lang === 'am' ? reason.am : reason.en}
                  <IconChevron width={14} height={14} />
                </button>
              ))}
            </div>
            {rejectNote.trim() && (
              <button
                type="button"
                className="mod-btn mod-btn-approve"
                onClick={() => {
                  if (rejectTarget.length === 1) {
                    decide(rejectTarget[0]!, 'rejected', undefined, rejectNote);
                  } else {
                    decideMany(rejectTarget, 'rejected', undefined, rejectNote);
                  }
                }}
              >
                {copy.rejectCustom}
              </button>
            )}
            <button
              type="button"
              className="reject-cancel"
              onClick={() => {
                setRejectTarget(null);
                setRejectNote('');
              }}
            >
              {copy.cancel}
            </button>
          </div>
        </div>
      )}

      {confirming && (
        <div className="reject-sheet" role="dialog" aria-modal="true" aria-label={copy.confirmTitle}>
          <div className="reject-card">
            <div className="reject-head">
              <strong>{copy.confirmTitle}</strong>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setConfirming(false)}
                aria-label={copy.cancelSend}
              >
                <IconClose width={16} height={16} />
              </button>
            </div>
            <p className="confirm-body">
              {copy.confirmBody(
                lang === 'am' ? activeAudience.am : activeAudience.en.toLowerCase(),
                activeAudience.count.toLocaleString(),
              )}
            </p>
            <p className="confirm-quote">
              “{text.trim().slice(0, 120)}
              {text.trim().length > 120 ? '…' : ''}”
            </p>
            <div className="confirm-actions">
              <button
                type="button"
                className="mod-btn mod-btn-reject"
                onClick={() => setConfirming(false)}
              >
                {copy.cancelSend}
              </button>
              <button
                type="button"
                className="mod-btn mod-btn-approve"
                onClick={() => publish(false)}
              >
                <IconSend width={14} height={14} /> {copy.confirmSend}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
