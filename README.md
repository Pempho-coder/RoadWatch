# RoadWatch AI

People in Malawi report road hazards with a photo, voice or text. AI suggests the hazard type and severity, and the person confirms. An officer checks the report. Drivers then see and hear a warning about 300 metres before the hazard, using their phone's GPS.

## Run it on a laptop

You need Python 3.9 or newer and internet.

1. Open a terminal in this folder and run `pip install -r requirements.txt` (once only).
2. Open `key.env` in Notepad. Paste your Groq key, choose an officer password of at least 8 characters, and save.
3. Run `python app.py`
4. Open http://localhost:5050 in Chrome or Edge.

If `pip` or `python` is not found on Windows, use `py -m pip` and `py`.

## Use it on a phone

Phones only share GPS with secure (https) pages. Cloudflare gives your laptop a free temporary https address.

1. Install it once: `winget install --id Cloudflare.cloudflared`, then open a new terminal.
2. Keep `python app.py` running. In the second terminal, run `cloudflared tunnel --url http://localhost:5050`
3. Open the `https://....trycloudflare.com` address it shows on your phone.

Anyone with that address can open the app, so use a strong officer password. The address changes each time, and it stops working when you press Ctrl+C or the laptop sleeps.

## How to use it

| Who | What they do |
| --- | --- |
| Community member | **Report a hazard:** add a photo, voice or text, use GPS or click the map, check the AI's suggestion, submit |
| Officer | **Officer login**, then **Reports:** mark a report Verified, In progress, Fixed or Rejected, or download the filtered list as a CSV file |
| Everyone | **Reports:** see the hazards by district, filter, sort and group them. **My reports** shows the status of what this device sent |
| Driver | **Drive:** search for a destination to see the route and its verified hazards, or drive without one. Press Start driving before setting off and keep the page open |

To try warnings without moving, open **Test drive without moving** on the Drive page and click a route on the map. A simulated car uses the same warning rules.

**Safety:** the driver must not use the phone while moving. When you test on a real road, a passenger should hold it.

## Reports page

- The server works out each report's district from its GPS position. Old reports get one when the app starts. A place outside every border is "Unknown".
- The summary follows every filter except district, so you can still switch district. The chosen district's row matches the map, the list and the count.
- "Today", "7 days" and "30 days" use the latest report of a hazard. 7 days means today and the 6 days before it.
- The filters are in the page address, so you can share a filtered view. Old `/hazards` links still work.

## What the AI tells the reporter

In the same request as the type and severity, the AI also suggests who is most at risk, gives one safety tip, and warns if a face or number plate may be visible. If a description is in Chichewa, officers see the original words with the AI's English translation under them. The reporter and the public never get the translation. The sample AI does none of this.

## AI repair check

On a hazard with a photo, an officer can press **Check a repair** and add a photo taken afterwards. The AI compares it with the newest report photo and suggests Looks repaired, Still damaged, Different place or Cannot tell. It never changes the status. If Groq fails, nothing is saved and no answer is shown. We have not measured how often it is right. Each check sends two photos, about 4,100 of Groq's 8,000 tokens a minute, so wait a minute between checks.

## Ask RoadWatch

Officers can ask a question at the top of the Reports page. The AI only turns it into our filters, and the server checks them against our lists. Our own code then ranks the open hazards, and the AI describes the top 5 in at most 80 words. A summary with a number that is not in our reports is not shown.

- Points: severity (High 60, Medium 30, Low 10), 5 for each report up to 20, and 1 for each day open up to 20. Change `REPAIR_POINTS` in `app.py`.
- A new question uses 2 Groq requests. The same question over the same reports uses none, until the next day changes the days open.
- The AI can misread a question, so the page always shows which filters it set. One question can use only one district at a time.
- The ranking is a planning aid, not an engineering inspection.

## Drive page

- Common places and nicknames, such as BICC, come from `static/places.json` and appear while you type. Add your own there. Other places are searched on Nominatim only when you press Search.
- The route comes from the free OSRM demo server. Place and photo answers are saved for 30 days and routes for 7 days in `roadwatch.db`.
- A verified hazard within 30 metres of the route's line counts as on the route (`ON_ROUTE_METRES` in `app.py`).
- Car and motorbike use OSRM's car time. Minibus is 1.5 times that, which is our own guess (`TRAVEL_TIMES` in `app.py`). Traffic and waiting are not included.
- On a chosen route, each verified hazard on it warns once, 300 metres ahead **measured along the road**. Hazards that are not on the route stay quiet.
- More than 60 metres off the route for 3 GPS readings, or driving back along it: the page says so, and warns by direction until the driver returns. A passenger can press **Find a new route**, at most once every 30 seconds.
- After arriving, warnings stay on until Stop is pressed.
- **Test drive** moves a simulated car along the same route at 60 km/h. It always says it is simulated.
- Up to 3 photos taken within 1 km come from Wikimedia Commons, with author and licence. Many places in Malawi have none. They can be old, or show something else nearby.
- Driving without a destination works as before, by distance and direction.

## Rules

- Only Verified and In progress hazards give warnings.
- Reports of the same type within 50 metres become one hazard. Reports of type "Other" are never grouped.
- Everyone sees a hazard's type, place and status. Only officers see photos, recordings and descriptions.
- If Groq fails, simple keyword rules make the suggestion, and the page says it is a sample.

## Limits

- Place search and routes need internet and free services that can stop without notice. Warnings still work without them.
- The start of a trip is sent to OSRM, and saved here with the route for 7 days.
- OSRM does not know about our hazards, so the route can go through them, even a blocked road. The page shows how many are on it.
- District borders are simplified. A report very close to a border, or on a road along the Mozambique border, can get the neighbouring district or "Unknown". The cities of Lilongwe, Blantyre, Zomba and Mzuzu count as part of their districts (Mzuzu is in Mzimba).
- "2 or more people" counts reports. The app cannot tell if one person reported twice.
- My reports is kept in the browser. It is lost if the browser's data is cleared, and other people who use the same device can see it.
- The Accident filter finds nothing yet. Accident reports come in part 4 of `BUILD_PLAN.md`.
- The CSV file contains people's descriptions, so share it with care.
- Without a destination, distance is measured in a straight line, not along the road. A hazard on a nearby parallel road can give a warning, and a sharp bend can make one late.
- The Drive page must stay open with the screen on. GPS stops if the phone locks.
- Warnings pause when GPS is worse than 100 metres.
- Spoken Chichewa is recorded but not turned into text.
- Faces and number plates are not hidden. The AI warns the reporter when one may be visible, but it can miss one, and by then the photo has already been sent to Groq.
- The AI's translation of Chichewa, safety tip and "most at risk" can be wrong. We have not measured them. Ask a Chichewa speaker before acting on a translation.
- There is one shared officer password, with no separate accounts.
- Reports are stored on the computer that runs the app. Back up `roadwatch.db` and `uploads`.
- Map pictures come from OpenStreetMap's volunteer servers. They suit light use only, so a public launch needs its own map provider (change `MAP_TILES` in `app.py`).

## Files

| File | Job |
| --- | --- |
| `key.env` | Groq key and officer password. Private |
| `app.py` | Pages, login, saving reports, grouping, hazard status |
| `ai.py` | AI prompt, Groq calls and keyword rules |
| `db.py` | The SQLite database |
| `districts.py`, `static/districts.json` | Finds the district of a GPS position |
| `maps.py`, `static/places.json` | Place search, routes, and our list of common places |
| `static/search.js`, `static/route.js` | The Drive page's search and route, and the rules for hazards on a route |
| `static/filters.js` | The rules for filtering, sorting and counting reports |
| `test_reports.py`, `test_maps.py`, `test_filters.js`, `test_route.js` | Tests. Run `python -m unittest`, `node test_filters.js` and `node test_route.js` |
| `static/warnings.js` | The rules that decide when to warn |
| `static/drive.js` | GPS, sound and the test drive |
| `static/common.js` | The map and calls to the server |
| `static/report.js`, `hazards.js`, `login.js` | One script for each page |

District borders: OCHA and World Food Programme, 24 April 2025, from the [Humanitarian Data Exchange](https://data.humdata.org/dataset/cod-ab-mwi), CC BY-IGO, simplified by us with the four cities joined to their districts. Map data © OpenStreetMap contributors. Map library: Leaflet. Lettering: Overpass.
