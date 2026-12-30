# Little Owl Phonics — British English (iPad Edition)

A simple, kid-friendly British English phonics learning web app designed for iPad Safari, with **zero backend or database setup** — all checkboxes and progress save directly on the iPad (with optional backup/restore) and it deploys straight to **GitHub Pages**.

## Features

1. **All Sounds Summary (44 British Phonics Sounds)**
   - **26 Alphabet Sounds (A–Z)**, **6 Consonant Digraphs** (`sh`, `ch`, `th`, `ng`, `wh`, `ph`), and **12 Vowel Sounds** (including long `oo` as in *food*, short `oo` as in *book*, `ee`, `ea`, `ai`, `oa`, `igh`, `ar`, `or`, `ow`, `oi/oy`, `ur`).
   - Tap any sound tile to hear clear **British English female (`en-GB`)** pronunciation, with a multi-level **Speech Speed** selector (`0.5x`, `0.65x`, `0.8x`, `1.0x`, plus a fine-tune slider) and a UK female voice picker.
2. **Learn & Quiz (One Sound at a Time — 10 Illustrated Words Each)**
   - Every single sound includes **10 curated British English words** with clear icons and highlighted target letters (for example, long `oo`: *food, moon, spoon, boot, zoo, pool, broom, tooth, balloon, goose*).
   - **10 Words Flashcards**: Tap any word to hear it or tap **Read All 10 Words**.
   - **Say & Check Quiz**: Shows the picture and word so she can pronounce it aloud, then tap **Hear British Answer** to check and record her progress across all 10 words.
   - **Listen (Pictures) Quiz**: Independent iPad audio quiz where she listens to the British pronunciation and taps the matching picture (with an optional *Pictures only* mode).
   - **Words Only Quiz (Hard)**: Higher-difficulty listening quiz with **no pictures at all** — English text words only (plus an optional *Hide sound highlight* toggle and *Hear Slower* button).
3. **Progress Checklist & Parent Review Test**
   - Checkbox list of all 44 sounds (saved automatically in the iPad's browser `localStorage`, along with learnt dates and best quiz scores).
   - **Test Her on Learnt Sounds**: Pulls a mixed quiz exclusively from the sounds she has already ticked off (with an optional *Text only* toggle), so you can test her retention after a while.
   - **Save Backup / Restore**: Export or import her progress as a `.json` file anytime.

## Host for Free on GitHub Pages

1. Create a new repository on GitHub (e.g. `british-phonics`).
2. Push this folder to the `main` branch:
   ```bash
   git init
   git add .
   git commit -m "Initial Little Owl Phonics iPad app"
   git branch -M main
   git remote add origin https://github.com/<YOUR-USERNAME>/british-phonics.git
   git push -u origin main
   ```
3. In your GitHub repository, go to **Settings → Pages**.
4. Under **Build and deployment**, set **Source** to **Deploy from a branch**, select **`main`** and folder **`/ (root)`**, then click **Save**.
5. After ~1 minute, open `https://<YOUR-USERNAME>.github.io/british-phonics/` on her iPad in Safari.
6. *(Optional — feels like a native app!)* In iPad Safari, tap **Share → Add to Home Screen**.

## Best British Female Voice on iPad

For the clearest British female accent on iPadOS, open **iPad Settings → Accessibility → Spoken Content → Voices → English → English (UK)** and download **Serena (Enhanced)**, **Kate (Enhanced)**, or **Martha**. The app automatically prioritises British female voices!
