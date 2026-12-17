# RoadWatch AI: build plan

This plan comes from our mentor's comments, our UX research and our own decisions. It replaces the "Tasks" list in `CLAUDE.md`. All other rules in `CLAUDE.md` still apply, except where this plan changes them.

The hackathon ends on 18 December 2026. Work in this order. Parts 1 to 4 matter most. Start part 5 only when parts 1 to 4 work.

## Rules for this build

- Do one part at a time. Say your plan in a few lines, build it, test it, then stop and tell us how to check it.
- Before part 1, back up `roadwatch.db` and `uploads`. If git is installed, commit after every part.
- Keep existing reports. When you add a database column, add it to the existing table. Never delete or recreate the database.
- Keep the stack: Flask, SQLite, plain JavaScript, Leaflet. Keep the green road-sign look.
- Call outside services from `app.py`, not from the browser. Save their answers so we do not repeat requests. Put their addresses in settings at the top of the file, so we can change them.
- If an outside service fails, say so in plain words and keep the rest of the app working.
- Never call a route "safe". Say "fewer reported hazards". No reports does not mean no hazards.
- Write simple tests for the route, distance and accident rules. Use Python's `unittest` and Node only if it is installed.

## Outside services

| Job | Service | Limits we must respect |
| --- | --- | --- |
| Place search | Nominatim (OpenStreetMap), `countrycodes=mw` | At most 1 request a second for the whole app. No search while typing: search only when the person presses Search. Send a User-Agent that names RoadWatch AI. Save results |
| Routes | OSRM demo server, `router.project-osrm.org`, with `alternatives=true&overview=full&geometries=geojson` | At most 1 request a second. Non-commercial. No uptime promise |
| Rain | Open-Meteo, no key | Non-commercial. Save answers for 3 hours. Credit Open-Meteo |
| District borders | geoBoundaries (gbOpen, MWI) or the Malawi borders on the Humanitarian Data Exchange | Save one simplified file in `static/`. Check which level holds the districts, check the licence, and credit the source |

## Part 1. Reports page with filters

Rename the Hazards page to **Reports** and make it the one place to follow everything. Keep `/hazards` working as a link to it.

- Work out each report's district on the server from its GPS position. Fill in old reports too. If a point is outside every border, use "Unknown".
- At the top, show a summary by district: High, Medium, Low and total, worst first. Choosing a district filters the page.
- Filters: district, kind (road hazard or accident), type, severity, status, date (today, 7 days, 30 days, all), reported by 2 or more people, and a landmark search.
- Sort by: most severe, newest, or most reported.
- Group the list by district or by severity.
- Show the number of results, a "Clear filters" button, and a helpful message when nothing matches.
- The map and the list always show the same results. Keep the filters in the page address, so a filtered view can be shared.
- On phones, keep the filters behind one "Filters" button that shows how many are on.
- **My reports:** remember the numbers of reports sent from this device and show their status. No account needed.
- Officers can download the filtered list as a CSV file. Leave out photos and recordings.

Check: filter to one district and High severity. The summary, map, list and count all agree.

## Presentation build

We present on 18 December 2026. **Parts 2 to 5 are paused** until these three AI features are done. Build one at a time. After each: run the tests, commit, stop, and say how to check it in under 5 steps.

Rules for all three:

- Use our Groq model through `ai.py`. Save answers, so the same question is never sent twice.
- Groq allows 100 requests a day and 8,000 tokens a minute. One photo uses 2,048 tokens, with at most 3 photos in a request. Use fake AI answers in tests. Ask us before any real Groq call.
- Accept only values from our own lists. Code does all counting and ranking. The AI never invents numbers or changes a status.
- If Groq fails, say so plainly. Never show a made-up AI answer.
- Photos, recordings, descriptions and translations stay officer-only.
- Keep old reports and the current design.

### 1. AI repair check (officers)

- On a hazard with a photo, add "Check a repair": upload an after photo, shrunk like report photos.
- Send the original and after photos together. The AI returns one result: Looks repaired, Still damaged, Different place, or Cannot tell, plus one short reason.
- Show both photos side by side with "AI suggests". The officer decides and changes the status.
- Save the after photo, result, reason and time. Delete the photo when the hazard is deleted.

### 2. Ask RoadWatch (officers, top of the Reports page)

- A question box with 3 example buttons, such as "What should we repair first in Lilongwe?"
- The AI only turns the question into our existing filters. Check them, then apply them to the page so the map and list match.
- Code ranks open hazards using severity, number of reports and days open. Keep the weights together as settings and show the reasons beside each place.
- Send the AI only the top 5 with type, severity, district, landmark, report count and days open. It writes a summary of at most 80 words using only those facts.
- Add "Copy repair brief". Say it is a planning aid, not an engineering inspection.
- If the question is not about our reports, say what can be asked.

### 3. Smarter reporting (in the same single AI request as today)

- Also return: who is most at risk (drivers, motorcyclists, cyclists, pedestrians), one short safety tip, an English version if the description is in Chichewa, and whether a face or number plate is visible.
- Show the risk and tip to the reporter. If a face or plate may be visible, ask them to choose another photo, but let them continue.
- Officers see the original words with "AI translation, may contain mistakes" beside the English.
- Old saved AI answers must not break.

### 4. New Drive page flow

Keep our green road-sign style. Do not copy Google's logo, icons or colours. This takes the place of most of part 3.

**Layout.** A large map with a search bar on top, and a panel that slides up from the bottom on phones or sits at the side on computers. The panel shows search results, place details or driving.

**Step 1: search, distance, route, times and hazards on the route**

- Suggest common Malawi places and nicknames (such as BICC) from a small file while the person types. Its coordinates come from Nominatim, never from memory, and we check the list.
- For other places, call Nominatim only on Enter or Search, at most once a second, from the server, with saved results.
- Show name, district and straight-line distance, such as "850 m away". Show the person as a red pin. If location is missing or weak, they tap the map to set their start.
- Place details: name, area, road distance, travel time, and the verified hazards on the route by severity.
- The route comes from `router.project-osrm.org` through the server, at most once a second, and is saved. Draw it as a thick bright blue line with a white edge, with a green flag at the destination.
- Travel choices: Car or taxi, Motorbike (same time) and Minibus (1.5 times, a setting). Say "about", and that traffic and waiting are not included.
- "Open in Google Maps" button, using a link that needs no key.

**Step 2: driving, test drive and photos**

- Up to 3 photos near the place from Wikimedia Commons, with author and licence. If there are none, say "No free photos of this area yet".
- While driving, hide the menu and search. Show the moving red pin, blue route, distance and time left, the warning panel and a large Stop button.
- Warn only about verified hazards within 30 metres of the route, 300 metres ahead, measured along the route.
- More than 60 metres off the route for several readings: use the direction rule and offer a new route.
- The test drive moves a simulated car along the real route, clearly labelled as simulated.
- Driving without a destination must still work.

If a service fails, say so and keep the map and warnings working. Never say a route is safe. Use saved fake replies in automated tests.

## Part 2. Make the app easier to follow

- Menu: **Home, Report, Drive, Reports**, and a smaller Officer login.
- **Home** has two large buttons, "Report a problem" and "Start driving", with a map of current hazards below.
- **Report** becomes three short steps with a Back button: 1. What did you see? 2. Where is it? 3. Check and send. Keep what the person entered when they go back.
- In step 1, show Photo, Voice and Text as three large choices with an icon and a word.
- Say "AI suggests" before every suggestion. Do not show a confidence percentage, because the model does not give a reliable one.
- After sending, show the report number, what happens next and a link to My reports.
- **While driving,** hide the menu and all forms. Show only the warning, the map, the next hazard and a large Stop button.
- Use the same words everywhere: hazard, accident, report, verified, fixed.
- Accessibility: text at least 16 px, buttons at least 44 px high, strong contrast, everything usable by keyboard, and never colour alone. Every map drag also needs a tap or button option.
- Never ask for sound, location or the microphone until the person presses a button that needs it.

Check: someone who has never seen the app can send a report in under 2 minutes without help.

## Part 3. Search a destination and choose a route

**The map**
- Show the person's place with a **red pin**. It appears when they allow location, before the trip starts.
- When they press Start driving, the red pin moves with GPS, the map follows it and it shows the direction of travel. Add a "Centre on me" button that appears if they move the map.
- Show the destination with a green flag, so it is not confused with the red pin.

**Search**
- A "Where are you going?" box with a Search button. Show up to 5 places in Malawi with name and district, for example "BICC". Tapping the map also sets the destination.
- If GPS is not available, let the person set the start by search or by tapping the map.

**Routes**
- Show every route the service returns: the suggested one in thick blue, the others in grey. Tapping a route selects it.
- For each route, show the distance, the time, and the number of verified hazards and active accidents on it.
- A hazard is on a route if it is within 30 metres of the line.
- Score = minutes + 5 for each High, 3 for each Medium, 1 for each Low, 8 for each active accident and 3 for each accident-prone place. Suggest the lowest score. Keep these numbers together as settings.
- Do not suggest a route with a verified blocked road if another route exists.
- Explain the choice in one sentence, for example "4 minutes longer, with 5 fewer reported potholes."
- If there is only one route, say so and warn: "6 hazards reported on this route. Drive with caution."

**Warnings on a chosen route**
- Measure the distance to a hazard along the route, not in a straight line. Ignore hazards that are not on it.
- If the driver is more than 60 metres off the route for several GPS readings, say so, find a new route at most once every 30 seconds, and use today's direction rule until then.
- Warn at 300 metres or 15 seconds ahead, whichever is further.
- Driving without a destination must keep working as it does now.
- The test drive can follow the chosen route.

Check: search BICC, see the routes, add hazards on the blue one until the suggestion changes, then drive it with the test car.

## Part 4. Accidents

- On Report, first ask: **Road hazard** or **Accident**.
- The accident form is short: where, is the road blocked (no, partly, fully), an optional photo and an optional note. No AI step.
- Show this first: "Make sure you are safe. If someone is hurt, call for help now. Police 997 or 990, ambulance 998, fire 999." Add: "Do not photograph injured people." Make the numbers tap-to-call. We will confirm the numbers before launch.
- **Alerts start at once** because accidents are urgent. Before an officer checks it: "Accident reported ahead, not confirmed. Slow down." Stop this alert after 2 hours if nobody confirms it.
- **After an officer verifies it:** "Accident ahead. Slow down." Add "The road is blocked" if it is. It lasts 24 hours.
- Officers can end the alert early or set 6, 24 or 48 hours. A fully blocked road stays active until an officer clears it.
- Group accident reports within 100 metres and 2 hours of each other.
- An expired alert stops warning drivers, but stays in Reports as history.
- **Accident-prone places:** 3 or more verified accidents within 200 metres in 12 months. Warn: "Several accidents have been reported here. Drive carefully." Keep these numbers as settings.
- If a new accident appears on the chosen route during a trip, tell the driver and offer another route if there is one.

Check: an accident on the route warns at once as "not confirmed", changes after an officer verifies it, and stops when it ends. Test the time limits with a pretend clock, not by waiting.

## Part 5. Only when parts 1 to 4 work

Ask us before each one. Do them in this order.

1. **Missing road signs.** For "Missing sign or light", ask what the sign should warn about: sharp bend, steep hill, junction, narrow bridge, speed hump, school or crossing, or other. After an officer verifies it, say "Sharp bend ahead. The road sign is missing."
2. **Maintenance and climate risk, for officers.** A page that ranks places to repair first. Use severity, number of reports, accidents within 200 metres, days open, and heavy rain expected in the next 3 days for flooding, bridges and drains. Show the reasons beside every score, and let officers filter by district and download it. Say it is a planning aid and not an engineering inspection.
3. **Send reports without internet.** Save the report on the phone and send it when the connection returns. Show "Waiting to send". Give each report its own ID, so it is never sent twice. Let the app open without internet, but do not download map pictures for offline use.
4. **Chichewa.** Move the words on the pages into one English file and one Chichewa file, and play our own recorded Chichewa warnings. We supply every translation and recording. Never write the Chichewa yourself. Hide the language choice until it is complete. Build it so Tumbuka can be added later.
5. **Hide faces and number plates** by letting the person cover them before sending.

## Do not build now

- Phone apps for the app stores
- Accounts for every reporter, points or rewards
- Reports becoming Verified without an officer. Showing how many people reported it is enough
- Spoken Chichewa or Tumbuka to text
- Training our own AI model, or predicting accidents with AI
- Finding missing signs automatically from maps or hills
- Connecting to the Roads Authority's systems, or sending it automatic emails
- Payments, adverts or business features
- Beeping at intervals when GPS is lost. Tell the driver that warnings are paused

## Finish

After each part, update `README.md` with what was built and its limits, and tick it here only after we say it works.

- [x] Part 1. Reports page with filters
- [ ] Presentation build 1. AI repair check
- [ ] Presentation build 2. Ask RoadWatch
- [ ] Presentation build 3. Smarter reporting
- [ ] Presentation build 4, step 1. Drive: search and route
- [ ] Presentation build 4, step 2. Drive: driving, test drive and photos
- [ ] Part 2. Easier to follow
- [ ] Part 3. Destination and routes
- [ ] Part 4. Accidents
- [ ] Part 5. Extras
