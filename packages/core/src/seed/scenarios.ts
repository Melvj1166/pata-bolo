import type { Scenario } from "../types";

// All villages are FICTIONAL demo data. Native strings should be proofread by a
// native speaker before the final video; keep them in this one file.

const scenarioA: Scenario = {
  id: "A",
  title: "Son in Hyderabad, father in Bihar",
  lang: "hi",
  callerStory: "A son in Hyderabad calls about his father, who has collapsed in a village in Bihar.",
  callerGps: { lat: 17.385, lng: 78.4867 },
  callerGpsLabel: "Hyderabad",
  village: {
    id: "rampur",
    names: [
      "rampur", "raampur", "रामपुर",
      // Spoken / recogniser variants (see DECISIONS.md 16).
      "ramapur", "rampoor", "raampoor", "ramphur", "रामपूर", "रामापुर", "राम पुर", "ராம்பூர்", "ராம்பூர",
    ],
    centre: { lat: 25.95, lng: 85.35 },
    display: "Rampur, Bihar",
  },
  landmarks: [
    {
      id: "A_hanuman",
      kind: "temple",
      name: { en: "Hanuman Mandir", hi: "हनुमान मंदिर" },
      instanceAliases: ["hanuman", "hanumaan", "hanumanji", "हनुमान"],
      pos: { lat: 25.951, lng: 85.3505 },
    },
    {
      id: "A_shiv",
      kind: "temple",
      name: { en: "Shiv Mandir", hi: "शिव मंदिर" },
      instanceAliases: ["shiv", "shiva", "shivji", "शिव"],
      pos: { lat: 25.9475, lng: 85.348 },
    },
    {
      id: "A_school",
      kind: "school",
      name: { en: "Government School", hi: "सरकारी स्कूल" },
      instanceAliases: [],
      pos: { lat: 25.9515, lng: 85.3512 },
    },
    {
      id: "A_ricemill",
      kind: "rice_mill",
      name: { en: "Rice Mill", hi: "राइस मिल" },
      instanceAliases: [],
      pos: { lat: 25.952, lng: 85.352 },
    },
    {
      id: "A_pond",
      kind: "pond",
      name: { en: "Pond", hi: "तालाब" },
      instanceAliases: [],
      pos: { lat: 25.949, lng: 85.353 },
    },
    {
      id: "A_house",
      kind: "residence",
      name: { en: "Blue-gate house", hi: "नीले गेट वाला घर" },
      instanceAliases: [],
      featureAliases: [
        "neela gate", "nila gate", "neele gate", "नीला गेट", "नीले गेट", "blue gate", "ब्लू गेट", "नीले रंग", "नीला रंग", "neele rang", "neela rang",
        // "नीला/नीले" + गेट heard as गैट, गेट्स, गेठ.
        "नीला गे", "नीले गे", "नीला गै", "नीले गै", "नीली गे", "ब्लू गै",
      ],
      pos: { lat: 25.9524, lng: 85.3526 },
    },
  ],
  anchorKind: "temple",
  targetResidenceId: "A_house",
  ambulanceStart: { lat: 25.93, lng: 85.33 },
  turns: [
    {
      native: "पापा गिर गए हैं, रामपुर में, मंदिर के पीछे वाला घर।",
      roman: "Papa gir gaye hain, Rampur mein, mandir ke peeche wala ghar.",
      en: "Dad has fallen, in Rampur, the house behind the temple.",
    },
    {
      native: "हनुमान मंदिर, स्कूल के पास वाला।",
      roman: "Hanuman mandir, school ke paas wala.",
      en: "Hanuman temple, the one near the school.",
    },
    {
      native: "हाँ, राइस मिल के आगे, नीला गेट।",
      roman: "Haan, rice mill ke aage, neela gate.",
      en: "Yes, past the rice mill, blue gate.",
    },
    {
      native: "हाँ, सही है।",
      roman: "Haan, sahi hai.",
      en: "Yes, that's right.",
    },
  ],
  questions: {
    ambiguousAnchor: {
      native: "रामपुर में दो मंदिर हैं। हनुमान मंदिर या शिव मंदिर?",
      roman: "Rampur mein do mandir hain. Hanuman mandir ya Shiv mandir?",
      en: "There are two temples in Rampur. Hanuman Mandir or Shiv Mandir?",
    },
    houseDirection: {
      native: "मंदिर से घर किस तरफ़ है? राइस मिल की तरफ़?",
      roman: "Mandir se ghar kis taraf hai? Rice mill ki taraf?",
      en: "Which side of the temple is the house? Towards the rice mill?",
    },
  },
  readback: {
    native: "नीले गेट वाला घर, राइस मिल के आगे, हनुमान मंदिर के पास, रामपुर। सही है?",
    en: "Blue-gate house, past the rice mill, near Hanuman Mandir, Rampur. Correct?",
  },
  driverDirections: {
    en: "Go to Hanuman Mandir in Rampur. Pass the government school and continue towards the rice mill. The house with the blue gate is just past the rice mill.",
    hi: "रामपुर में हनुमान मंदिर जाइए। सरकारी स्कूल के आगे से राइस मिल की तरफ़ चलिए। राइस मिल के ठीक आगे नीले गेट वाला घर है।",
  },
};

const scenarioB: Scenario = {
  id: "B",
  title: "Daughter in Chennai, mother near Madurai",
  lang: "ta",
  callerStory: "A daughter in Chennai calls about her mother, who has fallen in a village near Madurai.",
  callerGps: { lat: 13.0827, lng: 80.2707 },
  callerGpsLabel: "Chennai",
  village: {
    id: "pudhur",
    names: [
      "pudhur", "puthur", "புதூர்", "புதுர்", "புதூர", "புதுர",
      // Spoken / recogniser variants (see DECISIONS.md 16).
      "pudur", "pudhoor", "puthoor", "புதர்மறை", "புதர்", "புத்தூர்", "பூதூர்", "புதூரு", "புத்தூர", "பூதூர", "पुदूर", "पुदुर", "पुथूर", "पुथुर",
    ],
    centre: { lat: 9.98, lng: 78.05 },
    display: "Pudhur, near Madurai",
  },
  landmarks: [
    {
      id: "B_mt_bus",
      kind: "temple",
      name: { en: "Mariamman Kovil (bus stand)", ta: "மாரியம்மன் கோவில் (பஸ் ஸ்டாண்ட்)" },
      instanceAliases: [],
      pos: { lat: 9.9812, lng: 78.0488 },
    },
    {
      id: "B_mt_tank",
      kind: "temple",
      name: { en: "Mariamman Kovil (water tank)", ta: "மாரியம்மன் கோவில் (தண்ணீர் தொட்டி)" },
      instanceAliases: [],
      pos: { lat: 9.9788, lng: 78.0516 },
    },
    {
      id: "B_busstand",
      kind: "bus_stand",
      name: { en: "Bus Stand", ta: "பஸ் ஸ்டாண்ட்" },
      instanceAliases: [],
      pos: { lat: 9.9816, lng: 78.0482 },
    },
    {
      id: "B_tank",
      kind: "water_tank",
      name: { en: "Water Tank", ta: "தண்ணீர் தொட்டி" },
      instanceAliases: [],
      pos: { lat: 9.9784, lng: 78.0522 },
    },
    {
      id: "B_house",
      kind: "residence",
      name: { en: "Green-door house", ta: "பச்சை கதவு வீடு" },
      instanceAliases: [],
      featureAliases: [
        "pachai kadhavu", "pacha kadavu", "pachai kathavu", "பச்சை கதவு", "green door", "பச்சைக் கதவு", "பச்ச கதவு",
        // "பச்சை" + a word starting கத/கட: Chrome hears கதவு as கடுகு, கடவ, கடவு, கடை.
        "பச்சை கத", "பச்சைக் கத", "பச்சைக்கத", "பச்ச கத", "பச்சை கட", "பச்சைக் கட", "பச்சைக்கட", "பச்ச கட",
        "pachai kadugu", "pachai kadai", "pachai kadava",
      ],
      pos: { lat: 9.9785, lng: 78.051 },
    },
  ],
  anchorKind: "temple",
  targetResidenceId: "B_house",
  ambulanceStart: { lat: 9.96, lng: 78.07 },
  turns: [
    {
      native: "அம்மா கீழே விழுந்துட்டாங்க, புதூர்ல, மாரியம்மன் கோவில் பக்கத்துல வீடு.",
      roman: "Amma keezhe vizhunthutaanga, Pudhur-la, Mariamman kovil pakkathula veedu.",
      en: "Mother has fallen, in Pudhur, the house next to the Mariamman temple.",
    },
    {
      native: "தண்ணீர் தொட்டி பக்கத்துல இருக்க கோவில்.",
      roman: "Thanneer thotti pakkathula irukka kovil.",
      en: "The temple near the water tank.",
    },
    {
      native: "கோவில் பின்னாடி, பச்சை கதவு வீடு.",
      roman: "Kovil pinnaadi, pachai kadhavu veedu.",
      en: "Behind the temple, the house with the green door.",
    },
    {
      native: "ஆமா, சரி.",
      roman: "Aamaa, sari.",
      en: "Yes, correct.",
    },
  ],
  questions: {
    ambiguousAnchor: {
      native: "புதூர்ல ரெண்டு மாரியம்மன் கோவில் இருக்கு. பஸ் ஸ்டாண்ட் பக்கத்துலயா, தண்ணீர் தொட்டி பக்கத்துலயா?",
      roman: "Pudhur-la rendu Mariamman kovil irukku. Bus stand pakkathulaya, thanneer thotti pakkathulaya?",
      en: "There are two Mariamman temples in Pudhur. The one near the bus stand or near the water tank?",
    },
    houseDirection: {
      native: "கோவில்லேருந்து வீடு எந்தப் பக்கம்?",
      roman: "Kovil-lerundhu veedu endha pakkam?",
      en: "Which side of the temple is the house?",
    },
  },
  readback: {
    native: "பச்சை கதவு வீடு, தண்ணீர் தொட்டி பக்கத்து மாரியம்மன் கோவில் பின்னால், புதூர். சரியா?",
    en: "Green-door house behind the Mariamman temple near the water tank, Pudhur. Correct?",
  },
  driverDirections: {
    en: "Go to Pudhur and take the road past the water tank. Stop at the Mariamman temple next to the tank. The house with the green door is right behind the temple.",
    hi: "पुदूर जाइए और पानी की टंकी वाली सड़क लीजिए। टंकी के पास वाले मारियम्मन मंदिर पर रुकिए। हरे दरवाज़े वाला घर मंदिर के ठीक पीछे है।",
    ta: "புதூருக்குச் சென்று தண்ணீர் தொட்டி வழியாகச் செல்லுங்கள். தொட்டி பக்கத்தில் உள்ள மாரியம்மன் கோவிலில் நிறுத்துங்கள். பச்சை கதவு வீடு கோவிலுக்கு நேர் பின்னால் உள்ளது.",
  },
};

const scenarioC: Scenario = {
  id: "C",
  title: "Grandmother on a feature phone, Kerala",
  lang: "ml",
  callerStory: "A grandmother on a feature phone with no GPS calls about her husband, who has fallen in a Kerala village.",
  callerGps: null,
  callerGpsLabel: "No caller GPS (feature phone)",
  village: {
    id: "puthenkadavu",
    names: [
      "puthenkadavu", "puthankadavu", "പുത്തൻകടവ്", "പുത്തൻകടവിൽ", "പുത്തൻ കടവ്", "പുത്തൻ കടവിൽ", "പുത്തൻകടവ", "പുത്തൻ കടവ",
      // Spoken / recogniser variants (see DECISIONS.md 16).
      "puthen kadavu", "puthan kadavu", "puthenkadav", "പുതെൻകടവ്", "പുതെൻ കടവ്", "പുത്തെൻകടവ്", "പുതുൻകടവ്", "പുതുൻ കടവ്",
      "പുത്തങ്കടവ്", "പുതെൻകടവ", "പുതുൻ കടവ", "പുത്തങ്കടവ", "पुथेनकडवु", "पुत्तनकडवु",
    ],
    centre: { lat: 9.95, lng: 76.45 },
    display: "Puthenkadavu, Kerala",
  },
  landmarks: [
    {
      id: "C_ch_ferry",
      kind: "church",
      name: { en: "St. George's Church (ferry)", ml: "സെന്റ് ജോർജ് പള്ളി" },
      instanceAliases: ["george", "ജോർജ്"],
      pos: { lat: 9.9512, lng: 76.4486 },
    },
    {
      id: "C_ch_banyan",
      kind: "church",
      name: { en: "St. Mary's Church (banyan)", ml: "സെന്റ് മേരീസ് പള്ളി" },
      instanceAliases: ["mary", "marys", "മേരീസ്", "മേരി"],
      pos: { lat: 9.949, lng: 76.4514 },
    },
    {
      id: "C_ferry",
      kind: "ferry",
      name: { en: "Ferry point", ml: "കടവ്" },
      instanceAliases: [],
      pos: { lat: 9.9518, lng: 76.4478 },
    },
    {
      id: "C_banyan",
      kind: "banyan",
      name: { en: "Fallen banyan tree", ml: "വീണ ആൽമരം" },
      instanceAliases: [],
      pos: { lat: 9.9486, lng: 76.452 },
    },
    {
      id: "C_house",
      kind: "residence",
      name: { en: "Yellow-wall house", ml: "മഞ്ഞ മതിലുള്ള വീട്" },
      instanceAliases: [],
      featureAliases: [
        "manja mathil", "manja mathilulla", "മഞ്ഞ മതിൽ", "മഞ്ഞ മതിലുള്ള", "yellow wall", "മഞ്ഞ മതില", "മഞ്ഞ നിറ", "manja nira",
        // "മഞ്ഞ" + മതിൽ heard as മതി, മദിൽ, or glued.
        "മഞ്ഞ മത", "മഞ്ഞമത", "മഞ്ഞ മദ", "manja madhil",
      ],
      pos: { lat: 9.9493, lng: 76.4519 },
    },
  ],
  anchorKind: "church",
  targetResidenceId: "C_house",
  ambulanceStart: { lat: 9.97, lng: 76.43 },
  turns: [
    {
      native: "എന്റെ ഭർത്താവ് വീണു, പുത്തൻകടവ്, പള്ളിയുടെ അടുത്ത വീട്.",
      roman: "Ente bharthavu veenu, Puthenkadavu, palliyude adutha veedu.",
      en: "My husband fell, Puthenkadavu, the house near the church.",
    },
    {
      native: "വീണ ആൽമരത്തിന്റെ അടുത്തുള്ള പള്ളി.",
      roman: "Veena aalmarathinte aduthulla palli.",
      en: "The church near the fallen banyan tree.",
    },
    {
      native: "പള്ളിയുടെ എതിരെ, മഞ്ഞ മതിലുള്ള വീട്.",
      roman: "Palliyude ethire, manja mathilulla veedu.",
      en: "Opposite the church, the house with the yellow wall.",
    },
    {
      native: "അതെ, ശരിയാണ്.",
      roman: "Athe, sheriyaanu.",
      en: "Yes, that's right.",
    },
  ],
  questions: {
    ambiguousAnchor: {
      native: "പുത്തൻകടവിൽ രണ്ട് പള്ളി ഉണ്ട്. കടവിന്റെ അടുത്തുള്ളതോ, ആൽമരത്തിന്റെ അടുത്തുള്ളതോ?",
      roman: "Puthenkadavil randu palli undu. Kadavinte aduthullatho, aalmarathinte aduthullatho?",
      en: "There are two churches in Puthenkadavu. The one near the ferry or near the banyan tree?",
    },
    houseDirection: {
      native: "പള്ളിയിൽ നിന്ന് വീട് ഏത് ഭാഗത്താണ്?",
      roman: "Palliyil ninnu veedu ethu bhaagathaanu?",
      en: "Which side of the church is the house?",
    },
  },
  readback: {
    native: "മഞ്ഞ മതിലുള്ള വീട്, വീണ ആൽമരത്തിനടുത്തുള്ള പള്ളിയുടെ എതിരെ, പുത്തൻകടവ്. ശരിയാണോ?",
    en: "Yellow-wall house opposite St. Mary's church near the fallen banyan, Puthenkadavu. Correct?",
  },
  driverDirections: {
    en: "Go to Puthenkadavu and find the fallen banyan tree. St. Mary's church is next to it. The house with the yellow wall is directly opposite the church.",
    hi: "पुथेनकडवु जाइए और गिरा हुआ बरगद का पेड़ ढूँढिए। उसके पास सेंट मैरी चर्च है। पीली दीवार वाला घर चर्च के ठीक सामने है।",
    ml: "പുത്തൻകടവിൽ ചെന്ന് വീണുകിടക്കുന്ന ആൽമരം കണ്ടെത്തുക. അതിനടുത്താണ് സെന്റ് മേരീസ് പള്ളി. മഞ്ഞ മതിലുള്ള വീട് പള്ളിയുടെ നേരെ എതിർവശത്താണ്.",
  },
};

export const SCENARIOS: Scenario[] = [scenarioA, scenarioB, scenarioC];

export function getScenario(id: Scenario["id"]): Scenario {
  const found = SCENARIOS.find((s) => s.id === id);
  if (!found) throw new Error(`Unknown scenario: ${id}`);
  return found;
}
