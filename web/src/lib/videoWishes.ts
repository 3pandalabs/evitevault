// Ready-made wishes for the video greeting maker: picking an occasion (or one
// of its ideas) fills the card text and the words read aloud, so a host can
// go from "Happy Diwali" to a WhatsApp-ready video without typing. Both stay
// editable. Card text is drawn with the bundled Latin font (no Devanagari, no
// emoji), so it is always English; the spoken words follow the voice language
// ("hi" = Hindi, anything else = English).

export type WishIdea = {
  id: string;
  /** Chip label. */
  label: string;
  /** Written onto the video — keep within the card limit (80). */
  card: string;
  /** Read aloud in English (Indian and US voices). */
  speak: string;
  /** Read aloud by the Hindi voice. */
  speakHi: string;
};

export const WISH_IDEAS: Record<string, WishIdea[]> = {
  festival: [
    {
      id: "diwali",
      label: "Happy Diwali",
      card: "Happy Diwali!",
      speak: "Wishing you and your family a very happy Diwali! May the festival of lights fill your home with joy, peace and prosperity.",
      speakHi: "आपको और आपके परिवार को दीपावली की हार्दिक शुभकामनाएं! रोशनी का यह त्योहार आपके घर में खुशियां, शांति और समृद्धि लाए।",
    },
    {
      id: "holi",
      label: "Happy Holi",
      card: "Happy Holi!",
      speak: "Happy Holi! May your life be filled with all the colours of joy, love and laughter.",
      speakHi: "होली की हार्दिक शुभकामनाएं! आपका जीवन खुशियों, प्यार और हंसी के रंगों से भरा रहे।",
    },
    {
      id: "ganesh",
      label: "Ganesh Chaturthi",
      card: "Happy Ganesh Chaturthi!",
      speak: "Happy Ganesh Chaturthi! May Lord Ganesha remove every obstacle and bless you with wisdom and happiness.",
      speakHi: "गणेश चतुर्थी की हार्दिक शुभकामनाएं! गणपति बप्पा आपके सारे विघ्न दूर करें और आपको सुख और समृद्धि दें।",
    },
    {
      id: "navratri",
      label: "Navratri",
      card: "Happy Navratri!",
      speak: "Happy Navratri! May Maa Durga bless you and your family with strength, health and happiness.",
      speakHi: "नवरात्रि की हार्दिक शुभकामनाएं! मां दुर्गा आपको और आपके परिवार को शक्ति, स्वास्थ्य और खुशियां दें।",
    },
    {
      id: "rakhi",
      label: "Raksha Bandhan",
      card: "Happy Raksha Bandhan!",
      speak: "Happy Raksha Bandhan! Celebrating the beautiful bond of love and care between brothers and sisters.",
      speakHi: "रक्षाबंधन की हार्दिक शुभकामनाएं! भाई बहन के प्यार भरे रिश्ते का यह त्योहार आपके लिए ढेर सारी खुशियां लाए।",
    },
    {
      id: "eid",
      label: "Eid Mubarak",
      card: "Eid Mubarak!",
      speak: "Eid Mubarak! May this Eid bring peace, happiness and blessings to you and your loved ones.",
      speakHi: "ईद मुबारक! यह ईद आपके और आपके अपनों के लिए अमन, खुशियां और बरकत लाए।",
    },
    {
      id: "eid-invite",
      label: "Invite for Eid",
      card: "Join us for Eid!",
      speak: "Eid Mubarak! Please join us for Eid dinner and celebrate with our family. Your presence would make it special.",
      speakHi: "ईद मुबारक! ईद की दावत में हमारे परिवार के साथ जश्न मनाने ज़रूर आइए। आपके आने से यह दिन और खास होगा।",
    },
    {
      id: "rakhi-invite",
      label: "Invite for Rakhi",
      card: "Join us for Raksha Bandhan!",
      speak: "Please join us for Raksha Bandhan lunch. Let's celebrate the bond of brothers and sisters together.",
      speakHi: "रक्षाबंधन के भोजन पर आप सादर आमंत्रित हैं। आइए, भाई बहन के प्यार का यह त्योहार साथ मिलकर मनाएं।",
    },
    {
      id: "garba",
      label: "Garba night",
      card: "Join us for Garba night!",
      speak: "Get your dancing shoes ready! Join us for a night of garba and dandiya this Navratri.",
      speakHi: "नाचने के लिए तैयार हो जाइए! इस नवरात्रि गरबा और डांडिया की रात में आप सादर आमंत्रित हैं।",
    },
    {
      id: "lohri",
      label: "Happy Lohri",
      card: "Happy Lohri!",
      speak: "Happy Lohri! May the warmth of the bonfire fill your home with joy, health and a rich harvest.",
      speakHi: "लोहड़ी की लख लख बधाइयां! अलाव की गर्माहट आपके घर को खुशियों, सेहत और समृद्धि से भर दे।",
    },
    {
      id: "pongal",
      label: "Happy Pongal",
      card: "Happy Pongal!",
      speak: "Happy Pongal! May this harvest festival bring sweetness, prosperity and happiness to your family.",
      speakHi: "पोंगल की हार्दिक शुभकामनाएं! फसल का यह त्योहार आपके परिवार में मिठास, समृद्धि और खुशियां लाए।",
    },
    {
      id: "onam",
      label: "Happy Onam",
      card: "Happy Onam!",
      speak: "Happy Onam! May this festival of flowers and feasts bring joy, abundance and togetherness to your home.",
      speakHi: "ओणम की हार्दिक शुभकामनाएं! फूलों और पकवानों का यह त्योहार आपके घर में खुशियां और समृद्धि लाए।",
    },
  ],
  wedding: [
    {
      id: "wedding-wish",
      label: "Congratulations",
      card: "Congratulations on your wedding!",
      speak: "Congratulations on your wedding! Wishing you both a lifetime of love, laughter and happiness together.",
      speakHi: "शादी की बहुत बहुत बधाई! आप दोनों का जीवन प्यार, हंसी और खुशियों से भरा रहे।",
    },
    {
      id: "wedding-invite",
      label: "Invite to our wedding",
      card: "You're invited to our wedding!",
      speak: "With great joy, we invite you to our wedding. Your presence and blessings would mean the world to us.",
      speakHi: "बड़ी खुशी के साथ हम आपको अपनी शादी में आमंत्रित करते हैं। आपकी उपस्थिति और आशीर्वाद हमारे लिए बहुत मायने रखते हैं।",
    },
    {
      id: "haldi",
      label: "Haldi invite",
      card: "Join us for the Haldi!",
      speak: "Come dressed in yellow! Please join us for the haldi ceremony and fill the morning with colour and laughter.",
      speakHi: "पीले कपड़ों में आइए! हल्दी की रस्म में आप सादर आमंत्रित हैं। आइए, इस सुबह को रंग और हंसी से भर दें।",
    },
    {
      id: "roka",
      label: "Roka / engagement",
      card: "You're invited to our engagement!",
      speak: "With the blessings of our families, we invite you to our roka and engagement ceremony. Please join us.",
      speakHi: "परिवार के आशीर्वाद के साथ हम आपको अपनी रोका और सगाई की रस्म में आमंत्रित करते हैं। ज़रूर आइए।",
    },
  ],
  baby: [
    {
      id: "baby-wish",
      label: "Congratulations",
      card: "Congratulations on your little one!",
      speak: "Congratulations on your little bundle of joy! Wishing your growing family lots of love and happiness.",
      speakHi: "नन्हे मेहमान के आने की बहुत बहुत बधाई! आपके परिवार को ढेर सारा प्यार और खुशियां मिलें।",
    },
    {
      id: "baby-invite",
      label: "Invite to baby shower",
      card: "You're invited to our baby shower!",
      speak: "Please join us for our baby shower as we celebrate the little one on the way. We'd love to have you with us!",
      speakHi: "हमारे नन्हे मेहमान के स्वागत में गोदभराई के उत्सव में आप सादर आमंत्रित हैं। आपका आना हमें बहुत खुशी देगा।",
    },
    {
      id: "mundan",
      label: "Mundan invite",
      card: "You're invited to our Mundan!",
      speak: "Please join us for our little one's mundan ceremony and bless the child with your love.",
      speakHi: "हमारे नन्हे के मुंडन संस्कार में आप सादर आमंत्रित हैं। आकर बच्चे को अपना आशीर्वाद दीजिए।",
    },
    {
      id: "annaprashan",
      label: "Annaprashan invite",
      card: "You're invited to our Annaprashan!",
      speak: "Our little one is ready for the first taste of rice! Please join us for the annaprashan and bless our child.",
      speakHi: "हमारे नन्हे के अन्नप्राशन संस्कार में आप सादर आमंत्रित हैं। आकर बच्चे को अपना आशीर्वाद दीजिए।",
    },
  ],
  birthday: [
    {
      id: "birthday-wish",
      label: "Happy Birthday",
      card: "Happy Birthday!",
      speak: "Happy Birthday! Wishing you a wonderful year ahead, full of joy, good health and everything you love.",
      speakHi: "जन्मदिन की हार्दिक शुभकामनाएं! आने वाला साल आपके लिए खुशियों, अच्छी सेहत और ढेर सारे प्यार से भरा हो।",
    },
    {
      id: "birthday-invite",
      label: "Invite to my party",
      card: "You're invited to my birthday party!",
      speak: "You're invited to my birthday party! Come celebrate with cake, music and lots of fun. See you there!",
      speakHi: "आप मेरी जन्मदिन की पार्टी में आमंत्रित हैं! केक, संगीत और ढेर सारी मस्ती के लिए ज़रूर आइए।",
    },
  ],
  housewarming: [
    {
      id: "housewarming-wish",
      label: "New home wishes",
      card: "Congratulations on your new home!",
      speak: "Congratulations on your new home! May it be filled with love, laughter and happy memories for years to come.",
      speakHi: "नए घर की बहुत बहुत बधाई! आपका नया घर प्यार, हंसी और खुशियों से भरा रहे।",
    },
    {
      id: "housewarming-invite",
      label: "Invite to griha pravesh",
      card: "You're invited to our housewarming!",
      speak: "We've moved into our new home! Please join us for the housewarming and bless our new beginning.",
      speakHi: "हमारे नए घर के गृह प्रवेश में आप सादर आमंत्रित हैं। आकर हमारी नई शुरुआत को अपना आशीर्वाद दीजिए।",
    },
  ],
  party: [
    {
      id: "party-invite",
      label: "Party invite",
      card: "Let's party!",
      speak: "You're invited! Join us for an evening of good food, music and great company. It won't be the same without you!",
      speakHi: "आप आमंत्रित हैं! अच्छे खाने, संगीत और मस्ती भरी शाम के लिए ज़रूर आइए। आपके बिना पार्टी अधूरी है!",
    },
    {
      id: "party-thanks",
      label: "Thanks for coming",
      card: "Thank you for coming!",
      speak: "Thank you so much for celebrating with us! Your presence made the day truly special.",
      speakHi: "हमारे साथ जश्न मनाने के लिए दिल से धन्यवाद! आपके आने से यह दिन और भी खास बन गया।",
    },
  ],
  business: [
    {
      id: "business-invite",
      label: "Event invite",
      card: "You're invited!",
      speak: "We're pleased to invite you to our upcoming event. We look forward to seeing you there.",
      speakHi: "हमें आपको अपने आगामी कार्यक्रम में आमंत्रित करते हुए खुशी हो रही है। आपकी प्रतीक्षा रहेगी।",
    },
    {
      id: "business-thanks",
      label: "Thank you",
      card: "Thank you for your support!",
      speak: "Thank you for your continued support and trust. We look forward to working with you in the year ahead.",
      speakHi: "आपके निरंतर सहयोग और विश्वास के लिए धन्यवाद। आगे भी आपके साथ काम करने की प्रतीक्षा रहेगी।",
    },
  ],
  thanksgiving: [
    {
      id: "thanksgiving-wish",
      label: "Happy Thanksgiving",
      card: "Happy Thanksgiving!",
      speak: "Happy Thanksgiving! We're so grateful for you. Wishing you a warm day full of good food and loved ones.",
      speakHi: "थैंक्सगिविंग की शुभकामनाएं! आप हमारे जीवन में हैं, इसके लिए हम आभारी हैं। आपका दिन अपनों और स्वादिष्ट खाने से भरा रहे।",
    },
  ],
  christmas: [
    {
      id: "christmas-wish",
      label: "Merry Christmas",
      card: "Merry Christmas!",
      speak: "Merry Christmas! Wishing you and your family a season full of love, joy and peace.",
      speakHi: "क्रिसमस की हार्दिक शुभकामनाएं! यह त्योहार आपके और आपके परिवार के लिए प्यार, खुशी और शांति लाए।",
    },
    {
      id: "hanukkah",
      label: "Happy Hanukkah",
      card: "Happy Hanukkah!",
      speak: "Happy Hanukkah! May the lights of the menorah fill your home with warmth, joy and peace, all eight nights.",
      speakHi: "हनुक्का की हार्दिक शुभकामनाएं! मेनोरा की रोशनी आठों रातें आपके घर को गर्माहट, खुशी और शांति से भर दे।",
    },
    {
      id: "kwanzaa",
      label: "Happy Kwanzaa",
      card: "Happy Kwanzaa!",
      speak: "Happy Kwanzaa! Wishing you and your family a season of unity, togetherness and joy, and a bright year ahead.",
      speakHi: "क्वांज़ा की हार्दिक शुभकामनाएं! आपके और आपके परिवार के लिए एकता, अपनापन और खुशियों भरा मौसम हो, और आने वाला साल रोशन हो।",
    },
    {
      id: "winter",
      label: "Happy Holidays",
      card: "Happy Holidays!",
      speak: "Happy Holidays! Wishing you a cozy, peaceful season with the people you love, and a happy new year ahead.",
      speakHi: "छुट्टियों की हार्दिक शुभकामनाएं! यह मौसम आपके अपनों के साथ सुकून और खुशियों से भरा हो, और नया साल शुभ हो।",
    },
  ],
  newyear: [
    {
      id: "newyear-wish",
      label: "Happy New Year",
      card: "Happy New Year!",
      speak: "Happy New Year! May the year ahead bring you good health, happiness and success in everything you do.",
      speakHi: "नए साल की हार्दिक शुभकामनाएं! आने वाला साल आपके लिए अच्छी सेहत, खुशियां और सफलता लेकर आए।",
    },
  ],
};

/** The ideas for an occasion (empty for one we have none for). */
export function wishIdeas(category: string): WishIdea[] {
  return WISH_IDEAS[category] ?? [];
}

/** The idea to start from: the given id if it belongs to the occasion, else its first. */
export function pickIdea(category: string, id?: string | null): WishIdea | null {
  const ideas = wishIdeas(category);
  return ideas.find((i) => i.id === id) ?? ideas[0] ?? null;
}

/** The words to read aloud for a voice language ("hi" = Hindi). */
export function ideaSpeech(idea: WishIdea, lang: string): string {
  return lang === "hi" ? idea.speakHi : idea.speak;
}
