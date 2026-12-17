# RoadWatch AI

Our final hackathon project for road safety in Malawi. Community members report road hazards with a photo, voice or text. AI suggests the type and severity, and the person confirms. An officer verifies the hazard. Drivers are warned about 300 metres before it, using live GPS.

This is a working product, not a mock-up. Read `README.md` for how it runs and its known limits.

## How to work with us

- We are beginners. Use plain English and short answers.
- Do **one task at a time**. Say your plan in 2 or 3 lines before you edit.
- After each task, run the app or a small test yourself, then tell us exactly how to check it. Stop and wait for us.
- Tick the task here only after we say it works.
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

## Tasks

- [ ] **1. Safety.** Create `.claude/settings.json` with `{"permissions": {"deny": ["Read(./key.env)", "Read(./secret.key)"]}}`. If git is installed, run `git init` and make the first commit, after checking that `.gitignore` covers both files.
  - Check: `git status` does not list `key.env`.

- [ ] **2. Real test with us.** Help us test live AI with one real photo, then the whole flow on a phone over https, then one short real drive with a passenger holding the phone. Write what happened in `TESTS.md`, and fix only what broke.
  - Check: `TESTS.md` says what worked, what failed and the distance at which each warning came.

- [ ] **3. Measure the AI.** Make `test_photos.py`. It reads `test_photos/labels.csv` (`file,type,severity`; a normal road is `Other`), shrinks each photo to 1024 pixels like the report page, uses the live AI, waits 25 seconds between new photos and writes `results.csv`. Print how many types and severities were right and list the mistakes. Do not count sample answers. We take and label the photos.
  - Check: run 2 photos first, then ask us before running them all.

- [ ] **4. Improve the prompt once.** Use the mistakes from task 3, run again, and keep the better prompt. Write both scores and the number of photos in `README.md`.

- [ ] **5. Chichewa warnings.** We will record one short clip for each hazard type and one for each distance (300, 200 and 100 metres) in `static/chichewa/`. Add an English or Chichewa choice on the Drive page that plays our clips. If a clip is missing, use the English voice. Do not write the Chichewa yourself: we will supply the words.
  - Check: a test drive plays the right clips.

- [ ] **6. Hide faces and number plates.** Let the person drag boxes over a photo to black out faces or plates before it is sent or saved. Do this on the device.
  - Check: the saved photo and the photo sent to Groq both have the black boxes.

- [ ] **7. Put it online permanently.** Compare 2 or 3 hosts that keep the SQLite file and uploads after a restart, with prices and links. Let us choose before you set anything up.

After these, ask us before starting anything else.
