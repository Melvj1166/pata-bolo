import { describe, expect, it } from "vitest";
import type { GeoPlace } from "../api";
import {
  contextMatch,
  decidePlace,
  nameSimilarity,
  placeArea,
  placeQueries,
  refineQueries,
  type SearchResult,
} from "./placeMatch";

// Trimmed real /api/geo/search answers (Nominatim, 2026-12-01).
const place = (p: Partial<GeoPlace> & Pick<GeoPlace, "id" | "name" | "lat" | "lng">): GeoPlace => ({
  display: p.name,
  type: "village",
  state: null,
  district: null,
  aliases: [],
  nameByLang: {},
  ...p,
});

const KOTHRUD: GeoPlace[] = [
  place({ id: "osm_w1428534377", name: "Kothrud", type: "residential", lat: 18.5072618, lng: 73.8056676, district: "Pune District", state: "Maharashtra", display: "Kothrud, Karve Nagar, Pune, Pune City Subdistrict, Pune District, Maharashtra, 411051, India" }),
  place({ id: "osm_w159306300", name: "Kothrud", type: "residential", lat: 18.4984773, lng: 73.8191685, district: "Pune District", state: "Maharashtra", display: "Kothrud, Karve Nagar, Anandnagar, Pune City Subdistrict, Pune District, Maharashtra, 411051, India" }),
  place({ id: "osm_r19586503", name: "Kothrud", type: "local_authority", lat: 18.5072618, lng: 73.8056676, district: "Pune District", state: "Maharashtra", display: "Kothrud, Pune, Pune City Subdistrict, Pune District, Maharashtra, 411001, India" }),
  place({ id: "osm_w1", name: "Kothrud", type: "road", lat: 18.4999, lng: 73.8188, district: "Pune District", state: "Maharashtra", display: "Kothrud, Karve Nagar, Pune, Maharashtra, India" }),
];
const KOTHRUD_HI: GeoPlace[] = [
  place({ id: "osm_n2", name: "Kothrud", type: "railway", lat: 18.5039, lng: 73.8077, district: "Pune District", state: "Maharashtra", aliases: ["कोथरूड"], display: "Kothrud, Dhondiba Bhiva Sutar Path, Kothrud, Karve Nagar, Pune, Maharashtra, India" }),
  place({ id: "osm_n3", name: "Kothrud Depot (PMPML)", type: "industrial", lat: 18.5062, lng: 73.7951, district: "Pune District", state: "Maharashtra", display: "Kothrud Depot (PMPML), Bavdhan, Pune, Maharashtra, India" }),
];
const MANNARGUDI: GeoPlace[] = [
  place({ id: "osm_r10", name: "Mannargudi", type: "town", lat: 10.6673, lng: 79.4444, district: "Thiruvarur", state: "Tamil Nadu", aliases: ["மன்னார்குடி"], display: "Mannargudi, Mannargudi, Thiruvarur, Tamil Nadu, 614001, India" }),
  place({ id: "osm_n11", name: "Mannargudi", type: "village", lat: 11.2755, lng: 79.5477, district: "Cuddalore", state: "Tamil Nadu", display: "Mannargudi, Kattumannarkoil, Cuddalore, Tamil Nadu, India" }),
  place({ id: "osm_n12", name: "Mannargudi", type: "railway", lat: 10.6751, lng: 79.4554, district: "Thiruvarur", state: "Tamil Nadu", display: "Mannargudi, Thiruvarur, Tamil Nadu, India" }),
];
const RAMPURS: GeoPlace[] = [
  place({ id: "osm_n20", name: "Rampur", lat: 25.96, lng: 85.24, district: "Vaishali", state: "Bihar", display: "Rampur, Vaishali, Bihar, India" }),
  place({ id: "osm_n21", name: "Rampur", lat: 26.5, lng: 80.3, district: "Kanpur Nagar", state: "Uttar Pradesh", display: "Rampur, Kanpur Nagar, Uttar Pradesh, India" }),
  place({ id: "osm_n22", name: "Rampur", lat: 21.05, lng: 83.66, district: "Subarnapur", state: "Odisha", display: "Rampur, Subarnapur, Odisha, India" }),
];
const PUNE = place({ id: "osm_r30", name: "Pune", type: "city", lat: 18.5214, lng: 73.8545, district: "Pune District", state: "Maharashtra", display: "Pune, Pune City Subdistrict, Pune District, Maharashtra, India" });

const res = (q: string, places: GeoPlace[], heard = q): SearchResult => ({ query: { q, heard }, places });

describe("placeQueries", () => {
  it("native candidate first, then its Latin form, both heard as the native word", () => {
    const q = placeQueries("पापा गिर गए हैं, कोथरूड में, मारुति मंदिर के पास", "hi");
    expect(q[0]).toEqual({ q: "कोथरूड", heard: "कोथरूड" });
    expect(q[1].heard).toBe("कोथरूड");
    expect(q[1].q).toMatch(/^Koth?a?rud$/);
  });

  it("merges server candidates and the LLM villageQuery without duplicates", () => {
    const q = placeQueries("My father fell in Kothrud near the temple", "en", ["Kothrud", "kothrud"], "Kothrud Pune");
    expect(q.map((x) => x.q)).toEqual(["Kothrud", "Kothrud Pune"]);
  });

  it("returns nothing for an utterance without a place", () => {
    expect(placeQueries("हां सही है", "hi")).toEqual([]);
  });
});

describe("nameSimilarity", () => {
  it("matches native speech to Latin OSM names phonetically", () => {
    expect(nameSimilarity("कोथरूड", KOTHRUD[0])).toBeGreaterThanOrEqual(0.8);
    expect(nameSimilarity("மன்னார்குடி", MANNARGUDI[1])).toBeGreaterThanOrEqual(0.8);
    expect(nameSimilarity("കുടപ്പനക്കുന്ന്", place({ id: "k", name: "Kudappanakunnu", lat: 8.55, lng: 76.96 }))).toBeGreaterThanOrEqual(0.8);
  });

  it("uses a word of a multi-word candidate ('Kothrud Pune' -> Kothrud)", () => {
    expect(nameSimilarity("Kothrud Pune", KOTHRUD[0])).toBe(1);
  });

  it("is low for unrelated names", () => {
    expect(nameSimilarity("Kothrud", MANNARGUDI[0])).toBeLessThan(0.5);
  });
});

describe("decidePlace", () => {
  it("auto-selects the one locality (residential entries 1.6 km apart are one place; road ignored)", () => {
    const d = decidePlace([res("Kothrud", KOTHRUD, "कोथरूड")], "कोथरूड में मारुति मंदिर के पास");
    expect(d.kind).toBe("auto");
    if (d.kind === "auto") {
      expect(d.hit.place.id).toBe("osm_w1428534377");
      expect(d.hit.heard).toBe("कोथरूड");
    }
  });

  it("offers a chooser when the only matches are not settlements, and refines with their Latin name", () => {
    const results = [res("कोथरूड", KOTHRUD_HI)];
    const d = decidePlace(results, "कोथरूड में");
    expect(d.kind).toBe("choose");
    if (d.kind === "choose") expect(d.options.map((o) => o.place.id)).toEqual(["osm_n2"]);
    expect(refineQueries(results, "कोथरूड में")).toEqual([{ q: "Kothrud", heard: "कोथरूड" }]);
    // once the refined query found the locality, it is auto-selected
    const d2 = decidePlace([...results, res("Kothrud", KOTHRUD, "कोथरूड")], "कोथरूड में");
    expect(d2.kind).toBe("auto");
  });

  it("asks which place for far-apart same-named settlements", () => {
    const d = decidePlace([res("Rampur", RAMPURS)], "रामपुर में मंदिर के पीछे");
    expect(d.kind).toBe("choose");
    if (d.kind === "choose") expect(d.options).toHaveLength(3);
  });

  it("uses the district the caller named to pick one of several", () => {
    const d0 = decidePlace([res("மன்னார்குடி", MANNARGUDI)], "மன்னார்குடி பஸ் ஸ்டாண்ட் பக்கத்துல");
    expect(d0.kind).toBe("choose");
    const transcript = "அம்மா விழுந்துட்டாங்க, மன்னார்குடி, திருவாரூர் மாவட்டம், பஸ் ஸ்டாண்ட் பக்கத்துல வீடு";
    expect(contextMatch(MANNARGUDI[0], transcript, "மன்னார்குடி")).toBe(true);
    expect(contextMatch(MANNARGUDI[1], transcript, "மன்னார்குடி")).toBe(false);
    const d = decidePlace([res("மன்னார்குடி", MANNARGUDI)], transcript);
    expect(d.kind).toBe("auto");
    if (d.kind === "auto") expect(d.hit.place.id).toBe("osm_r10");
  });

  it("drops the parent city heard as context ('Kothrud, Pune')", () => {
    const d = decidePlace([res("Kothrud", KOTHRUD), res("Pune", [PUNE])], "My father collapsed in Kothrud, Pune");
    expect(d.kind).toBe("auto");
    if (d.kind === "auto") expect(d.hit.place.name).toBe("Kothrud");
  });

  it("gives up on unrelated results and roads", () => {
    const road = place({ id: "r", name: "Mannarkudi Street", type: "tertiary", lat: 11.4, lng: 79.7 });
    expect(decidePlace([res("Mannarkudi", [road])], "Mannarkudi").kind).toBe("none");
    expect(decidePlace([res("Xyz", [])], "Xyz").kind).toBe("none");
  });
});

describe("placeArea", () => {
  it("shows district and state", () => {
    expect(placeArea(MANNARGUDI[0])).toBe("Thiruvarur, Tamil Nadu");
  });
});
