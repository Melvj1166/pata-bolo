import type { Landmark, LandmarkKind } from "../../src";

// Hand-written, realistic OSM-style landmark sets (fictional places, real naming
// patterns): ids like the server's "osm_n123", Latin `name` + optional name:xx tags.

const lm = (id: string, kind: LandmarkKind, name: Record<string, string>, lat: number, lng: number): Landmark => ({
  id,
  kind,
  name: { local: name.local ?? name.en, ...name },
  instanceAliases: [...new Set(Object.values(name))],
  pos: { lat, lng },
});

/** Bihar village with TWO temples both named "Hanuman Mandir" plus a Shiv Mandir. */
export const SONBARSA = {
  village: { id: "osm_n9001", name: "Sonbarsa", lat: 25.95, lng: 85.35, nameByLang: { hi: "सोनबरसा", en: "Sonbarsa" } },
  landmarks: [
    lm("osm_n1", "temple", { en: "Hanuman Mandir", hi: "हनुमान मंदिर" }, 25.951, 85.3505),
    lm("osm_n2", "temple", { en: "Hanuman Mandir" }, 25.944, 85.343),
    lm("osm_w3", "temple", { en: "Shiv Mandir", hi: "शिव मंदिर" }, 25.956, 85.358),
    lm("osm_w4", "school", { en: "Rajkiya Madhya Vidyalaya Sonbarsa", hi: "राजकीय मध्य विद्यालय" }, 25.9515, 85.3512),
    lm("osm_n5", "bank", { en: "State Bank of India" }, 25.9445, 85.3436),
    lm("osm_w6", "pond", { en: "Bada Pokhar" }, 25.953, 85.354),
    lm("osm_n7", "bus_stand", { en: "Sonbarsa Bus Stand" }, 25.95, 85.346),
  ],
};

/** Tamil town: two Mariamman temples (one Latin-only name), a mosque, a school, bus stand, water tank. */
export const KALLIKUDI = {
  village: { id: "osm_n9002", name: "Kallikudi", lat: 9.98, lng: 78.05, nameByLang: { ta: "கள்ளிக்குடி", en: "Kallikudi" } },
  landmarks: [
    lm("osm_n11", "temple", { en: "Arulmigu Mariamman Kovil", ta: "அருள்மிகு மாரியம்மன் கோவில்" }, 9.9812, 78.0488),
    lm("osm_w12", "temple", { en: "Mariamman Temple" }, 9.9788, 78.0516),
    lm("osm_w13", "mosque", { en: "Jamia Masjid", ta: "ஜாமியா பள்ளிவாசல்" }, 9.983, 78.056),
    lm("osm_w14", "school", { en: "Government Higher Secondary School" }, 9.9833, 78.0566),
    lm("osm_n15", "bus_stand", { en: "Kallikudi Bus Stand", ta: "கள்ளிக்குடி பேருந்து நிலையம்" }, 9.9816, 78.0482),
    lm("osm_n16", "water_tank", { en: "Overhead Water Tank" }, 9.9784, 78.0522),
  ],
};

/** Kerala village: two churches + a mosque ("palli" = either), ONE temple, ferry, school, market. */
export const THEKKUMKARA = {
  village: { id: "osm_n9003", name: "Thekkumkara", lat: 9.95, lng: 76.45, nameByLang: { ml: "തെക്കുംകര", en: "Thekkumkara" } },
  landmarks: [
    lm("osm_n21", "temple", { en: "Sree Bhagavathi Temple", ml: "ശ്രീ ഭഗവതി ക്ഷേത്രം" }, 9.947, 76.455),
    lm("osm_w22", "church", { en: "St. George's Church", ml: "സെന്റ് ജോർജ് പള്ളി" }, 9.9512, 76.4486),
    lm("osm_w23", "church", { en: "St. Mary's Church", ml: "സെന്റ് മേരീസ് പള്ളി" }, 9.949, 76.4514),
    lm("osm_w24", "mosque", { en: "Juma Masjid", ml: "ജുമാ മസ്ജിദ്" }, 9.9535, 76.4545),
    lm("osm_n25", "ferry", { en: "Thekkumkara Ferry", ml: "തെക്കുംകര കടവ്" }, 9.9518, 76.4478),
    lm("osm_w26", "school", { en: "Govt LP School" }, 9.9486, 76.452),
    lm("osm_n27", "market", { en: "Thekkumkara Market" }, 9.9538, 76.4551),
  ],
};

/** Hindi village with a single temple (resolves immediately). */
export const EKMANDIR = {
  village: { id: "osm_n9004", name: "Bhagwanpur", lat: 26.1, lng: 84.9, nameByLang: { hi: "भगवानपुर" } },
  landmarks: [
    lm("osm_n31", "temple", { en: "Durga Mandir", hi: "दुर्गा मंदिर" }, 26.101, 84.901),
    lm("osm_n32", "school", { en: "Primary School Bhagwanpur" }, 26.099, 84.898),
    lm("osm_n33", "well", { en: "Purana Kuan" }, 26.1, 84.903),
  ],
};
