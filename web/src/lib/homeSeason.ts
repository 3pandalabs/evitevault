// Which festive set the marketing home shows. Pure and date-driven so the
// winter band switches itself on and off without a deploy: the home page is
// prerendered, so the visitor's browser re-checks the date on load (see
// app/home-festive.tsx) and swaps sets if the build-time answer is stale.
//
// Only our own media: panda stills/clips in /video-invites, the Muse festival
// cards in /festival-cards (2026-12-08, 600x840 JPG; the title is painted at
// the top, so they are pinned to the top of the tile) and the scenic poster
// frames in /animated-bg. Never stock or external images.

export type HomeSeason = "winter" | "everyday";

/** Nov 15 – Jan 7 (inclusive, visitor's local date) = the winter-holiday set. */
export const WINTER_START = { month: 11, day: 15 };
export const WINTER_END = { month: 1, day: 7 };

export function homeSeason(now: Date): HomeSeason {
  const m = now.getMonth() + 1;
  const d = now.getDate();
  if (m === 12) return "winter";
  if (m === WINTER_START.month && d >= WINTER_START.day) return "winter";
  if (m === WINTER_END.month && d <= WINTER_END.day) return "winter";
  return "everyday";
}

export type GreetingCard = {
  label: string;
  /** Short line under the label. */
  note: string;
  /** Local still; absent = a gradient tile with `emoji`. */
  img?: string;
  /** object-position for the still (panda clips keep the pandas in the lower half). */
  pos?: string;
  emoji: string;
  /** Tailwind gradient classes for the no-image tile. */
  tone?: string;
  /** "all year" badge: shown outside the season's own festivals. */
  allYear?: boolean;
  href: string;
};

export type FestiveSet = {
  kicker: string;
  title: string;
  accent: string;
  body: string;
  cta: { label: string; href: string };
  secondary: { label: string; href: string };
  video: { src: string; poster: string; alt: string };
  cards: GreetingCard[];
};

const QUICK = "/dashboard/quick";
const CARD = "/dashboard/greetings/new";

const ALL_YEAR: GreetingCard[] = [
  {
    label: "Diwali",
    note: "Festival of lights",
    img: "/video-invites/clip-diwali.jpg",
    pos: "50% 85%",
    emoji: "🪔",
    allYear: true,
    href: QUICK,
  },
  {
    label: "Holi",
    note: "Festival of colours",
    img: "/animated-bg/festival/holi-colors.jpg",
    emoji: "🎨",
    allYear: true,
    href: QUICK,
  },
  {
    label: "Eid",
    note: "Eid Mubarak",
    img: "/festival-cards/eid.jpg",
    pos: "50% 0%",
    emoji: "🌙",
    tone: "from-emerald-700 via-teal-800 to-indigo-900",
    allYear: true,
    href: QUICK,
  },
];

const SETS: Record<HomeSeason, FestiveSet> = {
  winter: {
    kicker: "Season's greetings",
    title: "Wish everyone",
    accent: "happy holidays.",
    body: "Pick a festival and a ready-made greeting card or short video is waiting, words included. Change anything you like, then share it on WhatsApp in one tap.",
    cta: { label: "Make a holiday greeting", href: QUICK },
    secondary: { label: "Design a card", href: CARD },
    video: {
      src: "/video-invites/clip-holiday.mp4",
      poster: "/video-invites/clip-holiday.jpg",
      alt: "Our three pandas in cosy sweaters by a fireplace and a Christmas tree",
    },
    cards: [
      {
        label: "Christmas",
        note: "Merry Christmas",
        img: "/animated-bg/christmas/jingle-bells.jpg",
        emoji: "🎄",
        href: QUICK,
      },
      {
        label: "Hanukkah",
        note: "Happy Hanukkah",
        img: "/festival-cards/hanukkah.jpg",
        pos: "50% 0%",
        emoji: "🕎",
        href: QUICK,
      },
      {
        label: "Kwanzaa",
        note: "Joyous Kwanzaa",
        img: "/festival-cards/kwanzaa.jpg",
        pos: "50% 0%",
        emoji: "🕯️",
        href: QUICK,
      },
      {
        label: "Happy Holidays",
        note: "Warm winter wishes",
        img: "/video-invites/pandas-holiday.jpg",
        pos: "50% 80%",
        emoji: "❄️",
        href: QUICK,
      },
      {
        label: "New Year",
        note: "Happy New Year",
        img: "/animated-bg/newyear/midnight-clock.jpg",
        emoji: "🎆",
        href: QUICK,
      },
      ...ALL_YEAR,
    ],
  },
  everyday: {
    kicker: "Greetings",
    title: "A wish for",
    accent: "every occasion.",
    body: "Pick an occasion and a ready-made greeting card or short video is waiting, words included. Change anything you like, then share it on WhatsApp in one tap.",
    cta: { label: "Make a greeting", href: QUICK },
    secondary: { label: "Design a card", href: CARD },
    video: {
      src: "/video-invites/clip-party.mp4",
      poster: "/video-invites/clip-party.jpg",
      alt: "Our three pandas at a party",
    },
    cards: [
      {
        label: "Birthday",
        note: "Happy birthday",
        img: "/video-invites/clip-birthday.jpg",
        pos: "50% 85%",
        emoji: "🎂",
        href: QUICK,
      },
      {
        label: "Wedding",
        note: "Congratulations",
        img: "/video-invites/clip-wedding.jpg",
        pos: "50% 85%",
        emoji: "💍",
        href: QUICK,
      },
      {
        label: "New baby",
        note: "Welcome, little one",
        img: "/video-invites/clip-baby-shower.jpg",
        pos: "50% 85%",
        emoji: "🍼",
        href: QUICK,
      },
      {
        label: "New home",
        note: "Happy housewarming",
        img: "/video-invites/clip-housewarming.jpg",
        pos: "50% 85%",
        emoji: "🏡",
        href: QUICK,
      },
      // Outside the winter set these are simply festivals, not "all year".
      ...ALL_YEAR.map((c) => ({ ...c, allYear: false })),
    ],
  },
};

export function festiveSet(season: HomeSeason): FestiveSet {
  return SETS[season];
}
