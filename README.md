# Family photo archive

A private, password-protected family photo album. Netlify builds and deploys `main` by itself.

- `app/` - the pages. `index.html` is the archive, `live.js` connects it to storage and fits it to who has signed in.
- `netlify/` - sign-in, storage and nightly backups.
- `dev/` - tests, run locally only.

No photos or passwords are kept here. They live in the Netlify project's private storage.
Don't rename the store or change its region in `netlify/lib/core.mjs`: the album would look empty.
