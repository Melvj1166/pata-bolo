import type { Lang, LandmarkKind } from "../types";

export const KIND_WORDS: Record<Lang, Partial<Record<LandmarkKind, string[]>>> = {
  hi: {
    temple: ["mandir","mandeer","मंदिर","मन्दिर"],
    school: ["school","skool","स्कूल","vidyalay","विद्यालय"],
    rice_mill: ["rice mill","raais mil","राइस मिल","chawal mill","चावल मिल","राईस मिल","राइसमिल","चावल की मिल"],
    pond: ["talab","taalaab","तालाब","pokhar","पोखर"],
    residence: ["ghar","घर","makaan","मकान"],
  },
  ta: {
    temple: ["kovil","koil","கோவில்","கோயில்"],
    school: ["palli","பள்ளி","school"],
    bus_stand: ["bus stand","பஸ் ஸ்டாண்ட்","perundhu nilaiyam","பேருந்து நிலையம்","பஸ் ஸ்டாண்டு","பஸ்டாண்ட்","பஸ் ஸ்டான்ட்"],
    water_tank: ["thanneer thotti","thanni thotti","தண்ணீர் தொட்டி","தண்ணி தொட்டி","தண்ணீர்த் தொட்டி","தண்ணித் தொட்டி","வாட்டர் டேங்க்","டேங்க்","தண்ணீர் தோட்ட","தண்ணி தோட்ட","தண்ணீர்த் தோட்ட","thanneer thotta","thanni thotta"],
    residence: ["veedu","வீடு"],
  },
  ml: {
    church: ["palli","പള്ളി","ചർച്ച്"],
    banyan: ["aalmaram","aal maram","aalmarathinte","ആൽമര","ആൽ മര","ആലിന്റെ","aalinte"],
    ferry: ["kadavu","kadavinte","കടവ്","കടവിന്റെ"],
    residence: ["veedu","വീട്"],
  },
  en: {
    temple: ["temple","mandir","kovil"],
    church: ["church"],
    school: ["school"],
    rice_mill: ["rice mill"],
    pond: ["pond"],
    bus_stand: ["bus stand"],
    water_tank: ["water tank","tank"],
    banyan: ["banyan"],
    ferry: ["ferry","jetty"],
    residence: ["house","home"],
  },
};

export const RELATION_WORDS: Record<"behind" | "near" | "past" | "opposite", string[]> = {
  behind:   ["peeche","पीछे","पिछे","पीछ","pinnaadi","பின்னாடி","பின்னால்","பின்னால","pinnaala","pinnala","pinnil","பின்னலா","பின்னாலே","pinnalaa","പിന്നിൽ","പുറകിൽ","പിറകിൽ","behind"],
  near:     ["paas","पास","bagal","बगल","pakkathula","pakkathil","pakkathu","பக்கத்து","பக்கம்","பக்கத்துல","பக்கத்தில்","பக்கத்தில","கிட்ட","kitta","aduthulla","adutha","അടുത്തുള്ള","അടുത്ത","near","next to"],
  past:     ["aage","आगे","baad","के बाद","thaandi","தாண்டி","past","after"],
  opposite: ["saamne","सामने","ethire","எதிரே","எதிரில்","എതിരെ","എതിർ","ethir","opposite"],
};

/** Confirmation words ("yes"), all languages. */
export const YES_WORDS: string[] = [
  "haan","हाँ","हां","theek","ठीक","sahi","सही","aamaa","ஆமா","sari","சரி","athe","അതെ","sheri","ശരി","ഉവ്വ്","yes","correct",
];
