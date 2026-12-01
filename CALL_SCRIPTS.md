# Call scripts

You play the **caller**. The app is the **call-taker's console**. Open a scenario, press **Answer** (or Space), then press **Space** and read each caller line aloud. Pause about 1.5 seconds and the turn is sent on its own. Press **P** on the console to see these lines as a teleprompter.

The scripted lines below are copied exactly from `packages/core/src/seed/scenarios.ts`. The unit tests check them (`packages/core/test/core.test.ts`), and they check the off-script variants and the spellings Chrome tends to produce too (`packages/core/test/voice-variants.test.ts`).

Expected numbers for every scenario:

| After | Confidence | Radius | Question the console suggests |
|---|---|---|---|
| Line 1 | 35% | 1000 m | Which temple or church? (`ambiguousAnchor`) |
| Line 2 | 65% | 300 m | Which side is the house? (`houseDirection`) |
| Line 3 | 95% | 50 m | None. The readback card appears |
| Confirm | 95% | 50 m | None. "Caller confirmed ✓" appears; Confirm & Dispatch is enabled |

---

## Scenario A: Hindi (hi-IN), son in Hyderabad, father in Bihar

**Situation.** The son is calling from Hyderabad, so caller GPS is about 1,190 km from the patient. His father has collapsed at home in Rampur, Bihar. Rampur has two temples (Hanuman Mandir and Shiv Mandir), and the house is the one with the blue gate past the rice mill.

| # | Caller says (native) | Roman | English | Operator should then see |
|---|---|---|---|---|
| 1 | पापा गिर गए हैं, रामपुर में, मंदिर के पीछे वाला घर। | Papa gir gaye hain, Rampur mein, mandir ke peeche wala ghar. | Dad has fallen, in Rampur, the house behind the temple. | 35%. Ask: रामपुर में दो मंदिर हैं। हनुमान मंदिर या शिव मंदिर? (*There are two temples in Rampur. Hanuman Mandir or Shiv Mandir?*) |
| 2 | हनुमान मंदिर, स्कूल के पास वाला। | Hanuman mandir, school ke paas wala. | Hanuman temple, the one near the school. | 65%. Ask: मंदिर से घर किस तरफ़ है? राइस मिल की तरफ़? (*Which side of the temple is the house? Towards the rice mill?*) |
| 3 | हाँ, राइस मिल के आगे, नीला गेट। | Haan, rice mill ke aage, neela gate. | Yes, past the rice mill, blue gate. | 95%. Read back: नीले गेट वाला घर, राइस मिल के आगे, हनुमान मंदिर के पास, रामपुर। सही है? |
| 4 | हाँ, सही है। | Haan, sahi hai. | Yes, that's right. | 95%, "Caller confirmed ✓". Dispatch. |

**Off-script variants**

| Variant | Caller says | What the system should do |
|---|---|---|
| Different phrasing (replaces line 2) | हनुमान जी का मंदिर, स्कूल के बगल में। · *Hanuman ji ka mandir, school ke bagal mein.* · Hanuman ji's temple, next to the school. | 65%. `बगल` / `bagal` counts as "near", so the relation bonus still applies. |
| Spelling + phrasing (replaces line 3) | राईस मिल के बाद, नीले रंग का गेट। · *Rice mill ke baad, neele rang ka gate.* · After the rice mill, the blue-coloured gate. | 95%. `राईस मिल` is a rice-mill alias, `के बाद` means "past", and `नीले रंग` identifies the blue-gate house. |
| Code-mixed | Hanuman mandir, school ke bagal mein · *(Chrome may also write* ब्लू गेट वाला घर *for "blue gate wala ghar")* | Same as the scripted line. Latin and Devanagari aliases both match. |
| Misheard word | Hanumaan mandhir, skool ke paas | Still resolves Hanuman Mandir (fuzzy match ≥ 0.80). A word with 0.70–0.79 similarity is underlined in amber; click it to correct it and the call is replayed. |
| Conflicting answer (after line 2) | नहीं नहीं, शिव मंदिर। · *Nahin nahin, Shiv mandir.* · No, no, the Shiv temple. | Conflict: the amber banner appears, confidence drops from 65% to **45%**, the anchor switches to Shiv Mandir, and the house question is shown again. Ask the caller to confirm which temple they mean. |

Confirmation also works with `हां` (Chrome usually writes it with an anusvara), `जी हां` and `ठीक है`.

---

## Scenario B: Tamil (ta-IN), daughter in Chennai, mother near Madurai

**Situation.** The daughter is calling from Chennai, so caller GPS is about 420 km away. Pudhur has **two Mariamman temples**, one by the bus stand and one by the water tank. Only a nearby landmark tells them apart. The house has a green door behind the temple.

| # | Caller says (native) | Roman | English | Operator should then see |
|---|---|---|---|---|
| 1 | அம்மா கீழே விழுந்துட்டாங்க, புதூர்ல, மாரியம்மன் கோவில் பக்கத்துல வீடு. | Amma keezhe vizhunthutaanga, Pudhur-la, Mariamman kovil pakkathula veedu. | Mother has fallen, in Pudhur, the house next to the Mariamman temple. | 35%. Ask: புதூர்ல ரெண்டு மாரியம்மன் கோவில் இருக்கு. பஸ் ஸ்டாண்ட் பக்கத்துலயா, தண்ணீர் தொட்டி பக்கத்துலயா? (*Near the bus stand or near the water tank?*) |
| 2 | தண்ணீர் தொட்டி பக்கத்துல இருக்க கோவில். | Thanneer thotti pakkathula irukka kovil. | The temple near the water tank. | 65%. Ask: கோவில்லேருந்து வீடு எந்தப் பக்கம்? (*Which side of the temple is the house?*) |
| 3 | கோவில் பின்னாடி, பச்சை கதவு வீடு. | Kovil pinnaadi, pachai kadhavu veedu. | Behind the temple, the house with the green door. | 95%. Read back: பச்சை கதவு வீடு, தண்ணீர் தொட்டி பக்கத்து மாரியம்மன் கோவில் பின்னால், புதூர். சரியா? |
| 4 | ஆமா, சரி. | Aamaa, sari. | Yes, correct. | 95%, "Caller confirmed ✓". |

**Off-script variants**

| Variant | Caller says | What the system should do |
|---|---|---|
| Colloquial spelling (replaces line 2) | தண்ணி தொட்டி பக்கத்தில இருக்குற கோயில். · *Thanni thotti pakkathila irukkura koyil.* · The temple near the water tank. | 65%. `தண்ணி`, `கோயில` and `பக்கத்தில` (with or without the final pulli) are all aliases. |
| Sandhi form (replaces line 3) | கோயில் பின்னால, பச்சைக் கதவு வீடு. · *Koyil pinnaala, pachaik kadhavu veedu.* · Behind the temple, the green-door house. | 95%. `பச்சைக் கதவு` (with the doubled க்) and `பச்ச கதவு` both identify the house. |
| Code-mixed | வாட்டர் டேங்க் கிட்ட இருக்கிற கோவில் · *Water tank kitta irukkira kovil* · The temple near the water tank. | 65%. The English loanwords in Tamil script (`வாட்டர் டேங்க்`) and `கிட்ட` (near) are understood. |
| Misheard village | புதுர்ல … (short u) | Still the village Pudhur, because `புதுர்` and the stem `புதூர` are aliases. |

---

## Scenario C: Malayalam (ml-IN), grandmother on a feature phone, Kerala

**Situation.** The grandmother is on a feature phone, so there is **no caller GPS** and her voice is the only source. Puthenkadavu has two churches: St. George's by the ferry and St. Mary's by the fallen banyan. The house with the yellow wall is opposite St. Mary's.

| # | Caller says (native) | Roman | English | Operator should then see |
|---|---|---|---|---|
| 1 | എന്റെ ഭർത്താവ് വീണു, പുത്തൻകടവ്, പള്ളിയുടെ അടുത്ത വീട്. | Ente bharthavu veenu, Puthenkadavu, palliyude adutha veedu. | My husband fell, Puthenkadavu, the house near the church. | 35%. Ask: പുത്തൻകടവിൽ രണ്ട് പള്ളി ഉണ്ട്. കടവിന്റെ അടുത്തുള്ളതോ, ആൽമരത്തിന്റെ അടുത്തുള്ളതോ? (*Near the ferry or near the banyan tree?*) |
| 2 | വീണ ആൽമരത്തിന്റെ അടുത്തുള്ള പള്ളി. | Veena aalmarathinte aduthulla palli. | The church near the fallen banyan tree. | 65%. Ask: പള്ളിയിൽ നിന്ന് വീട് ഏത് ഭാഗത്താണ്? (*Which side of the church is the house?*) |
| 3 | പള്ളിയുടെ എതിരെ, മഞ്ഞ മതിലുള്ള വീട്. | Palliyude ethire, manja mathilulla veedu. | Opposite the church, the house with the yellow wall. | 95%. Read back: മഞ്ഞ മതിലുള്ള വീട്, വീണ ആൽമരത്തിനടുത്തുള്ള പള്ളിയുടെ എതിരെ, പുത്തൻകടവ്. ശരിയാണോ? |
| 4 | അതെ, ശരിയാണ്. | Athe, sheriyaanu. | Yes, that's right. | 95%, "Caller confirmed ✓". |

**Off-script variants**

| Variant | Caller says | What the system should do |
|---|---|---|
| Code-mixed (replaces line 2) | ആലിന്റെ അടുത്തുള്ള ചർച്ച്. · *Aalinte aduthulla church.* · The church near the banyan. | 65%. `ആലിന്റെ` is the banyan and `ചർച്ച്` (church in Malayalam script) is the church. |
| Longer phrasing (replaces line 3) | പള്ളിയുടെ എതിർവശത്ത്, മഞ്ഞ നിറത്തിലുള്ള മതിൽ ഉള്ള വീട്. · *Palliyude ethirvashathu, manja nirathilulla mathil ulla veedu.* · Opposite the church, the house with a yellow-coloured wall. | 95%. `എതിർ…` means opposite, and `മഞ്ഞ നിറ…` (yellow colour) identifies the house. |
| Misheard / split village | പുത്തൻ കടവ് … (Chrome inserts a space) | Still the village Puthenkadavu, and it is **not** read as the ferry (`കടവ്`), because the whole village span is removed before landmark matching. |
| Old encoding | പുത്തന്‍കടവ് (chillu written as ന + ് + ZWJ) | Normalised to the modern atomic chillu, so it matches the same way. |

Confirmation also works with `ഉവ്വ്`.

---

## Live mode: real places (OpenStreetMap)

Open **Any place in India (live)** on Home (or `/live`). The call opens with the mic ready and **no place set**. Choose the caller language at the top (default Hindi), press **Space** and read line 1. Pata Bolo takes the place name from the speech, searches OpenStreetMap, auto-selects it ("Place: Kothrud … (heard "कोथरूड") · change"), loads the landmarks and re-scores the line. Press **P** for these lines as a teleprompter. "Set place manually" on the map is the fallback; **New place** starts a clean live call, **R** resets the transcript and keeps the place.

These places have good OSM coverage. Each line was checked against the running API on 2026-12-01 (rules only, real Nominatim + Overpass):

| Language | Place | # | Caller says | Console should then show |
|---|---|---|---|---|
| Hindi (hi) | Kothrud, Pune | 1 | मेरे पापा गिर गए हैं, कोथरूड में, मारुति मंदिर के पास वाला घर। · *Mere papa gir gaye hain, Kothrud mein, Maruti mandir ke paas wala ghar.* | Place auto-selected (Kothrud, Pune District), ~160 landmarks, 50% (Maruti Mandir resolved). Ask: which side is the house? |
| | | 2 | मंदिर के पीछे, नीला गेट वाला घर। · *Mandir ke peeche, neela gate wala ghar.* | 80%, readback. Drag the pin to the house. |
| | | 3 | हां, सही है। · *Haan, sahi hai.* | Caller confirmed ✓ |
| Tamil (ta) | Mannargudi, Thiruvarur | 1 | அம்மா விழுந்துட்டாங்க, மன்னார்குடி, திருவாரூர் மாவட்டம், பஸ் ஸ்டாண்ட் பக்கத்துல வீடு. · *Amma vizhunthuttaanga, Mannargudi, Thiruvarur maavattam, bus stand pakkathula veedu.* | Place auto-selected: there are two Mannargudis (town in Thiruvarur, village in Cuddalore) and the spoken district picks the town. 50% (Mannargudi Bus Station). Without the district you get the "Which place?" chooser. |
| | | 2 | பஸ் ஸ்டாண்ட் பின்னால, பச்சை கதவு வீடு. · *Bus stand pinnaala, pachai kadhavu veedu.* | 80%, readback. |
| | | 3 | ஆமா, சரி. · *Aamaa, sari.* | Caller confirmed ✓ |
| Malayalam (ml) | Kudappanakunnu, Thiruvananthapuram | 1 | എന്റെ അമ്മ വീണു, കുടപ്പനക്കുന്നിൽ, ദേവി ക്ഷേത്രത്തിന്റെ അടുത്തുള്ള വീട്. · *Ente amma veenu, Kudappanakunnil, Devi kshethrathinte aduthulla veedu.* | Place auto-selected, ~86 landmarks, 50% (Kudappanakunnu Devi Temple). |
| | | 2 | ക്ഷേത്രത്തിന്റെ എതിരെ, മഞ്ഞ മതിലുള്ള വീട്. · *Kshethrathinte ethire, manja mathilulla veedu.* | 80%, readback. |
| | | 3 | അതെ, ശരിയാണ്. · *Athe, sheriyaanu.* | Caller confirmed ✓ |
| English (en) | Kothrud, Pune | 1 | My father collapsed in Kothrud, Pune, behind Maruti Mandir. | Place auto-selected ("Pune" is read as context, not as the place), 50%. |
| | | 2 | The house with the blue gate. | 80%, readback. |
| | | 3 | Yes, correct. | Caller confirmed ✓ |

Live tips:

- **Say the district** when a name is common (Rampur, Mannargudi). It picks the right one; otherwise tap it in "Which place?".
- The first lookup of an area takes ~5-15 s (Overpass). Keep talking: turns are kept and re-scored when the landmarks arrive. Repeat lookups are instant (cached).
- If the place is not found, a toast appears and the search box opens with the heard name. Fix the spelling and press Enter.
- "Few mapped landmarks here" means OSM has little data for the area: ask for a bigger landmark (bus stand, school, temple, hospital, bank).

---

## Tips for speaking

- **Use Chrome or Edge on desktop.** The Web Speech API is missing in Firefox, and in Safari it is unreliable for Indian languages. If voice is not available, the console says "Voice needs Chrome/Edge; use typing", and the text box and **N** (scripted line) still work.
- **Allow the microphone** when the browser asks. `localhost` counts as a secure context. If you blocked it earlier, click the lock icon in the address bar to allow it again.
- **One line per press.** Press **Space** (or tap the mic), read one caller line, then **pause about 1.5 seconds** and the turn is sent automatically. To send at once, press Space or tap the mic again. You can also hold Space while you speak and release it to send.
- **Speak clearly at a normal pace** and keep background noise low. Speak the native-language line. The recogniser is set to the scenario's language (hi-IN, ta-IN or ml-IN), so English words like "school" or "rice mill" are fine, because Indians say them that way.
- **Don't read the operator's question aloud with the mic on.** It would be sent as a caller turn. Read it with the mic off, or press Space only for the caller's lines.
- **Chrome's recognition needs the internet** (Google's speech service). On a "network" toast, check the connection, or type the line or press N.
- **Wrong word?** Click an amber word in the transcript to correct it. Press **R** to reset the call and start again.
- **Wispr Flow:** with `WISPR_API_KEY` set, the mic uses Wispr Flow push-to-talk by default, and a Browser / Wispr Flow switch appears. The Wispr Flow desktop app can also dictate straight into the "Type instead" box. Press Enter to send.
