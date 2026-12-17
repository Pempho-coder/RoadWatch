# RoadWatch AI

Our final hackathon project for road safety in Malawi. Community members report road hazards with a photo, voice or text. AI suggests the type and severity, and the person confirms. An officer verifies the hazard. Drivers are warned about 300 metres before it, using live GPS.

This is a working product, not a mock-up. Read `README.md` for how it runs and its known limits.

## How to work with us

- We are beginners. Use plain English and short answers.
- Do **one task at a time**. Say your plan in 2 or 3 lines before you edit.
- After each task, run the app or a small test yourself, then tell us exactly how to check it. Stop and wait for us.
- Tick the part in `BUILD_PLAN.md` only after we say it works.
- Make small changes. Do not rewrite working files, rename things or change the design unless we ask.
- Never say something works if you did not run it. Say what you could not check.

## Never do this

- Never open, print, copy or edit `key.env` or `secret.key`. Use `ai.has_key()` to check for a key.
- Never put a key or password in code, pages, logs or GitHub.
- Never delete `roadwatch.db` or `uploads` without asking.
- Never call Groq in a loop without asking. The free plan is 10 requests a minute and 100 a day, and at most 3 photos a minute.
- Never invent test results, accuracy scores or statistics.

## Run it

    pip install -r requirements.txt
    python app.py

Open http://localhost:5050. Restart after changing a `.py` file or a template.
Phone GPS needs https: `cloudflared tunnel --url http://localhost:5050`

Stack: Python, Flask, Waitress, SQLite, plain HTML, CSS and JavaScript, Leaflet (kept in `static/leaflet`). No build step. Ask before adding a package.

## Rules the app must keep

- Types: Pothole, Damaged bridge or drain, Flooding or washout, Missing sign or light, Blocked road, Other.
- High: could cause a serious crash now, or the road cannot be used. Medium: drivers must slow or swerve. Low: not yet dangerous.
- The person always confirms or changes the AI's suggestion. The AI never submits, never verifies and never invents a location.
- Only an officer can change a status. Only Verified and In progress hazards warn drivers.
- The warning uses distance and direction, not AI. Its rules stay in `static/warnings.js`, and GPS and test drives share them.
- Each hazard warns once per pass, by sight and sound. The driver never has to touch the phone.
- If Groq fails, keyword rules take over and the page says "sample".
- The public never sees photos, recordings or descriptions, because they can identify people.
- Always show the OpenStreetMap credit on the map.

## AI models (do not change without asking)

| Job | Model |
| --- | --- |
| Photos and text | `qwen/qwen3.8-27b` on Groq |
| English voice to text | `whisper-large-v3` on Groq. Too weak for Chichewa |
| Spoken warnings | The browser's own voice, English only |

We do not train a model. Photos are only for testing: our own from Lilongwe first, then the small sample of Road Pothole Images (South Africa, CC0): https://datasetninja.com/road-pothole-images

## Already built

Photo, voice and text reports; live AI with a sample fallback; saved AI answers; real map and GPS; grouping within 50 metres; officer login; statuses; live GPS warnings with sound; saved hazard list for weak signal; simulated test drive.

## The plan

**`BUILD_PLAN.md` is our plan now. It replaces the old task list that was here.** Build one part at a time, in its order, and stop after each part until we say it works. Where it changes a rule in this file, the plan wins.

Tests: `python -m unittest`, and `node test_filters.js` and `node test_route.js` if Node is installed. They use a temporary database and never call Groq.
