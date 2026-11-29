import type { Lang, LandmarkKind } from "../types";

export const KIND_WORDS: Record<Lang, Partial<Record<LandmarkKind, string[]>>> = {
  hi: {
    temple: ["mandir","mandeer","मंदिर"],
    school: ["school","skool","स्कूल","vidyalay","विद्यालय"],
    rice_mill: ["rice mill","raais mil","राइस मिल","chawal mill","चावल मिल"],
    pond: ["talab","taalaab","तालाब","pokhar","पोखर"],
    residence: ["ghar","घर","makaan","मकान"],
  },
  ta: {
    temple: ["kovil","koil","கோவில்","கோயில்"],
    school: ["palli","பள்ளி","school"],
    bus_stand: ["bus stand","பஸ் ஸ்டாண்ட்","perundhu nilaiyam","பேருந்து நிலையம்"],
    water_tank: ["thanneer thotti","thanni thotti","தண்ணீர் தொட்டி","தண்ணி தொட்டி"],
    residence: ["veedu","வீடு"],
  },
  ml: {
    church: ["palli","പള്ളി"],
    banyan: ["aalmaram","aal maram","aalmarathinte","ആൽമര"],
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
  behind:   ["peeche","पीछे","pinnaadi","பின்னாடி","பின்னால்","pinnil","പിന്നിൽ","behind"],
  near:     ["paas","पास","pakkathula","pakkathil","பக்கத்துல","பக்கத்தில்","aduthulla","adutha","അടുത്തുള്ള","അടുത്ത","near","next to"],
  past:     ["aage","आगे","thaandi","தாண்டி","past","after"],
  opposite: ["saamne","सामने","ethire","எதிரே","എതിരെ","opposite"],
};

/** Confirmation words ("yes"), all languages. */
export const YES_WORDS: string[] = [
  "haan","हाँ","sahi","सही","aamaa","ஆமா","sari","சரி","athe","അതെ","sheri","ശരി","yes","correct",
];
