import type { Lang, LandmarkKind } from "../types";

/**
 * Live-mode lexicon. Additive: the scripted extractor only reads KIND_WORDS
 * (lexicon.ts); the live extractor reads KIND_WORDS + LIVE_KIND_WORDS, so the seed
 * scenarios behave exactly as before.
 *
 * A word listed under several kinds forms one "kind group" (ml "palli" = church
 * or mosque); live scoring treats the group as one ambiguous anchor.
 */
export const LIVE_KIND_WORDS: Record<Lang, Partial<Record<LandmarkKind, string[]>>> = {
  hi: {
    temple: ["mandir", "मंदिर", "मन्दिर", "shivalay", "शिवालय", "thakurbari", "ठाकुरबाड़ी", "devsthan", "देवस्थान"],
    church: ["church", "चर्च", "girja", "गिरजा", "गिरजाघर"],
    mosque: ["masjid", "मस्जिद", "maszid", "dargah", "दरगाह", "मज़ार", "मजार"],
    gurudwara: ["gurudwara", "gurdwara", "गुरुद्वारा", "गुरूद्वारा"],
    school: ["school", "स्कूल", "vidyalaya", "विद्यालय", "pathshala", "पाठशाला"],
    college: ["college", "कॉलेज", "कालेज", "महाविद्यालय", "mahavidyalaya"],
    hospital: ["aspatal", "अस्पताल", "haspatal", "hospital", "हॉस्पिटल", "हास्पिटल", "clinic", "क्लिनिक", "dawakhana", "दवाखाना", "स्वास्थ्य केंद्र"],
    pharmacy: ["medical store", "मेडिकल स्टोर", "मेडिकल", "dawai ki dukan", "दवाई की दुकान", "दवा की दुकान", "pharmacy"],
    bank: ["bank", "बैंक"],
    atm: ["atm", "एटीएम"],
    post_office: ["post office", "पोस्ट ऑफिस", "डाकघर", "dakghar", "daakghar", "डाकखाना", "डाक खाना"],
    police: ["police station", "पुलिस स्टेशन", "thana", "थाना", "थाने", "police", "पुलिस", "chowki", "चौकी"],
    market: ["bazaar", "bazar", "बाज़ार", "बाजार", "mandi", "मंडी", "haat", "हाट", "market", "मार्केट"],
    railway_station: ["railway station", "रेलवे स्टेशन", "स्टेशन", "station", "railway", "रेलवे"],
    fuel_station: ["petrol pump", "पेट्रोल पंप", "पेट्रोल पम्प"],
    bus_stand: ["bus stand", "बस स्टैंड", "bus adda", "बस अड्डा", "bus stop", "बस स्टॉप", "बस स्टाप"],
    water_tank: ["paani ki tanki", "पानी की टंकी", "tanki", "टंकी", "water tank"],
    pond: ["talab", "तालाब", "pokhar", "पोखर", "pokhara", "पोखरा"],
    well: ["kuan", "kuaan", "कुआँ", "कुआं", "कुएं", "कुएँ"],
    bridge: ["pul", "पुल", "pulia", "पुलिया", "bridge", "ब्रिज"],
    river: ["nadi", "नदी"],
    ferry: ["ghat", "घाट"],
    banyan: ["bargad", "बरगद", "peepal", "पीपल"],
    community_centre: ["samudayik bhavan", "सामुदायिक भवन", "community hall"],
    townhall: ["panchayat", "पंचायत", "panchayat bhavan", "पंचायत भवन"],
    cinema: ["cinema", "सिनेमा", "talkies", "टॉकीज़", "टॉकीज"],
    park: ["park", "पार्क"],
    road: ["main road", "मेन रोड", "मेन सड़क", "sadak", "सड़क", "सड़क", "highway", "हाईवे", "हाइवे", "rajmarg", "राजमार्ग"],
    locality: ["gaon", "gaanv", "गाँव", "गांव", "gram", "ग्राम", "nagar", "नगर", "colony", "कॉलोनी", "कालोनी", "mohalla", "मोहल्ला", "tola", "टोला", "basti", "बस्ती"],
  },
  ta: {
    temple: ["kovil", "koil", "கோவில்", "கோயில்", "கோவில", "கோயில", "ஆலயம்", "aalayam"],
    church: ["church", "சர்ச்", "மாதா கோவில்", "மாதா கோயில்", "தேவாலயம்", "maatha kovil"],
    mosque: ["பள்ளிவாசல்", "pallivasal", "pallivaasal", "masjid", "மசூதி", "மஸ்ஜித்", "தர்கா", "dargah"],
    gurudwara: ["gurudwara", "குருத்வாரா"],
    school: ["palli", "பள்ளி", "school", "ஸ்கூல்", "பள்ளிக்கூடம்", "pallikoodam"],
    college: ["college", "காலேஜ்", "கல்லூரி", "kalloori"],
    hospital: ["hospital", "ஆஸ்பத்திரி", "aaspathiri", "ஹாஸ்பிடல்", "மருத்துவமனை", "maruthuvamanai", "கிளினிக்", "clinic"],
    pharmacy: ["medical", "மெடிக்கல்", "மருந்துக்கடை", "மருந்து கடை", "pharmacy"],
    bank: ["bank", "பேங்க்", "வங்கி", "vangi"],
    atm: ["atm", "ஏடிஎம்"],
    post_office: ["post office", "போஸ்ட் ஆபீஸ்", "தபால் நிலையம்", "தபால் ஆபீஸ்", "thabaal"],
    police: ["police", "போலீஸ்", "காவல் நிலையம்", "police station", "ஸ்டேஷன்"],
    market: ["sandhai", "சந்தை", "market", "மார்க்கெட்"],
    railway_station: ["railway station", "ரயில் நிலையம்", "ரயில்வே ஸ்டேஷன்", "ரயில்வே"],
    fuel_station: ["petrol bunk", "பெட்ரோல் பங்க்", "பெட்ரோல் பங்க்கு", "petrol pump"],
    bus_stand: ["bus stand", "bus stop", "பஸ் ஸ்டாண்ட்", "பஸ் ஸ்டாப்", "பேருந்து நிலையம்", "பஸ் ஸ்டாண்டு", "பஸ்டாண்ட்"],
    water_tank: ["thanneer thotti", "தண்ணீர் தொட்டி", "தண்ணி தொட்டி", "வாட்டர் டேங்க்", "டேங்க்", "water tank"],
    pond: ["kulam", "குளம்", "குளத்து", "eri", "ஏரி", "ஊருணி", "ooruni"],
    well: ["kinaru", "கிணறு", "கிணத்து", "கிணற்று"],
    bridge: ["paalam", "பாலம்", "bridge"],
    river: ["nadhi", "நதி", "ஆற்று", "aatru"],
    ferry: ["படகுத்துறை", "ferry"],
    banyan: ["aalamaram", "ஆலமரம்", "ஆலமர", "அரசமரம்"],
    community_centre: ["சமுதாயக் கூடம்", "சமுதாய கூடம்", "community hall", "kalyana mandapam", "கல்யாண மண்டபம்"],
    townhall: ["panchayat", "பஞ்சாயத்து", "panchayathu"],
    cinema: ["theatre", "தியேட்டர்", "cinema"],
    park: ["park", "பார்க்", "பூங்கா", "poonga"],
    road: ["main road", "மெயின் ரோடு", "மெயின் ரோட்", "salai", "சாலை", "highway", "ஹைவே", "நெடுஞ்சாலை"],
    locality: ["theru", "தெரு", "கிராமம்", "gramam", "நகர்", "colony", "காலனி", "ஊர்"],
  },
  ml: {
    temple: ["kshethram", "ക്ഷേത്രം", "ക്ഷേത്ര", "ambalam", "അമ്പലം", "അമ്പല", "kavu", "കാവ്"],
    church: ["palli", "പള്ളി", "ചർച്ച്", "church", "ചാപ്പൽ"],
    mosque: ["palli", "പള്ളി", "masjid", "മസ്ജിദ്", "juma", "ജുമാ"],
    school: ["school", "സ്കൂൾ", "vidyalayam", "വിദ്യാലയം"],
    college: ["college", "കോളേജ്"],
    hospital: ["hospital", "ആശുപത്രി", "aashupathri", "ഹോസ്പിറ്റൽ", "ക്ലിനിക്", "clinic"],
    pharmacy: ["medical shop", "മെഡിക്കൽ ഷോപ്പ്", "മെഡിക്കൽ സ്റ്റോർ", "pharmacy"],
    bank: ["bank", "ബാങ്ക്"],
    atm: ["atm", "എടിഎം"],
    post_office: ["post office", "പോസ്റ്റ് ഓഫീസ്", "തപാൽ"],
    police: ["police", "പോലീസ്", "police station", "പോലീസ് സ്റ്റേഷൻ"],
    market: ["chantha", "ചന്ത", "market", "മാർക്കറ്റ്"],
    railway_station: ["railway station", "റെയിൽവേ സ്റ്റേഷൻ", "റെയിൽവേ"],
    fuel_station: ["petrol pump", "പെട്രോൾ പമ്പ്", "പെട്രോൾ ബങ്ക്"],
    bus_stand: ["bus stand", "bus stop", "ബസ് സ്റ്റാൻഡ്", "ബസ് സ്റ്റോപ്പ്", "ബസ്സ്റ്റോപ്പ്"],
    water_tank: ["water tank", "വാട്ടർ ടാങ്ക്", "ടാങ്ക്"],
    pond: ["kulam", "കുളം", "കുളത്തിന്റെ", "chira", "ചിറ"],
    well: ["kinar", "കിണർ", "കിണറ്"],
    bridge: ["paalam", "പാലം", "പാലത്തിന്റെ", "bridge"],
    river: ["puzha", "പുഴ", "പുഴയുടെ"],
    banyan: ["aalmaram", "ആൽമര", "ആൽ മര", "ആലിന്റെ"],
    ferry: ["kadavu", "കടവ്", "കടവിന്റെ", "jetty", "ജെട്ടി"],
    community_centre: ["community hall", "കമ്മ്യൂണിറ്റി ഹാൾ"],
    townhall: ["panchayath", "panchayat", "പഞ്ചായത്ത്"],
    cinema: ["theatre", "തിയേറ്റർ", "cinema"],
    park: ["park", "പാർക്ക്"],
    road: ["main road", "മെയിൻ റോഡ്", "highway", "ഹൈവേ", "ദേശീയപാത"],
    locality: ["ഗ്രാമം", "gramam", "nagar", "നഗർ", "colony", "കോളനി", "ദേശം", "desam"],
  },
  en: {
    mosque: ["mosque", "masjid", "dargah"],
    gurudwara: ["gurudwara", "gurdwara"],
    college: ["college", "university"],
    hospital: ["hospital", "clinic", "health centre", "health center"],
    pharmacy: ["pharmacy", "medical shop", "medical store", "chemist"],
    bank: ["bank"],
    atm: ["atm"],
    post_office: ["post office"],
    police: ["police station", "police", "thana"],
    market: ["market", "bazaar", "bazar"],
    railway_station: ["railway station", "station"],
    fuel_station: ["petrol pump", "petrol bunk", "fuel station", "gas station"],
    bus_stand: ["bus stop", "bus station"],
    bridge: ["bridge"],
    river: ["river"],
    community_centre: ["community hall", "community centre", "community center"],
    townhall: ["panchayat office", "panchayat", "town hall"],
    cinema: ["cinema", "theatre", "theater"],
    park: ["park"],
    road: ["main road", "highway", "national highway", "state highway"],
    locality: ["village", "colony", "nagar", "mohalla", "hamlet", "locality", "basti"],
  },
};

/**
 * Reference-only kinds: never chosen as the anchor and never earn the relation
 * bonus, so they cannot raise confidence by themselves. A NAMED one ("Bhagwanpur
 * Tola", "Gandhi Road") narrows the anchor candidates like any other heard landmark
 * (locality within 1000 m of its node, road within 150 m of its line). Locality kind
 * words ("gaon", "nagar"...) usually describe the caller's own village, so they are
 * only consumed (and ignored inside names), never reported as a mentioned kind.
 */
export const REFERENCE_ONLY_KINDS: LandmarkKind[] = ["locality", "road"];

/** House descriptors. A feature needs colour+part, colour+residence, or strong part+residence. */
export const HOUSE_WORDS: { residence: string[]; colour: string[]; part: string[]; weakPart: string[] } = {
  residence: ["ghar", "घर", "makaan", "मकान", "kothi", "कोठी", "veedu", "வீடு", "വീട്", "house", "home"],
  colour: [
    // en + code-mixed
    "blue", "green", "yellow", "red", "white", "pink", "orange", "black", "brown", "grey", "gray", "purple", "violet",
    // hi
    "neela", "neele", "neeli", "nila", "नीला", "नीले", "नीली", "ब्लू", "hara", "hare", "hari", "हरा", "हरे", "हरी", "ग्रीन",
    "peela", "peele", "peeli", "पीला", "पीले", "पीली", "laal", "लाल", "रेड", "safed", "सफेद", "सफ़ेद", "व्हाइट",
    "gulabi", "गुलाबी", "पिंक", "narangi", "नारंगी", "kesari", "केसरी", "kaala", "kaale", "काला", "काले", "bhura", "भूरा",
    // ta
    "neelam", "நீல", "pachai", "பச்சை", "பச்ச", "manjal", "மஞ்சள்", "sivappu", "சிவப்பு", "சிவப்ப", "vellai", "வெள்ளை",
    "karuppu", "கருப்பு", "ப்ளூ", "க்ரீன்", "பிங்க்", "ஆரஞ்சு",
    // ml
    "നീല", "pacha", "പച്ച", "manja", "മഞ്ഞ", "chuvanna", "ചുവന്ന", "ചുവപ്പ്", "vella", "വെള്ള", "വെളുത്ത",
    "karutha", "കറുത്ത", "കറുപ്പ്", "ബ്ലൂ", "ഗ്രീൻ", "പിങ്ക്", "ഓറഞ്ച്",
  ],
  part: [
    "gate", "door", "wall", "roof", "compound", "terrace",
    "गेट", "गैट", "phatak", "फाटक", "darwaza", "darwaja", "दरवाज़ा", "दरवाजा", "दरवाजे", "deewar", "diwar", "दीवार", "chhat", "छत",
    "kadhavu", "kathavu", "கதவு", "கேட்", "suvar", "சுவர்", "maadi", "மாடி", "காம்பவுண்ட்",
    "mathil", "മതിൽ", "മതില", "ഗേറ്റ്", "vathil", "വാതിൽ", "ടെറസ്", "മേൽക്കൂര",
  ],
  weakPart: [
    "tree", "shop", "building", "floor", "ped", "पेड़", "dukaan", "दुकान", "manzil", "मंज़िल", "मंजिल",
    "maram", "மரம்", "kadai", "கடை", "മരം", "kada", "കട", "നില",
  ],
};

/**
 * Words ignored when matching a spoken utterance against an OSM name: honorifics,
 * generic institution words, articles. All kind words (every language) are added
 * at runtime too, so "Sri Hanuman Mandir" matches on "hanuman" only.
 */
export const GENERIC_NAME_WORDS: string[] = [
  "sri", "shri", "shree", "sree", "srii", "st", "saint", "the", "of", "and", "near", "new", "old", "main",
  "government", "govt", "gov", "public", "primary", "high", "higher", "secondary", "senior", "middle", "upper", "lower",
  "model", "english", "medium", "national", "state", "central", "district", "village", "temple", "devasthanam",
  "arulmigu", "thirukovil", "thirukkovil", "kshetram", "kshethram", "mandir", "mandiram", "masjid", "juma", "jama",
  "jumma", "church", "chapel", "school", "vidyalaya", "vidyalay", "mahavidyalaya", "college", "hospital", "clinic",
  "bank", "office", "post", "station", "stop", "bus", "railway", "junction", "road", "ji", "mata", "matha",
  "rajkiya", "rajakiya", "madhya", "prathmik", "prathamik", "utkramit", "uchch", "uchcha", "balika", "kanya", "adarsh",
  "lp", "up", "hs", "hss", "ghss", "glps", "gups", "aided", "panchayat", "union", "municipal",
  "श्री", "मंदिर", "सरकारी", "विद्यालय", "राजकीय", "प्राथमिक", "मध्य", "उच्च", "ஸ்ரீ", "அருள்மிகு", "திருக்கோவில்",
  "அரசு", "ശ്രീ", "ക്ഷേത്രം", "ഗവ", "ഗവൺമെന്റ്",
];

/** Display labels per kind and language (singular), with a roman form for non-English. */
export const KIND_LABELS: Record<LandmarkKind, { en: string; hi: [string, string]; ta: [string, string]; ml: [string, string] }> = {
  temple: { en: "temple", hi: ["मंदिर", "mandir"], ta: ["கோவில்", "kovil"], ml: ["അമ്പലം", "ambalam"] },
  church: { en: "church", hi: ["चर्च", "church"], ta: ["சர்ச்", "church"], ml: ["പള്ളി", "palli"] },
  mosque: { en: "mosque", hi: ["मस्जिद", "masjid"], ta: ["பள்ளிவாசல்", "pallivaasal"], ml: ["പള്ളി", "palli"] },
  gurudwara: { en: "gurudwara", hi: ["गुरुद्वारा", "gurudwara"], ta: ["குருத்வாரா", "gurudwara"], ml: ["ഗുരുദ്വാര", "gurudwara"] },
  school: { en: "school", hi: ["स्कूल", "school"], ta: ["பள்ளிக்கூடம்", "pallikoodam"], ml: ["സ്കൂൾ", "school"] },
  college: { en: "college", hi: ["कॉलेज", "college"], ta: ["காலேஜ்", "college"], ml: ["കോളേജ്", "college"] },
  hospital: { en: "hospital", hi: ["अस्पताल", "aspataal"], ta: ["ஆஸ்பத்திரி", "aaspathiri"], ml: ["ആശുപത്രി", "aashupathri"] },
  pharmacy: { en: "medical shop", hi: ["मेडिकल स्टोर", "medical store"], ta: ["மெடிக்கல்", "medical"], ml: ["മെഡിക്കൽ ഷോപ്പ്", "medical shop"] },
  bank: { en: "bank", hi: ["बैंक", "bank"], ta: ["பேங்க்", "bank"], ml: ["ബാങ്ക്", "bank"] },
  atm: { en: "ATM", hi: ["एटीएम", "ATM"], ta: ["ஏடிஎம்", "ATM"], ml: ["എടിഎം", "ATM"] },
  post_office: { en: "post office", hi: ["डाकघर", "daakghar"], ta: ["தபால் நிலையம்", "thabaal nilaiyam"], ml: ["പോസ്റ്റ് ഓഫീസ്", "post office"] },
  police: { en: "police station", hi: ["पुलिस थाना", "police thana"], ta: ["போலீஸ் ஸ்டேஷன்", "police station"], ml: ["പോലീസ് സ്റ്റേഷൻ", "police station"] },
  market: { en: "market", hi: ["बाज़ार", "bazaar"], ta: ["சந்தை", "sandhai"], ml: ["ചന്ത", "chantha"] },
  railway_station: { en: "railway station", hi: ["रेलवे स्टेशन", "railway station"], ta: ["ரயில் நிலையம்", "rayil nilaiyam"], ml: ["റെയിൽവേ സ്റ്റേഷൻ", "railway station"] },
  fuel_station: { en: "petrol pump", hi: ["पेट्रोल पंप", "petrol pump"], ta: ["பெட்ரோல் பங்க்", "petrol bunk"], ml: ["പെട്രോൾ പമ്പ്", "petrol pump"] },
  bus_stand: { en: "bus stop", hi: ["बस स्टैंड", "bus stand"], ta: ["பஸ் ஸ்டாண்ட்", "bus stand"], ml: ["ബസ് സ്റ്റോപ്പ്", "bus stop"] },
  water_tank: { en: "water tank", hi: ["पानी की टंकी", "paani ki tanki"], ta: ["தண்ணீர் தொட்டி", "thanneer thotti"], ml: ["വാട്ടർ ടാങ്ക്", "water tank"] },
  pond: { en: "pond", hi: ["तालाब", "talaab"], ta: ["குளம்", "kulam"], ml: ["കുളം", "kulam"] },
  well: { en: "well", hi: ["कुआँ", "kuaan"], ta: ["கிணறு", "kinaru"], ml: ["കിണർ", "kinar"] },
  bridge: { en: "bridge", hi: ["पुल", "pul"], ta: ["பாலம்", "paalam"], ml: ["പാലം", "paalam"] },
  river: { en: "river", hi: ["नदी", "nadi"], ta: ["ஆறு", "aaru"], ml: ["പുഴ", "puzha"] },
  ferry: { en: "ferry point", hi: ["घाट", "ghaat"], ta: ["படகுத்துறை", "padagu thurai"], ml: ["കടവ്", "kadavu"] },
  banyan: { en: "banyan tree", hi: ["बरगद का पेड़", "bargad ka ped"], ta: ["ஆலமரம்", "aalamaram"], ml: ["ആൽമരം", "aalmaram"] },
  community_centre: { en: "community hall", hi: ["सामुदायिक भवन", "samudayik bhavan"], ta: ["சமுதாயக் கூடம்", "samudhaaya koodam"], ml: ["കമ്മ്യൂണിറ്റി ഹാൾ", "community hall"] },
  townhall: { en: "panchayat office", hi: ["पंचायत भवन", "panchayat bhavan"], ta: ["பஞ்சாயத்து அலுவலகம்", "panchayathu aluvalagam"], ml: ["പഞ്ചായത്ത് ഓഫീസ്", "panchayath office"] },
  cinema: { en: "cinema", hi: ["सिनेमा हॉल", "cinema hall"], ta: ["தியேட்டர்", "theatre"], ml: ["തിയേറ്റർ", "theatre"] },
  park: { en: "park", hi: ["पार्क", "park"], ta: ["பூங்கா", "poonga"], ml: ["പാർക്ക്", "park"] },
  locality: { en: "locality", hi: ["गाँव / मोहल्ला", "gaon / mohalla"], ta: ["ஊர் / தெரு", "oor / theru"], ml: ["സ്ഥലം", "sthalam"] },
  road: { en: "main road", hi: ["मेन रोड", "main road"], ta: ["மெயின் ரோடு", "main road"], ml: ["മെയിൻ റോഡ്", "main road"] },
  rice_mill: { en: "rice mill", hi: ["राइस मिल", "rice mill"], ta: ["ரைஸ் மில்", "rice mill"], ml: ["റൈസ് മിൽ", "rice mill"] },
  residence: { en: "house", hi: ["घर", "ghar"], ta: ["வீடு", "veedu"], ml: ["വീട്", "veedu"] },
};

/**
 * Anchor priority tiers (lower = preferred as the anchor when several kinds are
 * heard in one turn: "school ke paas wala mandir" -> the temple is the anchor).
 */
export const KIND_TIER: Record<LandmarkKind, number> = {
  temple: 0, church: 0, mosque: 0, gurudwara: 0,
  school: 1, college: 1, hospital: 1,
  bank: 2, atm: 2, post_office: 2, police: 2, market: 2, townhall: 2, community_centre: 2, cinema: 2,
  pharmacy: 2, rice_mill: 2, fuel_station: 2, railway_station: 2, bus_stand: 2, park: 2,
  water_tank: 3, pond: 3, well: 3, river: 3, bridge: 3, ferry: 3, banyan: 3,
  // Reference-only (see REFERENCE_ONLY_KINDS): never the anchor.
  locality: 8, road: 8,
  residence: 9,
};

/** Locative cues used by extractPlaceCandidates. */
export const PLACE_CUES = {
  /** Latin words AFTER which a place name follows ("in X", "at X", "from X"). */
  latinBefore: ["in", "at", "village", "gaon", "gram", "town"],
  /** Latin words that FOLLOW a place name ("X mein", "X gaon", "X la", "X il"). */
  latinAfter: ["mein", "me", "mai", "main", "gaon", "gaanv", "gram", "village", "nagar", "la", "le", "il", "town", "district", "jilla", "zila", "ooru", "ur"],
  /** Native words that follow a place name. */
  nativeAfter: ["में", "मे", "गाँव", "गांव", "ग्राम", "गाव", "ज़िला", "जिला", "ஊர்", "கிராமம்", "ஊரு", "ഗ്രാമം", "ദേശം", "ജില്ല"],
  /** Native locative suffixes glued to a place name (longest first). */
  nativeSuffix: ["யில்", "இல்", "ல்", "ல", "லே", "ിൽ", "യിൽ", "ത്ത്", "ൽ"],
  /** Place-like name endings: a token ending with one is a candidate on its own. */
  latinEndings: ["pur", "pura", "puram", "nagar", "abad", "ganj", "garh", "palli", "patti", "kudi", "halli", "wadi", "kadavu", "kara", "oor", "ur", "gudi", "pet", "peta", "kottai", "kulam", "chery", "cherry", "ssery", "mangalam", "nagaram", "gaon", "gram", "pally", "kode", "kodu", "puzha", "thura", "nadu", "bad", "pada", "ghat", "dih", "tola", "bigha", "sarai", "khurd", "kalan"],
  nativeEndings: ["पुर", "पुरा", "नगर", "गंज", "गढ़", "बाद", "गाँव", "गांव", "ஊர்", "புரம்", "நகர்", "குடி", "பட்டி", "பாளையம்", "கோட்டை", "പുരം", "നഗർ", "കര", "കടവ്", "ശ്ശേരി", "ചേരി", "മംഗലം", "കോട്", "പുഴ"],
};

/** Every LandmarkKind (scripted + live), e.g. for request validation. */
export const LANDMARK_KINDS = Object.keys(KIND_TIER) as LandmarkKind[];
