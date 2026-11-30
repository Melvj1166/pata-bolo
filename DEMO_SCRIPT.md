# Pata Bolo: demo video script (about 3:50)

Format: screen recording, 1920x1080, Chrome, browser zoom 110%, bookmarks bar hidden. Voice-over on top, plus your real voice as the "caller" in the live segments.
Narrator lines are in plain text. **[SCREEN]** lines say what to show. *(Italic)* lines are delivery notes.

Before you record: run `docker compose up --build -d`, make sure Ollama is running, open Memory and press "Reset memory", do one dry run of every line you will speak, and record each section as a separate take.

---

## 0:00 – 0:20 | Hook

**[SCREEN]** Landing page, hero. Let the illustration loop once.

> "When someone in India calls 108, the system usually knows where the *phone* is. But the caller is often not with the patient. A son in Hyderabad calls about his father in a village in Bihar. GPS says Hyderabad. The patient is twelve hundred kilometres away."
>
> "GPS tells the ambulance where the caller is. Pata Bolo tells it where the patient is."

*(Pause on the tagline for a beat. Say "caller" and "patient" slightly slower.)*

## 0:20 – 0:40 | The problem, in one breath

**[SCREEN]** Scroll slowly to "How it works".

> "In these calls the only location information is spoken landmarks: 'behind the Hanuman mandir, past the rice mill, blue gate.' No address. No pin. And the caller may be speaking Hindi, Tamil or Malayalam, on a feature phone, in a panic."
>
> "Pata Bolo is a voice AI that sits beside the human call-taker. It listens, pulls out the landmarks, shows candidates on a map, suggests the one question that removes the doubt, and the call-taker confirms the pin before anything is dispatched."

## 0:40 – 1:50 | Live demo: Scenario A (Hindi)

**[SCREEN]** Click the Scenario A card, "Son in Hyderabad, father in Bihar". The incoming-call screen shows. Click **Answer**.

> "I am the call-taker. A call comes in. The caller GPS says Hyderabad."

**[SCREEN]** Map shows the red Hyderabad marker and its label. Press **Space** and speak line 1 yourself, or dictate it with Wispr Flow:
*"Papa gir gaye hain, Rampur mein, mandir ke peeche wala ghar."*

> "Line one. The caller says his father fell, in Rampur, in the house behind the temple."

**[SCREEN]** Live words appear, the map fits both points for a moment, then flies to Rampur. Confidence shows **35%**. Two temples pulse amber. The question card appears.

> "It found the village and flew in from Hyderabad. But Rampur has two temples. Confidence is only thirty-five percent, so it suggests one question to ask the caller."

**[SCREEN]** Point at the question card (Hindi, roman, English). Click "Asked ✓".

> "'Hanuman Mandir or Shiv Mandir?' I ask that. The caller answers."

**[SCREEN]** Speak line 2: *"Hanuman mandir, school ke paas wala."* Confidence goes to **65%**, one temple stays, the other greys out, the circle shrinks to 300 m.

> "Sixty-five percent. One temple confirmed, the other ruled out. The circle shrinks to three hundred metres."

**[SCREEN]** Speak line 3: *"Haan, rice mill ke aage, neela gate."* Confidence **95%**, circle 50 m, blue pin drops on the blue-gate house. Readback card shows.

> "Ninety-five percent, fifty-metre radius. Now Pata Bolo gives me a readback to say to the caller, in his language, and in English for the record."

**[SCREEN]** Speak line 4: *"Haan, sahi hai."* The green "Caller confirmed ✓" chip appears.

> "The caller confirms."

**[SCREEN]** Click **Confirm & Dispatch**. Pin turns green. Point at the GPS error tile.

> "Only a human clicks dispatch. And look at this: GPS would have sent the ambulance about eleven hundred and eighty kilometres away."

*(Use the number the tile actually shows, about 1,187 km.)*

## 1:50 – 2:15 | The ambulance driver

**[SCREEN]** Press **V**. Driver view opens. Switch to Hindi. Press **Read aloud**.

> "The driver gets a simple phone view: the route, the distance, and directions in their own language, read aloud."

## 2:15 – 2:40 | It is not a script: show off-script input

**[SCREEN]** Press **R**, answer Scenario A again. Speak your own wording, for example *"Mere pitaji gir gaye, Rampur gaon, Hanuman wale mandir ke bagal mein, school ke saath."* Show it resolving.

> "This is not a replay. Anything the caller says goes through the same pipeline. A misheard word is underlined in amber and the call-taker can correct it with one click. If the caller contradicts themselves, it flags the conflict instead of guessing."

**[SCREEN]** Briefly show the amber word, and the conflict banner if you have it recorded.

## 2:40 – 3:20 | Live mode: a real place in India

*(Warm this up first: open Kothrud, Pune once before recording so the landmark lookup is cached. The first load can take 7–22 seconds. Pick a city or a well-mapped area, not a remote village.)*

**[SCREEN]** Home page, click **"Any place in India (live)"**. Type "Kothrud Pune" in the search box and pick the result.

> "Everything so far used fictional villages. This is live mode, for any real place in India. The call-taker picks the place, and Pata Bolo pulls the real landmarks around it from OpenStreetMap."

**[SCREEN]** The loading message, then the console with real landmarks on the map. Speak, one line at a time, pausing a few seconds between lines:
1. *"मैं कोथरूड से बोल रहा हूँ, जल्दी एम्बुलेंस भेजो"* (20%)
2. *"मंदिर के पास"* (35%, question card: "There are 13 temples in Kothrud. Is it Ganesh Temple or Vithoba Temple?")
3. *"विठोबा मंदिर के पास"* (50%, resolved to Vithoba Temple)
4. *"नीला गेट वाला घर है"* (80%, readback)

> "There are thirteen temples here. It asks which one, using the real names nearby. The caller names Vithoba Mandir, and the circle shrinks. Houses are not on any map, so the pin sits on the landmark, and the call-taker drags it to the house before dispatch. A human always makes the final call."

**[SCREEN]** Drag the pin a little, click **Confirm & Dispatch**.

*(If the lookup fails or is slow on camera, cut that take. Do not show a loading spinner for more than a few seconds.)*

## 3:20 – 3:35 | Three languages, and memory

**[SCREEN]** Quick cuts: Scenario B (Tamil) reaching 95%, Scenario C (Malayalam) showing "No caller GPS (feature phone)" and reaching 95%. Then the Memory page.

> "Same system in Tamil, where two temples share the same name, Mariamman, and only a nearby water tank tells them apart. And in Malayalam, for a grandmother on a feature phone with no GPS at all. Every confirmed call teaches Pata Bolo a village landmark that no map has."

## 3:35 – 3:50 | Close

**[SCREEN]** Back to the console metrics bar, then the tagline.

> "Voice in, a confirmed pin out, and a human always in the loop. The practice villages are fictional, but the pipeline runs on real OpenStreetMap places too. Landmark coverage varies, especially in rural areas, which is why Landmark Memory matters. GPS tells the ambulance where the caller is. Pata Bolo tells it where the patient is."

---

## Delivery tips
- Speak the caller lines a little slowly and pause about 1.5 seconds after each one so the turn closes.
- Keep a pre-recorded fallback take of each live segment. If the mic misbehaves on camera, use `N` to play the scripted line.
- If you need to cut time, drop the Tamil/Malayalam cuts first, then the off-script segment. Keep the Hindi call and the live-mode segment.
- In live mode, name a specific landmark on the third line. A vague line like "the temple near the school" can stay at 35% when an area has many temples.
- Say "the practice villages are fictional" once, out loud, and say that live mode uses real OpenStreetMap data with patchy coverage in rural areas.
- Judges forgive seed data far more readily than seed data presented as real, so say the "fictional" line plainly.
- Show the confidence numbers on screen as you say them: 35, 65, 95.
- Do not claim real-world statistics, response-time improvements or deployments. Say only what the demo shows.
