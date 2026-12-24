// Ready-made Hindi words for invitations and greetings, offered while Hindi
// typing is on (components/hindi/HindiWordings.tsx, Quick greeting). Loaded
// lazily. Which words go with which occasion: ./occasions.ts (one table, so
// a new wording also needs a row there; a test checks). Greeting messages are the same sentences the Hindi voice reads
// (lib/videoWishes.ts speakHi), so a card and its video agree.

import { WISH_IDEAS } from "../videoWishes";

export type HindiWording = { id: string; label: string; title: string; message: string; eyebrow?: string };

const INVITED = "सादर आमंत्रण";

export const HINDI_INVITES: HindiWording[] = [
  {
    id: "wedding",
    label: "Wedding",
    title: "शुभ विवाह",
    message:
      "ईश्वर की कृपा से हमारे परिवार में शुभ विवाह का मंगल अवसर आया है। इस पावन अवसर पर आप सपरिवार सादर आमंत्रित हैं। पधारकर वर-वधू को अपना स्नेह और आशीर्वाद प्रदान करें।",
  },
  {
    id: "roka",
    label: "Roka / engagement",
    title: "रोका और सगाई समारोह",
    message: "दोनों परिवारों के आशीर्वाद से रोका और सगाई की रस्म में आप सपरिवार सादर आमंत्रित हैं। आपकी उपस्थिति हमारी खुशी को और बढ़ाएगी।",
  },
  {
    id: "haldi",
    label: "Haldi",
    title: "हल्दी की रस्म",
    message: "मधुर गीतों और हंसी-खुशी के साथ हल्दी की रस्म मनाने के लिए आप सादर आमंत्रित हैं। पीले कपड़ों में ज़रूर पधारें।",
  },
  {
    id: "godh-bharai",
    label: "Godh bharai",
    title: "गोदभराई समारोह",
    message: "हमारे घर आने वाले नन्हे मेहमान के स्वागत में गोदभराई की रस्म में आप सपरिवार सादर आमंत्रित हैं। पधारकर मां और बच्चे को अपना आशीर्वाद दें।",
  },
  {
    id: "mundan",
    label: "Mundan",
    title: "मुंडन संस्कार",
    message: "हमारे घर के नन्हे सदस्य के मुंडन संस्कार के शुभ अवसर पर आप सपरिवार सादर आमंत्रित हैं। पधारकर बच्चे को अपना आशीर्वाद दें।",
  },
  {
    id: "annaprashan",
    label: "Annaprashan",
    title: "अन्नप्राशन संस्कार",
    message: "हमारे घर के नन्हे सदस्य के अन्नप्राशन संस्कार के शुभ अवसर पर आप सपरिवार सादर आमंत्रित हैं। पधारकर बच्चे को अपना आशीर्वाद दें।",
  },
  {
    id: "griha-pravesh",
    label: "Griha pravesh",
    title: "गृह प्रवेश",
    message: "ईश्वर की कृपा और आपके आशीर्वाद से हम अपने नए घर में प्रवेश कर रहे हैं। इस शुभ अवसर पर आप सपरिवार सादर आमंत्रित हैं।",
  },
  {
    id: "birthday",
    label: "Birthday",
    title: "जन्मदिन समारोह",
    message: "केक, संगीत और ढेर सारी मस्ती के साथ जन्मदिन मनाने के लिए आप सपरिवार सादर आमंत्रित हैं। आपके आने से यह दिन और भी खास हो जाएगा।",
  },
  {
    id: "diwali",
    label: "Diwali",
    title: "दीपावली मिलन",
    message: "दीपों का यह पावन पर्व हमारे साथ मनाने के लिए आप सपरिवार सादर आमंत्रित हैं। आइए, मिलकर रोशनी, मिठास और खुशियां बांटें।",
  },
  {
    id: "holi",
    label: "Holi",
    title: "होली मिलन",
    message: "रंग, गुलाल और गुजिया के साथ होली मनाने के लिए आप सपरिवार सादर आमंत्रित हैं। आइए, मिलकर खुशियों के रंग बिखेरें।",
  },
  {
    id: "navratri",
    label: "Navratri / garba",
    title: "गरबा और डांडिया की रात",
    message: "नवरात्रि के पावन अवसर पर गरबा और डांडिया की रात में आप सपरिवार सादर आमंत्रित हैं। आइए, मिलकर झूमें और मां दुर्गा का आशीर्वाद पाएं।",
  },
  {
    id: "eid",
    label: "Eid",
    title: "ईद की दावत",
    eyebrow: "दावतनामा",
    message: "ईद मुबारक! इस खुशी के मौके पर हमारे घर दावत में सपरिवार तशरीफ़ लाएं। आपके आने से हमारी ईद और भी खास हो जाएगी।",
  },
  {
    id: "rakhi",
    label: "Raksha Bandhan",
    title: "रक्षाबंधन",
    message: "भाई-बहन के स्नेह के इस पावन पर्व पर आप सपरिवार सादर आमंत्रित हैं। आइए, यह त्योहार साथ मिलकर मनाएं।",
  },
  {
    id: "lohri",
    label: "Lohri",
    title: "लोहड़ी की रात",
    message: "अलाव की गर्माहट, ढोल की थाप और रेवड़ी-मूंगफली के साथ लोहड़ी मनाने के लिए आप सपरिवार सादर आमंत्रित हैं।",
  },
].map((w) => ({ eyebrow: INVITED, ...w }));

/** The card heading in Hindi for each wish in lib/videoWishes.ts (a test checks none is missing). */
export const HINDI_CARD_TITLES: Record<string, string> = {
  diwali: "शुभ दीपावली!",
  holi: "होली की शुभकामनाएं!",
  ganesh: "शुभ गणेश चतुर्थी!",
  navratri: "शुभ नवरात्रि!",
  rakhi: "शुभ रक्षाबंधन!",
  eid: "ईद मुबारक!",
  "eid-invite": "ईद की दावत",
  "rakhi-invite": "रक्षाबंधन पर आमंत्रण",
  garba: "गरबा की रात",
  lohri: "लोहड़ी की बधाई!",
  pongal: "शुभ पोंगल!",
  onam: "शुभ ओणम!",
  "wedding-wish": "शादी की हार्दिक बधाई!",
  "wedding-invite": "शुभ विवाह",
  haldi: "हल्दी की रस्म",
  roka: "रोका और सगाई समारोह",
  "baby-wish": "नन्हे मेहमान की बधाई!",
  "baby-invite": "गोदभराई समारोह",
  mundan: "मुंडन संस्कार",
  annaprashan: "अन्नप्राशन संस्कार",
  "birthday-wish": "जन्मदिन मुबारक!",
  "birthday-invite": "जन्मदिन की पार्टी",
  "housewarming-wish": "नए घर की बधाई!",
  "housewarming-invite": "गृह प्रवेश",
  "party-invite": "पार्टी में आइए!",
  "party-thanks": "आने के लिए धन्यवाद!",
  "business-invite": "सादर आमंत्रण",
  "business-thanks": "सहयोग के लिए धन्यवाद!",
  "thanksgiving-wish": "थैंक्सगिविंग की शुभकामनाएं!",
  "christmas-wish": "क्रिसमस की शुभकामनाएं!",
  hanukkah: "हनुक्का की शुभकामनाएं!",
  kwanzaa: "क्वांज़ा की शुभकामनाएं!",
  winter: "शुभकामनाएं!",
  "newyear-wish": "नया साल मुबारक!",
};

const GREETING_IDS = [
  "diwali", "holi", "navratri", "eid", "rakhi", "lohri", "wedding-wish", "wedding-invite", "roka", "haldi",
  "birthday-wish", "housewarming-wish", "housewarming-invite", "mundan", "annaprashan", "garba", "newyear-wish",
];

const IDEAS = new Map(Object.values(WISH_IDEAS).flat().map((i) => [i.id, i]));

/** An occasion wish as Hindi card words, or null when there is none. */
export function hindiIdea(id: string | null | undefined): { title: string; message: string } | null {
  const idea = id ? IDEAS.get(id) : undefined;
  const title = idea && HINDI_CARD_TITLES[idea.id];
  return idea && title ? { title, message: idea.speakHi } : null;
}

export const HINDI_GREETINGS: HindiWording[] = GREETING_IDS.flatMap((id) => {
  const words = hindiIdea(id);
  return words ? [{ id, label: greetingLabel(id), ...words }] : [];
});

function greetingLabel(id: string): string {
  if (id === "wedding-wish") return "Wedding wishes";
  if (id === "wedding-invite") return "Wedding invite";
  if (id === "housewarming-invite") return "Griha pravesh invite";
  return IDEAS.get(id)?.label ?? id;
}
