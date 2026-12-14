# 🐶 Daily Chase

A daily trivia game: answer 10 questions as fast as you can to help the pups catch Cotton the bunny. Everyone gets the same 10 questions each day.

**Play:** https://playdailychase.com

On iPhone, open it in Safari, tap **Share → Add to Home Screen**, and launch it from the icon to play full-screen like an app.

## What's in here

| File | What it is |
|---|---|
| `index.html` | The whole game |
| `styles.css` | Pre-built styles (Tailwind) |
| `manifest.webmanifest`, `icons/` | Home-screen app name and icons |
| `sw.js` | Keeps the game playable offline and always loads the newest version |
| `vendor/supabase.js` | Supabase client (MIT license) |
| `privacy.html` | Privacy page |
| `og.jpg` | Link preview image |

## How the daily chase works

Questions live in Supabase (table `chase_days`) and are released one day at a time; Supabase checks every answer and times each run, so the page never contains the answers. Scores go to `daily_results` through the `chase_post` function. Weather is picked from the date (midnight US Eastern).
