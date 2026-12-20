import type { HelpTopic } from "@/lib/help/match";

// What the panda helper can answer. Plain text we wrote; keep it true when a
// screen moves or a feature changes. Check with: node scripts/help-check.mjs

const DASH = { label: "My events", href: "/dashboard" };
const NEWEVENT = { label: "Create an invitation", href: "/new/details" };
const CARDS = { label: "Cards & greetings", href: "/dashboard/cards" };

export const TOPICS: HelpTopic[] = [
  {
    id: "start",
    q: "How does RsvpVault work?",
    a: "Design a digital invitation, share one link, and track every reply — going, maybe, plus-ones and dietary notes — in one place. Afterwards you can send your whole guest list a shared photo album. Your guests need no app and no account.",
    keys: ["how rsvpvault work", "get started", "begin", "how use", "overview"],
    links: [DASH],
  },
  {
    id: "create",
    q: "How do I create an invitation?",
    a: "Start a new invitation and follow the four steps: the details (date, time and place), then your card (pick a design or an animated one, upload your own, or change the style), then guests, then send. You get one link to share with everyone.",
    keys: ["create invitation", "make invitation", "new event", "create event", "design invite", "start invite", "make invite", "create"],
    links: [NEWEVENT],
  },
  {
    id: "guests",
    q: "How do I add guests?",
    a: "Open your event and tap Add guests on the Replies tab: paste names, phones or emails, or import a list (a Google Contacts export works too). Nobody is contacted until you press Send: share on WhatsApp, or Email N guests, within the day's sending allowance.",
    keys: ["add guest", "invite guest", "guest list", "import contacts", "paste list", "upload guests", "add people", "csv"],
    links: [DASH],
  },
  {
    id: "rsvp",
    q: "How do I track RSVPs?",
    a: "Every reply shows on your event page: who's going, maybe or can't, their plus-ones and any dietary notes. The headcount updates as replies come in.",
    keys: ["track rsvp", "rsvp", "replies", "who is coming", "headcount", "responses", "see replies", "guest count"],
    links: [DASH],
  },
  {
    id: "guestaccount",
    q: "Do my guests need an account or app?",
    a: "No. A guest just opens the link you share and replies right there. There's no app to download and no account to create — it works in any browser.",
    keys: ["guest account", "guest app", "need app", "download app", "do guests sign up", "guest login", "no account"],
  },
  {
    id: "share",
    q: "How do I share the invitation?",
    a: "Send the invitation and you get one link. Share it however you like — WhatsApp, text, email — and anyone with the link can view it and RSVP.",
    keys: ["share link", "share invitation", "send invite", "invitation link", "whatsapp link", "send link", "copy link"],
    links: [DASH],
  },
  {
    id: "video",
    q: "Can I make a video invite?",
    a: "Yes — a video invite is a short vertical video for your event, with your wording read out over a festive scene. Open your event, go to the Invite tab and tap Video invite. Some versions are a small paid add-on. For wishes with no event (a birthday or festival), make a video greeting from Cards & greetings instead.",
    keys: ["video invite", "video invitation", "animated invite", "make video", "moving invite", "video"],
    links: [DASH],
  },
  {
    id: "greetings",
    q: "What are greeting cards?",
    a: "A greeting card is a standalone animated card with your message — a birthday, thank-you or festival card — that you can download, share or email. Make one from Cards & greetings in the top bar; it's separate from an event invitation. In a hurry? Quick greeting there gives you a ready card for WhatsApp in one tap, and Video greeting reads your wishes aloud.",
    keys: ["greeting card", "greeting", "card", "ecard", "wish card", "animated card", "festival card", "quick greeting", "video greeting", "quick share"],
    links: [CARDS],
  },
  {
    id: "gifts",
    q: "Can guests send a cash gift?",
    a: "Yes, where it's turned on. A guest can send you a cash gift along with their RSVP, paid by card. You connect a payout account once, and the money is sent on to you. Where this isn't available, you can still use Chip in.",
    keys: ["cash gift", "money gift", "send gift", "receive money", "gift money", "collect gifts", "cash"],
    links: [DASH],
  },
  {
    id: "chipin",
    q: "How does Chip in work?",
    a: "Chip in shows your own Venmo, Cash App or PayPal handle on the invitation as a direct link, so guests send money straight to you. RsvpVault never touches that money — it's separate from the card cash-gift option.",
    keys: ["chip in", "venmo", "cash app", "paypal", "my handle", "collect directly", "contribute"],
    links: [DASH],
  },
  {
    id: "album",
    q: "How does the shared photo album work?",
    a: "Turn on the album for your event and guests can see and add photos through the same invitation link. You can download everything as one zip. It's visible only to people who have the link.",
    keys: ["photo album", "shared album", "share photos", "album", "upload photos", "pictures after", "gallery"],
    links: [DASH],
  },
  {
    id: "cohost",
    q: "Can I add a co-host?",
    a: "Yes. Invite a co-host by email and, once they accept, they can help manage guests and the invitation. Only you as the owner can delete the event or use paid features.",
    keys: ["co host", "cohost", "add host", "second host", "help manage", "partner host", "share event"],
    links: [DASH],
  },
  {
    id: "reminders",
    q: "Can I send reminders or schedule invites?",
    a: "Yes. RsvpVault can send a day-before reminder to guests who are going, and large guest lists keep sending across days within the allowance, so you don't have to press send again.",
    keys: ["reminder", "remind guests", "schedule send", "scheduled invite", "day before", "send later", "follow up"],
    links: [DASH],
  },
  {
    id: "poll",
    q: "Can guests help pick the date?",
    a: "Yes. Add a date poll to your event, offer a few options, and let guests vote before you lock in the final date.",
    keys: ["date poll", "pick date", "poll", "vote date", "choose date", "which date", "suggest date"],
    links: [DASH],
  },
  {
    id: "login",
    q: "I can't sign in",
    a: "Use Forgot password and we'll email you a link to choose a new one. It works once and expires after a short while. Only hosts sign in — guests never need to.",
    keys: ["password", "login", "log in", "sign in", "signin", "forgot", "reset password", "cant sign", "locked out"],
    links: [{ label: "Forgot password", href: "/forgot-password" }, { label: "Sign in", href: "/login" }],
  },
  {
    id: "delete",
    q: "How do I delete my account?",
    a: "Open your Account settings and choose Delete account, or use the Delete account page. It shows what happens to your events before you confirm.",
    keys: ["delete account", "close account", "remove account", "delete data", "delete my account", "deactivate"],
    links: [{ label: "Delete account", href: "/delete-account" }, { label: "Account", href: "/dashboard/account" }],
  },
  {
    id: "contact",
    q: "How do I reach your team?",
    a: "Use the Contact page to send us a message and we'll reply by email. You can also read the FAQ on our home page.",
    keys: ["contact", "reach team", "support", "email you", "get in touch", "customer service", "contact us", "help team"],
    links: [{ label: "Contact us", href: "/contact" }, { label: "FAQ", href: "/#faq" }],
  },
];

/** Offered before anything is typed. */
export const STARTERS = ["start", "create", "guests", "rsvp", "video"];
